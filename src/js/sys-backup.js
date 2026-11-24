var KP = self.KP || (self.KP = {});
// Backup and restore (Réglages > Système): settings, the account without its password, favourites, resume entries
// and the small data keys of docs/sprints/orchestration-parity.md, in one JSON file.
KP.backup = (function () {
  'use strict';
  var VERSION = 1, APP = 'KubePlayer';
  var DATA_KEYS = ['recentLive', 'prevLive', 'reminders', 'liveCustom', 'recentSearches', 'hiddenTitles', 'watched', 'subOffset'];
  var FILE = 'kubeplayer-sauvegarde.json', DIR = 'downloads';

  function copy(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  // state: { settings, account, data: { key: value }, favs: { key: value }, resume: { key: value } }.
  // Without `secrets` the Xtream password and the TMDB key stay out of the file.
  function pack(state, secrets, now) {
    var settings = copy(state.settings) || {}, account = copy(state.account) || null, data = {};
    if (!secrets) {
      delete settings.tmdbKey;
      if (account) delete account.pass;
    }
    DATA_KEYS.forEach(function (k) { if (state.data && state.data[k] != null) data[k] = copy(state.data[k]); });
    return { app: APP, v: VERSION, at: now, secrets: !!secrets, settings: settings, account: account, data: data,
      favs: copy(state.favs) || {}, resume: copy(state.resume) || {} };
  }

  function isObj(v) { return v != null && typeof v === 'object' && !Array.isArray(v); }

  // Checks a parsed backup and returns what to write. `current` is the state on the TV now: a backup made without
  // secrets keeps the TMDB key and the account already there. Throws an Error with a French message when invalid.
  function unpack(b, current) {
    if (!isObj(b) || b.app !== APP) throw new Error('Ce fichier n’est pas une sauvegarde KubePlayer.');
    if (b.v > VERSION) throw new Error('Sauvegarde d’une version plus récente de KubePlayer.');
    var cur = current || {}, settings = isObj(b.settings) ? copy(b.settings) : {};
    var curSettings = cur.settings || {};
    if (settings.tmdbKey == null && curSettings.tmdbKey) settings.tmdbKey = curSettings.tmdbKey;
    var account = isObj(b.account) && b.account.user && b.account.pass ? copy(b.account) : null;
    var data = {};
    DATA_KEYS.forEach(function (k) { if (isObj(b.data) && b.data[k] != null) data[k] = copy(b.data[k]); });
    return { at: b.at, settings: settings, account: account, data: data,
      favs: isObj(b.favs) ? copy(b.favs) : {}, resume: isObj(b.resume) ? copy(b.resume) : {} };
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
  function replaceStores(db, stores) {
    return new Promise(function (resolve, reject) {
      var names = Object.keys(stores), t = db.transaction(names, 'readwrite');
      names.forEach(function (n) {
        var s = t.objectStore(n);
        s.clear();
        Object.keys(stores[n]).forEach(function (k) { s.put(stores[n][k], k); });
      });
      t.oncomplete = function () { resolve(); };
      t.onabort = t.onerror = function () { reject(t.error || new Error('écriture annulée')); };
    });
  }

  function collect() {
    var A = KP.app, data = {};
    DATA_KEYS.forEach(function (k) { data[k] = A.load(k); });
    return KP.db.open().then(function (db) {
      return Promise.all([readStore(db, 'favs'), readStore(db, 'resume')]);
    }).then(function (r) {
      return { settings: A.settings(), account: A.load('account'), data: data, favs: r[0], resume: r[1] };
    });
  }

  // Resolves true once everything is written; a refused localStorage write rejects, so nothing claims success.
  function apply(u) {
    var A = KP.app, ok = A.save('settings', u.settings);
    if (u.account) ok = A.save('account', u.account) && ok;
    Object.keys(u.data).forEach(function (k) { ok = A.save(k, u.data[k]) && ok; });
    if (!ok) return Promise.reject(new Error('Mémoire du téléviseur pleine : restauration incomplète.'));
    return KP.db.open().then(function (db) { return replaceStores(db, { favs: u.favs, resume: u.resume }); })
      .then(function () { return true; });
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

  return { pack: pack, unpack: unpack, collect: collect, apply: apply, writeFile: writeFile, readFile: readFile,
    DATA_KEYS: DATA_KEYS, FILE: FILE };
})();
