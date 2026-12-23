var KP = self.KP || (self.KP = {});
// Backup and restore (Réglages > Système): settings, the account without its password, favourites, resume entries
// and the small data keys of docs/sprints/orchestration-parity.md, in one JSON file.
KP.backup = (function () {
  'use strict';
  var VERSION = 1, APP = 'KubePlayer';
  var DATA_KEYS = ['recentLive', 'prevLive', 'reminders', 'liveCustom', 'recentSearches', 'watchlist', 'watched', 'subOffset'];
  var FILE = 'kubeplayer-sauvegarde.json', DIR = 'downloads';

  function copy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  // Settings that only travel when the owner asks for the secrets.
  var SECRET_SETTINGS = ['tmdbKey', 'omdbKey', 'osKey', 'simklClient', 'simklToken'];
  // A data key of profile n > 1 is `p<n>.<key>` (profiles.js), its own settings `p<n>.settings`.
  var PROFILE_KEY = /^p(\d+)\.(.+)$/;
  function dataBase(k) {
    var m = PROFILE_KEY.exec(k);
    if (!m) return k;
    if (!(Number(m[1]) > 1)) return null;
    return m[2] === 'settings' ? 'psettings' : m[2];
  }

  // state: { settings, account, profiles, data: { key: value }, favs: { key: value }, resume: { key: value } }.
  // Without `secrets` the Xtream password, the TMDB, OMDb and OpenSubtitles keys, the Simkl client id and token and the parental code's hash stay out.
  function pack(state, secrets, now) {
    var settings = copy(state.settings) || {}, account = copy(state.account) || null, profiles = copy(state.profiles) || null, data = {};
    if (!secrets) {
      SECRET_SETTINGS.forEach(function (k) { delete settings[k]; });
      if (account) delete account.pass;
      if (profiles) delete profiles.pin;
    }
    Object.keys(state.data || {}).forEach(function (k) {
      if (state.data[k] != null && DATA_TYPES[dataBase(k)]) data[k] = copy(state.data[k]);
    });
    return { app: APP, v: VERSION, at: now, secrets: !!secrets, settings: settings, account: account, profiles: profiles, data: data,
      favs: copy(state.favs) || {}, resume: copy(state.resume) || {} };
  }

  function isObj(v) { return v != null && typeof v === 'object' && !Array.isArray(v); }
  function kind(v) { return Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v; }

  // Types from the contract table (docs/sprints/orchestration-parity.md) plus the settings that predate it.
  // A value of another type, or a key not listed, is not restored.
  var SETTING_TYPES = {
    autoNext: 'boolean', hideSpoilers: 'boolean', audioLang: 'string', clockOSD: 'boolean', reconnect: 'boolean', skipIntro: 'string',
    subStyle: 'object', audioBoost: 'boolean', epgOffsetMin: 'number', hiddenCats: 'object', startLast: 'string',
    tmdbKey: 'string', omdbKey: 'string',
    fit: 'string', home: 'object', rotate: 'boolean', showAdult: 'boolean', langs: 'array', countries: 'array', lastLive: 'number string', liveCat: 'number string',
    qualityCap: 'string', osKey: 'string', osLang: 'string', simklClient: 'string', simklToken: 'string'
  };
  var DATA_TYPES = {
    recentLive: 'array', prevLive: 'number string', reminders: 'array', liveCustom: 'object', recentSearches: 'array',
    watchlist: 'object', watched: 'object', subOffset: 'object', psettings: 'object'
  };
  var PSETTING_TYPES = { lastLive: 'number string', liveCat: 'number string' };
  var STORE_KEY = /^(p\d+\.)?(live|vod|series|episode|next):./, OTHER = /^p\d+\./;

  function typed(src, types) {
    var out = {};
    if (!isObj(src)) return out;
    Object.keys(types).forEach(function (k) {
      if (src[k] != null && types[k].split(' ').indexOf(kind(src[k])) >= 0) out[k] = copy(src[k]);
    });
    return out;
  }
  // Data keys, profile ones included, each checked against the type of its base key.
  function typedData(src) {
    var out = {};
    if (!isObj(src)) return out;
    Object.keys(src).forEach(function (k) {
      var base = dataBase(k), t = DATA_TYPES[base], v = src[k];
      if (k === 'psettings' || !t || v == null || t.split(' ').indexOf(kind(v)) < 0) return;
      out[k] = base === 'psettings' ? typed(v, PSETTING_TYPES) : copy(v);
    });
    return out;
  }
  // The profiles object; its own checks are profiles.js norm() when read. Without the code's hash in the file
  // the code on the TV stays, and the profile in use stays when the backup has it.
  function typedProfiles(p, cur) {
    if (!isObj(p) || !Array.isArray(p.list)) return null;
    var out = copy(p), c = cur || {};
    if (!isObj(out.pin)) out.pin = c.pin || null;
    if (c.active != null && out.list.some(function (x) { return x && Number(x.id) === Number(c.active); })) out.active = c.active;
    return out;
  }
  function entries(src) {
    var out = {};
    if (!isObj(src)) return out;
    Object.keys(src).forEach(function (k) { if (STORE_KEY.test(k) && isObj(src[k])) out[k] = copy(src[k]); });
    return out;
  }

  // Checks a parsed backup and returns what to write. `current` is the state on the TV now: a backup made without
  // secrets keeps the TMDB key and the account already there. Throws an Error with a French message when invalid.
  function unpack(b, current) {
    if (!isObj(b) || b.app !== APP) throw new Error('Ce fichier n’est pas une sauvegarde KubePlayer.');
    if (b.v > VERSION) throw new Error('Sauvegarde d’une version plus récente de KubePlayer.');
    var cur = current || {}, settings = typed(b.settings, SETTING_TYPES);
    var curSettings = cur.settings || {};
    SECRET_SETTINGS.forEach(function (k) { if (settings[k] == null && curSettings[k]) settings[k] = curSettings[k]; });
    var a = b.account, account = isObj(a) && typeof a.user === 'string' && a.user && typeof a.pass === 'string' && typeof a.server === 'string'
      ? { server: a.server, user: a.user, pass: a.pass, resolved: typeof a.resolved === 'string' ? a.resolved : undefined } : null;
    return { at: typeof b.at === 'number' ? b.at : 0, settings: settings, account: account, profiles: typedProfiles(b.profiles, cur.profiles),
      data: typedData(b.data), favs: entries(b.favs), resume: entries(b.resume) };
  }

  // True when restoring `u` puts another Xtream account in place, whose catalogue must be synced again.
  function accountChanges(u, current) {
    var c = current || {};
    return !!u.account && (u.account.user !== c.user || String(u.account.resolved || u.account.server) !== String(c.resolved || c.server));
  }

  // Raw store contents { key: value } through the database KP.db opens; KP.db has no bulk API for these.
  function readStore(db, name) {
    return new Promise(function (resolve, reject) {
      var out = {}, c = db.transaction([name], 'readonly').objectStore(name).openCursor();
      c.onsuccess = function () {
        var cur = c.result;
        if (!cur) { resolve(out); return; }
        out[cur.key] = cur.value;
        cur.continue();
      };
      c.onerror = function () { reject(c.error); };
    });
  }
  // firstOnly: only profile 1's entries are replaced, the `p<n>.` ones of the other profiles stay.
  function replaceStores(db, stores, firstOnly) {
    return new Promise(function (resolve, reject) {
      var names = Object.keys(stores), t = db.transaction(names, 'readwrite');
      names.forEach(function (n) {
        var s = t.objectStore(n);
        function put() {
          Object.keys(stores[n]).forEach(function (k) { if (!firstOnly || !OTHER.test(k)) s.put(stores[n][k], k); });
        }
        if (!firstOnly) { s.clear(); put(); return; }
        var c = s.openCursor();
        c.onsuccess = function () {
          var cur = c.result;
          if (!cur) { put(); return; }
          if (!OTHER.test(String(cur.key))) cur.delete();
          cur.continue();
        };
      });
      t.oncomplete = function () { resolve(); };
      t.onabort = t.onerror = function () { reject(t.error || new Error('écriture annulée')); };
    });
  }

  // Every profile's data, read under its stored names whichever profile is in use (A.load raw).
  function collect() {
    var A = KP.app, data = {}, P = KP.profiles;
    DATA_KEYS.forEach(function (k) { data[k] = A.load(k, true); });
    if (P) P.list().forEach(function (p) {
      if (p.id === 1) return;
      P.SCOPED.forEach(function (k) { data[P.keyFor(k, p.id)] = A.load(P.keyFor(k, p.id), true); });
      data['p' + p.id + '.settings'] = A.load('p' + p.id + '.settings', true);
    });
    return KP.db.open().then(function (db) {
      return Promise.all([readStore(db, 'favs'), readStore(db, 'resume')]);
    }).then(function (r) {
      return { settings: A.load('settings', true) || {}, account: A.load('account', true), profiles: A.load('profiles', true),
        data: data, favs: r[0], resume: r[1] };
    });
  }

  // IndexedDB first, in one transaction: if it fails nothing else has changed. Then localStorage, where a refused
  // write rejects so nothing claims success. A backup made before profiles (no `profiles`) restores profile 1 only.
  function apply(u) {
    var A = KP.app;
    return KP.db.open().then(function (db) { return replaceStores(db, { favs: u.favs, resume: u.resume }, !u.profiles); }).then(function () {
      var ok = A.save('settings', u.settings, true);
      if (u.account) ok = A.save('account', u.account, true) && ok;
      if (u.profiles) ok = A.save('profiles', u.profiles, true) && ok;
      Object.keys(u.data).forEach(function (k) { ok = A.save(k, u.data[k], true) && ok; });
      if (!ok) throw new Error('Mémoire du téléviseur pleine : réglages restaurés en partie.');
      return true;
    });
  }

  function fs() { var t = self.tizen; return t && t.filesystem && t.filesystem.openFile ? t.filesystem : null; }

  // Tizen: the file in the TV's downloads. Resolves a description of where it went, or 'none' without a file API.
  function writeFile(text) {
    var f = fs();
    if (f) {
      try {
        var h = f.openFile(DIR + '/' + FILE, 'w');
        h.writeString(text);
        h.close();
        return Promise.resolve('tizen');
      } catch (e) { return Promise.reject(new Error('Écriture impossible dans Téléchargements : ' + (e.message || e.name))); }
    }
    if (self.document && self.Blob && self.URL && URL.createObjectURL) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
      a.download = FILE;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 10000);
      return Promise.resolve('download');
    }
    return Promise.resolve('none');
  }

  // Tizen: reads the downloads file. Chrome: asks for a file through a file input.
  function readFile() {
    var f = fs();
    if (f) {
      try {
        var h = f.openFile(DIR + '/' + FILE, 'r'), text = h.readString();
        h.close();
        return Promise.resolve(text);
      } catch (e) { return Promise.reject(new Error('Aucune sauvegarde dans Téléchargements (' + FILE + ').')); }
    }
    return new Promise(function (resolve, reject) {
      var input = document.createElement('input');
      input.type = 'file';
      input.accept = '.json,application/json';
      input.onchange = function () {
        var file = input.files && input.files[0];
        if (!file) { reject(new Error('Aucun fichier choisi.')); return; }
        var r = new FileReader();
        r.onload = function () { resolve(String(r.result)); };
        r.onerror = function () { reject(new Error('Lecture du fichier impossible.')); };
        r.readAsText(file);
      };
      input.click();
    });
  }

  return { pack: pack, unpack: unpack, accountChanges: accountChanges, collect: collect, apply: apply, writeFile: writeFile, readFile: readFile,
    DATA_KEYS: DATA_KEYS, FILE: FILE };
})();
