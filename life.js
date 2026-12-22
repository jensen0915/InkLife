'use strict';

exports.client = function (root) {
  var storageKey = 'inklife.life.v1';
  var quotes = [
    '讓今天保留一點留白。', '每一小步都算數。', '慢慢來，也能走得很遠。',
    '專心做好眼前的一件事。', '給自己一點休息的時間。', '把平凡的日子過得踏實。',
    '重新開始，什麼時候都可以。', '多看看窗外的風景。', '留意今天的小小美好。',
    '把時間留給真正重要的事。', '完成比完美更重要。', '今天也記得照顧自己。',
    '先走一步，再決定下一步。', '心急的時候，先深呼吸。', '為自己完成的小事喝采。',
    '用自己的速度過日子。', '一本書、一杯茶，也是一段好時光。', '讓習慣替夢想留下一條路。'
  ];
  var defaults = {
    eventName: '', eventDate: '', habits: ['喝水', '閱讀', '運動'],
    habitDay: '', checked: [false, false, false],
    mode: 'focus', remaining: 1500, deadline: 0, ended: false
  };
  var state = defaults;
  var storageAvailable = true;
  try {
    var saved = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
    if (saved) {
      Object.keys(defaults).forEach(function (key) {
        if (typeof saved[key] === typeof defaults[key]) defaults[key] = saved[key];
      });
    }
  } catch (e) { storageAvailable = false; }
  if (!Array.isArray(state.habits) || state.habits.length !== 3 ||
      state.habits.some(function (habit) { return typeof habit !== 'string'; })) state.habits = ['喝水', '閱讀', '運動'];
  if (!Array.isArray(state.checked) || state.checked.length !== 3) state.checked = [false, false, false];
  if (state.mode !== 'focus' && state.mode !== 'rest') state.mode = 'focus';
  if (!isFinite(state.deadline) || state.deadline < 0) state.deadline = 0;
  if (!isFinite(state.remaining) || state.remaining < 0 || state.remaining > duration()) state.remaining = duration();

  root.innerHTML = '<style>' +
    '#life .life-card{border-bottom:1px solid #171717;padding:.65em 0}' +
    '#life .life-card h2{margin-bottom:.4em}' +
    '#life .life-line{overflow:hidden;line-height:1.4}' +
    '#life .life-right{float:right}' +
    '#life .life-button{min-height:2.8em;vertical-align:middle}' +
    '#life .life-dark{background:#171717;color:white;border-color:#171717}' +
    '#life .life-habit{width:31.5%;margin-right:1.5%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:.25em}' +
    '#life .life-habit:last-child{margin-right:0}' +
    '#life .life-count{font-weight:bold;font-size:1.7em;line-height:1.1}' +
    '#life .life-time{font-size:2.6em;font-weight:bold;line-height:1;letter-spacing:-.04em;vertical-align:middle;font-variant-numeric:tabular-nums}' +
    '#life .life-edit label{display:block;margin:.75em 0}' +
    '#life .life-edit input{display:block;width:100%;font:inherit;color:#171717;background:white;border:1px solid #171717;padding:.55em;margin-top:.25em}' +
    '</style>' +
    '<div id="life-dashboard">' +
    '<section class="life-card" aria-label="紀念日倒數">' +
    '<button id="life-edit-event" class="life-button life-right" type="button">設定</button>' +
    '<h2>紀念日倒數</h2><p id="life-title"></p><p id="life-count" class="life-count"></p></section>' +
    '<section class="life-card" aria-label="每日打卡"><div class="life-line">' +
    '<button id="life-edit-habits" class="life-right" type="button">編輯</button>' +
    '<h2>每日打卡 <span id="life-total" style="font-size:.75em;font-weight:normal"></span></h2></div>' +
    '<div id="life-habits"><button class="life-button life-habit" type="button"></button>' +
    '<button class="life-button life-habit" type="button"></button>' +
    '<button class="life-button life-habit" type="button"></button></div></section>' +
    '<section class="life-card" aria-label="番茄鐘"><h2>番茄鐘 <span id="life-timer-status" style="font-size:.75em;font-weight:normal"></span></h2>' +
    '<div class="life-line"><span class="life-time" id="life-time"></span><span class="life-right">' +
    '<button id="life-start" class="life-button life-dark" type="button">開始</button> ' +
    '<button id="life-reset" class="life-button" type="button">重設</button></span></div>' +
    '<div style="margin-top:.45em"><button id="life-focus" class="life-button" type="button">專注 25 分</button> ' +
    '<button id="life-rest" class="life-button" type="button">休息 5 分</button></div></section>' +
    '<section style="padding:.65em 0"><h2 style="margin-bottom:.3em">每日一句</h2><p id="life-quote"></p></section>' +
    '</div><div class="life-edit" id="life-editor" style="display:none"></div>' +
    '<p id="life-storage" role="status" style="font-size:.85em"></p>';

  function get(id) { return root.querySelector('#life-' + id); }
  var habitButtons = get('habits').getElementsByTagName('button');
  var editor = get('editor');
  var interval;
  var visible = false;
  var renderedDay;

  function save() {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(state));
      storageAvailable = true;
    } catch (e) { storageAvailable = false; }
    get('storage').textContent = storageAvailable ? '' : '裝置無法儲存，資料可能在關閉後消失。';
  }

  function setText(element, value) {
    if (element.textContent !== value) element.textContent = value;
  }

  function dayNumber(y, m, d) { return Math.floor(Date.UTC(y, m, d) / 86400000); }
  function dayKey(now) { return now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()); }
  function pad(value) { return value < 10 ? '0' + value : String(value); }

  function parseDate(value) {
    var match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match || +match[1] < 1900) return null;
    var date = new Date(Date.UTC(+match[1], +match[2] - 1, +match[3]));
    if (date.getUTCFullYear() !== +match[1] || date.getUTCMonth() !== +match[2] - 1 || date.getUTCDate() !== +match[3]) return null;
    return date;
  }

  function renderDay(now) {
    var today = dayKey(now);
    if (state.habitDay !== today) {
      state.habitDay = today;
      state.checked = [false, false, false];
      save();
    }
    var days = dayNumber(now.getFullYear(), now.getMonth(), now.getDate());
    var event = parseDate(state.eventDate);
    var difference = event ? Math.round(event.getTime() / 86400000) - days : 0;
    setText(get('title'), event ? state.eventName + ' · ' + state.eventDate : '設定一個想記住的日子');
    setText(get('count'), !event ? '尚未設定' : difference === 0 ? '就是今天！' : difference > 0 ? '還有 ' + difference + ' 天' : '已經過 ' + -difference + ' 天');
    setText(get('quote'), quotes[((days % quotes.length) + quotes.length) % quotes.length]);
    renderHabits();
    renderedDay = today;
  }

  function renderHabits() {
    var completed = 0;
    state.habits.forEach(function (habit, index) {
      var checked = !!state.checked[index];
      if (checked) completed++;
      var button = habitButtons[index];
      button.className = 'life-button life-habit' + (checked ? ' life-dark' : '');
      button.setAttribute('aria-pressed', checked ? 'true' : 'false');
      setText(button, (checked ? '✓ ' : '□ ') + habit);
    });
    setText(get('total'), completed + ' / 3');
  }

  function duration() { return state.mode === 'rest' ? 300 : 1500; }
  function timerRemaining() {
    return state.deadline ? Math.max(0, Math.ceil((state.deadline - Date.now()) / 1000)) : state.remaining;
  }

  function renderTimer() {
    var remaining = timerRemaining();
    if (state.deadline && remaining === 0) {
      state.deadline = 0;
      state.remaining = 0;
      state.ended = true;
      save();
    }
    setText(get('time'), pad(Math.floor(remaining / 60)) + ':' + pad(remaining % 60));
    setText(get('start'), state.deadline ? '暫停' : state.ended ? '再開始' : state.remaining === duration() ? '開始' : '繼續');
    setText(get('timer-status'), state.ended ? (state.mode === 'focus' ? '專注完成！' : '休息完成！') : state.mode === 'focus' ? '專注' : '休息');
    get('focus').className = 'life-button' + (state.mode === 'focus' ? ' life-dark' : '');
    get('rest').className = 'life-button' + (state.mode === 'rest' ? ' life-dark' : '');
    get('focus').setAttribute('aria-pressed', state.mode === 'focus' ? 'true' : 'false');
    get('rest').setAttribute('aria-pressed', state.mode === 'rest' ? 'true' : 'false');
  }

  function resetTimer() {
    state.deadline = 0;
    state.remaining = duration();
    state.ended = false;
    save();
    renderTimer();
  }

  function selectMode(mode) {
    if (state.mode === mode) return;
    state.mode = mode;
    resetTimer();
  }

  function showDashboard() {
    editor.style.display = 'none';
    get('dashboard').style.display = 'block';
    renderDay(new Date());
    renderTimer();
    if(window.fitTab)window.fitTab(root);
  }

  function edit(kind) {
    var editingEvent = kind === 'event';
    get('dashboard').style.display = 'none';
    editor.style.display = 'block';
    editor.innerHTML = '<h2>' + (editingEvent ? '設定紀念日' : '編輯每日習慣') + '</h2>' +
      (editingEvent ? '<label>名稱<input type="text" maxlength="24"></label>' +
        '<label>日期（YYYY-MM-DD）<input type="text" maxlength="10" placeholder="2027-01-01"></label>' :
        '<label>習慣 1<input type="text" maxlength="8"></label><label>習慣 2<input type="text" maxlength="8"></label><label>習慣 3<input type="text" maxlength="8"></label>') +
      '<p role="status" style="margin:.5em 0"></p><button type="button" class="life-button life-dark">儲存</button> ' +
      '<button type="button" class="life-button">取消</button>' + (editingEvent ? ' <button type="button" class="life-button">清除</button>' : '');
    var fields = editor.getElementsByTagName('input');
    var buttons = editor.getElementsByTagName('button');
    var message = editor.getElementsByTagName('p')[0];
    if (editingEvent) {
      fields[0].value = state.eventName;
      fields[1].value = state.eventDate;
    } else {
      state.habits.forEach(function (habit, index) { fields[index].value = habit; });
    }
    if(window.fitTab)window.fitTab(root);
    buttons[0].onclick = function () {
      if (editingEvent) {
        var name = fields[0].value.trim();
        var value = fields[1].value.trim();
        if (!name || !parseDate(value)) { message.textContent = '請輸入名稱與有效日期，例如 2027-01-01。'; return; }
        state.eventName = name;
        state.eventDate = value;
      } else {
        var names = [];
        for (var i = 0; i < fields.length; i++) {
          var habit = fields[i].value.trim();
          if (!habit) { message.textContent = '請填寫三項習慣。'; return; }
          names.push(habit);
        }
        names.forEach(function (habit, index) {
          if (habit !== state.habits[index]) state.checked[index] = false;
        });
        state.habits = names;
      }
      save();
      showDashboard();
    };
    buttons[1].onclick = showDashboard;
    if (editingEvent) buttons[2].onclick = function () {
      state.eventName = '';
      state.eventDate = '';
      save();
      showDashboard();
    };
  }

  get('edit-event').onclick = function () { edit('event'); };
  get('edit-habits').onclick = function () { edit('habits'); };
  state.habits.forEach(function (habit, index) {
    habitButtons[index].onclick = function () {
      if (renderedDay !== dayKey(new Date())) renderDay(new Date());
      state.checked[index] = !state.checked[index];
      save();
      renderHabits();
    };
  });
  get('start').onclick = function () {
    renderTimer();
    if (state.deadline) {
      state.remaining = timerRemaining();
      state.deadline = 0;
    } else {
      if (state.remaining === 0) state.remaining = duration();
      state.ended = false;
      state.deadline = Date.now() + state.remaining * 1000;
    }
    save();
    renderTimer();
  };
  get('reset').onclick = resetTimer;
  get('focus').onclick = function () { selectMode('focus'); };
  get('rest').onclick = function () { selectMode('rest'); };

  function tick() {
    var now = new Date();
    if (renderedDay !== dayKey(now)) {renderDay(now);if(window.fitTab)window.fitTab(root);}
    if (state.deadline) renderTimer();
  }

  function schedule() {
    clearInterval(interval);
    if (visible && !document.hidden) {
      tick();
      interval = setInterval(tick, 1000);
    }
  }

  document.addEventListener('visibilitychange', schedule);
  return {
    activate: function () {
      visible = true;
      get('storage').textContent = storageAvailable ? '' : '裝置無法儲存，資料可能在關閉後消失。';
      showDashboard();
      schedule();
    },
    deactivate: function () { visible = false; clearInterval(interval); }
  };
};
