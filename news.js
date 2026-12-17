// SPDX-License-Identifier: MIT
'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');

const feedUrl = process.env.INK_RSS || 'https://technews.tw/feed/';
const cacheDir = path.join(process.env.LOCALAPPDATA || process.env.XDG_CACHE_HOME || path.join(os.homedir(), '.cache'), 'InkLife');
const cacheFile = path.join(cacheDir, 'news-' + createHash('sha256').update(feedUrl).digest('hex').slice(0, 16) + '.json');
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const maxBytes = 2 * 1024 * 1024;
let lastGood;
let pending;
let lastAttempt = 0;
let current;

function decode(value) {
  return value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (match, name) => {
    name = name.toLowerCase();
    if (name[0] !== '#') return entities[name];
    const hex = name[1] === 'x';
    const number = parseInt(name.slice(hex ? 2 : 1), hex ? 16 : 10);
    return number > 0 && number <= 0x10ffff && !(number >= 0xd800 && number <= 0xdfff) ? String.fromCodePoint(number) : '';
  });
}

function element(xml, name) {
  const match = xml.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)<\\/' + name + '\\s*>', 'i'));
  return match ? match[1].trim() : '';
}

function plain(value) {
  const cdata = value.match(/^<!\[CDATA\[([\s\S]*)\]\]>$/);
  const markup = cdata ? cdata[1] : decode(value);
  return decode(markup.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function safeLink(value) {
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url.href;
  } catch {}
  return '';
}

function parseFeed(xml) {
  const source = plain(element(xml, 'title')).slice(0, 60) || 'RSS 新聞';
  const items = [];
  const entries = /<(item|entry)(?:\s[^>]*)?>([\s\S]*?)<\/\1\s*>/gi;
  for (const match of xml.matchAll(entries)) {
    const entry = match[2];
    const title = plain(element(entry, 'title')).slice(0, 180);
    if (!title) continue;
    const linkTag = [...entry.matchAll(/<link\b([^>]*?)\/?\s*>/gi)].find(link => !/\brel\s*=/i.test(link[1]) || /\brel\s*=\s*["']alternate["']/i.test(link[1]));
    const href = linkTag && linkTag[1].match(/\bhref\s*=\s*(["'])(.*?)\1/i);
    const link = safeLink(href ? decode(href[2]) : plain(element(entry, 'link')));
    const date = Date.parse(plain(element(entry, 'pubDate') || element(entry, 'published') || element(entry, 'updated')));
    const summary = plain(element(entry, 'description') || element(entry, 'summary') || element(entry, 'content:encoded') || element(entry, 'content'));
    items.push({ title, link, date: Number.isFinite(date) ? new Date(date).toISOString() : '', summary: summary.length > 400 ? summary.slice(0, 400) + '…' : summary });
    if (items.length === 30) break;
  }
  if (!items.length) throw new Error('RSS has no readable entries');
  return { source, items, fetchedAt: Date.now() };
}

async function downloadFeed() {
  let url = new URL(feedUrl);
  const signal = AbortSignal.timeout(6500);
  for (let redirects = 0; redirects <= 4; redirects++) {
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('RSS requires HTTPS');
    const response = await fetch(url, { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      await response.body?.cancel();
      url = new URL(response.headers.get('location'), url);
      continue;
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      throw new Error('RSS request failed');
    }
    const chunks = [];
    let bytes = 0;
    for await (const chunk of response.body) {
      bytes += chunk.length;
      if (bytes > maxBytes) throw new Error('RSS is too large');
      chunks.push(chunk);
    }
    return parseFeed(Buffer.concat(chunks).toString('utf8'));
  }
  throw new Error('RSS redirected too many times');
}

async function refresh() {
  try {
    lastGood = await downloadFeed();
    try {
      await fs.mkdir(cacheDir, { recursive: true });
      const temporary = cacheFile + '.' + process.pid + '.tmp';
      await fs.writeFile(temporary, JSON.stringify(lastGood));
      await fs.rename(temporary, cacheFile);
    } catch {
      // The current feed remains available if the local cache cannot be written.
    }
    return { ...lastGood, stale: false };
  } catch {
    if (!lastGood) {
      try {
        lastGood = JSON.parse(await fs.readFile(cacheFile, 'utf8'));
        if (!Array.isArray(lastGood.items) || !lastGood.items.length) lastGood = undefined;
      } catch {}
    }
    return lastGood ? { ...lastGood, stale: true } : { source: '', items: [], stale: true };
  }
}

exports.data = async function data() {
  if (pending) return pending;
  if (current && Date.now() - lastAttempt < 15000) return current;
  lastAttempt = Date.now();
  pending = refresh().then(result => (current = result)).finally(() => { pending = undefined; });
  return pending;
};

exports.client = function (root) {
  var items = [], page = 0, pageSize = 4, selected = null, feed = null, busy = false, failed = false;

  function add(parent, tag, label) {
    var node = document.createElement(tag);
    if (label) node.appendChild(document.createTextNode(label));
    parent.appendChild(node);
    return node;
  }

  function button(parent, label, action) {
    var node = add(parent, 'button', label);
    node.type = 'button';
    node.onclick = action;
    return node;
  }

  function stamp(value) {
    var date = new Date(value);
    if (!value || isNaN(date.getTime())) return '';
    function pad(number) { return (number < 10 ? '0' : '') + number; }
    return date.getFullYear() + '/' + pad(date.getMonth() + 1) + '/' + pad(date.getDate()) +
      ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
  }

  function render() {
    while (root.firstChild) root.removeChild(root.firstChild);
    var heading = add(root, 'h2', '科技新聞');
    heading.style.margin = '0 0 .4em';
    var status = add(root, 'p', busy ? '正在更新新聞…' : failed ? (items.length ? '更新失敗，顯示上次取得的新聞。' : '目前無法取得新聞，請稍後重試。') :
      (feed ? feed.source + ' · 更新 ' + stamp(feed.fetchedAt) : ''));
    status.setAttribute('role', 'status');
    status.style.margin = '0 0 .6em';

    if (selected) {
      button(root, '返回標題', function () { selected = null; render(); });
      var title = add(root, 'h3', selected.title);
      title.style.margin = '.6em 0 .3em';
      title.style.wordWrap = 'break-word';
      if (selected.date) add(root, 'small', stamp(selected.date));
      var summary = add(root, 'p', selected.summary || '此篇新聞未提供摘要。');
      summary.style.lineHeight = '1.45';
      summary.style.wordWrap = 'break-word';
      if (/^https?:\/\//i.test(selected.link)) {
        var link = add(root, 'a', '閱讀原文');
        link.href = selected.link;
        link.style.color = 'inherit';
      }
      return;
    }

    button(root, '重新整理', refreshNews).disabled = busy;
    var start = page * pageSize;
    for (var i = start; i < Math.min(start + pageSize, items.length); i++) {
      (function (item) {
        var label = item.title.length > 62 ? item.title.slice(0, 62) + '…' : item.title;
        var headline = button(root, label, function () { selected = item; render(); });
        headline.style.cssText = 'display:block;width:100%;margin:.4em 0;text-align:left;line-height:1.4;word-wrap:break-word;';
      }(items[i]));
    }
    if (items.length > pageSize) {
      var pages = Math.ceil(items.length / pageSize);
      var controls = add(root, 'div');
      button(controls, '上一頁', function () { page--; render(); }).disabled = page === 0;
      add(controls, 'span', '　' + (page + 1) + '／' + pages + '　');
      button(controls, '下一頁', function () { page++; render(); }).disabled = page + 1 >= pages;
    }
  }

  function refreshNews() {
    if (busy || !document.documentElement.contains(root)) return;
    busy = true;
    render();
    window.inkGet('/api/news', function (error, data) {
      busy = false;
      failed = !!(error || !data || data.stale || !data.items || !data.items.length);
      if (!error && data && data.items && data.items.length) {
        feed = data;
        items = data.items;
        page = Math.min(page, Math.ceil(items.length / pageSize) - 1);
      }
      render();
    });
  }

  refreshNews();
  var timer = window.setInterval(function () {
    if (!document.documentElement.contains(root)) window.clearInterval(timer);
    else if (!document.hidden) refreshNews();
  }, 15 * 60 * 1000);
};
