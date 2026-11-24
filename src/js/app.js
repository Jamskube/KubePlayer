var KP = self.KP || (self.KP = {});
KP.app = (function () {
  'use strict';

  var IME_DONE = 65376, IME_CANCEL = 65385;
  var stack = [], root, toastEl, toastTimer;

  function load(k) {
    try { return JSON.parse(localStorage.getItem('kp.' + k)); } catch (e) { return null; }
  }
  function save(k, v) {
    try { localStorage.setItem('kp.' + k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // The account as the API and stream URLs need it: the server that answered, not the one typed.
  function account() {
    var a = load('account');
    return a && a.user ? { server: a.resolved || KP.xtream.normalizeServer(a.server)[0], user: a.user, pass: a.pass } : null;
  }
  function settings() { return load('settings') || {}; }
  function setSetting(k, v) { var s = settings(); s[k] = v; save('settings', s); }

  function api(action, params) {
    var a = account();
    if (!a) return Promise.reject(new Error('aucun compte'));
    return fetch(KP.xtream.apiUrl(a, action, params)).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  // Screens are factories returning { el, key(action, event) -> handled, enter(), leave() }.
  // Only the top screen is in the DOM; the ones below keep their state for when Back returns to them.
  function mount(s) {
    root.innerHTML = '';
    root.appendChild(s.el);
    if (s.enter) s.enter();
  }
  function unmountTop() {
    var top = stack[stack.length - 1];
    if (top && top.leave) top.leave();
  }
  function show(name, arg) {
    while (stack.length) { unmountTop(); stack.pop(); }
    push(name, arg);
  }
  function push(name, arg) {
    unmountTop();
    var s = KP.screens[name](arg);
    stack.push(s);
    mount(s);
  }
  // A rail destination: everything above the bottom screen (Accueil) goes, then the section opens on top of it.
  function section(name, arg) {
    while (stack.length > 1) { unmountTop(); stack.pop(); }
    if (name === 'home' || !stack.length) { if (!stack.length) push('home'); else mount(stack[0]); return; }
    push(name, arg);
  }

  function back() {
    if (stack.length < 2) return askExit();
    unmountTop();
    stack.pop();
    mount(stack[stack.length - 1]);
  }
  // Back on the bottom screen asks before closing the app. The focus starts on "Rester", so a stray OK is harmless,
  // and Back again also stays.
  var quit = null;
  function askExit() {
    quit = { el: document.createElement('div'), i: 0 };
    quit.el.className = 'quit';
    quit.el.innerHTML = '<div class="quit-box"><h2>Quitter KubePlayer ?</h2><div class="quit-acts"><button class="btn">Rester</button><button class="btn">Quitter</button></div></div>';
    document.body.appendChild(quit.el);
    focus(quit.el.querySelectorAll('.btn'), 0);
  }
  function quitKey(act) {
    if (act === 'left' || act === 'right') { quit.i = act === 'left' ? 0 : 1; focus(quit.el.querySelectorAll('.btn'), quit.i); return; }
    if (act !== 'enter' && act !== 'back') return;
    var leave = act === 'enter' && quit.i === 1;
    document.body.removeChild(quit.el);
    quit = null;
    if (leave) exit();
  }
  function exit() {
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* Chrome: nothing to close */ }
  }

  // Plot, genre, duration, cast and backdrop are not in the synced lists: one API call per title shown, kept in memory.
  var infoCache = {};
  function info(type, id) {
    var k = type + ':' + id;
    if (!infoCache[k]) {
      infoCache[k] = (type === 'vod' ? api('get_vod_info', { vod_id: id }) : api('get_series_info', { series_id: id }))
        .then(function (r) { return r || {}; }, function () { delete infoCache[k]; return {}; });
    }
    return infoCache[k];
  }

  var RAIL = [
    { id: 'search', label: 'Recherche', icon: 'search', go: function () { section('search'); } },
    { id: 'home', label: 'Accueil', icon: 'home', go: function () { section('home'); } },
    { id: 'live', label: 'Direct', icon: 'live', go: function () { section('live'); } },
    { id: 'vod', label: 'Films', icon: 'films', go: function () { section('catalog', { type: 'vod' }); } },
    { id: 'series', label: 'Séries', icon: 'series', go: function () { section('catalog', { type: 'series' }); } },
    { id: 'settings', label: 'Réglages', icon: 'settings', go: function () { push('settings'); } }
  ];
  // The side rail shared by the main sections. key() handles up/down/enter while the rail has focus.
  function rail(active) {
    var cur = 0;
    RAIL.forEach(function (r, i) { if (r.id === active) cur = i; });
    // Icons only at rest; with the focus the rail widens over a dark veil and names each section.
    var html = '<div class="rail-veil" aria-hidden="true"></div><nav class="rail glass" aria-label="Navigation principale">' + RAIL.map(function (r) {
      return '<button class="ri' + (r.id === active ? ' on' : '') + '" aria-label="' + r.label + '">' + KP.icons[r.icon] + '<span class="rl">' + r.label + '</span></button>';
    }).join('') + '</nav>';
    return {
      html: html,
      paint: function (root, focused) {
        focus(root.querySelectorAll('.ri'), focused ? cur : -1);
        root.querySelector('.rail').classList.toggle('open', focused);
        root.querySelector('.rail-veil').classList.toggle('open', focused);
      },
      key: function (act) {
        if (act === 'up') cur = Math.max(0, cur - 1);
        else if (act === 'down') cur = Math.min(RAIL.length - 1, cur + 1);
        else if (act === 'enter') {
          if (RAIL[cur].id === active) return 'leave';
          if (!KP.screens[RAIL[cur].id === 'vod' || RAIL[cur].id === 'series' ? 'catalog' : RAIL[cur].id]) toast('L’écran « ' + RAIL[cur].label + ' » arrive bientôt.');
          else RAIL[cur].go();
        } else if (act === 'right') return 'leave';
        return 'stay';
      }
    };
  }

  // Marks items[i] as focused, the others not; returns i.
  function focus(items, i) {
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('focus', k === i);
    return i;
  }

  // Keeps a screen's .clock element on time while the screen is shown; returns the stop function.
  function clock(root) {
    function tick() {
      var el = root.querySelector('.clock'), d = new Date();
      if (el) el.textContent = d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2);
    }
    tick();
    var t = setInterval(tick, 15000);
    return function () { clearInterval(t); };
  }

  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('on'); }, 3000);
  }

  function onKey(e) {
    var top = stack[stack.length - 1];
    var typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (typing) {
      // The on-screen keyboard owns every key but these: they close it.
      if (e.keyCode === 13 || e.keyCode === IME_DONE || e.keyCode === IME_CANCEL || e.keyCode === KP.keys.CODE.BACK || e.keyCode === 27) {
        e.preventDefault();
        var input = document.activeElement;
        input.blur();
        if (top && top.typed) top.typed(input, e.keyCode !== IME_CANCEL && e.keyCode !== KP.keys.CODE.BACK && e.keyCode !== 27);
      }
      return;
    }
    var act = KP.keys.action(e);
    if (!act || !top) return;
    e.preventDefault();
    if (quit) { quitKey(act); return; }
    if (top.key(act, e) === false && act === 'back') back();
  }

  function start() {
    root = document.getElementById('app');
    toastEl = document.getElementById('toast');
    KP.keys.register();
    KP.player.setFit(settings().fit || "auto");
    // A poster that fails to load leaves the gradient and title under it (inline onerror is barred by the CSP).
    document.addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) KP.player.suspend(); else KP.player.restore();
    });
    var a = load('account');
    KP.db.getMeta().then(function (meta) {
      show(a && meta ? 'home' : 'login');
    }, function () { show('login'); });
  }

  return {
    load: load, save: save, esc: esc, account: account, settings: settings, setSetting: setSetting, api: api,
    show: show, push: push, back: back, section: section, info: info, rail: rail, clock: clock, exit: exit, focus: focus, toast: toast, start: start
  };
})();
KP.screens = KP.screens || {};
document.addEventListener('DOMContentLoaded', KP.app.start);
