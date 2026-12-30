// SPDX-License-Identifier: MIT
package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"math/rand"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

type slide struct {
	ID   string `json:"id"`
	Hash string `json:"hash"`
}
type rotation struct {
	Fixed *slide   `json:"fixed,omitempty"`
	Pet   *petLink `json:"pet,omitempty"`
	Mode  string   `json:"mode"`
	Items []slide  `json:"items"`
	Index int      `json:"index"`
	Bank  int      `json:"bank"`
}

var invalidRotation = errors.New("invalid rotation")

func theme(id string) bool {
	switch id {
	case "weather", "calendar", "news", "photo", "pet":
		return true
	}
	return false
}
func (r rotation) valid() bool {
	if r.Pet != nil && len(r.Pet.Caption) > 200 {
		return false
	}
	if r.Fixed != nil && (r.Pet != nil || r.Mode != "fixed" || !cycleTheme(r.Fixed.ID) || len(r.Fixed.Hash) != 64) {
		return false
	}
	if r.Mode == "fixed" {
		return len(r.Items) == 0 && r.Bank == 0 && r.Index == 0
	}
	if (r.Mode != "ordered" && r.Mode != "random") || len(r.Items) < 2 || r.Index < 0 || r.Index >= len(r.Items) || (r.Bank != 0 && r.Bank != 1) {
		return false
	}
	seen := map[string]bool{}
	for _, s := range r.Items {
		if !theme(s.ID) || seen[s.ID] || len(s.Hash) != 64 {
			return false
		}
		seen[s.ID] = true
	}
	return r.Pet == nil || seen["pet"]
}
func rotationPath() string { return filepath.Join(dataDir, "rotation.json") }
func readRotation() (rotation, error) {
	var r rotation
	b, e := os.ReadFile(rotationPath())
	if os.IsNotExist(e) {
		return rotation{Mode: "fixed"}, nil
	}
	if e != nil {
		return r, e
	}
	if json.Unmarshal(b, &r) != nil || !r.valid() {
		return r, invalidRotation
	}
	return r, nil
}

// Render into the inactive bank so a failed batch cannot change the live playlist.
func slidePath(bank int, id string) string {
	return filepath.Join(dataDir, "rotation-"+[]string{"a", "b"}[bank]+"-"+id+".png")
}
func (r rotation) image(i int) ([]byte, error) {
	s := r.Items[i]
	b, exists, e := sleepRead(slidePath(r.Bank, s.ID))
	if e != nil || !exists || sleepDigest(b) != s.Hash {
		return nil, invalidRotation
	}
	return b, nil
}
func (r rotation) save() error {
	b, e := json.Marshal(r)
	if e != nil {
		return e
	}
	return saveFile(rotationPath(), b)
}

// Caller holds sleepMu, including during the existing ownership checks.
func commitRotation(old, next rotation, remove bool, data []byte) error {
	if e := next.save(); e != nil {
		return e
	}
	if e := writeSleep(remove, data); e != nil {
		return errors.Join(e, old.save())
	}
	return nil
}
func advanceRotation() error {
	return advancePlaylist(false)
}
func advancePlaylist(required bool) error {
	return renderPlaylist(required, true)
}
func renderPlaylist(offline, advance bool) error {
	sleepMu.Lock()
	defer sleepMu.Unlock()
	old, e := readRotation()
	if offline && old.Mode == "fixed" {
		return invalidRotation
	}
	if e != nil || old.Mode == "fixed" {
		return e
	}
	next := old
	if advance {
		step := 1
		if old.Mode == "random" {
			step += rand.Intn(len(old.Items) - 1)
		}
		next.Index = (old.Index + step) % len(old.Items)
	}
	b, e := next.image(next.Index)
	if e != nil {
		return e
	}
	if offline {
		n, _ := readGauge(batteryPath)
		b, e = dynamicSleep(b, next.Items[next.Index].ID, time.Now(), n)
		if e != nil {
			return e
		}
	}
	if !advance {
		return writeSleep(false, b)
	}
	return commitRotation(old, next, false, b)
}
func serveRotation(w http.ResponseWriter, req *http.Request) {
	p := req.URL.Path
	get := p == "/api/sleep/rotation" && req.Method == "GET"
	if !mounted() || (!get && (req.Method != "POST" || req.Header.Get("X-InkLife") != token)) {
		http.Error(w, "{}", 403)
		return
	}
	var body []byte
	if !get {
		limit := int64(maxSleepRequest)
		if p == "/api/sleep/rotation" {
			limit = 4096
		}
		var e error
		body, e = io.ReadAll(http.MaxBytesReader(w, req.Body, limit))
		if e != nil {
			http.Error(w, "{}", 413)
			return
		}
	}
	sleepMu.Lock()
	defer sleepMu.Unlock()
	fail := func(e error) {
		log.Print(e)
		http.Error(w, `{"error":"無法套用輪播，請重新產生圖片或檢查儲存空間"}`, 400)
	}
	old, e := readRotation()
	if e != nil {
		fail(e)
		return
	}
	if get {
		json.NewEncoder(w).Encode(old)
		return
	}
	if p != "/api/sleep/rotation" {
		id := strings.TrimPrefix(p, "/api/sleep/stage/")
		if !theme(id) {
			fail(invalidRotation)
			return
		}
		b, e := sleepPNG(body)
		if e == nil {
			e = saveFile(slidePath(1-old.Bank, id), b)
		}
		if e != nil {
			fail(e)
			return
		}
		json.NewEncoder(w).Encode(map[string]any{"ok": true, "hash": sleepDigest(b)})
		return
	}
	var next rotation
	if json.Unmarshal(body, &next) != nil || next.Mode == "fixed" || !next.valid() {
		fail(invalidRotation)
		return
	}
	next.Bank = 1 - old.Bank
	next.Index = 0
	if next.Mode == "random" {
		next.Index = rand.Intn(len(next.Items))
	}
	var first []byte
	for i := range next.Items {
		b, e := next.image(i)
		if e != nil {
			fail(e)
			return
		}
		if i == next.Index {
			first = b
		}
	}
	if e := commitRotation(old, next, false, first); e != nil {
		fail(e)
		return
	}
	json.NewEncoder(w).Encode(map[string]any{"ok": true, "index": next.Index})
}
