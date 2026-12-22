// SPDX-License-Identifier: MIT
package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestPowerWakeDetection(t *testing.T) {
	tests := []struct {
		name            string
		wall, monotonic time.Duration
		want            bool
	}{
		{"ordinary interval", 10 * time.Second, 10 * time.Second, false},
		{"delayed timer", 26 * time.Second, 26 * time.Second, false},
		{"small clock jitter", 11 * time.Second, 10 * time.Second, false},
		{"wall clock moved backward", 1 * time.Second, 10 * time.Second, false},
		{"resumed from suspend", 30 * time.Second, 10 * time.Second, true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			if got := powerWakeDetected(tt.wall, tt.monotonic); got != tt.want {
				t.Fatalf("got %t, want %t", got, tt.want)
			}
		})
	}
}

func TestPowerModeAndState(t *testing.T) {
	oldDirectory := dataDir
	dataDir = t.TempDir()
	t.Cleanup(func() { dataDir = oldDirectory })
	if got := powerMode(); got != "manual" {
		t.Fatalf("missing preference: %s", got)
	}
	for _, tt := range []struct {
		value, mode string
		reconnect   bool
	}{
		{"eco\n", "eco", false},
		{"smart\n", "smart", true},
		{"desk", "desk", true},
		{"unknown", "manual", false},
	} {
		if err := os.WriteFile(filepath.Join(dataDir, "power.mode"), []byte(tt.value), 0600); err != nil {
			t.Fatal(err)
		}
		if got := powerMode(); got != tt.mode {
			t.Fatalf("mode %q, got %q, want %q", tt.value, got, tt.mode)
		}
		if got := powerCanReconnect(powerMode()); got != tt.reconnect {
			t.Fatalf("mode %q: reconnect = %t", tt.value, got)
		}
		response := httptest.NewRecorder()
		powerState(response, httptest.NewRequest(http.MethodGet, "/api/power", nil))
		var state struct {
			Mode  string `json:"mode"`
			Epoch uint32 `json:"epoch"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &state); err != nil {
			t.Fatal(err)
		}
		if response.Code != 200 || state.Mode != tt.mode || state.Epoch != powerEpoch.Load() {
			t.Fatalf("unexpected power state: %d, %s", response.Code, response.Body)
		}
	}
	// The watcher must return without invoking device commands in a test dir.
	watchPower()
}
