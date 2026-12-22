package main

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestLargeSleepUpload(t *testing.T) {
	oldDir, oldData, oldToken := koboDir, dataDir, token
	defer func() { koboDir, dataDir, token = oldDir, oldData, oldToken }()
	dataDir = t.TempDir()
	koboDir = filepath.Join(dataDir, ".kobo")
	token = "test"
	if err := os.Mkdir(koboDir, 0700); err != nil {
		t.Fatal(err)
	}
	im := image.NewNRGBA(image.Rect(0, 0, 1264, 1680))
	enc := png.Encoder{CompressionLevel: png.NoCompression}
	var raw bytes.Buffer
	if err := enc.Encode(&raw, im); err != nil {
		t.Fatal(err)
	}
	var body bytes.Buffer
	body.WriteString("data:image/png;base64,")
	stream := base64.NewEncoder(base64.StdEncoding, &body)
	stream.Write(raw.Bytes())
	stream.Close()
	if body.Len() <= 4100000 {
		t.Fatal("fixture too small")
	}
	t.Log("upload bytes", body.Len())
	if err := changeSleep(false, raw.Bytes()); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(filepath.Join(koboDir, "screensaver", "InkLife.png"))
	im.Pix[3] = 255
	raw.Reset()
	body.Reset()
	body.WriteString("data:image/png;base64,")
	stream = base64.NewEncoder(base64.StdEncoding, &body)
	if err := enc.Encode(stream, im); err != nil {
		t.Fatal(err)
	}
	stream.Close()
	req := httptest.NewRequest("POST", "http://127.0.0.1:8787/api/sleep/install", &body)
	req.Header.Set("X-InkLife", token)
	w := httptest.NewRecorder()
	serve(w, req)
	if w.Code != 200 {
		t.Fatal(w.Code, w.Body.String())
	}
	after, err := os.ReadFile(filepath.Join(koboDir, "screensaver", "InkLife.png"))
	if err != nil || bytes.Equal(before, after) {
		t.Fatal("not replaced", err)
	}
	if err := changeSleep(true, nil); err != nil {
		t.Fatal(err)
	}
}
