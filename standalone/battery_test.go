package main

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestBatteryGauge(t *testing.T) {
	dir := t.TempDir()
	for _, val := range []string{"", "84", "0", "101", "-2", "bad"} {
		if e := os.WriteFile(filepath.Join(dir, "capacity"), []byte(val), 0600); e != nil {
			t.Fatal(e)
		}
		if e := os.WriteFile(filepath.Join(dir, "status"), []byte("Charging"), 0600); e != nil {
			t.Fatal(e)
		}
		n, c := readGauge(dir)
		want := -1
		if val == "84" {
			want = 84
		}
		if val == "0" {
			want = 0
		}
		if n != want || !c {
			t.Fatal(n, c)
		}
	}
}
func TestMaintenanceWake(t *testing.T) {
	var s sleepTracker
	for _, v := range []string{"FullScreenDragonPowerView", "", "LockScreenView", "SleepView", "unknown"} {
		_, bg, wake := s.observe(true, v)
		if !bg || wake {
			t.Fatal("background reconnect", v)
		}
	}
	a, b, w := s.observe(false, "N3BrowserView")
	if a || b || !w {
		t.Fatal("missed foreground")
	}
	_, _, w = s.observe(false, "N3BrowserView")
	if w {
		t.Fatal("duplicate wake")
	}
	a, _, w = s.observe(true, "HomePageView")
	if !a || !w {
		t.Fatal("direct wake")
	}
}
func TestBatteryHistory(t *testing.T) {
	old := dataDir
	defer func() { dataDir = old }()
	dataDir = t.TempDir()
	ev := batteryEvent{At: 10, Battery: 84, Mode: "smart"}
	recordBattery(ev, "sleep")
	ev.At = 20
	recordBattery(ev, "background", "wifi-skip")
	ev.At = 40
	ev.Battery = 82
	recordBattery(ev, "wake")
	w := httptest.NewRecorder()
	serve(w, httptest.NewRequest("GET", "http://127.0.0.1:8787/api/battery", nil))
	var d struct{ Events []batteryEvent }
	if w.Code != 200 || json.Unmarshal(w.Body.Bytes(), &d) != nil || len(d.Events) != 5 || d.Events[3] != (batteryEvent{At: 40, Battery: 82, Mode: "smart", Kind: "wake"}) {
		t.Fatal(w.Body.String())
	}
	kinds := make([]string, 1030)
	for i := range kinds {
		kinds[i] = "sample"
	}
	recordBattery(ev, kinds...)
	items, e := history()
	if e != nil || len(items) != 1024 {
		t.Fatal(e, len(items))
	}
}
