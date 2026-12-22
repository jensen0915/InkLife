// SPDX-License-Identifier: MIT
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

// Kobo WebKit can send a nearly uncompressed 1264 x 1680 RGBA PNG.
const maxSleepPNG = 9 << 20
const maxSleepRequest = 13 << 20

var sleepMu sync.Mutex

func sleepPNG(body []byte) ([]byte, error) {
	const dataPrefix = "data:image/png;base64,"
	if bytes.HasPrefix(body, []byte(dataPrefix)) {
		encoded := body[len(dataPrefix):]
		decoded := make([]byte, base64.StdEncoding.DecodedLen(len(encoded)))
		n, err := base64.StdEncoding.Decode(decoded, encoded)
		if err != nil {
			return nil, errors.New("無法解析 PNG 資料")
		}
		body = decoded[:n]
	}
	if len(body) > maxSleepPNG {
		return nil, errors.New("PNG 超過大小限制")
	}
	config, err := png.DecodeConfig(bytes.NewReader(body))
	if err != nil || config.Width != 1264 || config.Height != 1680 {
		return nil, errors.New("請提供 1264 × 1680 的 PNG")
	}
	decoded, err := png.Decode(bytes.NewReader(body))
	if err != nil {
		return nil, errors.New("PNG 圖檔損毀")
	}
	gray := image.NewGray(image.Rect(0, 0, config.Width, config.Height))
	draw.Draw(gray, gray.Bounds(), image.NewUniform(color.White), image.Point{}, draw.Src)
	draw.Draw(gray, gray.Bounds(), decoded, decoded.Bounds().Min, draw.Over)
	var output bytes.Buffer
	if err := png.Encode(&output, gray); err != nil {
		return nil, err
	}
	return output.Bytes(), nil
}

func sleepDigest(data []byte) string {
	hash := sha256.Sum256(data)
	return hex.EncodeToString(hash[:])
}

// sleepRead refuses links and other special files. Only a regular image
// accompanied by its matching InkLife marker can be replaced or removed.
func sleepRead(path string) ([]byte, bool, error) {
	info, err := os.Lstat(path)
	if os.IsNotExist(err) {
		return nil, false, nil
	}
	if err != nil {
		return nil, false, err
	}
	if !info.Mode().IsRegular() {
		return nil, false, errors.New("睡眠畫面路徑不是一般檔案")
	}
	if info.Size() > 3000000 {
		return nil, false, errors.New("現有睡眠畫面檔案大小異常")
	}
	data, err := os.ReadFile(path)
	return data, true, err
}

func changeSleep(remove bool, body []byte) error { return changeTheme(remove, body, "") }
func changeTheme(remove bool, body []byte, id string) error {
	sleepMu.Lock()
	defer sleepMu.Unlock()

	var data []byte
	if !remove {
		var err error
		data, err = sleepPNG(body)
		if err != nil {
			return err
		}
	}

	old, e := readRotation()
	if e == nil && !remove && cycleTheme(id) {
		return commitRotation(old, rotation{Mode: "fixed", Fixed: &slide{id, sleepDigest(data)}}, false, data)
	}
	if e != nil || (old.Mode == "fixed" && old.Pet == nil && old.Fixed == nil) {
		if e != nil {
			return e
		}
		return writeSleep(remove, data)
	}
	return commitRotation(old, rotation{Mode: "fixed"}, remove, data)
}
func writeSleep(remove bool, data []byte) error {
	directory := filepath.Join(koboDir, "screensaver")
	target := filepath.Join(directory, "InkLife.png")
	stamp := filepath.Join(koboDir, ".inklife-sleep.sha256")
	if info, err := os.Lstat(directory); err == nil {
		if !info.IsDir() {
			return errors.New("睡眠畫面資料夾路徑異常")
		}
	} else if !os.IsNotExist(err) {
		return err
	}

	original, exists, err := sleepRead(target)
	if err != nil {
		return err
	}
	marker, marked, err := sleepRead(stamp)
	if err != nil {
		return err
	}
	owned := exists && marked && strings.TrimSpace(string(marker)) == sleepDigest(original)
	if exists && !owned {
		return errors.New("已有其他來源的 InkLife.png，無法覆寫或移除")
	}

	if remove {
		if !owned {
			return errors.New("找不到可還原的墨生活睡眠畫面")
		}
		if err := os.Remove(stamp); err != nil {
			return err
		}
		if err := os.Remove(target); err != nil {
			if rollbackErr := saveFile(stamp, marker); rollbackErr != nil {
				return fmt.Errorf("移除失敗：%v；還原標記失敗：%v", err, rollbackErr)
			}
			return err
		}
		// Remove the directory only when empty; any other images stay intact.
		_ = os.Remove(directory)
		return nil
	}

	if err := os.MkdirAll(directory, 0755); err != nil {
		return err
	}
	if err := saveFile(target, data); err != nil {
		return err
	}
	digest := sleepDigest(data)
	if err := saveFile(stamp, []byte(digest+"\n")); err != nil {
		// Preserve the last owned image when saving its new marker fails.
		var rollbackErr error
		if owned {
			rollbackErr = saveFile(target, original)
		} else {
			rollbackErr = os.Remove(target)
		}
		if rollbackErr != nil {
			return fmt.Errorf("寫入標記失敗：%v；還原圖檔失敗：%v", err, rollbackErr)
		}
		return err
	}
	written, readErr := os.ReadFile(target)
	writtenMarker, markerErr := os.ReadFile(stamp)
	if readErr != nil || markerErr != nil || sleepDigest(written) != digest ||
		strings.TrimSpace(string(writtenMarker)) != digest {
		return errors.New("睡眠畫面寫入後驗證失敗")
	}
	return nil
}
