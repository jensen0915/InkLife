'use strict';

exports.client = function (root) {
  root.innerHTML = '<h2 style="margin:0 0 .45em">電子相框</h2>' +
    '<canvas width="480" height="600" role="img" style="display:block;margin:.3em auto 0;border:1px solid"></canvas>' +
    '<p role="status" style="margin:.32em 0;min-height:1.2em"></p>' +
    '<div style="white-space:nowrap"><button type="button">上一張</button> <button type="button">下一張</button> ' +
    '<label>輪播 <select style="font:inherit"><option value="0">關閉</option><option value="30">30 秒</option>' +
    '<option value="60">1 分鐘</option><option value="300">5 分鐘</option></select></label></div>';

  var canvas = root.getElementsByTagName('canvas')[0];
  var status = root.getElementsByTagName('p')[0];
  var controls = root.getElementsByTagName('div')[0];
  var buttons = root.getElementsByTagName('button');
  var choice = root.getElementsByTagName('select')[0];
  var ctx = canvas.getContext('2d');
  var width = canvas.width;
  var height = canvas.height;
  var photos = [];
  var index = 0;
  var timer;
  var revision = 0;
  var active = true;
  var names = ['初曉', '霧境', '暮山'];
  var bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

  function ridge(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, height);
    ctx.lineTo(0, points[0]);
    for (var x = 1; x < points.length; x++) {
      ctx.lineTo(x * width / (points.length - 1), points[x]);
    }
    ctx.lineTo(width, height);
    ctx.fill();
  }

  function landscape(scene, message) {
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
    dither();
    status.textContent = message || ('備用風景 · ' + names[scene]);
    canvas.setAttribute('aria-label', '黑白湖景 · ' + names[scene]);
  }

  function dither() {
    var pixels = ctx.getImageData(0, 0, width, height);
    var data = pixels.data;
    for (var y = 0; y < height; y++) {
      for (var x = 0; x < width; x++) {
        var i = (y * width + x) * 4;
        var shade = (data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722) / 85;
        var level = Math.floor(shade + (bayer[(y % 4) * 4 + x % 4] + 0.5) / 16) * 85;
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
    var remaining = viewport - top - controls.offsetHeight - status.offsetHeight * 2.4;
    var displayWidth = Math.floor(Math.max(1, Math.min(root.offsetWidth, remaining * width / height)));
    canvas.style.width = displayWidth + 'px';
    canvas.style.height = Math.floor(displayWidth * height / width) + 'px';
  }

  function show() {
    if (!visible()) return;
    fitCanvas();
    var id = ++revision;
    if (!photos.length) {
      landscape(index);
      return;
    }
    var image = new Image();
    status.textContent = '載入相片…';
    image.onload = function () {
      if (id !== revision || !visible()) return;
      var scale = Math.min(width / image.naturalWidth, height / image.naturalHeight);
      var w = image.naturalWidth * scale;
      var h = image.naturalHeight * scale;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h);
      dither();
      status.textContent = '本機相片 · ' + (index + 1) + ' / ' + photos.length;
      canvas.setAttribute('aria-label', status.textContent);
    };
    image.onerror = function () {
      if (id === revision && visible()) landscape(index % names.length, '這張相片無法開啟 · 已顯示備用風景');
    };
    image.src = photos[index];
  }

  function schedule() {
    clearTimeout(timer);
    if (+choice.value && active && !document.hidden) {
      timer = setTimeout(function () {
        if (visible()) move(1);
        else schedule();
      }, +choice.value * 1000);
    }
  }

  function move(delta) {
    var count = photos.length || names.length;
    index = (index + delta + count) % count;
    show();
    schedule();
  }

  buttons[0].onclick = function () { move(-1); };
  buttons[1].onclick = function () { move(1); };
  choice.onchange = schedule;
  window.addEventListener('resize', fitCanvas);
  document.addEventListener('visibilitychange', function () {
    if (visible()) show();
    schedule();
  });
  show();
  window.inkGet('/api/photos', function (err, urls) {
    if (!err && Array.isArray(urls) && urls.length) {
      photos = urls;
      index = 0;
      show();
    }
  });

  return {
    activate: function () { active = true; show(); schedule(); },
    deactivate: function () { active = false; revision++; clearTimeout(timer); }
  };
};
