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
	json.NewEncoder(w).Encode(struct {
		Cycling bool   `json:"cycling,omitempty"`
		Mode    string `json:"mode"`
		Epoch   uint32 `json:"epoch"`
	}{Cycling: dataDir == powerDeviceDir && cycleErr == nil, Mode: powerMode(), Epoch: powerEpoch.Load()})
}

func powerWakeDetected(wallElapsed, monotonicElapsed time.Duration) bool {
	return monotonicElapsed >= 0 && wallElapsed-monotonicElapsed >= powerSuspendThreshold
}

func powerCanReconnect(mode string) bool {
	return mode == "smart" || mode == "desk"
}

func watchPower() {
	// In a test directory, never invoke Kobo's network controls.
	if dataDir != powerDeviceDir {
		return
	}
	ticker := time.NewTicker(powerPollInterval)
	defer ticker.Stop()
	previous := time.Now()
	var lastReconnect time.Time
	for range ticker.C {
		now := time.Now()
		// Linux monotonic time stops during suspend, while wall time advances.
		wallElapsed := now.Round(0).Sub(previous.Round(0))
		monotonicElapsed := now.Sub(previous)
		previous = now
		if !powerWakeDetected(wallElapsed, monotonicElapsed) {
			continue
		}
		if !mounted() {
			continue
		}
		if _, err := os.Stat(cycleRoot + "active"); err == nil {
			continue
		}
		if err := advanceRotation(); err != nil {
			log.Printf("InkLife rotation: %v", err)
		}
		if !powerCanReconnect(powerMode()) {
			continue
		}
		sinceReconnect := now.Round(0).Sub(lastReconnect.Round(0))
		if lastReconnect.IsZero() || sinceReconnect < 0 || sinceReconnect >= powerReconnectCooldown {
			lastReconnect = now
			ctx, cancel := context.WithTimeout(context.Background(), powerReconnectTimeout)
			cmd := exec.CommandContext(ctx, "/bin/sh", filepath.Join(dataDir, "power.sh"), "reconnect")
			if err := cmd.Run(); err != nil {
				log.Printf("InkLife Wi-Fi reconnect: %v", err)
			}
			cancel()
		}
		// Publish only after the attempt ends, so consumers can refresh data.
		powerEpoch.Add(1)
	}
}
