// SPDX-License-Identifier: MIT
package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/json"
	"encoding/xml"
	"errors"
	"fmt"
	"html"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

type newsText struct {
	Markup string `xml:",innerxml"`
}

type newsLink struct {
	Href string `xml:"href,attr"`
	Rel  string `xml:"rel,attr"`
	Text string `xml:",chardata"`
}

type newsEntry struct {
	Title       newsText   `xml:"title"`
	Links       []newsLink `xml:"link"`
	Description newsText   `xml:"description"`
	Summary     newsText   `xml:"summary"`
	Encoded     newsText   `xml:"encoded"`
	Content     newsText   `xml:"content"`
	PubDate     string     `xml:"pubDate"`
	Published   string     `xml:"published"`
	Updated     string     `xml:"updated"`
}

type newsChannel struct {
	Title   newsText    `xml:"title"`
	Items   []newsEntry `xml:"item"`
	Entries []newsEntry `xml:"entry"`
}

type newsDocument struct {
	XMLName xml.Name
	Channel newsChannel `xml:"channel"`
	Title   newsText    `xml:"title"`
	Items   []newsEntry `xml:"item"`
	Entries []newsEntry `xml:"entry"`
}

type newsItem struct {
	Title   string `json:"title"`
	Link    string `json:"link"`
	Date    string `json:"date"`
	Summary string `json:"summary"`
}

type newsResult struct {
	Source    string     `json:"source"`
	Items     []newsItem `json:"items"`
	FetchedAt int64      `json:"fetchedAt,omitempty"`
	Stale     bool       `json:"stale"`
}

var newsState struct {
	sync.Mutex
	lastAttempt time.Time
	feedURL     string
	lastGood    newsResult
	current     newsResult
}

var newsScripts = regexp.MustCompile(`(?is)<script\b[^>]*>.*?</script\s*>`)
var newsStyles = regexp.MustCompile(`(?is)<style\b[^>]*>.*?</style\s*>`)
var newsTags = regexp.MustCompile(`(?s)<[^>]*>`)

func newsPlain(content newsText) string {
	text := strings.TrimSpace(content.Markup)
	if strings.HasPrefix(text, "<![CDATA[") && strings.HasSuffix(text, "]]>") {
		text = text[9 : len(text)-3]
	} else {
		text = html.UnescapeString(text)
	}
	text = newsScripts.ReplaceAllString(text, " ")
	text = newsStyles.ReplaceAllString(text, " ")
	text = newsTags.ReplaceAllString(text, " ")
	return strings.Join(strings.Fields(html.UnescapeString(text)), " ")
}

func newsTruncate(value string, limit int, suffix string) string {
	runes := []rune(value)
	if len(runes) <= limit {
		return value
	}
	return string(runes[:limit]) + suffix
}

func newsSafeLink(links []newsLink) string {
	for _, link := range links {
		if link.Rel != "" && link.Rel != "alternate" {
			continue
		}
		text := link.Href
		if text == "" {
			text = link.Text
		}
		parsed, err := url.Parse(strings.TrimSpace(text))
		if err == nil && parsed.User == nil && parsed.Hostname() != "" &&
			(parsed.Scheme == "https" || parsed.Scheme == "http") {
			return parsed.String()
		}
	}
	return ""
}

func newsDate(entry newsEntry) string {
	for _, value := range []string{entry.PubDate, entry.Published, entry.Updated} {
		for _, layout := range []string{
			time.RFC3339Nano, time.RFC1123Z, time.RFC1123, time.RFC822Z, time.RFC822,
			"Mon, 2 Jan 2006 15:04:05 -0700", "Mon, 2 Jan 2006 15:04:05 MST",
			"2 Jan 2006 15:04:05 -0700",
		} {
			if date, err := time.Parse(layout, strings.TrimSpace(value)); err == nil {
				return date.UTC().Format(time.RFC3339)
			}
		}
	}
	return ""
}

func parseNewsFeed(body []byte) (newsResult, error) {
	var document newsDocument
	decoder := xml.NewDecoder(bytes.NewReader(body))
	decoder.Entity = xml.HTMLEntity
	decoder.Strict = false
	if err := decoder.Decode(&document); err != nil {
		return newsResult{}, err
	}
	source := newsPlain(document.Channel.Title)
	if source == "" {
		source = newsPlain(document.Title)
	}
	if source == "" {
		source = "RSS 新聞"
	}
	result := newsResult{
		Source:    newsTruncate(source, 60, ""),
		Items:     make([]newsItem, 0, 30),
		FetchedAt: time.Now().UnixNano() / int64(time.Millisecond),
	}
	entries := append(document.Channel.Items, document.Channel.Entries...)
	entries = append(entries, document.Items...)
	entries = append(entries, document.Entries...)
	for _, entry := range entries {
		title := newsTruncate(newsPlain(entry.Title), 180, "")
		if title == "" {
			continue
		}
		var summary string
		for _, field := range []newsText{entry.Description, entry.Summary, entry.Encoded, entry.Content} {
			if summary = newsPlain(field); summary != "" {
				break
			}
		}
		result.Items = append(result.Items, newsItem{
			Title: title, Link: newsSafeLink(entry.Links),
			Date: newsDate(entry), Summary: newsTruncate(summary, 400, "…"),
		})
		if len(result.Items) == 30 {
			break
		}
	}
	if len(result.Items) == 0 {
		return newsResult{}, errors.New("RSS has no readable entries")
	}
	return result, nil
}

// newsData provides the same JSON as the desktop news API. Attempts are shared
// across concurrent callers and stale entries remain available while offline.
func newsData() ([]byte, error) {
	return refreshNews(false)
}

// Scheduled refreshes bypass the browser's short-lived cache and report
// failures to store freshly fetched data on disk.
func refreshNews(force bool) ([]byte, error) {
	newsState.Lock()
	defer newsState.Unlock()

	feedURL := os.Getenv("INK_RSS")
	if feedURL == "" {
		feedURL = "https://technews.tw/feed/"
	}
	if newsState.feedURL != feedURL {
		newsState.feedURL = feedURL
		newsState.lastAttempt = time.Time{}
		newsState.lastGood = newsResult{}
		newsState.current = newsResult{}
	}
	if !force && time.Since(newsState.lastAttempt) < 15*time.Second {
		return json.Marshal(newsState.current)
	}

	newsState.lastAttempt = time.Now()
	hash := sha256.Sum256([]byte(feedURL))
	cachePath := filepath.Join(dataDir, fmt.Sprintf("news-%x.json", hash[:8]))
	body, err := fetchURL(feedURL, 2*1024*1024)
	if err == nil {
		var parsed newsResult
		parsed, err = parseNewsFeed(body)
		if err == nil {
			newsState.lastGood = parsed
			newsState.current = parsed
			encoded, marshalErr := json.Marshal(parsed)
			if marshalErr == nil {
				saveErr := saveFile(cachePath, encoded)
				if force && saveErr != nil {
					return encoded, saveErr
				}
			}
			return encoded, marshalErr
		}
	}

	if len(newsState.lastGood.Items) == 0 {
		if cached, readErr := os.ReadFile(cachePath); readErr == nil {
			var previous newsResult
			if json.Unmarshal(cached, &previous) == nil && len(previous.Items) > 0 {
				newsState.lastGood = previous
			}
		}
	}
	newsState.current = newsState.lastGood
	newsState.current.Stale = true
	if newsState.current.Items == nil {
		newsState.current.Items = []newsItem{}
	}
	return json.Marshal(newsState.current)
}
