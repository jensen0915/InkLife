// SPDX-License-Identifier: MIT
package main

import (
	"encoding/json"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

// Coordinates approximate city centres or county seats.
var weatherPlaces = []struct {
	name     string
	lat, lon string
}{
	{"基隆市", "25.13", "121.74"},
	{"臺北市", "25.033", "121.5654"},
	{"新北市", "25.01", "121.46"},
	{"桃園市", "24.99", "121.3"},
	{"新竹市", "24.81", "120.97"},
	{"新竹縣", "24.84", "121.01"},
	{"苗栗縣", "24.56", "120.82"},
	{"臺中市", "24.15", "120.67"},
	{"彰化縣", "24.08", "120.54"},
	{"南投縣", "23.91", "120.69"},
	{"雲林縣", "23.71", "120.54"},
	{"嘉義市", "23.48", "120.45"},
	{"嘉義縣", "23.46", "120.29"},
	{"臺南市", "22.99083", "120.21333"},
	{"高雄市", "22.63", "120.3"},
	{"屏東縣", "22.67", "120.49"},
	{"宜蘭縣", "24.75", "121.75"},
	{"花蓮縣", "23.99", "121.61"},
	{"臺東縣", "22.76", "121.15"},
	{"澎湖縣", "23.57", "119.57"},
	{"金門縣", "24.43", "118.32"},
	{"連江縣", "26.16", "119.95"},
}

var weatherPreferenceMu sync.Mutex
var weatherCacheMu sync.Mutex
var weatherLastSuccess = make(map[string]weatherResult)

type weatherNow struct {
	Time        string   `json:"time"`
	Temperature *float64 `json:"temperature"`
	FeelsLike   *float64 `json:"feelsLike"`
	Code        *int     `json:"code"`
}

type weatherDay struct {
	Date string   `json:"date"`
	Code *int     `json:"code"`
	Low  *float64 `json:"low"`
	High *float64 `json:"high"`
	Rain *float64 `json:"rain"`
}

type weatherResult struct {
	Key     string       `json:"key,omitempty"`
	City    string       `json:"city"`
	Places  []string     `json:"places"`
	Current *weatherNow  `json:"current,omitempty"`
	Days    []weatherDay `json:"days,omitempty"`
	Stale   bool         `json:"stale"`
	Error   string       `json:"error,omitempty"`
}

func chooseCity(name string) bool {
	for _, place := range weatherPlaces {
		if place.name == name {
			weatherPreferenceMu.Lock()
			defer weatherPreferenceMu.Unlock()
			return saveFile(filepath.Join(dataDir, "city.txt"), []byte(name)) == nil
		}
	}
	return false
}

func weatherData() ([]byte, error) {
	return refreshWeather(false)
}

// Weather requests already fetch from the network on every attempt. A
// scheduled refresh also needs to know if the fresh cache could be persisted.
func refreshWeather(requirePersistence bool) ([]byte, error) {
	weatherPreferenceMu.Lock()
	pref, _ := os.ReadFile(filepath.Join(dataDir, "city.txt"))
	weatherPreferenceMu.Unlock()
	name := strings.TrimSpace(string(pref))
	place := weatherPlaces[1]
	places := make([]string, 0, len(weatherPlaces))
	for _, candidate := range weatherPlaces {
		places = append(places, candidate.name)
		if candidate.name == name {
			place = candidate
		}
	}
	key := place.lat + "," + place.lon
	cacheFile := filepath.Join(dataDir, "weather-"+key+".json")
	result := weatherResult{Key: key, City: place.name, Places: places}
	query := url.Values{
		"latitude":      {place.lat},
		"longitude":     {place.lon},
		"timezone":      {"Asia/Taipei"},
		"forecast_days": {"7"},
		"current":       {"temperature_2m,apparent_temperature,weather_code"},
		"daily":         {"weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max"},
	}
	body, err := fetchURL("https://api.open-meteo.com/v1/forecast?"+query.Encode(), 128*1024)
	if err == nil && parseWeatherForecast(body, &result) {
		data, err := json.Marshal(result)
		if err != nil {
			return nil, err
		}
		weatherCacheMu.Lock()
		weatherLastSuccess[key] = result
		saveErr := saveFile(cacheFile, data)
		weatherCacheMu.Unlock()
		if requirePersistence && saveErr != nil {
			return data, saveErr
		}
		return data, nil
	}

	weatherCacheMu.Lock()
	cached, ok := weatherLastSuccess[key]
	if !ok {
		if data, err := os.ReadFile(cacheFile); err == nil {
			ok = json.Unmarshal(data, &cached) == nil && cached.Key == key &&
				cached.Current != nil && cached.Current.Temperature != nil && len(cached.Days) == 7
		}
	}
	weatherCacheMu.Unlock()
	if ok {
		cached.City, cached.Places, cached.Stale = place.name, places, true
		return json.Marshal(cached)
	}
	return json.Marshal(weatherResult{City: place.name, Places: places, Error: "暫時無法取得天氣資料。"})
}

func parseWeatherForecast(data []byte, result *weatherResult) bool {
	var forecast struct {
		Current struct {
			Time        string   `json:"time"`
			Temperature *float64 `json:"temperature_2m"`
			FeelsLike   *float64 `json:"apparent_temperature"`
			Code        *int     `json:"weather_code"`
		} `json:"current"`
		Daily struct {
			Time []string   `json:"time"`
			Code []*int     `json:"weather_code"`
			Low  []*float64 `json:"temperature_2m_min"`
			High []*float64 `json:"temperature_2m_max"`
			Rain []*float64 `json:"precipitation_probability_max"`
		} `json:"daily"`
	}
	if json.Unmarshal(data, &forecast) != nil {
		return false
	}
	now, days := forecast.Current, forecast.Daily
	if now.Time == "" || now.Temperature == nil || len(days.Time) != 7 ||
		len(days.Code) != 7 || len(days.Low) != 7 || len(days.High) != 7 || len(days.Rain) != 7 {
		return false
	}
	daily := make([]weatherDay, 7)
	for i, date := range days.Time {
		if _, err := time.Parse("2006-01-02", date); err != nil {
			return false
		}
		daily[i] = weatherDay{Date: date, Code: days.Code[i], Low: days.Low[i], High: days.High[i], Rain: days.Rain[i]}
	}
	result.Current = &weatherNow{Time: now.Time, Temperature: now.Temperature, FeelsLike: now.FeelsLike, Code: now.Code}
	result.Days = daily
	return true
}
