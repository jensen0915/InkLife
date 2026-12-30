// SPDX-License-Identifier: MIT
package main

import (
	"bytes"
	"fmt"
	"image"
	"image/png"
	"time"
)

// The templates use Taiwan civil time, even on readers configured for UTC.
var taiwan = time.FixedZone("UTC+8", 8*3600)

// Small original stroke alphabet. Coordinate pairs use a 0..9 grid.
// Only the footer and calendar need lettering; no system font or web view.
var strokes = map[rune]string{
	'0': "104051584919080110", '1': "022029 0949",
	'2': "01104051530959", '3': "005024445558491908",
	'4': "4049 400656", '5': "500004445558491908",
	'6': "4020030819495855441405", '7': "005019",
	'8': "104051534414030110 1405081949585544",
	'9': "19495851401001041555",
	'-': "0555", '/': "5009", ':': "2323 2727",
	'%': "6009 0020220200 4767694947",
	'週': "0011 031318 09182999 283630909888 4282 6164 4484 4686874746",
	'日': "1070781810 1474",
	'一': "0595", '二': "1272 0898", '三': "1181 2474 0898",
	'四': "1181881811 414424 616575",
	'五': "1181 4129 147479 0999",
	'六': "4052 0393 3509 6599",
	'年': "2013 1181 2474 2427 0797 5159",
	'月': "21818879 212709 2383 2686",
}

type paper struct{ *image.Gray }

func (p paper) rect(x, y, w, h int, shade byte) {
	for row := y; row < y+h; row++ {
		i := p.PixOffset(x, row)
		for j := i; j < i+w; j++ {
			p.Pix[j] = shade
		}
	}
}
func (p paper) disk(x, y, r int, shade byte) {
	for dy := -r; dy <= r; dy++ {
		for dx := -r; dx <= r; dx++ {
			if dx*dx+dy*dy <= r*r {
				p.Pix[p.PixOffset(x+dx, y+dy)] = shade
			}
		}
	}
}
func (p paper) label(s string, x, y, scale, r int, shade byte) {
	for _, ch := range s {
		path := strokes[ch]
		pen := false
		var a, b int
		for i := 0; i < len(path); {
			if path[i] == ' ' {
				pen = false
				i++
				continue
			}
			u, v := x+int(path[i]-'0')*scale, y+int(path[i+1]-'0')*scale
			i += 2
			if pen {
				n := max(1, u-a, a-u, v-b, b-v)
				for j := 0; j <= n; j++ {
					p.disk(a+(u-a)*j/n, b+(v-b)*j/n, r, shade)
				}
			}
			a, b, pen = u, v, true
		}
		if ch > 127 {
			x += 12 * scale
		} else {
			x += 8 * scale
		}
	}
}

func (p paper) calendar(t time.Time) {
	// Preserve the original title bar, weekday row and caption.
	p.rect(0, 165, 1264, 476, 255)
	p.label(t.Format("2006")+"年", 89, 219, 8, 5, 18)
	p.label(t.Format("01")+"月", 96, 363, 23, 12, 18)
	p.rect(0, 760, 1264, 636, 255)
	first := time.Date(t.Year(), t.Month(), 1, 0, 0, 0, 0, taiwan)
	days := first.AddDate(0, 1, -1).Day()
	for d := 1; d <= days; d++ {
		pos := int(first.Weekday()) + d - 1
		x, y := 82+(2*(pos%7)+1)*1100/14, 813+103*(pos/7)
		shade := byte(18)
		if d == t.Day() {
			p.disk(x, y, 46, 18)
			shade = 255
		}
		left := x - 10
		if d >= 10 {
			left -= 16
		}
		p.label(fmt.Sprint(d), left, y-18, 4, 3, shade)
	}
}

func dynamicSleep(src []byte, theme string, now time.Time, battery int) ([]byte, error) {
	c, err := png.DecodeConfig(bytes.NewReader(src))
	if err != nil || c.Width != 1264 || c.Height != 1680 {
		return nil, invalidRotation
	}
	img, err := png.Decode(bytes.NewReader(src))
	if err != nil {
		return nil, err
	}
	// sleepPNG normalizes every playlist source to 8-bit grayscale.
	gray, ok := img.(*image.Gray)
	if !ok {
		return nil, invalidRotation
	}
	p := paper{gray}
	t := now.In(taiwan)
	if theme == "calendar" {
		p.calendar(t)
	}
	// The photo caption ends below the other themes' divider.
	p.rect(0, 1536, 1264, 144, 255)
	p.label(t.Format("2006/01/02"), 84, 1580, 5, 3, 18)
	p.label("週"+string([]rune("日一二三四五六")[t.Weekday()]), 503, 1580, 5, 2, 18)
	p.rect(638, 1569, 2, 70, 160)
	p.label(t.Format("15:04"), 674, 1571, 7, 4, 18)
	level := "--"
	valid := battery >= 0 && battery <= 100
	if valid {
		level = fmt.Sprint(battery)
	}
	x := 1186 - 32*(len(level)+1)
	p.rect(x-90, 1584, 66, 39, 18)
	p.rect(x-86, 1588, 58, 31, 255)
	p.rect(x-24, 1595, 6, 17, 18)
	if valid {
		p.rect(x-82, 1592, 50*battery/100, 23, 18)
	}
	p.label(level+"%", x, 1586, 4, 3, 18)
	var out bytes.Buffer
	enc := png.Encoder{CompressionLevel: png.BestSpeed}
	if err := enc.Encode(&out, gray); err != nil {
		return nil, err
	}
	return out.Bytes(), nil
}
