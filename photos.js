'use strict';

exports.client = function (root) {
  root.innerHTML = '<h2 style="margin:0 0 .45em">電子相框</h2>' +
    '<canvas width="480" height="600" role="img" style="display:block;margin:.3em auto 0;border:1px solid"></canvas>' +
    '<p role="status" style="margin:.32em 0;min-height:1.2em"></p>' +
    '<div style="text-align:center;line-height:1.8"><div><button type="button">上一張</button> <button type="button">下一張</button> ' +
    '<label style="white-space:nowrap">輪播 <select style="font:inherit;padding:.16em 0"><option value="0">關閉</option><option value="30">30 秒</option>' +
    '<option value="60">1 分鐘</option><option value="300">5 分鐘</option></select></label></div>' +
    '<div><select aria-label="相片來源" style="font:inherit;padding:.16em 0"><option value="all">全部相片</option><option value="daily">每日回憶</option></select> ' +
    '<select aria-label="顯示方式" style="font:inherit;padding:.16em 0"><option value="single">單張</option><option value="pair">雙張拼貼</option></select> ' +
    '<select aria-label="影像效果" style="font:inherit;padding:.16em 0"><option value="dither">電子紙抖色</option><option value="gray">灰階</option></select></div></div>';

  var canvas = root.getElementsByTagName('canvas')[0];
  var status = root.getElementsByTagName('p')[0];
  var controls = root.getElementsByTagName('div')[0];
  var buttons = root.getElementsByTagName('button');
  var selectors = root.getElementsByTagName('select');
  var choice = selectors[0];
  var source = selectors[1];
  var layout = selectors[2];
  var effect = selectors[3];
  var ctx = canvas.getContext('2d');
  var width = canvas.width;
  var height = canvas.height;
  var photos = [];
  var index = 0;
  var timer;
  var revision = 0;
  var dailyDay = null;
  var active = true;
  var names = ['初曉', '霧境', '暮山'];
  var bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function restoreSettings() {
    try {
      var settings = JSON.parse(window.localStorage.getItem('inklife-photo-settings') || '{}');
      if (!settings) return;
      var values = [settings.interval, settings.source, settings.layout, settings.effect];
      for (var i = 0; i < selectors.length; i++) {
        for (var j = 0; j < selectors[i].options.length; j++) {
          if (selectors[i].options[j].value === values[i]) selectors[i].value = values[i];
        }
      }
    } catch (err) {}
  }

  function saveSettings() {
    try {
      window.localStorage.setItem('inklife-photo-settings', JSON.stringify({
        interval: choice.value, source: source.value, layout: layout.value, effect: effect.value
      }));
    } catch (err) {}
  }

  function dayNumber() {
    var now = new Date();
    return Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 86400000);
  }

  function updateDaily(force) {
    var day = dayNumber();
    if (source.value !== 'daily' || (!force && day === dailyDay)) return false;
    dailyDay = day;
    var count = photos.length || names.length;
    index = ((day % count) + count) % count;
    return true;
  }

  function ridge(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, 600);
    ctx.lineTo(0, points[0]);
    for (var x = 1; x < points.length; x++) {
      ctx.lineTo(x * 480 / (points.length - 1), points[x]);
    }
    ctx.lineTo(480, 600);
    ctx.fill();
  }

  function landscape(scene, message) {
    ctx.save();
    ctx.scale(canvas.width / 480, canvas.height / 600);
    var width = 480;
    var height = 600;
    var horizon = 350;
    var sunX = [315, 210, 105][scene];
    var sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#d4d4d4');
    sky.addColorStop(1, '#fff');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(sunX, 116 + scene * 18, 54, 0, Math.PI * 2);
    ctx.fill();

    for (var layer = 0; layer < 3; layer++) {
      var points = [];
      for (var x = 0; x < 65; x++) {
        var offset = x + scene * 14 + layer * 11;
        points.push(250 + layer * 27 + 29 * Math.sin(offset / 9) +
          21 * Math.sin(offset / 3.8) + 10 * Math.cos(offset / 1.7));
      }
      ridge(points, ['#c2c2c2', '#8a8a8a', '#555'][layer]);
    }

    var water = ctx.createLinearGradient(0, horizon, 0, height);
    water.addColorStop(0, '#c4c4c4');
    water.addColorStop(1, '#636363');
    ctx.fillStyle = water;
    ctx.fillRect(0, horizon, width, height - horizon);
    for (var i = 0; i < 80; i++) {
      var depth = i / 80;
      var y = horizon + depth * (height - horizon);
      var ripple = (5 + depth * 75) * (0.4 + 0.6 * Math.abs(Math.sin(i * 23)));
      ctx.fillStyle = i % 3 === 0 ? '#ededed' : '#b9b9b9';
      ctx.fillRect(sunX - ripple * Math.abs(Math.sin(i * 19)), y, ripple, 1 + depth);
    }

    ridge([479, 503, 544, 566, 603, 607, 610, 615], '#232323');
    for (var j = 0; j < 8; j++) {
      var base = 468 + j * 9;
      var left = 13 + j * 12;
      var top = base - 52 - (j * 31 % 55);
      ctx.fillStyle = '#232323';
      ctx.fillRect(left - 1, top, 3, base - top);
      for (var branch = 1; branch <= 5; branch++) {
        ctx.beginPath();
        ctx.moveTo(left, top + branch * 8);
        ctx.lineTo(left - branch * 3, top + branch * 11 + 12);
        ctx.lineTo(left + branch * 3, top + branch * 11 + 10);
        ctx.fill();
      }
    }
    ctx.restore();
    processImage();
    status.textContent = message || ('備用風景 · ' + names[scene]);
    canvas.setAttribute('aria-label', '黑白湖景 · ' + names[scene]);
  }

  function processImage() {
    var pixels = ctx.getImageData(0, 0, width, height);
    var data = pixels.data;
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        var i = (y * width + x) * 4;
        var shade = data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722;
        var level = effect.value === 'gray' ? Math.round(shade) :
          Math.floor(shade / 85 + (bayer[(y % 4) * 4 + x % 4] + 0.5) / 16) * 85;
        data[i] = data[i + 1] = data[i + 2] = level;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  function visible() {
    return active && !document.hidden && root.offsetWidth > 0;
  }

  function fitCanvas() {
    if (!visible()) return;
    var viewport = window.innerHeight || document.documentElement.clientHeight;
    var top = canvas.getBoundingClientRect().top;
    var remaining = viewport - top - controls.offsetHeight - status.offsetHeight - 12;
    var displayWidth = Math.floor(Math.max(1, Math.min(root.offsetWidth, remaining * width / height)));
    canvas.style.width = displayWidth + 'px';
    canvas.style.height = Math.floor(displayWidth * height / width) + 'px';
  }

  function matchOrientation() {
    var viewportWidth = window.innerWidth || document.documentElement.clientWidth;
    var viewportHeight = window.innerHeight || document.documentElement.clientHeight;
    var newWidth = viewportWidth > viewportHeight ? 600 : 480;
    if (width === newWidth) return false;
    width = newWidth;
    height = width === 600 ? 480 : 600;
    canvas.width = width;
    canvas.height = height;
    return true;
  }

  function drawPhoto(image, x, y, w, h) {
    var scale = Math.min(w / image.naturalWidth, h / image.naturalHeight);
    var imageWidth = image.naturalWidth * scale;
    var imageHeight = image.naturalHeight * scale;
    ctx.drawImage(image, x + (w - imageWidth) / 2, y + (h - imageHeight) / 2, imageWidth, imageHeight);
  }

  function show() {
    if (!visible()) return;
    matchOrientation();
    updateDaily(false);
    fitCanvas();
    var id = ++revision;
    if (!photos.length) {
      landscape(index);
      fitCanvas();
      return;
    }
    var first = index;
    var second = (first + 1) % photos.length;
    var count = layout.value === 'pair' && photos.length > 1 ? 2 : 1;
    var images = [];
    var pending = count;
    status.textContent = '載入相片…';
    function finish() {
      if (id !== revision || !visible()) return;
      if (--pending) return;
      if (!images[0] && !images[1]) {
        landscape(first % names.length, '相片無法開啟 · 已顯示備用風景');
        fitCanvas();
        return;
      }
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      var detail = '' + (images[0] ? first + 1 : second + 1);
      if (images[0] && images[1]) {
        var gap = 8;
        if (width > height) {
          var w = (width - gap) / 2;
          drawPhoto(images[0], 0, 0, w, height);
          drawPhoto(images[1], w + gap, 0, w, height);
        } else {
          var h = (height - gap) / 2;
          drawPhoto(images[0], 0, 0, width, h);
          drawPhoto(images[1], 0, h + gap, width, h);
        }
        detail += '、' + (second + 1);
      } else {
        drawPhoto(images[0] || images[1], 0, 0, width, height);
      }
      processImage();
      status.textContent = (source.value === 'daily' ? '每日回憶' : '本機相片') + ' · ' +
        detail + ' / ' + photos.length + (count === 2 && (!images[0] || !images[1]) ? ' · 一張無法開啟' : '');
      canvas.setAttribute('aria-label', status.textContent);
      fitCanvas();
    }
    function load(slot, photo) {
      var image = new Image();
      image.onload = function () {
        if (image.naturalWidth && image.naturalHeight) images[slot] = image;
        finish();
      };
      image.onerror = finish;
      image.src = photo;
    }
    load(0, photos[first]);
    if (count === 2) load(1, photos[second]);
  }

  function schedule() {
    clearTimeout(timer);
    if (!active || document.hidden) return;
    var interval = +choice.value * 1000;
    if (source.value === 'daily') {
      var now = new Date();
      var tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      var untilNextDay = Math.max(1, tomorrow.getTime() - now.getTime());
      interval = interval ? Math.min(interval, untilNextDay) : untilNextDay;
    }
    if (interval) {
      timer = setTimeout(function () {
        if (visible()) {
          if (updateDaily(false)) show();
          else if (+choice.value) return move(1);
        }
        schedule();
      }, interval);
    }
  }

  function move(delta) {
    var count = photos.length || names.length;
    updateDaily(false);
    var step = layout.value === 'pair' && photos.length > 2 ? 2 : 1;
    index = (index + delta * step + count) % count;
    show();
    schedule();
  }

  buttons[0].onclick = function () { move(-1); };
  buttons[1].onclick = function () { move(1); };
  choice.onchange = function () { saveSettings(); schedule(); };
  source.onchange = function () { updateDaily(true); saveSettings(); show(); schedule(); };
  layout.onchange = effect.onchange = function () { saveSettings(); show(); schedule(); };
  window.addEventListener('resize', function () {
    if (visible() && matchOrientation()) show();
    else fitCanvas();
  });
  document.addEventListener('visibilitychange', function () {
    if (visible()) show();
    schedule();
  });
  restoreSettings();
  updateDaily(true);
  show();
  window.inkGet('/api/photos', function (err, urls) {
    if (!err && Array.isArray(urls) && urls.length) {
      photos = urls;
      index = 0;
      updateDaily(true);
      show();
    }
  });

  return {
    activate: function () { active = true; show(); schedule(); },
    deactivate: function () { active = false; revision++; clearTimeout(timer); }
  };
};
