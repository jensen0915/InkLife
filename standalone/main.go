package main

import (
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"time"
)

//go:embed web/*
var web embed.FS
var dataDir, koboDir, token string
var addr = "127.0.0.1:8787"
var lunar map[string]json.RawMessage
var client *http.Client

func asset(name string) []byte {
	b, e := web.ReadFile("web/" + name)
	if e != nil {
		panic(e)
	}
	return b
}
func mounted() bool {
	if dataDir != "/mnt/onboard/.adds/inklife" {
		return true
	}
	b, e := os.ReadFile("/proc/mounts")
	return e == nil && strings.Contains(string(b), " /mnt/onboard vfat rw")
}
func saveFile(name string, data []byte) error {
	if !mounted() {
		return errors.New("storage offline")
	}
	f, e := os.CreateTemp(filepath.Dir(name), ".ink-*")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	_, e = f.Write(data)
	if e == nil {
		e = f.Sync()
	}
	ce := f.Close()
	if e != nil {
		return e
	}
	if ce != nil {
		return ce
	}
	return os.Rename(f.Name(), name)
}
func fetchURL(address string, limit int64) ([]byte, error) {
	if !strings.HasPrefix(address, "https://") {
		return nil, errors.New("HTTPS required")
	}
	req, e := http.NewRequest("GET", address, nil)
	if e != nil {
		return nil, e
	}
	req.Header.Set("User-Agent", "InkLife/1.0 RSS Reader")
	r, e := client.Do(req)
	if e != nil {
		return nil, e
	}
	defer r.Body.Close()
	if r.StatusCode != 200 {
		return nil, errors.New(r.Status)
	}
	b, e := io.ReadAll(io.LimitReader(r.Body, limit+1))
	if int64(len(b)) > limit {
		return nil, errors.New("oversize")
	}
	return b, e
}
func photos() []string {
	result := []string{}
	names, _ := os.ReadDir(filepath.Join(dataDir, "photos"))
	for _, f := range names {
		if !f.Type().IsRegular() {
			continue
		}
		switch strings.ToLower(filepath.Ext(f.Name())) {
		case ".jpg", ".jpeg", ".png":
			result = append(result, f.Name())
		}
	}
	return result
}
func serve(w http.ResponseWriter, r *http.Request) {
	// Older browser clients may omit the port in Host even on port 8787.
	host := strings.ToLower(r.Host)
	if host != addr && host != "localhost:8787" && host != "127.0.0.1" && host != "localhost" && !(host == "" && r.ProtoMajor == 1 && r.ProtoMinor == 0) {
		log.Printf("Rejected Host: %.80q", r.Host)
		http.Error(w, "local only", 403)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Frame-Options", "DENY")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	p := r.URL.Path
	if p == "/api/sleep/rotation" || strings.HasPrefix(p, "/api/sleep/stage/") {
		serveRotation(w, r)
		return
	}
	switch p {
	case "/api/sleep/interval":
		offlineInterval(w, r)
		return
	case "/api/sleep/link-pet", "/api/sleep/sync-pet":
		servePetSleep(w, r)
		return
	case "/", "/sleep":
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		if p == "/" {
			io.WriteString(w, strings.ReplaceAll(string(asset("index.html")), "__SLEEP_TOKEN__", token))
		} else {
			io.WriteString(w, strings.ReplaceAll(string(asset("studio.html")), "__SLEEP_TOKEN__", token))
		}
		return
	case "/pages.js", "/sleep-art.js", "/pet-art.js", "/pet-sync.js":
		w.Header().Set("Content-Type", "application/javascript")
		w.Write(asset(p[1:]))
		return
	case "/api/cycle":
		serveCycle(w, r)
		return
	case "/api/battery":
		batteryState(w, r)
		return
	case "/api/power":
		powerState(w, r)
		return
	case "/health":
		io.WriteString(w, "{\"inklife\":true}")
		return
	case "/api/photos":
		list := photos()
		for i, n := range list {
			list[i] = "/photo/" + url.PathEscape(n)
		}
		json.NewEncoder(w).Encode(list)
		return
	case "/api/news", "/api/weather":
		fn := newsData
		if p == "/api/weather" {
			fn = weatherData
		}
		b, e := fn()
		if e != nil {
			log.Print(e)
			http.Error(w, "{}", 503)
			return
		}
		w.Write(b)
		return
	case "/api/sleep/install", "/api/sleep/remove":
		if r.Method != "POST" || r.Header.Get("X-InkLife") != token || !mounted() {
			http.Error(w, "{}", 403)
			return
		}
		b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSleepRequest))
		if e != nil {
			http.Error(w, "{\"error\":\"圖片傳輸失敗或超過 13 MiB，請重新產生預覽\"}", 413)
			return
		}
		if e == nil {
			e = changeTheme(strings.HasSuffix(p, "remove"), b, r.Header.Get("X-InkLife-Theme"))
		}
		if e != nil {
			log.Print(e)
			http.Error(w, "{\"error\":\"請檢查圖片大小或現有休眠圖\"}", 400)
			return
		}
		io.WriteString(w, "{\"ok\":true}")
		return
	}
	if strings.HasPrefix(p, "/api/lunar/") {
		if b := lunar[strings.TrimPrefix(p, "/api/lunar/")]; b != nil {
			w.Write(b)
			return
		}
	}
	if strings.HasPrefix(p, "/api/city/") && r.Method == "POST" && r.Header.Get("X-InkLife") == "city" && chooseCity(strings.TrimPrefix(p, "/api/city/")) {
		io.WriteString(w, "{}")
		return
	}
	if strings.HasPrefix(p, "/photo/") {
		for _, n := range photos() {
			if p == "/photo/"+n {
				w.Header().Del("Content-Type")
				http.ServeFile(w, r, filepath.Join(dataDir, "photos", n))
				return
			}
		}
	}
	http.NotFound(w, r)
}
func main() {
	dataDir = "/mnt/onboard/.adds/inklife"
	koboDir = "/mnt/onboard/.kobo"
	if len(os.Args) == 3 && os.Args[1] == "--test-dir" {
		addr = "127.0.0.1:18789"
		dataDir = os.Args[2]
		koboDir = filepath.Join(dataDir, ".kobo")
	}
	if !mounted() {
		log.Fatal("Kobo storage offline")
	}
	if e := os.MkdirAll(filepath.Join(dataDir, "photos"), 0700); e != nil {
		log.Fatal(e)
	}
	if e := json.Unmarshal(asset("lunar.json"), &lunar); e != nil {
		log.Fatal(e)
	}
	buf := make([]byte, 32)
	rand.Read(buf)
	token = hex.EncodeToString(buf)
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM(asset("roots.pem")) {
		log.Fatal("invalid trust store")
	}
	client = &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{TLSClientConfig: &tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}}, CheckRedirect: func(r *http.Request, via []*http.Request) error {
		if r.URL.Scheme != "https" || len(via) > 5 {
			return errors.New("redirect refused")
		}
		return nil
	}}
	srv := http.Server{Addr: addr, Handler: http.HandlerFunc(serve), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 30 * time.Second, IdleTimeout: 30 * time.Second, MaxHeaderBytes: 16384}
	go watchPower()
	go watchCycles()
	log.Fatal(srv.ListenAndServe())
}
