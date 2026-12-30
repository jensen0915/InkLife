package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const (
	dynamicW = 1264
	dynamicH = 1680
)

func dynamicFixture(t *testing.T) []byte {
	t.Helper()
	im := image.NewGray(image.Rect(0, 0, dynamicW, dynamicH))
	for y := 0; y < 1536; y += 97 {
		im.SetGray(17, y, color.Gray{Y: uint8(40 + y/97)})
	}
	var b bytes.Buffer
	if err := png.Encode(&b, im); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func decodeDynamic(t *testing.T, b []byte) *image.Gray {
	t.Helper()
	im, err := png.Decode(bytes.NewReader(b))
	if err != nil {
		t.Fatal(err)
	}
	g, ok := im.(*image.Gray)
	if !ok || g.Bounds().Dx() != dynamicW || g.Bounds().Dy() != dynamicH {
		t.Fatalf("output is not %dx%d Gray PNG: %T %v", dynamicW, dynamicH, im, im.Bounds())
	}
	return g
}

func TestDynamicSleepThemesAndInputs(t *testing.T) {
	src := dynamicFixture(t)
	taipei := time.FixedZone("Taipei", 8*60*60)
	before := time.Date(2026, 12, 31, 23, 59, 0, 0, taipei)
	after := time.Date(2027, 1, 1, 0, 1, 0, 0, taipei)

	for _, theme := range []string{"weather", "calendar", "news", "photo", "pet"} {
		out, err := dynamicSleep(src, theme, before, 42)
		if err != nil {
			t.Fatalf("%s: %v", theme, err)
		}
		got := decodeDynamic(t, out)
		want := decodeDynamic(t, src)
		if theme != "calendar" {
			for y := 0; y < 1536; y++ {
				for x := 0; x < dynamicW; x++ {
					if got.GrayAt(x, y) != want.GrayAt(x, y) {
						t.Fatalf("%s changed source above calendar area at %d,%d", theme, x, y)
					}
				}
			}
		} else if bytes.Equal(got.Pix[:1536*dynamicW], want.Pix[:1536*dynamicW]) {
			t.Fatal("calendar did not update the calendar area")
		}
	}

	day, err := dynamicSleep(src, "calendar", before, 42)
	if err != nil {
		t.Fatal(err)
	}
	minute, err := dynamicSleep(src, "calendar", before.Add(-time.Minute), 42)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(day, minute) {
		t.Fatal("minute change did not affect dynamic output")
	}
	charged, err := dynamicSleep(src, "calendar", before, 43)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(day, charged) {
		t.Fatal("battery change did not affect dynamic output")
	}
	nextDay, err := dynamicSleep(src, "calendar", after.UTC(), 42)
	if err != nil {
		t.Fatal(err)
	}
	if bytes.Equal(decodeDynamic(t, day).Pix[:1536*dynamicW], decodeDynamic(t, nextDay).Pix[:1536*dynamicW]) {
		t.Fatal("Taipei cross-day change did not affect dynamic output")
	}
	if out, err := dynamicSleep(src, "weather", before, -1); err != nil {
		t.Fatal("unknown battery reading should be accepted:", err)
	} else {
		decodeDynamic(t, out)
	}
	if _, err := dynamicSleep([]byte("not a png"), "photo", before, 50); err == nil {
		t.Fatal("invalid PNG was accepted")
	}
}

func TestDynamicPlaylistKeepsTemplates(t *testing.T) {
	old, dir := dataDir, koboDir
	defer func() { dataDir, koboDir = old, dir }()
	dataDir = t.TempDir()
	koboDir = filepath.Join(dataDir, ".kobo")
	if err := os.MkdirAll(koboDir, 0700); err != nil {
		t.Fatal(err)
	}
	src := dynamicFixture(t)
	r := rotation{Mode: "ordered"}
	for _, id := range []string{"pet", "calendar"} {
		if err := saveFile(slidePath(0, id), src); err != nil {
			t.Fatal(err)
		}
		r.Items = append(r.Items, slide{id, sleepDigest(src)})
	}
	if err := r.save(); err != nil {
		t.Fatal(err)
	}
	for _, index := range []int{0, 1, 0} {
		if err := renderPlaylist(true, index != r.Index); err != nil {
			t.Fatal(err)
		}
		current, err := readRotation()
		if err != nil || current.Index != index {
			t.Fatal(current, err)
		}
		r = current
		b, err := r.image(index)
		if err != nil || !bytes.Equal(b, src) {
			t.Fatal("template changed", err)
		}
		b, err = os.ReadFile(filepath.Join(koboDir, "screensaver", "InkLife.png"))
		if err != nil || bytes.Equal(b, src) {
			t.Fatal("display not updated", err)
		}
	}
}
