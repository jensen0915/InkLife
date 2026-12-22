// SPDX-License-Identifier: MIT
package main

import (
	"bytes"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestCycleImage(t *testing.T) {
	d, k, tok := dataDir, koboDir, token
	defer func() { dataDir, koboDir, token = d, k, tok }()
	dataDir = t.TempDir()
	koboDir = filepath.Join(dataDir, ".kobo")
	token = "local"
	fixture := func(v byte) []byte {
		im := image.NewGray(image.Rect(0, 0, 1264, 1680))
		im.Pix[0] = v
		var raw bytes.Buffer
		if e := png.Encode(&raw, im); e != nil {
			t.Fatal(e)
		}
		return raw.Bytes()
	}
	r := rotation{Mode: "ordered"}
	for i, id := range []string{"weather", "news", "photo"} {
		b := fixture(byte(i))
		r.Items = append(r.Items, slide{id, sleepDigest(b)})
		if e := saveFile(slidePath(0, id), b); e != nil {
			t.Fatal(e)
		}
	}
	if e := commitRotation(rotation{Mode: "fixed"}, r, false, fixture(0)); e != nil {
		t.Fatal(e)
	}
	target := filepath.Join(koboDir, "screensaver", "InkLife.png")
	post := func(i int, key string, want int) {
		s := r.Items[i]
		req := httptest.NewRequest("POST", "http://127.0.0.1:8787/api/cycle?theme="+s.ID+"&hash="+s.Hash, bytes.NewReader(fixture(9)))
		req.Header.Set("X-InkLife", key)
		w := httptest.NewRecorder()
		serve(w, req)
		if w.Code != want {
			t.Fatalf("slide %d status %d want %d", i, w.Code, want)
		}
	}
	post(0, "bad", 403)
	post(2, token, 403)
	post(1, token, 200)
	b, e := os.ReadFile(target)
	if e != nil || !bytes.Equal(b, fixture(0)) {
		t.Fatal("inactive changed display")
	}
	post(1, token, 409)
	post(0, token, 200)
	b, e = os.ReadFile(target)
	if e != nil || !bytes.Equal(b, fixture(9)) {
		t.Fatal("active did not change display")
	}
	next, e := readRotation()
	if e != nil || next.Index != 0 || next.Items[2] != r.Items[2] || next.Items[1].Hash != sleepDigest(b) {
		t.Fatal("playlist changed unexpectedly")
	}
	if e := changeTheme(false, fixture(0), "weather"); e != nil {
		t.Fatal(e)
	}
	post(0, token, 200)
	b, e = os.ReadFile(target)
	if e != nil || !bytes.Equal(b, fixture(9)) {
		t.Fatal("fixed weather not refreshed")
	}
	if e := changeSleep(false, fixture(1)); e != nil {
		t.Fatal(e)
	}
	post(0, token, 409)
}
