// SPDX-License-Identifier: MIT
(function () {
  'use strict';

  var dark = '#161616', shade = '#717171', silver = '#b7b7b7', pale = '#e5e5e5', white = '#fff';

  window.paintPet = function (canvas, index, profile, asleep) {
    profile = profile || {};
    var ctx = canvas.getContext('2d');
    var room = Number(profile.room) || 0;
    var furniture = Number(profile.furniture) || 0;
    var stage = profile.growth >= 20 ? 2 : profile.growth >= 8 ? 1 : 0;
    var viewScale = Math.min(canvas.width / 160, canvas.height / 120);
    var viewX = (canvas.width - 160 * viewScale) / 2;
    var viewY = (canvas.height - 120 * viewScale) / 2;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = white;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(viewX, viewY);
    ctx.scale(viewScale, viewScale);

    function rect(x, y, w, h, color) {
      ctx.fillStyle = color || dark;
      ctx.fillRect(x, y, w, h);
    }

    function oval(cx, cy, rx, ry, color) {
      for (var y = -ry; y <= ry; y++) {
        var half = Math.floor(rx * Math.sqrt(Math.max(0, 1 - y * y / (ry * ry))));
        rect(cx - half, cy + y, 2 * half + 1, 1, color);
      }
    }

    function edgedOval(cx, cy, rx, ry, color) {
      oval(cx, cy, rx, ry, dark);
      oval(cx, cy, rx - 1, ry - 1, color);
    }

    function cross(x, y, color) {
      rect(x + 1, y, 1, 3, color);
      rect(x, y + 1, 3, 1, color);
    }

    function plant(x, y) {
      rect(x + 7, y, 1, 24, dark);
      rect(x + 1, y + 4, 6, 4, dark);
      rect(x + 3, y + 7, 5, 3, shade);
      rect(x + 8, y + 10, 7, 4, dark);
      rect(x + 8, y + 13, 4, 2, shade);
      rect(x + 2, y + 16, 6, 3, dark);
      rect(x, y + 22, 15, 2, dark);
      rect(x + 2, y + 24, 11, 8, dark);
      rect(x + 3, y + 25, 9, 6, silver);
      rect(x + 5, y + 26, 1, 4, white);
    }

    // Wall, trim and receding floorboards.
    rect(1, 1, 158, 82, room === 1 ? pale : white);
    rect(1, 83, 158, 35, pale);
    rect(1, 81, 158, 2, dark);
    rect(1, 84, 158, 1, shade);
    rect(1, 98, 158, 1, silver);
    rect(1, 113, 158, 1, silver);
    [22, 133].forEach(function (x) { rect(x, 85, 1, 13, silver); });
    [10, 44, 117, 150].forEach(function (x) { rect(x, 99, 1, 14, silver); });

    // Each room has distinctive window scenery and wall decoration.
    rect(9, 9, 45, 49, dark);
    rect(11, 11, 41, 45, silver);
    rect(13, 13, 37, 41, room === 1 ? dark : pale);
    if (room === 1) {
      oval(27, 25, 7, 7, white);
      oval(30, 22, 6, 6, dark);
      [[17, 18], [43, 17], [40, 29], [19, 39], [36, 45], [47, 41]].forEach(function (p) { cross(p[0], p[1], white); });
      rect(82, 8, 1, 9, dark);
      rect(83, 14, 15, 1, dark);
      [82, 89, 97].forEach(function (x, i) { rect(x, 15, 1, 8 + i * 3, shade); cross(x - 1, 23 + i * 3, dark); });
    } else if (room === 2) {
      rect(13, 43, 37, 11, silver);
      [[16, 37], [18, 31], [25, 40], [38, 34], [45, 39]].forEach(function (p) {
        rect(p[0] + 1, p[1] + 3, 1, 12, shade);
        cross(p[0], p[1], dark);
        rect(p[0] + 1, p[1] + 1, 1, 1, white);
      });
      rect(78, 6, 30, 2, shade);
      [79, 92, 103].forEach(function (x, i) { rect(x, 8, 1, 7 + i * 4, shade); cross(x - 1, 15 + i * 4, dark); });
      plant(60, 50);
    } else {
      oval(39, 23, 6, 6, white);
      rect(13, 48, 37, 6, silver);
      rect(16, 44, 15, 4, shade);
      rect(20, 40, 8, 4, shade);
      rect(33, 42, 13, 6, shade);
      rect(37, 38, 6, 4, shade);
      rect(58, 14, 1, 61, pale);
      rect(111, 4, 1, 71, pale);
      rect(70, 10, 18, 16, dark);
      rect(72, 12, 14, 12, silver);
      rect(74, 21, 10, 2, dark);
      rect(77, 17, 4, 4, dark);
      rect(80, 15, 2, 2, white);
    }
    rect(31, 12, 2, 43, dark);
    rect(12, 33, 39, 2, dark);
    rect(7, 58, 49, 2, dark);
    rect(8, 60, 47, 2, shade);

    if (furniture === 1) {
      rect(124, 42, 29, 41, dark);
      rect(126, 44, 25, 36, white);
      rect(126, 61, 25, 2, dark);
      for (var book = 0; book < 5; book++) {
        rect(127 + book * 4, 49 + book % 2 * 3, 3, 12 - book % 2 * 3, book % 2 ? shade : dark);
        rect(128 + book * 4, 55, 1, 2, white);
      }
      rect(128, 68, 13, 11, silver);
      rect(129, 70, 11, 1, shade);
      rect(144, 66, 5, 13, dark);
      rect(126, 83, 2, 4, dark);
      rect(149, 83, 2, 4, dark);
    } else if (furniture === 2) {
      plant(131, 52);
      rect(127, 84, 24, 3, dark);
      rect(130, 87, 2, 7, dark);
      rect(147, 87, 2, 7, dark);
    } else {
      edgedOval(137, 78, 16, 15, silver);
      oval(137, 80, 10, 11, dark);
      oval(137, 87, 9, 4, pale);
      rect(121, 87, 33, 3, dark);
      rect(123, 82, 3, 3, white);
      rect(148, 82, 3, 3, white);
    }

    edgedOval(79, 100, 39, 13, silver);
    oval(79, 99, 34, 10, pale);
    for (var tuft = 48; tuft < 114; tuft += 5) rect(tuft, 111, 2, 2, shade);
    // Small food bowl gives the room a shared visual anchor.
    rect(20, 98, 18, 2, dark);
    rect(22, 100, 14, 5, dark);
    rect(23, 101, 12, 3, white);
    if (profile.food > 0) {
      rect(23, 96, 4, 2, shade);
      rect(28, 95, 4, 3, shade);
      rect(32, 96, 3, 2, shade);
    }

    // Build the pet on a logical pixel grid, then enlarge the entire sprite.
    var sprite = document.createElement('canvas');
    sprite.width = 56;
    sprite.height = 56;
    var roomCtx = ctx;
    ctx = sprite.getContext('2d');

    function eyes(x, y, right) {
      if (asleep) {
        rect(x, y + 3, 5, 1, dark);
        rect(x + 1, y + 4, 3, 1, dark);
        if (right !== undefined) {
          rect(right, y + 3, 5, 1, dark);
          rect(right + 1, y + 4, 3, 1, dark);
        }
      } else {
        rect(x, y, 4, 6, dark);
        rect(x, y, 1, 1, white);
        if (right !== undefined) {
          rect(right, y, 4, 6, dark);
          rect(right, y, 1, 1, white);
        }
      }
    }

    if (Number(index) === 1) {
      edgedOval(16, 41, 8, 7, white);
      edgedOval(29, 43, 15, 10, pale);
      edgedOval(21, 13, 5, 13, pale);
      edgedOval(34, 13, 5, 13, pale);
      oval(21, 12, 2, 9, silver);
      oval(34, 12, 2, 9, silver);
      edgedOval(28, 29, 15, 12, white);
      eyes(20, 26, 33);
      rect(26, 31, 4, 2, shade);
      rect(27, 33, 2, 2, dark);
      rect(24, 35, 4, 1, dark);
      rect(29, 35, 4, 1, dark);
      rect(17, 33, 4, 2, silver);
      rect(36, 33, 4, 2, silver);
      edgedOval(20, 50, 7, 3, white);
      edgedOval(36, 50, 7, 3, white);
      if (stage === 2) { rect(25, 43, 6, 2, shade); rect(27, 45, 2, 2, dark); }
    } else if (Number(index) === 2) {
      rect(6, 34, 18, 3, dark);
      rect(9, 37, 15, 4, dark);
      rect(13, 41, 12, 3, shade);
      edgedOval(29, 39, 15, 12, silver);
      if (stage === 2) { rect(28, 4, 2, 8, dark); rect(30, 7, 3, 5, shade); }
      rect(32, 8, 5, 7, dark);
      edgedOval(35, 24, 13, 12, pale);
      rect(47, 23, 6, 4, dark);
      rect(53, 24, 2, 2, dark);
      rect(47, 27, 4, 1, shade);
      eyes(38, 21);
      rect(36, 29, 5, 2, silver);
      edgedOval(26, 39, 9, 7, shade);
      rect(22, 39, 7, 1, white);
      rect(24, 42, 5, 1, silver);
      rect(25, 50, 2, 4, dark);
      rect(34, 50, 2, 4, dark);
      rect(23, 53, 6, 2, dark);
      rect(32, 53, 6, 2, dark);
    } else {
      // Curled tail and pointed ears form the cat's silhouette.
      rect(41, 37, 8, 4, dark);
      rect(47, 24, 5, 15, dark);
      rect(45, 22, 5, 5, dark);
      rect(48, 26, 2, 10, silver);
      edgedOval(28, 42, 15, 11, silver);
      rect(12, 6, 5, 20, dark);
      rect(17, 9, 4, 18, dark);
      rect(21, 13, 4, 14, dark);
      rect(15, 10, 2, 11, silver);
      rect(34, 13, 4, 14, dark);
      rect(38, 9, 4, 18, dark);
      rect(42, 6, 4, 20, dark);
      rect(42, 10, 2, 11, silver);
      edgedOval(29, 27, 18, 14, pale);
      oval(29, 32, 10, 8, white);
      rect(24, 15, 3, 5, shade);
      rect(30, 14, 3, 6, shade);
      eyes(19, 25, 35);
      rect(27, 31, 4, 2, dark);
      rect(28, 33, 2, 2, dark);
      rect(25, 35, 4, 1, dark);
      rect(30, 35, 4, 1, dark);
      [33, 36].forEach(function (y) { rect(9, y, 8, 1, dark); rect(41, y, 8, 1, dark); });
      if (stage === 2) { rect(18, 42, 22, 2, dark); rect(27, 44, 4, 4, white); rect(28, 45, 2, 2, dark); }
      edgedOval(20, 50, 7, 3, white);
      edgedOval(37, 50, 7, 3, white);
    }

    ctx = roomCtx;
    var size = [44, 56, 70][stage];
    ctx.imageSmoothingEnabled = false;
    ctx.mozImageSmoothingEnabled = false;
    ctx.webkitImageSmoothingEnabled = false;
    ctx.drawImage(sprite, Math.round(80 - size / 2), 105 - size, size, size);
    if (asleep) {
      rect(104, 36, 7, 1); rect(108, 37, 1, 1); rect(107, 38, 1, 1);
      rect(106, 39, 1, 1); rect(105, 40, 1, 1); rect(104, 41, 7, 1);
      rect(114, 29, 4, 1); rect(116, 30, 1, 1); rect(115, 31, 1, 1); rect(114, 32, 4, 1);
    } else if (profile.mood >= 4) {
      rect(104, 33, 2, 2); rect(108, 33, 2, 2); rect(104, 35, 6, 2); rect(105, 37, 4, 1); rect(106, 38, 2, 1);
    }
    rect(0, 0, 160, 1); rect(0, 119, 160, 1); rect(0, 0, 1, 120); rect(159, 0, 1, 120);
    ctx.restore();
    return canvas;
  };
})();
