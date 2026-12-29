// SPDX-License-Identifier: MIT
package main

import (
	"context"
	"encoding/json"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync/atomic"
	"time"
)

const (
	powerDeviceDir         = "/mnt/onboard/.adds/inklife"
	powerPollInterval      = 10 * time.Second
	powerSuspendThreshold  = 3 * time.Second
	powerReconnectTimeout  = 20 * time.Second
	powerReconnectCooldown = 60 * time.Second
)

// A reader can compare epochs to detect a wake since its previous refresh.
var powerEpoch atomic.Uint32

func powerMode() string {
	if !mounted() {
		return "manual"
	}
	value, err := os.ReadFile(filepath.Join(dataDir, "power.mode"))
	if err != nil {
		return "manual"
	}
	switch mode := strings.TrimSpace(string(value)); mode {
	case "eco", "smart", "desk":
		return mode
	default:
		return "manual"
	}
}

func powerState(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		http.Error(w, "{}", http.StatusMethodNotAllowed)
		return
	}
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Cache-Control", "no-store")
	_, cycleErr := os.Stat(cycleRoot + "active")
	_, offlineErr := os.Stat(cycleRoot + "offline")
	n, c := readGauge(batteryPath)
	json.NewEncoder(w).Encode(struct {
		Offline  rotationStatus `json:"offline"`
		Battery  int            `json:"battery"`
		Charging bool           `json:"charging"`
		Cycling  bool           `json:"cycling,omitempty"`
		Mode     string         `json:"mode"`
		Epoch    uint32         `json:"epoch"`
	}{Offline: offlineState(offlineErr == nil), Battery: n, Charging: c, Cycling: dataDir == powerDeviceDir && cycleErr == nil, Mode: powerMode(), Epoch: powerEpoch.Load()})
}

func powerWakeDetected(wallElapsed, monotonicElapsed time.Duration) bool {
	return monotonicElapsed >= 0 && wallElapsed-monotonicElapsed >= powerSuspendThreshold
}

func powerCanReconnect(mode string) bool {
	return mode == "smart" || mode == "desk"
}

func powerKeys() string {
	b, _ := os.ReadFile("/proc/interrupts")
	var key string
	for _, line := range strings.Split(string(b), "\n") {
		fields := strings.Fields(line)
		if len(fields) > 2 && (fields[len(fields)-1] == "Power" || fields[len(fields)-1] == "Hall") {
			key += ":" + fields[1]
		}
	}
	return key
}
func nickelView() string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	b, e := exec.CommandContext(ctx, "qndb", "-m", "ndbCurrentView").Output()
	if e != nil {
		return ""
	}
	return strings.TrimSpace(string(b))
}
func foreground(view string) bool {
	return strings.HasSuffix(view, "View") && !strings.Contains(view, "Power") && !strings.Contains(view, "Sleep") && !strings.Contains(view, "Lock")
}
func wifiOnline() bool {
	b, _ := os.ReadFile("/proc/net/route")
	for _, line := range strings.Split(string(b), "\n") {
		f := strings.Fields(line)
		if len(f) > 2 && f[0] == "eth0" && f[1] == "00000000" {
			return true
		}
	}
	return false
}

type sleepTracker struct{ pending bool }

// An RTC maintenance wake is not a user opening the reader.
func (s *sleepTracker) observe(gap bool, view string) (start, background, wake bool) {
	if !s.pending && (gap || strings.Contains(view, "PowerView")) {
		s.pending = true
		start = true
	}
	if !s.pending {
		return
	}
	if !foreground(view) {
		background = gap
		return
	}
	s.pending = false
	wake = true
	return
}
func watchPower() {
	if dataDir != powerDeviceDir {
		return
	}
	ticker := time.NewTicker(powerPollInterval)
	defer ticker.Stop()
	previous := time.Now()
	prev := sampleBattery(previous)
	recordBattery(prev, "start")
	lastSample := prev.At
	keys := powerKeys()
	var tracker sleepTracker
	var lastReconnect time.Time
	var retry bool
	for range ticker.C {
		now := time.Now()
		gap := powerWakeDetected(now.Round(0).Sub(previous.Round(0)), now.Sub(previous))
		previous = now
		if !mounted() {
			continue
		}
		current := sampleBattery(now)
		newKeys := powerKeys()
		changed := keys != newKeys
		keys = newKeys
		if _, err := os.Stat(cycleRoot + "active"); err == nil {
			tracker.pending = false
			retry = false
			prev = current
			continue
		}
		if !gap && !changed && !retry {
			if current.Charging != prev.Charging || current.Mode != prev.Mode {
				recordBattery(current, "power")
				lastSample = current.At
			} else if current.At-lastSample >= 300 || current.At < lastSample {
				recordBattery(current, "sample")
				lastSample = current.At
			}
			prev = current
			continue
		}
		view := nickelView()
		start, bg, wake := tracker.observe(gap, view)
		retry = tracker.pending && (view == "" || changed || gap) && !retry
		if start {
			before := current
			if gap {
				before = prev
			}
			recordBattery(before, "sleep")
		}
		prev = current
		if bg {
			recordBattery(current, "background", "wifi-skip")
		}
		if !wake {
			continue
		}
		lastSample = current.At
		recordBattery(current, "wake")
		if offlineEnabled() {
			// The offline worker distinguishes user interaction from a timed refresh.
			continue
		}
		if err := advanceRotation(); err != nil {
			log.Printf("InkLife rotation: %v", err)
		}
		if !powerCanReconnect(current.Mode) {
			recordBattery(current, "wifi-skip")
			continue
		}
		since := now.Round(0).Sub(lastReconnect.Round(0))
		if !wifiOnline() && (lastReconnect.IsZero() || since < 0 || since >= powerReconnectCooldown) {
			lastReconnect = now
			recordBattery(current, "wifi-attempt")
			ctx, cancel := context.WithTimeout(context.Background(), powerReconnectTimeout)
			err := exec.CommandContext(ctx, "/bin/sh", filepath.Join(dataDir, "power.sh"), "reconnect").Run()
			cancel()
			result := "wifi-ok"
			if err != nil {
				result = "wifi-failed"
				if ex, ok := err.(*exec.ExitError); ok && ex.ExitCode() == 3 {
					result = "wifi-skip"
				}
			}
			recordBattery(sampleBattery(time.Now()), result)
		} else {
			recordBattery(current, "wifi-skip")
		}
		powerEpoch.Add(1)
	}
}
