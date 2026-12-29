// SPDX-License-Identifier: MIT
package main

import (
	"encoding/json"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"
)

const batteryHistory = "battery-history.json"
const batteryPath = "/sys/class/power_supply/mc13892_bat"

type batteryEvent struct {
	At       int64  `json:"at"`
	Battery  int    `json:"battery"`
	Charging bool   `json:"charging"`
	Mode     string `json:"mode"`
	Kind     string `json:"kind"`
}

func readGauge(dir string) (int, bool) {
	raw, err := os.ReadFile(filepath.Join(dir, "capacity"))
	n, e := strconv.Atoi(strings.TrimSpace(string(raw)))
	if err != nil || e != nil || n < 0 || n > 100 {
		n = -1
	}
	status, _ := os.ReadFile(filepath.Join(dir, "status"))
	return n, strings.TrimSpace(string(status)) == "Charging"
}
func sampleBattery(t time.Time) batteryEvent {
	n, c := readGauge(batteryPath)
	return batteryEvent{At: t.Unix(), Battery: n, Charging: c, Mode: powerMode()}
}

var batteryMu sync.Mutex

func history() ([]batteryEvent, error) {
	list := []batteryEvent{}
	b, e := os.ReadFile(filepath.Join(dataDir, batteryHistory))
	if os.IsNotExist(e) {
		return list, nil
	}
	if e != nil {
		return nil, e
	}
	e = json.Unmarshal(b, &list)
	return list, e
}
func recordBattery(ev batteryEvent, kinds ...string) {
	batteryMu.Lock()
	defer batteryMu.Unlock()
	if !mounted() {
		return
	}
	items, e := history()
	if e != nil {
		log.Print("battery history unreadable")
		return
	}
	for _, kind := range kinds {
		ev.Kind = kind
		items = append(items, ev)
	}
	if len(items) > 1024 {
		items = items[len(items)-1024:]
	}
	b, e := json.Marshal(items)
	if e == nil {
		e = saveFile(filepath.Join(dataDir, batteryHistory), b)
	}
	if e != nil {
		log.Print("battery history write failed")
	}
}
func batteryState(w http.ResponseWriter, r *http.Request) {
	if r.Method != "GET" {
		http.Error(w, "{}", 405)
		return
	}
	batteryMu.Lock()
	items, e := history()
	batteryMu.Unlock()
	if e != nil || !mounted() {
		http.Error(w, "{}", 503)
		return
	}
	now := time.Now()
	current := sampleBattery(now)
	current.Kind = "sample"
	items = append(items, current)
	json.NewEncoder(w).Encode(map[string]any{"now": now.Unix(), "events": items, "offlineEvents": offlineHistory()})
}
