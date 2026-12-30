package main

import (
	"encoding/json"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const cycleRoot = "/tmp/inklife-cycle/"

var cycleMu sync.Mutex
var cycleData = map[string]json.RawMessage{}

func offlineInterval(w http.ResponseWriter, r *http.Request) {
	path := filepath.Join(dataDir, "offline-minutes")
	var raw []byte
	var err error
	switch r.Method {
	case "GET":
		raw, err = os.ReadFile(path)
		if os.IsNotExist(err) {
			raw = []byte("30")
			err = nil
		}
	case "POST":
		if !mounted() || token == "" || r.Header.Get("X-InkLife") != token {
			http.Error(w, "{}", 403)
			return
		}
		raw, err = io.ReadAll(http.MaxBytesReader(w, r.Body, 5))
	default:
		http.Error(w, "{}", 405)
		return
	}
	n, e := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || e != nil || n < 5 || n > 1440 {
		http.Error(w, `{"error":"請輸入 5 到 1440 的整數分鐘數"}`, 400)
		return
	}
	if r.Method == "POST" && saveFile(path, []byte(strconv.Itoa(n))) != nil {
		http.Error(w, "{}", 500)
		return
	}
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "minutes": n})
}

func cycleRemember(id string, b []byte) {
	cycleMu.Lock()
	defer cycleMu.Unlock()
	cycleData[id] = b
}
func watchCycles() {
	if dataDir != powerDeviceDir {
		return
	}
	var gate resumeGate
	for range time.Tick(2 * time.Second) {
		gate.poll()
		if request, err := os.ReadFile(cycleRoot + "offline-request"); err == nil && os.Remove(cycleRoot+"offline-request") == nil {
			result := "error"
			advance := string(request) != "current"
			if mounted() && !wifiOnline() {
				if err := renderPlaylist(true, advance); err == nil {
					result = "ok"
					if advance {
						recordBattery(sampleBattery(time.Now()), "offline", "wifi-skip")
					}
				} else {
					log.Printf("offline rotation: %v", err)
				}
			}
			if err := saveFile(cycleRoot+"offline-result", []byte(result)); err != nil {
				log.Print(err)
			}
			continue
		}
		if _, e := os.Stat(cycleRoot + "sleeping"); e == nil && mounted() && os.Remove(cycleRoot+"sleeping") == nil {
			recordBattery(sampleBattery(time.Now()), "sleep")
		}
		if _, err := os.Stat(cycleRoot + "update"); err != nil || !mounted() || os.Remove(cycleRoot+"update") != nil {
			continue
		}
		cycleMu.Lock()
		cycleData = map[string]json.RawMessage{}
		cycleMu.Unlock()
		if err := advanceRotation(); err != nil {
			log.Printf("cycle rotation: %v", err)
		}
		resultWifi := "wifi-failed"
		if wifiOnline() {
			resultWifi = "wifi-ok"
		}
		recordBattery(sampleBattery(time.Now()), "cycle", "wifi-attempt", resultWifi)
		result := cycleUpdate()
		if round, e := os.ReadFile(cycleRoot + "round"); e == nil {
			b, _ := json.Marshal(string(round))
			cycleRemember("round", b)
		}
		log.Printf("cycle %s", result)
		powerEpoch.Add(1)
	}
}
func cycleTheme(s string) bool { return s == "calendar" || s == "news" || s == "weather" }
func serveCycle(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" {
		cycleMu.Lock()
		defer cycleMu.Unlock()
		json.NewEncoder(w).Encode(cycleData)
		return
	}
	id := r.URL.Query().Get("theme")
	if r.Method != "POST" || r.Header.Get("X-InkLife") != token || !mounted() || !cycleTheme(id) {
		http.Error(w, "{}", 403)
		return
	}
	body, e := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSleepRequest))
	if e != nil {
		http.Error(w, "{}", 413)
		return
	}
	sleepMu.Lock()
	defer sleepMu.Unlock()
	old, e := readRotation()
	if e == nil {
		if old.Fixed != nil && old.Fixed.ID == id && old.Fixed.Hash == r.URL.Query().Get("hash") {
			b, err := sleepPNG(body)
			if err == nil {
				next := old
				next.Fixed = &slide{id, sleepDigest(b)}
				if next.Fixed.Hash == old.Fixed.Hash || commitRotation(old, next, false, b) == nil {
					io.WriteString(w, `{"ok":true}`)
					return
				}
			}
		}
		for i, item := range old.Items {
			if item.ID != id || item.Hash != r.URL.Query().Get("hash") {
				continue
			}
			b, e := sleepPNG(body)
			if e == nil && replaceSlide(old, i, b) == nil {
				log.Printf("cycle image=%s hash=%.10s", id, sleepDigest(b))
				io.WriteString(w, `{"ok":true}`)
				return
			}
		}
	}
	http.Error(w, "{}", 409)
}
