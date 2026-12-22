var KP = self.KP || (self.KP = {});
KP.db = (function () {
  'use strict';

  var NAME = 'kubeplayer', VERSION = 1;
  var STORES = ['meta', 'cats', 'items', 'index', 'favs', 'resume'];
  var CATALOG = ['meta', 'cats', 'items', 'index'];
  var TYPES = ['live', 'vod', 'series'];
  var RESUME_MIN_MS = 120000, RESUME_DONE_RATIO = 0.95;
  // The promise, not a flag, is memoised: a second caller during the open awaits the same request.
  var opening = null;

  function open() {
    if (opening) return opening;
    opening = new Promise(function (resolve, reject) {
      var r = self.indexedDB.open(NAME, VERSION);
      r.onupgradeneeded = function () {
        var db = r.result;
        STORES.forEach(function (s) { if (!db.objectStoreNames.contains(s)) db.createObjectStore(s); });
      };
      r.onsuccess = function () {
        var db = r.result;
        db.onversionchange = function () { db.close(); opening = null; };
        resolve(db);
      };
      r.onerror = function () { opening = null; reject(r.error); };
    });
    return opening;
  }

  // Runs fn(transaction) and resolves with fn's return value once the transaction has COMMITTED.
  function tx(stores, mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(stores, mode), out;
        t.oncomplete = function () { resolve(out); };
        t.onabort = function () { reject(t.error || new Error('transaction annulée')); };
        try { out = fn(t); } catch (e) { try { t.abort(); } catch (e2) { /* already finished */ } reject(e); }
      });
    });
  }

  function get(store, key) {
    return tx([store], 'readonly', function (t) { return t.objectStore(store).get(key); })
      .then(function (r) { return r.result; });
  }

  // Catalogue-owned, so an account reset or full sync also clears previews.
  // Limit both count and size. Reads never write or walk the catalogue.
  var PREVIEW_TTL = 3 * 86400000, PREVIEW_COUNT = 128;
  function preview(type, key) {
    return get('meta', 'preview:' + type + ':' + key).then(function (row) {
      var age = row && Date.now() - row.at;
      return row && age >= 0 && age < PREVIEW_TTL ? row : null;
    });
  }
  function savePreview(type, key, info) {
    var prefix = 'preview:' + type + ':';
    return tx(['meta'], 'readwrite', function (t) {
      var store = t.objectStore('meta'), index = prefix + 'keys', r = store.get(index);
      r.onsuccess = function () {
        var keys = r.result || [], old = keys.indexOf(key);
        if (old >= 0) keys.splice(old, 1);
        while (keys.length >= PREVIEW_COUNT) store.delete(prefix + keys.shift());
        keys.push(key);
        store.put(keys, index);
        store.put({ at: Date.now(), info: info }, prefix + key);
      };
    });
  }
  function clearPreviews(t, type) {
    if (type === 'live') return;
    var prefix = 'preview:' + type + ':';
    t.objectStore('meta').delete(IDBKeyRange.bound(prefix, prefix + '\uffff'));
  }

  function key(type, id) { return type + ':' + id; }
  // favs and resume belong to the active profile: profile n > 1 puts `p<n>.` before its keys (profiles.js).
  var OTHER = /^p\d+\./;
  function pre() { return KP.profiles ? KP.profiles.dbPrefix() : ''; }
  function ukey(type, id) { return pre() + key(type, id); }
  // The profile's part of a store key, or null when the key belongs to another profile.
  function own(k, p) { return p ? (k.indexOf(p) === 0 ? k.slice(p.length) : null) : (OTHER.test(k) ? null : k); }

  // types (a partial sync, c.types): only these types' categories, index and items go; the other types stay.
  function clearCatalog(t, types) {
    if (!types) {
      CATALOG.forEach(function (s) { if (s !== 'meta') t.objectStore(s).clear(); });
      TYPES.forEach(function (type) { clearPreviews(t, type); });
      return;
    }
    var items = t.objectStore('items');
    types.forEach(function (type) {
      clearPreviews(t, type);
      t.objectStore('cats').put([], type);
      t.objectStore('index').put([], type);
      ['', 'byid:'].forEach(function (p) { items.delete(IDBKeyRange.bound(p + type + ':', p + type + ':￿')); });
    });
  }
  function putCatalog(t, c, withBuckets) {
    t.objectStore('meta').put(c.meta, 'sync');
    (c.types || TYPES).forEach(function (type) {
      t.objectStore('cats').put(c.cats[type] || [], type);
      t.objectStore('index').put(c.index[type] || [], type);
    });
    var items = t.objectStore('items');
    Object.keys(c.items).forEach(function (k) {
      if (withBuckets || k.indexOf('byid:') !== 0) items.put(c.items[k], k);
    });
  }

  // The TV checks space BEFORE the transaction. Evict only derived previews and byid buckets:
  // the old categories, index and meta must remain usable even if the worker is killed during the retry.
  function writeCatalog(c) {
    function replace(withBuckets) {
      return tx(CATALOG, 'readwrite', function (t) { clearCatalog(t, c.types); putCatalog(t, c, withBuckets); });
    }
    return replace(true).catch(function (e) {
      if (!e || e.name !== 'QuotaExceededError') throw e;
      var types = (c.types || TYPES).filter(function (type) { return type !== 'live'; });
      if (!types.length) throw e;
      return tx(['items', 'meta'], 'readwrite', function (t) {
        types.forEach(function (type) {
          clearPreviews(t, type);
          var prefix = 'byid:' + type + ':';
          t.objectStore('items').delete(IDBKeyRange.bound(prefix, prefix + '￿'));
        });
      }).then(function () { return replace(false); }).then(function () {
        // After the commit the old data no longer counts against quota. Missing buckets use catlib.fromCat.
        return tx(['items'], 'readwrite', function (t) {
          var items = t.objectStore('items');
          Object.keys(c.items).forEach(function (k) { if (k.indexOf('byid:') === 0) items.put(c.items[k], k); });
        }).catch(function () { /* optional cache only */ });
      });
    });
  }

  // The XMLTV snapshot survives catalogue refreshes, but not clearAll. Readers of an
  // older manifest can only miss a row, never read the same slot from a newer guide.
  function writeGuide(head, rows) {
    return tx(['meta'], 'readwrite', function (t) {
      var s = t.objectStore('meta');
      s.delete(IDBKeyRange.bound('xml:', 'xml:\uffff'));
      rows.forEach(function (row, i) { s.put(row, 'xml:' + head.at + ':' + i); });
      s.put(head, 'xml:head');
    });
  }
  function guideHead() { return get('meta', 'xml:head'); }
  function guideRow(at, i) { return get('meta', 'xml:' + at + ':' + i); }
  function getMeta() { return get('meta', 'sync'); }
  function getCats(type) { return get('cats', type).then(function (v) { return v || []; }); }
  function getItems(type, catId) { return get('items', key(type, catId)).then(function (v) { return v || []; }); }
  // The id bucket holding a film or series (sync-worker classify); null for a catalogue synced before 2026-12-05.
  // One IndexedDB read for concurrent hits in the same bucket (notably a page of search results).
  var pendingBuckets = {};
  function getBucket(type, id) {
    var k = 'byid:' + type + ':' + KP.xtream.bucket(id);
    if (!pendingBuckets[k]) pendingBuckets[k] = get('items', k).then(function (v) {
      delete pendingBuckets[k];
      return v || null;
    }, function (e) { delete pendingBuckets[k]; throw e; });
    return pendingBuckets[k];
  }
  function getIndex(type) { return get('index', type).then(function (v) { return v || []; }); }

  // Calls fn(items, catId) for each category of the type, one at a time, so a scan never holds the whole catalogue.
  function eachCategory(type, fn) {
    return tx(['items'], 'readonly', function (t) {
      var c = t.objectStore('items').openCursor(IDBKeyRange.bound(type + ':', type + ':￿'));
      c.onsuccess = function () {
        var cur = c.result;
        if (!cur) return;
        fn(cur.value || [], String(cur.key).slice(type.length + 1));
        cur.continue();
      };
    });
  }

  function byPrefix(store, type) {
    var p = pre() + type + ':', range = IDBKeyRange.bound(p, p + '￿');
    return tx([store], 'readonly', function (t) { return t.objectStore(store).getAll(range); })
      .then(function (r) { return r.result || []; });
  }

  var favs = {
    // item: { type, id, name, icon }. Resolves true when the item is now a favourite.
    toggle: function (item) {
      var k = ukey(item.type, item.id), now;
      return tx(['favs'], 'readwrite', function (t) {
        var s = t.objectStore('favs'), r = s.get(k);
        r.onsuccess = function () {
          now = r.result === undefined;
          if (now) s.put({ type: item.type, id: item.id, name: item.name, icon: item.icon, at: Date.now() }, k);
          else s.delete(k);
        };
      }).then(function () { return now; });
    },
    list: function (type) {
      return byPrefix('favs', type).then(function (a) { return a.sort(function (x, y) { return x.at - y.at; }); });
    },
    // Update an existing favourite only. Never resurrect one removed during a check.
    seriesStatus: function (id, status) {
      var k = ukey('series', id);
      return tx(['favs'], 'readwrite', function (t) {
        var s = t.objectStore('favs'), r = s.get(k);
        r.onsuccess = function () {
          var f = r.result;
          if (!f) return;
          f.status = status;
          s.put(f, k);
        };
      });
    },
    has: function (type, id) { return get('favs', ukey(type, id)).then(function (v) { return v !== undefined; }); }
  };

  // pos and dur in ms. Under 2 min nothing is kept; past 95 % the content counts as watched and leaves the list.
  function resumeDecision(pos, dur) {
    if (dur > 0 && pos >= dur * RESUME_DONE_RATIO) return 'remove';
    if (pos < RESUME_MIN_MS) return 'skip';
    return 'save';
  }

  // The same film under another catalogue id: the provider lists some titles twice (two « EN - The Social
  // Reckoning (2026) » on 2026-11-27) or in VF and VO. Same TMDB id when both have one, else the very same name.
  function sameFilm(a, b) {
    if (!a || !b) return false;
    if (a.tmdb && b.tmdb) return String(a.tmdb) === String(b.tmdb);
    return !!a.name && a.name === b.name;
  }

  var resume = {
    // type: 'vod' or 'episode'; rec: { pos, dur, name, icon, ext, tmdb, seriesId, next }. Resolves 'save' | 'remove' | 'skip'.
    // A film keeps one place whatever copy of it was played: the other copies' entries go (sameFilm).
    // A series keeps one place: an episode in progress, or once one is watched, a 'next:<seriesId>' entry pointing
    // at rec.next ({ id, ext, name }); after the last episode (no rec.next) the series leaves the list.
    save: function (type, id, rec) {
      var d = resumeDecision(rec.pos, rec.dur);
      if (d === 'skip') return Promise.resolve(d);
      return tx(['resume'], 'readwrite', function (t) {
        var s = t.objectStore('resume'), series = type === 'episode' && rec.seriesId != null;
        if (d === 'remove') s.delete(ukey(type, id));
        else s.put({ pos: rec.pos, dur: rec.dur, at: Date.now(), name: rec.name, icon: rec.icon, ext: rec.ext, tmdb: rec.tmdb, seriesId: rec.seriesId }, ukey(type, id));
        if (type === 'vod') {
          var p = pre(), me = key(type, id), c = s.openCursor();
          c.onsuccess = function () {
            var cur = c.result;
            if (!cur) return;
            var k = own(String(cur.key), p);
            if (k && k !== me && k.indexOf('vod:') === 0 && sameFilm(cur.value, rec)) cur.delete();
            cur.continue();
          };
        }
        if (!series) return;
        if (d === 'remove' && rec.next) s.put({ pos: 0, dur: 0, at: Date.now(), name: rec.next.name, icon: rec.icon, ext: rec.next.ext, seriesId: rec.seriesId, ep: rec.next.id }, ukey('next', rec.seriesId));
        else s.delete(ukey('next', rec.seriesId));
      }).then(function () {
        // Finished counts as watched (data key `watched`, catalog-lib.js).
        if (d === 'remove' && KP.catlib) KP.catlib.setWatched([key(type, id)], true);
        return d;
      });
    },
    get: function (type, id) { return get('resume', ukey(type, id)); },
    // A film's place under this id, else another copy's (like: { name, tmdb } of the film opened).
    find: function (id, like) {
      return resume.get('vod', id).then(function (r) {
        return r || resume.recent(1000).then(function (l) { return l.filter(function (v) { return v.type === 'vod' && sameFilm(v, like); })[0] || null; });
      });
    },
    remove: function (type, id) {
      return tx(['resume'], 'readwrite', function (t) { t.objectStore('resume').delete(ukey(type, id)); });
    },
    // Newest first; each entry carries its key fields so the UI can relaunch it.
    recent: function (n) {
      return tx(['resume'], 'readonly', function (t) {
        var out = [], c = t.objectStore('resume').openCursor(), p = pre();
        c.onsuccess = function () {
          var cur = c.result;
          if (!cur) return;
          var k = own(String(cur.key), p);
          if (k === null) { cur.continue(); return; }
          var i = k.indexOf(':'), v = cur.value, id = k.slice(i + 1);
          v.type = k.slice(0, i);
          v.id = id !== '' && isFinite(Number(id)) ? Number(id) : id;
          out.push(v);
          cur.continue();
        };
        return out;
      }).then(function (out) {
        return out.sort(function (a, b) { return b.at - a.at; }).slice(0, n || 20);
      });
    }
  };

  // Removes favs/resume entries whose id left the catalog. A type with no index (never synced) is left alone,
  // so an empty read can never wipe the user's lists.
  function pruneOrphans() {
    var removed = 0;
    return tx(['index', 'favs', 'resume'], 'readwrite', function (t) {
      var known = {}, pending = TYPES.length;
      TYPES.forEach(function (type) {
        var r = t.objectStore('index').get(type);
        r.onsuccess = function () {
          if (r.result && r.result.length) {
            var set = known[type] = {};
            r.result.forEach(function (row) { set[row[1]] = true; });
          }
          if (--pending === 0) { sweep('favs'); sweep('resume'); }
        };
      });
      function sweep(store) {
        var c = t.objectStore(store).openCursor();
        c.onsuccess = function () {
          var cur = c.result;
          if (!cur) return;
          var k = String(cur.key).replace(OTHER, ''), i = k.indexOf(':'), type = k.slice(0, i), id = k.slice(i + 1), v = cur.value;
          if (v && v.seriesId != null) { type = 'series'; id = String(v.seriesId); }
          if (known[type] && !known[type][id]) { cur.delete(); removed++; }
          cur.continue();
        };
      }
    }).then(function () { return removed; });
  }

  // A deleted profile's favourites and resume entries.
  function dropPrefix(p) {
    return tx(['favs', 'resume'], 'readwrite', function (t) {
      var r = IDBKeyRange.bound(p, p + '￿');
      t.objectStore('favs').delete(r);
      t.objectStore('resume').delete(r);
    });
  }

  function clearAll() {
    return tx(STORES, 'readwrite', function (t) { STORES.forEach(function (s) { t.objectStore(s).clear(); }); });
  }

  return {
    open: open,
    writeCatalog: writeCatalog,
    writeGuide: writeGuide, guideHead: guideHead, guideRow: guideRow,
    preview: preview, savePreview: savePreview, previewTTL: PREVIEW_TTL,
    getMeta: getMeta,
    getCats: getCats,
    getItems: getItems,
    getIndex: getIndex,
    getBucket: getBucket,
    eachCategory: eachCategory,
    favs: favs,
    resume: resume,
    resumeDecision: resumeDecision,
    sameFilm: sameFilm,
    pruneOrphans: pruneOrphans,
    dropPrefix: dropPrefix,
    clearAll: clearAll
  };
})();
