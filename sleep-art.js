// SPDX-License-Identifier: MIT
(function () {
  'use strict';

  window.drawSleep = async function (canvas, opts, data) {
    opts = opts || {};
    data = data || {};
    var W = 1264, H = 1680, L = 82, R = W - L;
    canvas.width = W;
    canvas.height = H;
    var ink = canvas.getContext('2d');
    var now = new Date(data.now || Date.now());
    if (!isFinite(now.getTime())) now = new Date();
    // Derive the calendar date in Taiwan, regardless of the rendering computer's timezone.
    now = new Date(now.getTime() + 8 * 60 * 60 * 1000);
    var year = now.getUTCFullYear(), month = now.getUTCMonth(), day = now.getUTCDate();
    var week = '日一二三四五六', weekday = '星期' + week[now.getUTCDay()];
    var serif = '"Noto Serif TC","PMingLiU","Microsoft JhengHei",serif';
    var sans = '"Noto Sans TC","Microsoft JhengHei",Arial,sans-serif';

    function text(value, x, y, size, weight, align, font, color) {
      ink.fillStyle = color || '#111';
      ink.textAlign = align || 'left';
      ink.textBaseline = 'alphabetic';
      ink.font = (weight || 400) + ' ' + size + 'px ' + (font || sans);
      ink.fillText(String(value), x, y);
    }

    function rule(x1, y, x2, color, width) {
      ink.fillStyle = color || '#111';
      ink.fillRect(x1, y, x2 - x1, width || 2);
    }

    function block(x, y, width, height, color) {
      ink.fillStyle = color;
      ink.fillRect(x, y, width, height);
    }

    function wrap(value, x, y, width, size, leading, limit, weight) {
      ink.font = (weight || 400) + ' ' + size + 'px ' + sans;
      var chars = Array.from(String(value || ''));
      var rows = [], line = '';
      chars.forEach(function (ch) {
        if (line && ink.measureText(line + ch).width > width) {
          rows.push(line.trim());
          line = ch;
        } else line += ch;
      });
      if (line) rows.push(line.trim());
      if (rows.length > limit) {
        rows = rows.slice(0, limit);
        var last = rows[rows.length - 1];
        while (last.length && ink.measureText(last + '…').width > width) last = last.slice(0, -1);
        rows[rows.length - 1] = last + '…';
      }
      rows.forEach(function (row, i) { text(row, x, y + i * leading, size, weight); });
      return y + rows.length * leading;
    }

    function heading(label, subtitle) {
      text('墨生活', L, 125, 39, 700, 'left', serif);
      text(subtitle, R, 122, 26, 500, 'right');
      rule(L, 150, R);
      text(label, L, 293, 92, 700, 'left', serif);
    }

    function footer() {
      if(opts.caption && opts.mode!=='pet'){
        wrap(opts.caption,L,1425,R-L,35,41,1,500);
      }
      rule(L, 1518, R);
      if (opts.date) {
        text(year + ' / ' + String(month + 1).padStart(2, '0') + ' / ' + String(day).padStart(2, '0'), L, 1590, 46, 600);
        text(weekday, R, 1588, 38, 500, 'right', serif);
      } else {
        text('墨生活', L, 1588, 38, 600, 'left', serif);
      }
    }

    function weatherLabel(code) {
      code = Number(code);
      if (code === 0) return '晴朗';
      if (code <= 2) return '晴時多雲';
      if (code === 3) return '陰天';
      if (code === 45 || code === 48) return '霧';
      if (code >= 51 && code <= 67) return '有雨';
      if (code >= 71 && code <= 77) return '下雪';
      if (code >= 80 && code <= 82) return '陣雨';
      if (code >= 95) return '雷雨';
      return '—';
    }

    function weather() {
      var report = data.weather || {}, current = report.current || {};
      heading(report.city || '天氣', '天氣預報');
      if (!Number.isFinite(current.temperature)) {
        text('暫無天氣資料', L, 630, 70, 500, 'left', serif);
        footer();
        return;
      }
      text(Math.round(current.temperature) + '℃', L - 12, 696, 231, 600);

      text(weatherLabel(current.code), R, 622, 66, 700, 'right', serif);
      text('體感 ' + Math.round(current.feelsLike) + '°', R, 680, 39, 400, 'right');
      rule(L, 775, R);
      text('未來五日', L, 838, 37, 600);
      text('低溫 / 高溫', R - 200, 838, 28, 400, 'right');
      text('降雨率', R, 838, 28, 400, 'right');
      (report.days || []).slice(0, 5).forEach(function (d, i) {
        var y = 934 + i * 100;
        var parts = d.date.split('-').map(Number);
        var dow = week[new Date(Date.UTC(parts[0], parts[1]-1, parts[2])).getUTCDay()];
        text(parts[1] + '/' + parts[2] + '（' + dow + '）', L, y, 39, 500);
        text(weatherLabel(d.code), L + 294, y, 36, 500);
        text(Math.round(d.low) + '° / ' + Math.round(d.high) + '°', R - 200, y, 38, 600, 'right');
        text(d.rain + '%', R, y, 38, 500, 'right');
        rule(L, y + 27, R, '#aaa', 1);
      });
      if (current.time) text((report.stale ? '快取 · ' : '更新 · ') + current.time.replace('T', ' '), L, 1478, 26, 400);
      footer();
    }

    function calendar() {
      heading(year + ' 年', '月曆');
      text(String(month + 1).padStart(2, '0'), L, 595, 268, 700);
      text('月', L + 330, 580, 88, 600, 'left', serif);
      rule(L, 653, R);
      var first = new Date(Date.UTC(year, month, 1)).getUTCDay();
      var last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
      var cellW = (R - L) / 7, rowH = 103;
      for (var i = 0; i < 7; i++) text(week[i], L + (i + .5) * cellW, 720, 42, 500, 'center');
      rule(L, 752, R, '#aaa');
      for (var d = 1; d <= last; d++) {
        var pos = first + d - 1;
        var col = pos % 7, row = Math.floor(pos / 7);
        var x = L + (col + .5) * cellW, y = 833 + row * rowH;
        if (d === day && opts.date) {
          ink.fillStyle = '#111';
          ink.beginPath(); ink.arc(x, y - 20, 47, 0, Math.PI * 2); ink.fill();
        }
        text(d, x, y, 58, d === day ? 700 : 400, 'center', sans, d === day && opts.date ? '#fff' : '#111');
      }
      footer();
    }

    function news() {
      var report = data.news || {}, items = Array.isArray(report) ? report : report.items || [];
      heading('今日新聞', report.source || '新聞摘要');
      var y = 348;
      if (!items.length) text('暫無新聞資料', L, y, 52, 500);
      items.slice(0, 5).forEach(function (item, i) {
        text(String(i + 1).padStart(2, '0'), L, y, 36, 600);
        y = wrap(item.title, L + 103, y, R - L - 103, 48, 70, 2, 600);
        rule(L + 103, y - 22, R, '#aaa', 1);
        y += 58;
      });
      footer();
    }

    function pet() {
      var pets = [
        {name:'墨球', subtitle:'小貓', art:['..##.......##...','..###.....###...','..####...####...','..###########...','..#.........#...','..#.##...##.#...','..#.##...##.#...','..#....#....#...','...#########..##','....#.....#...#.','....#.....#####.','....##...##.....']},
        {name:'白豆', subtitle:'小兔', art:['....##...##.....','....##...##.....','....##...##.....','....##...##.....','...#########....','..##.......##...','..#..#...#..#...','..#....#....#...','...#########....','....#.....#.....','...##.....##....','...#########....']},
        {name:'圓餅', subtitle:'小鳥', art:['.......##.......','......##........','.....######.....','....##....##....','....#....#.###..','....#.......#...','...##......##...','..##..###...#...','....#.....##....','.....######.....','......#.#.......','.....##.##......']}
      ];
      var animal = pets[Number(opts.pet)] || pets[0];
      if (opts.petProfile && window.paintPet) {
        var profile = opts.petProfile;
        var index = profile.index === undefined ? Number(opts.pet) || 0 : Number(profile.index);
        animal = pets[index] || pets[0];
        var stage = profile.growth >= 20 ? '成長期' : profile.growth >= 8 ? '幼年期' : '初生期';
        var sprite = document.createElement('canvas');
        sprite.width = 160;
        sprite.height = 120;
        window.paintPet(sprite, index, profile, true);
        heading(profile.name || animal.name, animal.subtitle + ' · ' + stage);
        ink.imageSmoothingEnabled = false;
        ink.mozImageSmoothingEnabled = false;
        ink.webkitImageSmoothingEnabled = false;
        ink.drawImage(sprite, (W - 1120) / 2, 360, 1120, 840);
        text('正在睡覺', L, 1268, 46, 600, 'left', serif);
        text('成長 ' + (Number(profile.growth) || 0), R, 1268, 37, 500, 'right');
        text('飽足 ' + (Number(profile.food) || 0) + '　清潔 ' + (Number(profile.clean) || 0) + '　心情 ' + (Number(profile.mood) || 0), L, 1327, 36, 400);
        wrap(opts.caption || '陪你度過每一個安靜的時刻', L, 1420, R - L, 42, 50, 2, 400);
        footer();
        return;
      }
      heading(animal.name, animal.subtitle);
      var size = 50, top = 470, left = (W - size * 16) / 2;
      animal.art.forEach(function (row, y) {
        row.split('').forEach(function (pixel, x) {
          if (pixel === '#') block(left + size * x, top + size * y, size, size, '#111');
        });
      });
      wrap(opts.caption || '陪你度過每一個安靜的時刻', L, 1280, R - L, 46, 64, 2, 400);
      footer();
    }

    function mountain() {
      block(0, 0, W, H, '#f1f1f1');
      ink.fillStyle = '#fff'; ink.beginPath(); ink.arc(915, 360, 150, 0, Math.PI * 2); ink.fill();
      for (var layer = 0; layer < 5; layer++) {
        ink.fillStyle = ['#ddd','#bcbcbc','#999','#666','#222'][layer];
        ink.beginPath(); ink.moveTo(0, H);
        for (var x = 0; x <= W; x += 16) {
          var y = 640 + layer * 165 + Math.sin(x / 175 + layer * 1.9) * (103 + layer * 9) +
            Math.sin(x / 54 + layer * 4) * 41;
          ink.lineTo(x, y);
        }
        ink.lineTo(W, H); ink.fill();
      }
    }

    function dither() {
      var image = ink.getImageData(0, 0, W, H), pixels = image.data;
      var bayer = [0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5];
      for (var y = 0; y < H; y++) for (var x = 0; x < W; x++) {
        var i = (y * W + x) * 4, shade = (pixels[i]*.2126 + pixels[i+1]*.7152 + pixels[i+2]*.0722)/17;
        pixels[i] = pixels[i+1] = pixels[i+2] = Math.floor(shade + (bayer[(y%4)*4+x%4]+.5)/16)*17;
      }
      ink.putImageData(image, 0, 0);
    }

    async function photo() {
      if (opts.photo) {
        var image = await new Promise(function (resolve) {
          var img = new Image();
          img.onload = function () { resolve(img); };
          img.onerror = function () { resolve(null); };
          img.src = opts.photo;
        });
        if (image) {
          var scale = Math.max(W/image.naturalWidth,H/image.naturalHeight);
          var w = image.naturalWidth*scale, h = image.naturalHeight*scale;
          ink.drawImage(image,(W-w)/2,(H-h)/2,w,h);
        } else mountain();
      } else mountain();
      dither();
      if (opts.caption || opts.date) {
        block(0, 1440, W, H - 1440, '#fff');
        if (opts.caption) wrap(opts.caption,L,1518,R-L,43,54,1,600);
        if (opts.date) text(year + ' / ' + (month+1) + ' / ' + day + ' · ' + weekday,L,1596,36,400);
      }
    }

    block(0, 0, W, H, '#fff');
    if (opts.mode === 'weather') weather();
    else if (opts.mode === 'calendar') calendar();
    else if (opts.mode === 'news') news();
    else if (opts.mode === 'pet') pet();
    else await photo();
    return canvas;
  };
})();
