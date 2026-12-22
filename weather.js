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
const sync = require('node:fs');
const pref = path.join(cacheDirectory, 'city.txt');
// Approximate city centres or county seats, not county-wide averages.
const places = {
 '基隆市':[25.13,121.74],'臺北市':[25.033,121.5654],'新北市':[25.01,121.46],'桃園市':[24.99,121.30],
 '新竹市':[24.81,120.97],'新竹縣':[24.84,121.01],'苗栗縣':[24.56,120.82],'臺中市':[24.15,120.67],
 '彰化縣':[24.08,120.54],'南投縣':[23.91,120.69],'雲林縣':[23.71,120.54],'嘉義市':[23.48,120.45],
 '嘉義縣':[23.46,120.29],'臺南市':[22.99083,120.21333],'高雄市':[22.63,120.30],'屏東縣':[22.67,120.49],
 '宜蘭縣':[24.75,121.75],'花蓮縣':[23.99,121.61],'臺東縣':[22.76,121.15],'澎湖縣':[23.57,119.57],
 '金門縣':[24.43,118.32],'連江縣':[26.16,119.95]
};
places[city]=[lat,lon];
let selected=city;
if(sync.existsSync(pref)){
 const saved=sync.readFileSync(pref,'utf8').trim();
 if(Object.hasOwn(places,saved))selected=saved;
}
exports.choose=function(name){
 if(!Object.hasOwn(places,name))return false;
 sync.mkdirSync(cacheDirectory,{recursive:true});
 sync.writeFileSync(pref+'.tmp',name);
 sync.renameSync(pref+'.tmp',pref);
 selected=name;
 return true;
};
const jobs=new Map();
async function fetchForecast(city) {
  const [lat,lon]=places[city],key=lat+','+lon;
  const cacheFile=path.join(cacheDirectory,'weather-'+key+'.json');
  let lastSuccess;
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
  const name=selected;
  if(!jobs.has(name))jobs.set(name,fetchForecast(name).finally(()=>jobs.delete(name)));
  return jobs.get(name).then(data=>({...data,places:Object.keys(places)}));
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
  var heading = add(root, 'div', '', 'overflow:hidden;border-bottom:1px solid;padding-bottom:.18em');
  var button = add(heading, 'button', '更新', 'float:right;padding:.18em .7em;min-height:0');
  button.type = 'button';
  var title=add(heading,'select','','font:inherit;font-weight:bold;padding:.15em;background:white;color:black;border:1px solid');
  title.setAttribute('aria-label','選擇天氣縣市');
  add(heading,'span',' 天氣');
  title.onchange=function(){
    var x=new XMLHttpRequest();
    title.disabled=button.disabled=true;
    status.textContent='正在切換縣市…';
    panel.textContent='';
    x.open('POST','/api/city/'+encodeURIComponent(title.value),true);
    x.setRequestHeader('X-InkLife','city');
    x.timeout=8000;
    x.onload=x.onerror=x.ontimeout=function(){
      title.disabled=button.disabled=false;
      if(x.status===200)refresh();
      else status.textContent='切換失敗，請按更新。';
    };
    x.send();
  };
  var status = add(root, 'p', '', 'margin:.18em 0;font-size:.83em;line-height:1.25');
  status.setAttribute('role', 'status');
  var companion = add(root,'div','','display:flex;align-items:center;margin:.15em 0;font-size:.9em');
  var portrait=add(companion,'canvas','','width:4em;height:3em;margin-right:.6em');portrait.width=160;portrait.height=120;
  var greeting=add(companion,'span');
  window.updateWeatherPet=function(){if(!window.petProfile || !window.paintPet)return;var p=window.petProfile(),h=new Date().getHours();window.paintPet(portrait,p.index,p,h>=22||h<6);greeting.textContent=p.name+' · '+document.getElementById('pet-dialogue').textContent;};
  window.updateWeatherPet();
  var panel = add(root, 'div');
  var credit = add(root, 'div', '資料來源 ', 'margin-top:.24em;font-size:.8em');
  var source = add(credit, 'a', 'Open-Meteo', 'color:inherit');
  source.href = 'https://open-meteo.com/';

  var labels = {
    0:'晴', 1:'晴時多雲', 2:'多雲', 3:'陰', 45:'霧', 48:'霧淞',
    51:'小毛雨', 53:'毛雨', 55:'強毛雨', 56:'凍毛雨', 57:'強凍毛雨',
    61:'小雨', 63:'中雨', 65:'大雨', 66:'凍雨', 67:'強凍雨',
    71:'小雪', 73:'中雪', 75:'大雪', 77:'雪粒', 80:'小陣雨', 81:'陣雨',
    82:'強陣雨', 85:'陣雪', 86:'強陣雪', 95:'雷雨', 96:'雷雨冰雹', 99:'強雷雨冰雹'
  };
  function condition(code) { return labels[code] || '—'; }
  function measure(value, suffix) {
    return typeof value === 'number' ? Math.round(value) + suffix : '—';
  }
  function cell(row, tag, value, alignment) {
    return add(row, tag, value, 'height:auto;text-align:' + alignment + ';padding:.15em 0;border-bottom:1px solid;white-space:nowrap');
  }
  function show(data) {

    var now = data.current;
    window.inkWeather = now;
    if (window.refreshPet) window.refreshPet(); window.updateWeatherPet();
    status.textContent = (data.stale ? '上次資料 ' : '資料時間 ') + now.time.replace('T', ' ');
    panel.textContent = '';
    var current = add(panel, 'p', '', 'margin:.12em 0 .3em;line-height:1.2');
    add(current, 'strong', measure(now.temperature, '℃'), 'font-size:1.8em;margin-right:.35em');
    add(current, 'span', condition(now.code) + '　體感 ' + measure(now.feelsLike, '℃'));
    add(panel, 'h3', '七日預報', 'margin:0;font-size:1.05em');
    var table = add(panel, 'table', '', 'border-collapse:collapse;width:100%;font-size:inherit;margin-top:.08em;line-height:1.2');
    var columns = add(table, 'colgroup');
    add(columns, 'col', '', 'width:26%');
    add(columns, 'col', '', 'width:27%');
    add(columns, 'col', '', 'width:27%');
    add(columns, 'col', '', 'width:20%');
    var header = add(add(table, 'thead'), 'tr');
    cell(header, 'th', '日期', 'left').scope = 'col';
    cell(header, 'th', '天氣', 'left').scope = 'col';
    cell(header, 'th', '低/高溫', 'right').scope = 'col';
    var rainHeading = cell(header, 'th', '降雨率', 'right');
    rainHeading.scope = 'col';
    rainHeading.setAttribute('aria-label', '最高降雨機率');
    var body = add(table, 'tbody');
    for (var i = 0; i < data.days.length; i++) {
      var day = data.days[i];
      var date = day.date.split('-');
      var row = add(body, 'tr');
      var weekday = '日一二三四五六'.charAt(new Date(Date.UTC(+date[0], +date[1]-1, +date[2])).getUTCDay());
      cell(row, 'th', Number(date[1]) + '/' + Number(date[2]) + ' ' + weekday, 'left').scope = 'row';
      cell(row, 'td', condition(day.code), 'left');
      cell(row, 'td', measure(day.low, '°') + '/' + measure(day.high, '°'), 'right');
      cell(row, 'td', measure(day.rain, '%'), 'right');
    }
  }
  var disposed = false;
  function refresh() {
    if (button.disabled || disposed) return;
    title.disabled = button.disabled = true;
    status.textContent = '正在更新天氣…';
    function finish(error, data) {
      if (disposed) return;
      title.disabled = button.disabled = false;
      if(data && data.places){
        title.options.length=0;
        for(var j=0;j<data.places.length;j++)title.add(new Option(data.places[j],data.places[j]));
        title.value=data.city;
      }
      if (error || !data || data.error) {
        status.textContent = data && data.error || '暫時無法取得天氣資料。';
        if(window.fitTab)window.fitTab(root);
        return;
      }
      show(data);
      if(window.fitTab)window.fitTab(root);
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

