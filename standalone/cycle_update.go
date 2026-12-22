// SPDX-License-Identifier: MIT
package main

import "encoding/json"

// cycleUpdate refreshes independent sources concurrently and waits until both
// attempts have completed, so the caller can safely disconnect networking.
func cycleUpdate() string {
	weather := make(chan string, 1)
	news := make(chan string, 1)
	go func() {
		data, err := refreshWeather(true)
		var result weatherResult
		if err != nil || json.Unmarshal(data, &result) != nil || result.Current == nil {
			weather <- "error"
			return
		}
		if result.Stale {
			weather <- "stale"
			return
		}
		cycleRemember("weather", data)
		weather <- "fresh"
	}()
	go func() {
		data, err := refreshNews(true)
		var result newsResult
		if err != nil || json.Unmarshal(data, &result) != nil || len(result.Items) == 0 {
			news <- "error"
			return
		}
		if result.Stale {
			news <- "stale"
			return
		}
		cycleRemember("news", data)
		news <- "fresh"
	}()
	return "weather=" + <-weather + " news=" + <-news
}
