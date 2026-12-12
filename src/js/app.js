var KP = self.KP || (self.KP = {});
KP.app = (function () {
  'use strict';

  var IME_DONE = 65376, IME_CANCEL = 65385;
  var stack = [], root, toastEl, toastTimer;

  // The keys of profiles.js SCOPED belong to the active profile; `raw` reads or writes the name as given.
  function name(k, raw) { return raw || !KP.profiles ? k : KP.profiles.keyFor(k); }
  function load(k, raw) {
    try { return JSON.parse(localStorage.getItem('kp.' + name(k, raw))); } catch (e) { return null; }
  }
  function save(k, v, raw) {
    try { localStorage.setItem('kp.' + name(k, raw), JSON.stringify(v)); return true; } catch (e) { return false; }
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
  // As the active profile sees them (profiles.js settingsView); a write goes to the stored object, never the view.
  function settings() { var s = load('settings') || {}; return KP.profiles ? KP.profiles.settingsView(s) : s; }
  // The countries whose channels are downloaded (the owner's choice, 2026-12-05: French and Belgian, others on demand).
  function liveCountries() { return settings().countries || ['France', 'Belgique']; }
  function setSetting(k, v) {
    var where = KP.profiles ? KP.profiles.settingsKey(k) : 'settings', s = load(where) || {};
    s[k] = v;
    return save(where, s);
  }

  // A panel that says it is busy (429, or nginx's 502/503/504) is asked again after a short pause, as the sync does
  // with longer ones: a series page said « Aucun épisode disponible » on a throttled panel (2026-12-05).
  var BUSY = { 429: 1, 502: 1, 503: 1, 504: 1 }, BUSY_WAIT = [2000, 5000];
  function api(action, params, tries) {
    var a = account();
    tries = tries || 0;
    if (!a) return Promise.reject(new Error('aucun compte'));
    return fetch(KP.xtream.apiUrl(a, action, params)).then(function (r) {
      if (BUSY[r.status] && tries < BUSY_WAIT.length) {
        var after = Number(r.headers && r.headers.get('retry-after')) * 1000;
        return new Promise(function (ok) { setTimeout(ok, after > 0 ? Math.min(after, 10000) : BUSY_WAIT[tries]); })
          .then(function () { return api(action, params, tries + 1); });
      }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  // Screens are factories returning { el, key(action, event) -> handled, enter(), leave() }.
  // Only the top screen is in the DOM; the ones below keep their state for when Back returns to them.
  // Every (re)insertion replays the .kp-in fade; Back drops the leaving screen at once (a reverse fade would
  // keep two screens painted for its whole length).
  function mount(s) {
    root.innerHTML = '';
    s.el.classList.add('kp-in');
    root.appendChild(s.el);
    if (s.enter) s.enter();
  }
  function unmountTop() {
    var top = stack[stack.length - 1];
    if (top && top.scroll) top.scroll.cancel();
    if (KP.scroll) KP.scroll.stopMeter();
    if (top && top.leave) top.leave();
    // An unfinished hold dies with its screen; KP.ui.busy() still swallows OK until it is released.
    if (KP.ui) KP.ui.cancel();
  }
  function show(name, arg) {
    while (stack.length) { unmountTop(); stack.pop(); }
    push(name, arg);
  }
  function push(name, arg) {
    unmountTop();
    var s = KP.screens[name](arg);
    if (stack.length && (name === 'film' || name === 'serie')) {
      KP.catlib.carryArt(stack[stack.length - 1].el, s.el, name === 'film' ? 'vod' : 'series', arg);
    }
    s.name = name;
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
  // A modal question over the current screen. The focus starts on the first (harmless) button; Back answers -1.
  // A second question while one is open waits for it.
  var quit = null, asks = [];
  function ask(title, sub, labels, done) {
    if (quit) { asks.push([title, sub, labels, done]); return; }
    quit = { el: document.createElement('div'), i: 0, n: labels.length, done: done };
    quit.el.className = 'quit';
    quit.el.innerHTML = '<div class="quit-box glass-menu"><h2>' + esc(title) + '</h2>' + (sub ? '<p class="c2 quit-sub">' + esc(sub) + '</p>' : '') +
      '<div class="quit-acts">' + labels.map(function (l) { return '<button class="btn">' + esc(l) + '</button>'; }).join('') + '</div></div>';
    document.body.appendChild(quit.el);
    focus(quit.el.querySelectorAll('.btn'), 0);
  }
  function quitKey(act) {
    // ▲ ▼ page through a long text (the backup shown for copying).
    var sub = quit.el.querySelector('.quit-sub');
    if (sub && (act === 'up' || act === 'down')) { sub.scrollTop += (act === 'up' ? -1 : 1) * (sub.clientHeight - 72); return; }
    if (act === 'left' || act === 'right') { quit.i = Math.max(0, Math.min(quit.n - 1, quit.i + (act === 'left' ? -1 : 1))); focus(quit.el.querySelectorAll('.btn'), quit.i); return; }
    if (act !== 'enter' && act !== 'back') return;
    var q = quit;
    document.body.removeChild(q.el);
    quit = null;
    if (q.done) q.done(act === 'enter' ? q.i : -1);
    if (!quit && asks.length) ask.apply(null, asks.shift());
  }
  // Back on the bottom screen asks before closing the app; a stray OK or Back again stays.
  function askExit() {
    ask('Quitter KubePlayer ?', '', ['Rester', 'Quitter'], function (i) { if (i === 1) exit(); });
  }
  function exit() {
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* Chrome: nothing to close */ }
  }

  // Plot, genre, duration, cast and backdrop are not in the synced lists: one API call per title shown, kept in memory.
  var infoCache = new Map(), INFO_LIMIT = 24, positions = {};
  // Keep only small navigation markers, never a screen or its catalogue. Capture the profile on entry.
  function position(section) {
    var key = (KP.profiles ? KP.profiles.active().id : 1) + ':' + section;
    return positions[key] || (positions[key] = {});
  }
  function resetCatalog() {
    positions = {};
    infoCache.clear();
    KP.liveEpg.clear();
  }
  function info(type, id, raw) {
    var k = type + ':' + id;
    var entry = infoCache.get(k);
    if (entry) infoCache.delete(k);
    else {
      entry = {};
      entry.raw = (type === 'vod' ? api('get_vod_info', { vod_id: id }) : api('get_series_info', { series_id: id }))
        .then(function (r) { return r || {}; }, function () {
          if (infoCache.get(k) === entry) infoCache.delete(k);
          return {};
        });
    }
    infoCache.set(k, entry);
    if (infoCache.size > INFO_LIMIT) infoCache.delete(infoCache.keys().next().value);
    // A backdrop delivered by the panel can be drawn while the optional TMDB lookup is still pending.
    if (raw) return entry.raw;
    if (!entry.full) entry.full = entry.raw.then(function (r) { return withTmdb(type, r); });
    return entry.full;
  }
  // A panel that gives no TMDB id (the second panel's series): TMDB is searched by title and year, into info.tmdb,
  // so the fiche, OpenSubtitles and the intro skip find the title as before.
  function withTmdb(type, r) {
    var inf = r.info;
    if (!inf || typeof inf !== 'object' || Array.isArray(inf) || KP.xtream.tmdbOf(inf) || !KP.tmdb.enabled()) return r;
    var n = KP.fmt.title(inf.name);
    var year = n.year || String(inf.releaseDate || inf.releasedate || '').slice(0, 4);
    return KP.tmdb.find(type, n.title, /^\d{4}$/.test(year) ? year : '').then(function (t) {
      if (t) inf.tmdb = t;
      return r;
    }, function () { return r; });
  }

  var RAIL = [
    // From two profiles on: the one watching (railWho), alone on top; OK opens « Qui regarde ? ».
    { id: 'who', label: 'Changer de profil', scr: 'profiles', go: function () { push('profiles'); } },
    { id: 'search', label: 'Recherche', icon: 'search', go: function () { section('search'); } },
    { id: 'home', label: 'Accueil', icon: 'home', go: function () { section('home'); } },
    { id: 'discover', label: 'Découvrir', icon: 'discover', go: function () { section('discover'); } },
    { id: 'favorites', label: 'Favoris', icon: 'fav', go: function () { section('favorites'); } },
    { id: 'live', label: 'Direct', icon: 'live', go: function () { section('live'); } },
    { id: 'vod', label: 'Films', icon: 'films', scr: 'catalog', go: function () { section('catalog', { type: 'vod' }); } },
    { id: 'series', label: 'Séries', icon: 'series', scr: 'catalog', go: function () { section('catalog', { type: 'series' }); } },
    // The whole catalogue again, new films and their posters included, with the languages and countries of Réglages;
    // or the films or the series alone, the rest of the catalogue staying as it is (the owner's ask, 2026-12-09).
    { id: 'sync', label: 'Synchroniser', icon: 'sync', go: function () {
      ask('Que synchroniser ?', 'Tout reprend aussi les chaînes. Films ou Séries seuls : plus rapide, le reste du catalogue est gardé.', ['Tout', 'Films', 'Séries'], function (i) {
        if (i >= 0) push('sync', { langs: settings().langs || ['fr'], again: true, types: [null, ['vod'], ['series']][i] });
      });
    } },
    { id: 'settings', label: 'Réglages', icon: 'settings', go: function () { push('settings'); } }
  ];
  // Copy of the app.css rail rules (.rail padding and gap, .ri height, Réglages margin). The puck is placed
  // from them, not from offsetTop: a screen paints before it is in the DOM, and a puck at 0 would slide on first open.
  var RAIL_PX = { pad: 12, item: 64, gap: 8, low: 16 };
  // From two profiles on, the rail shows the one watching.
  function railWho() {
    var P = KP.profiles;
    return P && KP.screens.profiles && P.list().length > 1 ? P.active() : null;
  }
  // The side rail shared by the main sections. key() handles up/down/enter while the rail has focus.
  function rail(active) {
    var cur = 0, who = null, whoSig = '';
    function items() { return who ? RAIL : RAIL.filter(function (r) { return r.id !== 'who'; }); }
    items().forEach(function (r, i) { if (r.id === active) cur = i; });
    // Réglages can add, rename or remove a profile while this screen waits under it: checked on every paint, the
    // button is rewritten only when what it shows changed, and the focus stays on the same entry.
    function syncWho(root) {
      var p = railWho(), sig = p ? [p.id, p.name, p.avatar, p.color].join('|') : '';
      if (sig === whoSig) return;
      var was = items()[cur], btn = root.querySelector('.ri.ri-who');
      who = p;
      whoSig = sig;
      btn.hidden = !p;
      // paint() marks visible entries only: a hidden button would keep an old focus.
      if (!p) btn.classList.remove('focus');
      if (p) {
        var P = KP.profiles;
        btn.setAttribute('aria-label', 'Profil ' + p.name + ', changer de profil');
        btn.innerHTML = '<span class="ri-av" style="' + (p.avatar ? 'background-image:url(' + P.avatarUrl(p.avatar) + ')">' :
          'background-color:' + P.color(p) + '">' + esc(p.name.charAt(0).toUpperCase())) + '</span><span class="rl glass">' + esc(p.name) + '</span>';
      }
      var k = items().indexOf(was);
      cur = k >= 0 ? k : Math.min(cur, items().length - 1);
    }
    // Icons only at rest; with the focus the rail widens over a dark veil and names each section. The profile sits
    // apart in the top-left corner, first in the focus order: ▲ from Recherche reaches it.
    var html = '<div class="rail-veil" aria-hidden="true"></div><button class="ri ri-who glass" hidden></button>' +
      '<nav class="rail glass" aria-label="Navigation principale"><span class="rail-puck"></span>' + RAIL.filter(function (r) { return r.id !== 'who'; }).map(function (r) {
      return '<button class="ri' + (r.id === active ? ' on' : '') + '" aria-label="' + r.label + '">' + KP.icons[r.icon] + '<span class="rl">' + r.label + '</span></button>';
    }).join('') + '</nav>';
    return {
      html: html,
      paint: function (root, focused) {
        syncWho(root);
        // Réglages stands apart at the bottom by RAIL_PX.low; the profile is outside the rail (no puck under it).
        var last = items().length - 1, onWho = !!who && cur === 0;
        focus(root.querySelectorAll('.ri:not([hidden])'), focused ? cur : -1);
        var y = RAIL_PX.pad + Math.max(0, cur - (who ? 1 : 0)) * (RAIL_PX.item + RAIL_PX.gap) + (cur === last ? RAIL_PX.low : 0);
        root.querySelector('.rail-puck').style.transform = 'translateY(' + y + 'px)';
        root.querySelector('.rail').classList.toggle('open', focused);
        root.querySelector('.rail').classList.toggle('on-who', onWho);
        root.querySelector('.rail-veil').classList.toggle('open', focused);
      },
      key: function (act) {
        var list = items(), r = list[cur];
        if (act === 'up') cur = Math.max(0, cur - 1);
        else if (act === 'down') cur = Math.min(list.length - 1, cur + 1);
        else if (act === 'enter') {
          if (r.id === active) return 'leave';
          if (!KP.screens[r.scr || r.id]) toast('L’écran « ' + r.label + ' » arrive bientôt.');
          else r.go();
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

  // Long enough to read: 3 s plus 40 ms per character, 8 s at most.
  function toastMs(msg, title) { return Math.min(8000, 3000 + 40 * (String(msg || '').length + String(title || '').length)); }
  // toast(msg) or toast(msg, { title, icon, ms }): the notification card; `icon` names a KP.icons entry, `ms` overrides
  // the display time (a reminder stays up long enough to press OK).
  function toast(msg, o) {
    o = o || {};
    var ic = o.icon && KP.icons[o.icon];
    toastEl.innerHTML = (ic ? '<span class="kp-note-ic">' + ic + '</span>' : '') + '<div class="kp-note-tx">' +
      (o.title ? '<div class="kp-note-tl"><b>' + esc(o.title) + '</b><span>maintenant</span></div>' : '') +
      '<div class="kp-note-ms">' + esc(msg) + '</div></div>';
    // The toast is blurred glass in the clock's spot: the clock steps aside so the screen keeps two blurs.
    toastEl.classList.add('on');
    document.body.classList.add('toasting');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('on');
      document.body.classList.remove('toasting');
    }, o.ms || toastMs(msg, o.title));
  }
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.classList.remove('on');
    document.body.classList.remove('toasting');
  }

  // Colour buttons that open a section from anywhere (red, favourites, depends on the screen). Screens that use a
  // colour key themselves list it in `colors` on their screen object; OWN covers the screens that predate that.
  var COLOR_GO = {
    green: function () { section('search'); },
    yellow: function () { section('live'); },
    blue: function () { push('settings'); }
  };
  var ALL = ['red', 'green', 'yellow', 'blue'];
  var OWN = { login: ALL, langs: ALL, sync: ALL, watch: ALL, trailer: ALL, live: ['red', 'green'] };
  function colorShortcut(top, act) {
    if (!COLOR_GO[act] || !top) return false;
    var own = top.colors || OWN[top.name] || [];
    if (own.indexOf(act) >= 0) return false;
    if (top.name === { green: 'search', yellow: 'live', blue: 'settings' }[act]) return true;
    COLOR_GO[act]();
    return true;
  }

  function onKey(e) {
    var top = stack[stack.length - 1];
    if (KP.sys) KP.sys.touch();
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
    if (act === 'enter' && KP.ui && KP.ui.busy()) return;    // OK repeats of a hold (ui.js)
    if (quit) { quitKey(act); return; }
    if (colorShortcut(top, act)) return;
    var timing = top.scroll && KP.scroll.enabled() && KP.scroll.arrows(act);
    var start = timing ? performance.now() : 0;
    if (top.scroll) top.scroll.press(act, e);
    if (top.key(act, e) === false && act === 'back') back();
    if (timing && top === stack[stack.length - 1]) KP.scroll.sample(start);
  }
  // A held key repeats keydown and ends with one keyup: KP.ui.hold, then the top screen's optional release().
  // A release may come with no matching press (its keydown went to another screen or a question).
  function onKeyUp(e) {
    var top = stack[stack.length - 1], act = KP.keys.action(e);
    if (!act || (document.activeElement && document.activeElement.tagName === 'INPUT')) return;
    if (top && top.scroll) top.scroll.release(act);
    if (KP.ui) KP.ui.release(act);
    if (top && top.release && !quit) top.release(act, e);
  }

  function start() {
    root = document.getElementById('app');
    toastEl = document.getElementById('toast');
    toastEl.classList.add('glass');
    KP.keys.register();
    KP.player.setFit(settings().fit || "auto");
    // A poster that fails to load leaves the gradient and title under it (inline onerror is barred by the CSP).
    document.addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) KP.player.suspend();
      else KP.player.restore();
    });
    var a = load('account');
    // The hooks run even when the first screen throws; that error still reaches the error log.
    function hooks(meta) {
      try { if (KP.sys) KP.sys.boot(meta); } finally { if (KP.reminders) KP.reminders.start(); }
    }
    KP.db.getMeta().then(function (meta) {
      var P = KP.profiles;
      if (!(a && meta)) { try { show('login'); } finally { hooks(null); } return; }
      function home() { try { show('home'); } finally { hooks(meta); } }
      // "Qui regarde ?" only once a second profile exists; the start-up checks wait for the choice.
      if (P && P.list().length > 1 && KP.screens.profiles) show('profiles', { start: true, done: home });
      else (P ? P.prepare() : Promise.resolve()).then(home, home);
    }, function () {
      try { show('login'); } finally { hooks(null); }
    });
  }

  return {
    load: load, save: save, esc: esc, account: account, settings: settings, liveCountries: liveCountries, setSetting: setSetting, api: api,
    ask: ask, colorShortcut: colorShortcut, stackNames: function () { return stack.map(function (s) { return s.name; }); }, show: show, push: push, back: back, section: section, position: position, info: info, resetCatalog: resetCatalog, rail: rail, clock: clock, exit: exit, focus: focus, toast: toast, toastMs: toastMs, hideToast: hideToast, start: start
  };
})();
KP.screens = KP.screens || {};
document.addEventListener('DOMContentLoaded', KP.app.start);
