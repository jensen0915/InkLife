package main

import (
	"fmt"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestResumeState(t *testing.T) {
	old := dataDir
	dataDir = t.TempDir()
	defer func() { dataDir = old }()
	write := func(name, data string) {
		if err := os.WriteFile(filepath.Join(dataDir, "offline-"+name), []byte(data), 0600); err != nil {
			t.Fatal(err)
		}
	}
	if offlineState(false).Enabled {
		t.Fatal("enabled by default")
	}
	write("enabled", "1\n")
	write("status", "123 armed 1923")
	if s := offlineState(true); !s.Enabled || s.Next != 1923 || s.Minutes != 30 {
		t.Fatal(s)
	}
	if s := offlineState(false); s.Next != 0 || !strings.Contains(s.State, "已停止") {
		t.Fatal(s)
	}
	write("status", "124 standby 0")
	if s := offlineState(false); !strings.Contains(s.State, "待命") {
		t.Fatal(s)
	}
	for _, stage := range []string{"rotating", "waking", "settling", "sleeping", "armed"} {
		write("status", "125 interrupted-"+stage+" 0")
		if s := offlineState(false); !strings.Contains(s.State, "重開機前") || s.Next != 0 {
			t.Fatal(s)
		}
	}
	write("events.log", "12 interrupted 0\ninvalid\n14 rtc-busy 0\n15 standby 0")
	if h := offlineHistory(); len(h) != 2 || h[1].At != 14 {
		t.Fatal(h)
	}
	var g resumeGate
	for i, v := range []string{"FullScreenDragonPowerView", "", "FullScreenDragonPowerView", "HomePageView", "FullScreenDragonPowerView"} {
		if g.enter(v) != (i == 0 || i == 4) {
			t.Fatal(i)
		}
	}
}

func TestResumePollBudget(t *testing.T) {
	var g resumeGate
	now := time.Now()
	if !g.shouldCheck(now, "1") || g.shouldCheck(now.Add(2*time.Second), "1") || !g.shouldCheck(now.Add(6*time.Second), "1") || !g.shouldCheck(now.Add(7*time.Second), "2") {
		t.Fatal("idle and key polling")
	}
	g.wasActive = true
	if !g.shouldCheck(now.Add(8*time.Second), "2") {
		t.Fatal("manual wake delayed")
	}
}

func TestOfflineInterval(t *testing.T) {
	old, key := dataDir, token
	defer func() { dataDir, token = old, key }()
	dataDir = t.TempDir()
	token = "key"
	if advancePlaylist(true) == nil {
		t.Fatal("fixed accepted")
	}
	call := func(method, body, auth string, status, minutes int) {
		req := httptest.NewRequest(method, "http://localhost:8787/api/sleep/interval", strings.NewReader(body))
		req.Header.Set("X-InkLife", auth)
		w := httptest.NewRecorder()
		serve(w, req)
		if w.Code != status || (status == 200 && !strings.Contains(w.Body.String(), fmt.Sprintf(`"minutes":%d`, minutes))) {
			t.Fatalf("%s %s %d %s", method, body, w.Code, w.Body.String())
		}
	}
	call("GET", "", "", 200, 30)
	call("POST", "10", "", 403, 0)
	for _, n := range []int{5, 1440, 30, 45} {
		call("POST", fmt.Sprint(n), token, 200, n)
	}
	for _, s := range []string{"", "0", "4", "1441", "3.5", "1;ls", "900000"} {
		call("POST", s, token, 400, 0)
	}
	call("GET", "", "", 200, 45)
}
