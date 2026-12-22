package main

import (
	"errors"

	"encoding/json"
	"io"
	"net/http"
)

// Only an explicit opt-in can link a fixed image or a pet slide to the dashboard.
type petLink struct {
	Date    bool   `json:"date"`
	Caption string `json:"caption"`
}

func servePetSleep(w http.ResponseWriter, r *http.Request) {
	if r.Method != "POST" || r.Header.Get("X-InkLife") != token || !mounted() {
		http.Error(w, "{}", 403)
		return
	}
	b, e := io.ReadAll(http.MaxBytesReader(w, r.Body, maxSleepRequest))
	if e != nil {
		http.Error(w, "{}", 413)
		return
	}
	sleepMu.Lock()
	defer sleepMu.Unlock()
	img, e := sleepPNG(b)
	if e == nil {
		if r.URL.Path == "/api/sleep/link-pet" {
			var link petLink
			var old rotation
			if json.Unmarshal([]byte(r.URL.Query().Get("options")), &link) != nil || len(link.Caption) > 200 {
				e = invalidRotation
			} else if old, e = readRotation(); e == nil {
				e = commitRotation(old, rotation{Mode: "fixed", Pet: &link}, false, img)
			}
		} else {
			e = syncPetImage(img, r.URL.Query().Get("options"))
		}
	}
	if e != nil {
		http.Error(w, "{}", 409)
		return
	}
	io.WriteString(w, `{"ok":true}`)
}

// Caller holds sleepMu. Roll back the cached slide if publishing fails.
func syncPetImage(img []byte, expected string) error {
	old, e := readRotation()
	if e != nil {
		return e
	}
	if old.Pet == nil {
		return invalidRotation
	}
	var link petLink
	if json.Unmarshal([]byte(expected), &link) != nil || link != *old.Pet {
		return invalidRotation
	}
	if old.Mode == "fixed" {
		return writeSleep(false, img)
	}
	for i, s := range old.Items {
		if s.ID != "pet" {
			continue
		}
		return replaceSlide(old, i, img)
	}
	return invalidRotation
}

func replaceSlide(old rotation, i int, img []byte) error {
	s := old.Items[i]
	orig, e := old.image(i)
	if e != nil {
		return e
	}
	next := old
	next.Items = append([]slide(nil), old.Items...)
	next.Items[i].Hash = sleepDigest(img)
	if next.Items[i].Hash == s.Hash {
		return nil
	}
	path := slidePath(old.Bank, s.ID)
	if e = saveFile(path, img); e != nil {
		return e
	}
	if i == old.Index {
		e = commitRotation(old, next, false, img)
	} else {
		e = next.save()
	}
	if e != nil {
		return errors.Join(e, saveFile(path, orig))
	}
	return nil
}
