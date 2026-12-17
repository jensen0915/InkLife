// SPDX-License-Identifier: MIT
'use strict';

const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const rawLat = process.env.INK_LAT;
const rawLon = process.env.INK_LON;
const lat = rawLat === undefined ? 25.033 : Number(rawLat);
const lon = rawLon === undefined ? 121.5654 : Number(rawLon);
const city = (process.env.INK_CITY || '').trim() || (rawLat !== undefined || rawLon !== undefined ? '指定地點' : '臺北市');
const cacheDirectory = path.join(process.env.LOCALAPPDATA || os.tmpdir(), 'InkLife');
const cacheFile = path.join(cacheDirectory, 'weather.json');
const key = lat + ',' + lon;
let lastSuccess;
let pending;

async function fetchForecast() {
  if (!Number.isFinite(lat) || Math.abs(lat) > 90 || !Number.isFinite(lon) || Math.abs(lon) > 180) {
    return { city, error: '天氣座標設定無效。' };
  }
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.search = new URLSearchParams({
    latitude: lat,
    longitude: lon,
    timezone: 'Asia/Taipei',
    forecast_days: 7,
    current: 'temperature_2m,apparent_temperature,weather_code',
    daily: 'weather_code,temperature_2m_min,temperature_2m_max,precipitation_probability_max'
  });
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(7000) });
    if (!response.ok) throw new Error('Weather provider returned HTTP ' + response.status);
    const { current, daily } = await response.json();
    const fields = ['weather_code', 'temperature_2m_min', 'temperature_2m_max', 'precipitation_probability_max'];
    if (!current || typeof current.time !== 'string' || !Number.isFinite(current.temperature_2m) ||
        !daily || !Array.isArray(daily.time) || daily.time.length !== 7 ||
        !daily.time.every(date => /^\d{4}-\d{2}-\d{2}$/.test(date)) ||
        !fields.every(field => Array.isArray(daily[field]) && daily[field].length === 7)) {
      throw new Error('Weather provider returned incomplete data');
    }
    lastSuccess = {
      key,
      current: {
        time: current.time,
        temperature: current.temperature_2m,
        feelsLike: current.apparent_temperature,
        code: current.weather_code
      },
      days: daily.time.map((date, index) => ({
        date,
        code: daily.weather_code[index],
        low: daily.temperature_2m_min[index],
        high: daily.temperature_2m_max[index],
        rain: daily.precipitation_probability_max[index]
      }))
    };
    const temporaryFile = cacheFile + '.' + process.pid + '.tmp';
    try {
      await fs.mkdir(cacheDirectory, { recursive: true });
      await fs.writeFile(temporaryFile, JSON.stringify(lastSuccess));
      await fs.rename(temporaryFile, cacheFile);
    } catch {
      await fs.unlink(temporaryFile).catch(() => {});
    }
    return { ...lastSuccess, city, stale: false };
  } catch {
    const cached = lastSuccess || await fs.readFile(cacheFile, 'utf8').then(JSON.parse).catch(() => null);
    if (cached && cached.key === key && cached.current && Array.isArray(cached.days)) {
      return { ...cached, city, stale: true };
    }
    return { city, error: '暫時無法取得天氣資料。' };
  }
}

exports.data = function () {
  if (!pending) pending = fetchForecast().finally(() => { pending = null; });
  return pending;
};

exports.client = function (root) {
  root.textContent = '';
  function add(parent, tag, content, style) {
    var node = document.createElement(tag);
    if (content) node.textContent = content;
    if (style) node.style.cssText = style;
    parent.appendChild(node);
    return node;
  }
  var heading = add(root, 'div', '', 'overflow:hidden;border-bottom:2px solid;padding-bottom:1vh');
  var button = add(heading, 'button', '更新', 'float:right');
  button.type = 'button';
  var title = add(heading, 'h2', '天氣', 'margin:0;font-size:1.5em;line-height:1.6');
  var status = add(root, 'p', '', 'min-height:1.5em;margin:1vh 0');
  status.setAttribute('role', 'status');
  var panel = add(root, 'div');
  var credit = add(root, 'div', '資料來源 ', 'margin-top:1.2vh');
  var source = add(credit, 'a', 'Open-Meteo', 'color:inherit');
  source.href = 'https://open-meteo.com/';

  var labels = {
    0:'晴', 1:'晴時多雲', 2:'多雲', 3:'陰', 45:'霧', 48:'霧淞',
    51:'小毛雨', 53:'毛雨', 55:'強毛雨', 56:'凍毛雨', 57:'強凍毛雨',
    61:'小雨', 63:'中雨', 65:'大雨', 66:'凍雨', 67:'強凍雨',
    71:'小雪', 73:'中雪', 75:'大雪', 77:'雪粒', 80:'小陣雨', 81:'陣雨',
    82:'強陣雨', 85:'陣雪', 86:'強陣雪', 95:'雷雨', 96:'雷雨伴冰雹', 99:'強雷雨伴冰雹'
  };
  function condition(code) { return labels[code] || '—'; }
  function measure(value, suffix) {
    return typeof value === 'number' ? Math.round(value) + suffix : '—';
  }
  function cell(row, tag, value, alignment) {
    return add(row, tag, value, 'text-align:' + alignment + ';padding:1vh 0;border-bottom:1px solid');
  }
  function show(data) {
    title.textContent = data.city + '天氣';
    var now = data.current;
    status.textContent = (data.stale ? '更新失敗，顯示上次資料 ' : '資料時間 ') + now.time.replace('T', ' ');
    panel.textContent = '';
    add(panel, 'strong', measure(now.temperature, '°C'), 'font-size:4em;line-height:1.1');
    add(panel, 'p', condition(now.code) + '　體感 ' + measure(now.feelsLike, '°C'), 'margin:0.5vh 0 2vh;font-size:1.2em');
    add(panel, 'h3', '七日預報', 'margin:0;font-size:1.2em');
    var table = add(panel, 'table', '', 'border-collapse:collapse;width:100%;font-size:inherit;margin-top:0.5vh');
    var header = add(add(table, 'thead'), 'tr');
    cell(header, 'th', '日期', 'left').scope = 'col';
    cell(header, 'th', '天氣', 'left').scope = 'col';
    cell(header, 'th', '低溫／高溫', 'right').scope = 'col';
    cell(header, 'th', '最高降雨機率', 'right').scope = 'col';
    var body = add(table, 'tbody');
    for (var i = 0; i < data.days.length; i++) {
      var day = data.days[i];
      var date = day.date.split('-');
      var row = add(body, 'tr');
      cell(row, 'th', Number(date[1]) + '/' + Number(date[2]), 'left').scope = 'row';
      cell(row, 'td', condition(day.code), 'left');
      cell(row, 'td', measure(day.low, '°') + '／' + measure(day.high, '°'), 'right');
      cell(row, 'td', measure(day.rain, '%'), 'right');
    }
  }
  var disposed = false;
  function refresh() {
    if (button.disabled || disposed) return;
    button.disabled = true;
    status.textContent = '正在更新天氣…';
    function finish(error, data) {
      if (disposed) return;
      button.disabled = false;
      if (error || !data || data.error) {
        status.textContent = data && data.error || '暫時無法取得天氣資料。';
        return;
      }
      show(data);
    }
    if (typeof window.inkGet === 'function') {
      window.inkGet('/api/weather', finish);
      return;
    }
    var request = new XMLHttpRequest();
    request.open('GET', '/api/weather', true);
    request.timeout = 12000;
    request.onload = function () {
      try {
        if (request.status !== 200) throw new Error('HTTP ' + request.status);
        finish(null, JSON.parse(request.responseText));
      } catch (error) {
        finish(error);
      }
    };
    request.onerror = request.ontimeout = function () { finish(new Error('weather')); };
    request.send(null);
  }
  button.onclick = refresh;
  refresh();
  var timer = window.setInterval(refresh, 3600000);
  return function () {
    disposed = true;
    window.clearInterval(timer);
  };
};

