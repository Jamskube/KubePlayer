// Profiles ("Qui regarde ?") and the parental code. Everything stays on the TV, in localStorage `kp.profiles`:
// { list: [{ id, name, color, avatar, child, lock }], active, next, pin: { salt, hash } | null, locks: { live, vod, series } }.
// Profile 1 is the owner's first profile and keeps the storage names that predate profiles, so existing data is
// its data without any copy. Profile n > 1 reads and writes `kp.p<n>.<key>`, and `p<n>.` before its IndexedDB keys.
// A child profile (child: true) never sees the locked categories, nor a title listed in one of them.
var KP = self.KP || (self.KP = {});
KP.profiles = (function () {
  'use strict';
  var MAX = 5, TRIES = 3, WAIT_MS = 30000;
  var TYPES = ['live', 'vod', 'series'];
  // Per-profile data keys (app.js load/save) and settings (app.js settings/setSetting). The rest stays shared.
  var SCOPED = ['recentLive', 'prevLive', 'liveCustom', 'recentSearches', 'hiddenTitles', 'watched', 'subOffset', 'reminders'];
  var PSET = ['lastLive', 'liveCat'];
  // Pictures in img/avatars/ (see its README); '' shows the initial on the profile's colour.
  var AVATARS = ['renard', 'astronaute', 'chat', 'robot', 'panda', 'dino', 'hibou', 'pieuvre'];
  var COLORS = [['#6f86a8', 'Bleu'], ['#a8786f', 'Brique'], ['#6fa881', 'Vert'], ['#946fa8', 'Mauve'], ['#a89a6f', 'Sable'], ['#6fa3a8', 'Lagon']];

  function getItem(k) { try { return self.localStorage.getItem('kp.' + k); } catch (e) { return null; } }
  function setItem(k, v) { try { self.localStorage.setItem('kp.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function ids(v) { return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'number' || typeof x === 'string'; }) : []; }

  function norm(v) {
    var o = v && typeof v === 'object' ? v : {}, seen = {}, list = [];
    (Array.isArray(o.list) ? o.list : []).forEach(function (p) {
      var id = p && Number(p.id);
      if (!(id > 0) || id % 1 || seen[id]) return;
      seen[id] = true;
      list.push({ id: id, name: String(p.name || 'Profil ' + id).slice(0, 24), color: Number(p.color) % COLORS.length || 0, avatar: AVATARS.indexOf(p.avatar) >= 0 ? p.avatar : '', child: p.child === true, lock: p.lock === true });
    });
    if (!seen[1]) list.unshift({ id: 1, name: 'Principal', color: 0, avatar: '', child: false, lock: false });
    var next = Math.max.apply(null, list.map(function (p) { return p.id + 1; }).concat([Number(o.next) || 0]));
    var pin = o.pin && typeof o.pin.salt === 'string' && typeof o.pin.hash === 'string' ? { salt: o.pin.salt, hash: o.pin.hash } : null;
    var locks = {};
    TYPES.forEach(function (t) { locks[t] = ids(o.locks && o.locks[t]); });
    return { list: list.slice(0, MAX), active: seen[o.active] ? Number(o.active) : 1, next: next, pin: pin, locks: locks };
  }

  // Parsed again only when the stored text changed (a backup restore writes it behind this module's back).
  var rawCache, st = null;
  function state() {
    var raw = getItem('profiles');
    if (!st || raw !== rawCache) { rawCache = raw; st = norm(parse(raw)); }
    return st;
  }
  function write(s) {
    if (!setItem('profiles', s)) return false;
    st = null;
    // New locks or a profile turned child: the locked ids are read now, not when a screen first asks.
    if (KP.db) prepare();
    return true;
  }

  function byId(s, id) { return s.list.filter(function (p) { return p.id === Number(id); })[0] || null; }
  function active() { var s = state(); return byId(s, s.active) || s.list[0]; }
  function list() { return state().list; }

  function keyFor(k, pid) {
    var id = pid == null ? state().active : Number(pid);
    return id === 1 || SCOPED.indexOf(k) < 0 ? k : 'p' + id + '.' + k;
  }
  function dbPrefix(pid) { var id = pid == null ? state().active : Number(pid); return id === 1 ? '' : 'p' + id + '.'; }
  function settingsKey(k, pid) {
    var id = pid == null ? state().active : Number(pid);
    return id === 1 || PSET.indexOf(k) < 0 ? 'settings' : 'p' + id + '.settings';
  }

  function anyLock(s) { return TYPES.some(function (t) { return s.locks[t].length > 0; }); }
  function restricted() { var s = state(); return active().child && anyLock(s); }

  // The settings as the active profile sees them: its own last channel, and for a child the locked categories
  // added to hiddenCats, so every screen that obeys hiddenCats leaves them out.
  function settingsView(raw) {
    var s = state(), p = active(), out = {};
    Object.keys(raw || {}).forEach(function (k) { out[k] = raw[k]; });
    if (p.id !== 1) {
      var own = parse(getItem('p' + p.id + '.settings')) || {};
      PSET.forEach(function (k) { if (own[k] != null) out[k] = own[k]; else delete out[k]; });
    }
    if (p.child && anyLock(s)) {
      var h = out.hiddenCats || {}, m = {};
      Object.keys(h).forEach(function (t) { m[t] = h[t]; });
      TYPES.forEach(function (t) { m[t] = ids(h[t]).concat(s.locks[t]); });
      out.hiddenCats = m;
    }
    return out;
  }

  function create(name) {
    var s = copy(state());
    if (s.list.length >= MAX) return null;
    var used = s.list.map(function (p) { return p.color; }), color = 0;
    while (used.indexOf(color) >= 0 && color < COLORS.length - 1) color++;
    var p = { id: s.next, name: String(name || 'Profil ' + (s.list.length + 1)), color: color, avatar: '', child: false, lock: false };
    s.list.push(p);
    s.next++;
    return write(s) ? p : null;
  }
  function update(id, fields) {
    var s = copy(state()), p = byId(s, id);
    if (!p) return false;
    Object.keys(fields).forEach(function (k) { p[k] = fields[k]; });
    if (p.name != null) p.name = String(p.name).trim().slice(0, 24) || 'Profil ' + p.id;
    return write(s);
  }
  // Profile 1 and the active profile cannot go. Its keys and database entries go with it.
  function remove(id) {
    var s = copy(state());
    id = Number(id);
    if (id === 1 || id === s.active || !byId(s, id)) return false;
    s.list = s.list.filter(function (p) { return p.id !== id; });
    if (!write(s)) return false;
    SCOPED.concat(['settings']).forEach(function (k) { try { self.localStorage.removeItem('kp.p' + id + '.' + k); } catch (e) { /* nothing to free */ } });
    if (KP.db && KP.db.dropPrefix) KP.db.dropPrefix('p' + id + '.').catch(function () { /* orphans only cost space */ });
    return true;
  }
  function activate(id) {
    var s = copy(state());
    if (!byId(s, id)) return false;
    s.active = Number(id);
    unlocked = false;
    return write(s);
  }

  // SHA-256 (FIPS 180-4), synchronous: SubtleCrypto may be missing on older Tizen and is async anyway.
  // The round constants are the fractional parts of the cube roots of the first 64 primes, the initial hash those
  // of the square roots of the first 8.
  var K = null, H0 = null;
  function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
  function constants() {
    K = []; H0 = [];
    for (var n = 2; K.length < 64; n++) {
      var prime = true;
      for (var d = 2; d * d <= n; d++) if (n % d === 0) { prime = false; break; }
      if (!prime) continue;
      if (H0.length < 8) H0.push(frac(Math.sqrt(n)));
      K.push(frac(Math.cbrt(n)));
    }
  }
  function rot(x, n) { return (x >>> n) | (x << (32 - n)); }
  function sha256(text) {
    if (!K) constants();
    var s = unescape(encodeURIComponent(String(text))), n = s.length, blocks = ((n + 8) >> 6) + 1, words = [], i, j;
    for (i = 0; i < blocks * 16; i++) words[i] = 0;
    for (i = 0; i < n; i++) words[i >> 2] |= s.charCodeAt(i) << (24 - (i % 4) * 8);
    words[n >> 2] |= 0x80 << (24 - (n % 4) * 8);
    words[blocks * 16 - 1] = n * 8;
    var h = H0.slice(), w = [];
    for (i = 0; i < words.length; i += 16) {
      var a = h[0], b = h[1], c = h[2], d2 = h[3], e = h[4], f = h[5], g = h[6], k = h[7];
      for (j = 0; j < 64; j++) {
        if (j < 16) w[j] = words[i + j];
        else {
          var x = w[j - 15], y = w[j - 2];
          w[j] = ((rot(x, 7) ^ rot(x, 18) ^ (x >>> 3)) + w[j - 7] + (rot(y, 17) ^ rot(y, 19) ^ (y >>> 10)) + w[j - 16]) | 0;
        }
        var t1 = (k + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + ((e & f) ^ (~e & g)) + K[j] + w[j]) | 0;
        var t2 = ((rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        k = g; g = f; f = e; e = (d2 + t1) | 0; d2 = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h[0] = (h[0] + a) | 0; h[1] = (h[1] + b) | 0; h[2] = (h[2] + c) | 0; h[3] = (h[3] + d2) | 0;
      h[4] = (h[4] + e) | 0; h[5] = (h[5] + f) | 0; h[6] = (h[6] + g) | 0; h[7] = (h[7] + k) | 0;
    }
    return h.map(function (v) { return ('0000000' + (v >>> 0).toString(16)).slice(-8); }).join('');
  }

  function salt() {
    var b = [], c = self.crypto;
    for (var i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
    try { if (c && c.getRandomValues) b = Array.prototype.slice.call(c.getRandomValues(new Uint8Array(16))); } catch (e) { /* Math.random above */ }
    return b.map(function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
  }
  // ponytail: 4 digits are 10,000 tries offline whatever the hash; the salt only stops a lookup table. The hash
  // is a secret in backups for that reason.
  function hashPin(sl, pin) { return sha256(sl + ':' + pin); }
  function validPin(pin) { return /^\d{4}$/.test(String(pin)); }

  function hasPin() { return !!state().pin; }
  function setPin(pin) {
    if (!validPin(pin)) return false;
    var s = copy(state()), sl = salt();
    s.pin = { salt: sl, hash: hashPin(sl, pin) };
    return write(s);
  }
  // Without a code nothing can be locked, so the locks and the profile locks go with it.
  function clearPin() {
    var s = copy(state());
    s.pin = null;
    TYPES.forEach(function (t) { s.locks[t] = []; });
    s.list.forEach(function (p) { p.lock = false; });
    return write(s);
  }

  // Three wrong codes in a row: 30 s before the next try. In memory: restarting the app takes longer than that.
  var tries = { n: 0, until: 0 };
  // { ok: true } | { ok: false, left: tries before the wait } | { ok: false, wait: seconds }.
  function check(pin, now) {
    var t = now == null ? Date.now() : now, p = state().pin;
    if (t < tries.until) return { ok: false, wait: Math.ceil((tries.until - t) / 1000) };
    if (!p || hashPin(p.salt, pin) === p.hash) { tries.n = 0; return { ok: true }; }
    if (++tries.n >= TRIES) { tries.n = 0; tries.until = t + WAIT_MS; return { ok: false, wait: WAIT_MS / 1000 }; }
    return { ok: false, left: TRIES - tries.n };
  }

  // Managing profiles asks for the code once; leaving the Profils section or switching profile asks again.
  var unlocked = false;
  function relock() { unlocked = false; }
  function requirePin(fn, title) {
    if (!hasPin() || unlocked) { fn(); return; }
    KP.app.push('pin', { title: title || 'Code parental', check: check, done: function () { unlocked = true; fn(); } });
  }

  function locked(type) { return state().locks[type] || []; }
  function toggleLock(type, id) {
    var s = copy(state()), l = s.locks[type];
    if (!l) return false;
    var i = l.map(String).indexOf(String(id));
    if (i >= 0) l.splice(i, 1); else l.push(id);
    return write(s);
  }

  // Ids listed in a locked category, per type, read once per (child, locks) state. The promise is memoised.
  var memo = null, blocked = null;
  function prepare() {
    var s = state(), sig = JSON.stringify([active().id, restricted(), s.locks]);
    // A sync changes meta.at and maybe what the locked categories hold.
    return KP.db.getMeta().then(function (meta) { return meta ? meta.at : null; }, function () { return null; }).then(function (at) {
      if (memo && memo.sig === sig && memo.at === at) return memo.p;
      var m = { sig: sig, at: at };
      memo = m;
      blocked = null;
      m.p = !restricted() ? Promise.resolve() : Promise.all(TYPES.map(function (t) {
        return Promise.all(s.locks[t].map(function (c) { return KP.db.getItems(t, c); })).then(function (lists) {
          var set = {};
          lists.forEach(function (l) { (l || []).forEach(function (it) { set[String(it.id)] = true; }); });
          return set;
        });
      })).then(function (sets) {
        if (memo === m) blocked = { live: sets[0], vod: sets[1], series: sets[2] };
      }, function () { if (memo === m) memo = null; });
      return m.p;
    });
  }

  // The guard before showing or opening content. kind: 'live' | 'replay' | 'vod' | 'series' | 'episode';
  // item: the channel or title, or a watch-screen argument ({ list, index } for live, { id: seriesId, seriesId } for an
  // episode). No category is needed: the id is looked up in the locked ids read once by prepare().
  // Until the locked ids are read, a restricted profile gets false: it fails closed.
  function allowed(kind, item) {
    if (!restricted() || !item) return true;
    var it = item.list ? item.list[item.index] : item, type = kind === 'replay' ? 'live' : kind === 'episode' ? 'series' : kind;
    if (!it || TYPES.indexOf(type) < 0) return true;
    var id = kind === 'episode' ? (it.seriesId != null ? it.seriesId : item.seriesId) : it.id;
    if (it.cat != null && kind !== 'episode' && locked(type).map(String).indexOf(String(it.cat)) >= 0) return false;
    // An episode whose series is unknown cannot be checked: refused, like everything not yet read.
    if (id == null) return false;
    var s = state();
    if (!memo || memo.sig !== JSON.stringify([active().id, true, s.locks]) || !blocked) { prepare(); return false; }
    return !blocked[type][String(id)];
  }
  function filter(kind, items) {
    return restricted() ? (items || []).filter(function (it) { return allowed(kind, it); }) : items;
  }

  function color(p) { return (COLORS[p && p.color] || COLORS[0])[0]; }
  function avatarUrl(name) { return name ? 'img/avatars/' + name + '.jpg' : ''; }
  function isChild() { return active().child; }

  // Whether opening profile id asks for the code. A protected profile always does; with a child profile in the
  // house, so does every adult profile chosen at start, or left to from a child profile, or a child could just
  // pick an adult profile.
  function needsPin(id, atStart) {
    var s = state(), p = byId(s, id);
    if (!s.pin || !p || p.child) return false;
    if (p.lock) return true;
    if (atStart) return s.list.some(function (x) { return x.child; });
    return active().child && p.id !== active().id;
  }

  return {
    MAX: MAX, SCOPED: SCOPED, PSET: PSET, COLORS: COLORS, AVATARS: AVATARS, avatarUrl: avatarUrl,
    state: state, list: list, active: active, keyFor: keyFor, dbPrefix: dbPrefix, settingsKey: settingsKey, settingsView: settingsView,
    create: create, update: update, remove: remove, activate: activate, color: color,
    sha256: sha256, hashPin: hashPin, validPin: validPin, hasPin: hasPin, setPin: setPin, clearPin: clearPin, check: check,
    requirePin: requirePin, relock: relock, locked: locked, toggleLock: toggleLock, restricted: restricted,
    prepare: prepare, allowed: allowed, filter: filter, isChild: isChild, needsPin: needsPin
  };
})();
