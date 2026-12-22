package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestSleepPlaylist(t *testing.T) {
	d, k, tok := dataDir, koboDir, token
	defer func() { dataDir, koboDir, token = d, k, tok }()
	dataDir = t.TempDir()
	koboDir = filepath.Join(dataDir, ".kobo")
	token = "test"
	post := func(path string, b []byte, status int) []byte {
		req := httptest.NewRequest("POST", "http://127.0.0.1:8787/api/sleep/"+path, bytes.NewReader(b))
		req.Header.Set("X-InkLife", token)
		w := httptest.NewRecorder()
		serve(w, req)
		if w.Code != status {
			t.Fatal(path, w.Code, w.Body.String())
		}
		return w.Body.Bytes()
	}
	var raw bytes.Buffer
	r := rotation{Mode: "ordered"}
	for i, id := range []string{"weather", "photo", "pet"} {
		im := image.NewGray(image.Rect(0, 0, 1264, 1680))
		im.Pix[0] = byte(i * 100)
		raw.Reset()
		if e := png.Encode(&raw, im); e != nil {
			t.Fatal(e)
		}
		var s slide
		if e := json.Unmarshal(post("stage/"+id, raw.Bytes(), 200), &s); e != nil {
			t.Fatal(e)
		}
		s.ID = id
		r.Items = append(r.Items, s)
	}
	apply := func(r rotation, status int) { b, _ := json.Marshal(r); post("rotation", b, status) }
	apply(r, 200)
	target := filepath.Join(koboDir, "screensaver", "InkLife.png")
	check := func() int {
		cur, e := readRotation()
		if e != nil {
			t.Fatal(e)
		}
		b, e := os.ReadFile(target)
		if e != nil || sleepDigest(b) != r.Items[cur.Index].Hash {
			t.Fatal("wrong screen", e)
		}
		return cur.Index
	}
	bad := rotation{Mode: "ordered", Items: []slide{r.Items[0], r.Items[0]}}
	apply(bad, 400)
	for i := 0; i < 4; i++ {
		if check() != i%3 {
			t.Fatal("order")
		}
		if e := advanceRotation(); e != nil {
			t.Fatal(e)
		}
	}
	r.Mode = "random"
	// New batch is staged separately from the active bank.
	for _, s := range r.Items {
		b, e := os.ReadFile(slidePath(1, s.ID))
		if e != nil {
			t.Fatal(e)
		}
		if e = saveFile(slidePath(0, s.ID), b); e != nil {
			t.Fatal(e)
		}
	}
	apply(r, 200)
	for i := 0; i < 8; i++ {
		before := check()
		if e := advanceRotation(); e != nil || check() == before {
			t.Fatal("random repeat", e)
		}
	}
	before := check()
	if e := os.WriteFile(target, []byte("foreign"), 0600); e != nil {
		t.Fatal(e)
	}
	if advanceRotation() == nil {
		t.Fatal("foreign image overwritten")
	}
	cur, _ := readRotation()
	if cur.Index != before {
		t.Fatal("failed advance moved index")
	}
	b, _ := cur.image(before)
	if e := saveFile(target, b); e != nil {
		t.Fatal(e)
	}
	post("install", raw.Bytes(), 200)
	cur, _ = readRotation()
	if cur.Mode != "fixed" {
		t.Fatal("still rotating")
	}
	post("remove", nil, 200)
	if e := advanceRotation(); e != nil {
		t.Fatal(e)
	}
	if _, e := os.Stat(target); !os.IsNotExist(e) {
		t.Fatal("restored screen replaced")
	}
}
