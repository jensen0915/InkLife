package main

import (
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"
)

type cycleTransport func(*http.Request) (*http.Response, error)

func (fn cycleTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return fn(request)
}

const cycleForecast = `{"current":{"time":"2026-12-21T08:00","temperature_2m":18},"daily":{"time":["2026-12-21","2026-12-22","2026-12-23","2026-12-24","2026-12-25","2026-12-26","2026-12-27"],"weather_code":[1,1,1,1,1,1,1],"temperature_2m_min":[12,12,12,12,12,12,12],"temperature_2m_max":[20,20,20,20,20,20,20],"precipitation_probability_max":[0,0,0,0,0,0,0]}}`

func clearCycleCaches() {
	weatherCacheMu.Lock()
	weatherLastSuccess = make(map[string]weatherResult)
	weatherCacheMu.Unlock()
	newsState.Lock()
	newsState.lastAttempt = time.Time{}
	newsState.feedURL = ""
	newsState.lastGood = newsResult{}
	newsState.current = newsResult{}
	newsState.Unlock()
}

func TestCycleUpdate(t *testing.T) {
	previousDir, previousClient := dataDir, client
	t.Cleanup(func() {
		dataDir, client = previousDir, previousClient
		clearCycleCaches()
	})
	dataDir = t.TempDir()
	t.Setenv("INK_RSS", "https://rss.example.test/feed")
	clearCycleCaches()
	var weatherCalls, newsCalls atomic.Int32
	weatherStarted, newsStarted := make(chan struct{}), make(chan struct{})
	client = &http.Client{Transport: cycleTransport(func(request *http.Request) (*http.Response, error) {
		var body string
		if request.URL.Host == "api.open-meteo.com" {
			if weatherCalls.Add(1) == 1 {
				close(weatherStarted)
				select {
				case <-newsStarted:
				case <-time.After(time.Second):
					return nil, errors.New("weather and news did not run concurrently")
				}
			}
			body = cycleForecast
		} else {
			if newsCalls.Add(1) == 1 {
				close(newsStarted)
				select {
				case <-weatherStarted:
				case <-time.After(time.Second):
					return nil, errors.New("weather and news did not run concurrently")
				}
			}
			body = `<rss><channel><item><title>Headline</title></item></channel></rss>`
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(body))}, nil
	})}
	for i := 0; i < 2; i++ {
		if got := cycleUpdate(); got != "weather=fresh news=fresh" {
			_, weatherErr := refreshWeather(true)
			_, newsErr := refreshNews(true)
			t.Fatalf("attempt %d: %s (weather: %v, news: %v)", i+1, got, weatherErr, newsErr)
		}
	}
	if weatherCalls.Load() != 2 || newsCalls.Load() != 2 {
		t.Fatal("refresh reused a previous result")
	}
	// Restore from disk after losing the in-process state, as a one-shot Kobo
	// process would. An offline attempt must preserve the last successful files.
	clearCycleCaches()
	client = &http.Client{Transport: cycleTransport(func(*http.Request) (*http.Response, error) {
		return nil, errors.New("offline")
	})}
	if got := cycleUpdate(); got != "weather=stale news=stale" {
		t.Fatal(got)
	}
	for _, pattern := range []string{"weather-*.json", "news-*.json"} {
		files, err := filepath.Glob(filepath.Join(dataDir, pattern))
		if err != nil || len(files) != 1 {
			t.Fatalf("missing cache %s", pattern)
		}
		if err := os.Remove(files[0]); err != nil {
			t.Fatal(err)
		}
	}
	clearCycleCaches()
	if got := cycleUpdate(); got != "weather=error news=error" {
		t.Fatal(got)
	}
}
