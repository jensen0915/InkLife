package main

import (
	"context"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type rotationStatus struct {
	Enabled bool   `json:"enabled"`
	State   string `json:"state"`
	Next    int64  `json:"next"`
	Minutes int    `json:"minutes"`
}
type rotationEvent struct {
	At    int64  `json:"at"`
	State string `json:"state"`
}

var issues = map[string]string{
	"rtc-busy": "喚醒鬧鐘已被占用", "rtc-error": "喚醒鬧鐘設定失敗", "rotation-error": "無法切換圖片，請檢查輪播清單",
	"low-battery": "電量不足", "wifi-active": "Wi-Fi 未關閉", "sleep-error": "無法完成休眠或喚醒",
	"unavailable": "服務或裝置未就緒", "interrupted": "重開機前輪播中斷",
}

func offlineText(name string) string {
	b, _ := os.ReadFile(filepath.Join(dataDir, "offline-"+name))
	return strings.TrimSpace(string(b))
}
func offlineEnabled() bool { return offlineText("enabled") == "1" }
func parseRotationEvent(line string) (int64, string, int64) {
	f := strings.Fields(line)
	if len(f) != 3 {
		return 0, "", 0
	}
	at, e := strconv.ParseInt(f[0], 10, 64)
	next, e2 := strconv.ParseInt(f[2], 10, 64)
	if e != nil || e2 != nil || at <= 0 || next < 0 {
		return 0, "", 0
	}
	return at, f[1], next
}
func offlineHistory() []rotationEvent {
	out := []rotationEvent{}
	for _, line := range strings.Split(offlineText("events.log"), "\n") {
		at, key, _ := parseRotationEvent(line)
		if msg := issues[key]; msg != "" {
			out = append(out, rotationEvent{at, msg})
		}
	}
	return out
}
func offlineState(active bool) rotationStatus {
	n, _ := strconv.Atoi(offlineText("minutes"))
	if n < 5 || n > 1440 {
		n = 30
	}
	s := rotationStatus{Enabled: offlineEnabled(), State: "已關閉", Minutes: n}
	_, key, next := parseRotationEvent(offlineText("status"))
	if msg := issues[key]; msg != "" && !active {
		s.State = "暫停 · " + msg
		return s
	}
	if !s.Enabled {
		return s
	}
	s.State = "待命 · 休眠後每 " + strconv.Itoa(n) + " 分鐘"
	if active {
		s.State = "準備中"
		if key == "armed" {
			s.State = "輪播中"
			s.Next = next
		}
		if key == "rotating" {
			s.State = "換圖中"
		}
	}
	return s
}

// A worker owns its own sleep transitions. Re-arm only on a fresh user sleep.
type resumeGate struct{ handled, wasActive bool }

func (g *resumeGate) enter(view string) bool {
	if foreground(view) {
		g.handled = false
	}
	if view != "FullScreenDragonPowerView" || g.handled {
		return false
	}
	g.handled = true
	return true
}
func (g *resumeGate) poll() {
	if !mounted() {
		return
	}
	if _, err := os.Stat(cycleRoot); err == nil {
		g.handled = true
		_, e := os.Stat(cycleRoot + "offline")
		g.wasActive = e == nil
		return
	}
	if !offlineEnabled() {
		*g = resumeGate{}
		return
	}
	view := nickelView()
	if g.wasActive && foreground(view) {
		g.wasActive = false
		_, key, _ := parseRotationEvent(offlineText("status"))
		if key == "standby" && powerCanReconnect(powerMode()) && !wifiOnline() {
			go reconnectAfterInteraction()
		}
	}
	if g.enter(view) {
		cmd := exec.Command("/bin/sh", filepath.Join(dataDir, "cycle.sh"), "resume")
		if b, err := cmd.CombinedOutput(); err != nil {
			log.Printf("resume: %v %.150s", err, b)
		}
	}
}

func reconnectAfterInteraction() {
	ctx, cancel := context.WithTimeout(context.Background(), powerReconnectTimeout)
	defer cancel()
	recordBattery(sampleBattery(time.Now()), "wifi-attempt")
	err := exec.CommandContext(ctx, "/bin/sh", filepath.Join(dataDir, "power.sh"), "manual-wake").Run()
	result := "wifi-ok"
	if err != nil {
		result = "wifi-failed"
		if x, ok := err.(*exec.ExitError); ok && x.ExitCode() == 3 {
			result = "wifi-skip"
		}
	}
	recordBattery(sampleBattery(time.Now()), result)
}
