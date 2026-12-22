package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestStandalone(t *testing.T) {
	dataDir = t.TempDir()
	koboDir = filepath.Join(dataDir, ".kobo")
	if !chooseCity("臺南市") || chooseCity("../bad") {
		t.Fatal("city")
	}
	if e := json.Unmarshal(asset("lunar.json"), &lunar); e != nil || len(lunar) != 2412 {
		t.Fatal("lunar")
	}
	token = "test"
	for _, p := range []string{"/", "/sleep", "/api/photos", "/api/lunar/2026/12", "/health", "/pages.js", "/sleep-art.js", "/api/sleep/remove"} {
		req := httptest.NewRequest("GET", "http://127.0.0.1:8787"+p, nil)
		w := httptest.NewRecorder()
		serve(w, req)
		if p == "/api/sleep/remove" {
			if w.Code != 403 {
				t.Fatal("token")
			}
		} else if w.Code != http.StatusOK {
			t.Fatal(p, w.Code)
		}
	}
	target := filepath.Join(koboDir, "screensaver", "InkLife.png")
	os.MkdirAll(filepath.Dir(target), 0700)
	os.WriteFile(target, []byte("owned by user"), 0600)
	if changeSleep(true, nil) == nil {
		t.Fatal("unexpected deletion")
	}
	if b, _ := os.ReadFile(target); string(b) != "owned by user" {
		t.Fatal("file changed")
	}
	result, e := parseNewsFeed([]byte("<rss><channel><item><title>Test</title><link>javascript:alert(1)</link></item></channel></rss>"))
	if e != nil || len(result.Items) != 1 || strings.HasPrefix(result.Items[0].Link, "javascript") {
		t.Fatal("news")
	}
}

func TestLocalHost(t *testing.T) {
	for host, code := range map[string]int{"127.0.0.1": 200, "127.0.0.1:8787": 200, "localhost": 200, "example.org": 403, "127.0.0.1.example.org": 403, "127.0.0.1:9999": 403} {
		r := httptest.NewRequest("GET", "/health", nil)
		r.Host = host
		w := httptest.NewRecorder()
		serve(w, r)
		if w.Code != code {
			t.Fatal(host, w.Code)
		}
	}
}
