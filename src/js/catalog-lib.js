// Catalogue helpers shared by the Films/Séries grid, the fiches, Accueil and the actor page: sort and letter jump,
// watched marks (data key `watched`), the À voir list (`watchlist`), hidden categories (setting `hiddenCats`),
// the TMDB id → catalogue versions map, and the precomputed home rows. Every stored key may be missing.
var KP = self.KP || (self.KP = {});
KP.catlib = (function () {
  'use strict';
  var SORTS = [['recent', 'Récents'], ['az', 'A-Z'], ['year', 'Année'], ['rating', 'Note']];
  var ROW_KEEP = 20, DECADE_MIN = 8;

  function app() { return KP.app; }
  function norm(name) { return KP.search.normalize(KP.fmt.title(name).title); }
  function year(it) { return Number(KP.fmt.title(it.name).year) || 0; }
  // 'A'…'Z', or '#' for a title starting with a digit or a sign.
  function initial(name) {
    var c = norm(name).charAt(0);
    return c >= 'a' && c <= 'z' ? c.toUpperCase() : '#';
  }

  // A new array; the input order breaks ties (Array.prototype.sort is stable from Chromium 70).
  function sortItems(items, mode) {
    if (mode === 'az') {
      return items.map(function (it) { var n = norm(it.name), c = n.charAt(0); return [(c >= 'a' && c <= 'z' ? '1' : '0') + n, it]; })
        .sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; })
        .map(function (p) { return p[1]; });
    }
    var by = mode === 'year' ? year : mode === 'rating' ? function (it) { return Number(it.rating) || 0; } : function (it) { return Number(it.added) || 0; };
    return items.map(function (it) { return [by(it), it]; })
      .sort(function (a, b) { return b[0] - a[0]; })
      .map(function (p) { return p[1]; });
  }

  // A .kp-prog bar (glass.css) already filled to pos/dur, for markup built as a string.
  function prog(pos, dur) {
    var r = dur > 0 ? Math.max(0, Math.min(1, pos / dur)) : 0;
    return '<span class="kp-prog"><i style="transform:scaleX(' + Math.round(r * 1000) / 1000 + ')"></i></span>';
  }

  // Ambient tint of a fiche from its poster: the RGBA pixels of a tiny copy give one colour, weighted towards
  // saturated mid-tones, then set to a fixed lightness so every tint is equally discreet. null for a grey,
  // blank or transparent poster: the fiche keeps its usual look.
  function tintOf(px) {
    var r = 0, g = 0, b = 0, wsum = 0;
    for (var i = 0; i + 3 < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      var mx = Math.max(px[i], px[i + 1], px[i + 2]), mn = Math.min(px[i], px[i + 1], px[i + 2]);
      if (mx < 24) continue;
      var s = (mx - mn) / mx, w = s * s * (1 - Math.abs(mx / 255 - 0.6));
      r += px[i] * w; g += px[i + 1] * w; b += px[i + 2] * w; wsum += w;
    }
    if (wsum < 0.5) return null;
    r /= wsum; g /= wsum; b /= wsum;
    // HSL hue and saturation of the mean, then back to RGB at lightness 0.5.
    var max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min, l = (max + min) / 510;
    var sat = d / 255 / (1 - Math.abs(2 * l - 1));
    if (!(sat >= 0.15)) return null;
    var h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    sat = Math.min(0.7, Math.max(0.4, sat));
    var x = sat * (1 - Math.abs(h % 2 - 1)), m = 0.5 - sat / 2, rgb = h < 1 ? [sat, x, 0] : h < 2 ? [x, sat, 0] : h < 3 ? [0, sat, x] : h < 4 ? [0, x, sat] : h < 5 ? [x, 0, sat] : [sat, 0, x];
    return rgb.map(function (c) { return Math.round((c + m) * 255); });
  }
  // One sample per poster URL for the app's lifetime (the promise is kept, so two fiches asking at once share
  // it). Never rejects: a poster host without CORS fails the crossOrigin load, a tainted canvas throws, both
  // give null. ponytail: the memo grows by one small entry per fiche opened, fine for a TV session.
  var tints = {};
  function posterTint(url) {
    if (!url) return Promise.resolve(null);
    return tints[url] || (tints[url] = new Promise(function (done) {
      var img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = function () {
        try {
          var c = document.createElement('canvas'), x = c.getContext('2d');
          c.width = 12; c.height = 18;
          x.drawImage(img, 0, 0, 12, 18);
          done(tintOf(x.getImageData(0, 0, 12, 18).data));
        } catch (e) { done(null); }
      };
      img.onerror = function () { done(null); };
      // 12x18 samples need no more than TMDB's smallest width (a poster from the panel stays as it is).
      img.src = thumb(url, 'w92');
    }));
  }

  // The big picture behind a hero or a fiche: a landscape backdrop (wide) from 560px, else the poster whole on the
  // right; either way its left edge is projected towards the screen's left like an ambilight, so it never stops
  // short. The projection is the picture's left strip drawn into an 8x48 canvas and stretched by CSS: the upscaling
  // is the blur, no filter on a large surface. Drawing an image needs no CORS (only reading pixels does).
  // A TMDB picture at the size its slot needs (the panel often gives w600_and_h900: 600x900 decoded and uploaded to
  // the TV's GPU for a 150 or 209 px poster). Other hosts are left as they are.
  // A screen that draws the 1920 px page with more pixels (devicePixelRatio 1.5 or more, as a 4K TV may) gets the
  // next width up, so a poster is never stretched there.
  var TMDB_SIZE = /(image\.tmdb\.org\/t\/p\/)[^/]+\//, WIDTHS = ['w92', 'w154', 'w185', 'w342', 'w500', 'w780'];
  function thumb(url, size) {
    if (!url) return url;
    var i = WIDTHS.indexOf(size);
    if (i >= 0 && (self.devicePixelRatio || 1) >= 1.5) size = WIDTHS[Math.min(i + 1, WIDTHS.length - 1)];
    return String(url).replace(TMDB_SIZE, '$1' + size + '/');
  }
  // A landscape backdrop fills the 1920 px screen; the panel gives w1280 (stretched 1.5x, blurred on a TV). This TMDB
  // size is the picture at exactly 1920x1080 whatever its original (checked 2026-11-25 on four of the owner's titles:
  // 3840x2160, 1920x1080 and 1280x720 originals all came back 1920x1080).
  var BACKDROP = 'w1920_and_h1080_bestv2';

  // The owner's category order per type (local key `catOrder`: ids, set by moving a chip). Categories it does not
  // list (new on the panel, or hidden when the order was saved) follow, in the panel's order.
  function orderCats(type, list) {
    var o = (app().load('catOrder') || {})[type], pos = {};
    if (!o) return list;
    o.forEach(function (id, i) { pos[String(id)] = i; });
    function rank(c) { var p = pos[String(c.id)]; return p == null ? o.length : p; }
    return list.map(function (c, i) { return [c, i]; }).sort(function (a, b) { return rank(a[0]) - rank(b[0]) || a[1] - b[1]; })
      .map(function (x) { return x[0]; });
  }
  function saveOrder(type, list) {
    var all = app().load('catOrder') || {};
    all[type] = list.map(function (c) { return c.id; });
    app().save('catOrder', all);
  }
  // OK on a chip: short runs onShort at the keyup, held HOLD_MS runs onLong at once. OK held repeats keydown:
  // press() ignores the repeats, and held() stays true until the keyup so the lifted chip is not put down by them.
  var HOLD_MS = 600;
  function holdOk(onShort, onLong) {
    var t = null, fired = false;
    return {
      press: function () {
        if (t || fired) return;
        t = setTimeout(function () { t = null; fired = true; onLong(); }, HOLD_MS);
      },
      release: function () {
        if (t) { clearTimeout(t); t = null; onShort(); }
        fired = false;
      },
      held: function () { return !!t || fired; }
    };
  }

  // Two layers (picture + projection) cross-fade: the next picture loads unseen and fades in over the current one,
  // so nothing flashes black or draws itself while loading. A poster waits first (POSTER_WAIT, longer while a
  // picture is up: the panel answers in about a second): when the backdrop arrives in that time it goes straight
  // in, without the poster showing for a moment. The latest call wins.
  var POSTER_WAIT = 300, POSTER_WAIT_UP = 1200;
  // `wait` (ms) overrides the poster's wait: a fiche passes POSTER_WAIT_UP (its backdrop comes with the info it is
  // fetching), and 0 once the info said there is none.
  // The picture asked last for this backdrop, if still on its way, is dropped (a key moved on before it showed).
  function cancelArt(art) { var box = art.parentNode; box.kpTok = (box.kpTok || 0) + 1; }
  function setArt(art, url, wide, wait) {
    if (url && wide) url = thumb(url, BACKDROP);
    var box = art.parentNode, tok = box.kpTok = (box.kpTok || 0) + 1, slots = box.kpSlots;
    if (!slots) {
      var twin = art.cloneNode(false);
      twin.style.backgroundImage = '';
      box.insertBefore(twin, art.nextSibling);
      slots = box.kpSlots = [art, twin].map(function (a) {
        var c = document.createElement('canvas');
        c.className = 'proj';
        c.width = 8;
        c.height = 48;
        box.insertBefore(c, box.firstChild);
        return { art: a, amb: c, url: '' };
      });
      box.kpLive = 0;
    }
    var live = slots[box.kpLive], next = slots[1 - box.kpLive];
    if (!url) {
      live.art.classList.remove('shown');
      live.amb.classList.remove('shown');
      live.url = '';
      return;
    }
    if (live.url === url && live.art.classList.contains('shown')) return;
    var img = new Image(), loaded = false, failed = false, waited = !!wide || wait === 0;
    function show() {
      if (box.kpTok !== tok || !loaded || !waited) return;
      next.art.style.backgroundImage = 'url("' + encodeURI(url) + '")';
      next.art.className = 'art shown' + (wide ? '' : ' poster-art');
      next.amb.className = 'proj' + (wide ? ' wide' : '');
      if (!failed) {
        var x = next.amb.getContext('2d');
        x.clearRect(0, 0, 8, 48);
        x.drawImage(img, 0, 0, Math.max(1, Math.round(img.width * 0.12)), img.height, 0, 0, 8, 48);
        next.amb.classList.add('shown');
      }
      next.url = url;
      live.art.classList.remove('shown');
      live.amb.classList.remove('shown');
      box.kpLive = 1 - box.kpLive;
    }
    // decode() decodes off the main thread; without it drawImage (and the first paint) decode a 1280 px JPEG on it.
    img.onload = function () {
      // A newer picture was asked meanwhile: this one is never shown, so it is not decoded either.
      if (box.kpTok !== tok) return;
      if (img.decode) img.decode().then(function () { loaded = true; show(); }, function () { loaded = true; show(); });
      else { loaded = true; show(); }
    };
    img.onerror = function () { loaded = failed = true; show(); };
    if (!waited) setTimeout(function () { waited = true; show(); }, wait != null ? wait : live.url ? POSTER_WAIT_UP : POSTER_WAIT);
    img.src = url;
  }


  // In an A-Z list: dir > 0 goes to the first title of the next letter; dir < 0 to the start of the current
  // letter, or of the previous one when already there. Stays put at either end.
  function letterJump(list, from, dir) {
    if (!list.length) return 0;
    var i = from, cur = initial(list[from].name);
    if (dir > 0) {
      while (i < list.length && initial(list[i].name) === cur) i++;
      return i < list.length ? i : from;
    }
    while (i > 0 && initial(list[i - 1].name) === cur) i--;
    if (i < from || i === 0) return i;
    var prev = initial(list[--i].name);
    while (i > 0 && initial(list[i - 1].name) === prev) i--;
    return i;
  }

  // Watched marks: { 'vod:<id>': 1, 'episode:<id>': 1 }.
  function watched() { return app().load('watched') || {}; }
  function isWatched(kind, id, map) { return !!(map || watched())[kind + ':' + id]; }
  // Watched films after the others, each part in its own order: they stay in the row, the rest comes first.
  function seenLast(list, isSeen) { return list.filter(function (x) { return !isSeen(x); }).concat(list.filter(isSeen)); }
  // Returns the save's boolean: false when localStorage refused it.
  function setWatched(keys, on) {
    var m = watched();
    keys.forEach(function (k) { if (on) m[k] = 1; else delete m[k]; });
    return app().save('watched', m);
  }
  function epKey(e) { return 'episode:' + e.id; }
  // Every episode before e in watching order (earlier seasons first), e included. Season 0 (specials) only
  // when e is one of them.
  function upToKeys(seasons, byS, e) {
    var out = [];
    for (var s = 0; s < seasons.length; s++) {
      var list = byS[seasons[s]] || [];
      if (String(seasons[s]) === '0' && list.indexOf(e) < 0) continue;
      for (var k = 0; k < list.length; k++) {
        out.push(epKey(list[k]));
        if (list[k] === e) return out;
      }
    }
    return out;
  }

  // Hidden categories (setting hiddenCats, written by Réglages).
  function idSet(list) { var s = {}; (list || []).forEach(function (id) { s[String(id)] = true; }); return s; }
  function hiddenCats(type) { return idSet(((app().settings() || {}).hiddenCats || {})[type]); }
  function without(list, set, field) {
    return list.filter(function (x) { return !set[String(x[field || 'id'])]; });
  }

  // À voir (data key `watchlist`, per profile): { vod: [entry], series: [entry] }, newest first. An entry is the item as a
  // fiche gets it (id, name, icon, rating, ext, tmdb), so Découvrir opens it without reading its category.
  function watchlist(type) { var l = (app().load('watchlist') || {})[type]; return Array.isArray(l) ? l : []; }
  function inWatchlist(type, id) { return watchlist(type).some(function (x) { return String(x.id) === String(id); }); }
  // Whether the title is in À voir afterwards: unchanged when localStorage refused the write.
  function toggleWatchlist(type, it) {
    var all = app().load('watchlist') || {}, was = watchlist(type);
    var list = was.filter(function (x) { return String(x.id) !== String(it.id); }), on = list.length === was.length;
    if (on) list.unshift({ id: it.id, name: it.name, icon: it.icon, rating: it.rating, ext: it.ext, tmdb: it.tmdb, at: Date.now() });
    all[type] = list;
    return app().save('watchlist', all) ? on : !on;
  }

  // Top-rated and per-decade rows, fed one category at a time: only ROW_KEEP titles per row stay in memory.
  var TOP_MAX = 9.8;
  function rowsAcc() {
    var top = [], dec = {}, seen = {};
    function keep(arr, x) {
      if (arr.length >= ROW_KEEP && x.rating <= arr[arr.length - 1].rating) return;
      var i = arr.length;
      while (i > 0 && arr[i - 1].rating < x.rating) i--;
      arr.splice(i, 0, x);
      if (arr.length > ROW_KEEP) arr.pop();
    }
    return {
      add: function (it, cat) {
        var r = Number(it.rating) || 0;
        // 9.8 and above is no audience's average: panels give 10 to new titles nobody has rated yet.
        // One card per work: its versions (FR and EN copies, same TMDB id or same title and year) count once.
        var n = KP.fmt.title(it.name), work = it.tmdb ? 't' + it.tmdb : 'n' + n.title.toLowerCase() + '|' + n.year;
        if (seen[it.id] || seen[work] || r <= 0 || r >= TOP_MAX) return;
        seen[it.id] = seen[work] = true;
        var x = { id: it.id, name: it.name, icon: it.icon, rating: r, ext: it.ext, added: it.added, tmdb: it.tmdb, cat: cat };
        keep(top, x);
        var y = year(it);
        if (y < 1920 || y > 2100) return;
        var d = y - y % 10, b = dec[d] || (dec[d] = { n: 0, list: [] });
        b.n++;
        keep(b.list, x);
      },
      result: function () {
        var decades = Object.keys(dec).map(Number).filter(function (d) { return dec[d].n >= DECADE_MIN; })
          .sort(function (a, b) { return b - a; })
          .map(function (d) { return { label: decadeLabel(d), items: dec[d].list }; });
        return { top: top, decades: decades };
      }
    };
  }
  function decadeLabel(d) { return 'Années ' + (d < 2000 ? String(d).slice(2) : d); }

  // Computed once per sync with a cursor over the type's categories, then kept in localStorage (`homeRows`, a few
  // dozen titles) so later starts read it at once. ponytail: a save refused by a full localStorage only costs a rescan.
  var rowsMemo = {};
  // The rows depend on the sync and on the hidden categories: a title listed in a hidden and a visible category
  // must stay, so hidden categories are skipped during the scan, before titles are deduplicated.
  function homeRows(type) {
    return KP.db.getMeta().then(function (m) {
      // The leading 2 is the rule's version: rows stored under an older rule are computed again.
      var sig = JSON.stringify([3, m && m.at, Object.keys(hiddenCats(type)).sort()]), memo = rowsMemo[type];
      if (memo && memo.sig === sig) return memo.p;
      var stored = (app().load('homeRows') || {})[type];
      var p = stored && stored.sig === sig ? Promise.resolve(stored.r) : scanRows(type).then(function (r) {
        var s = app().load('homeRows') || {};
        s[type] = { sig: sig, r: r };
        app().save('homeRows', s);
        return r;
      }, function (e) { delete rowsMemo[type]; throw e; });
      rowsMemo[type] = { sig: sig, p: p };
      return p;
    });
  }
  function scanRows(type) {
    var acc = rowsAcc(), hidden = hiddenCats(type);
    return KP.db.eachCategory(type, function (list, cat) {
      if (!hidden[cat]) list.forEach(function (it) { acc.add(it, cat); });
    }).then(function () { return acc.result(); });
  }

  // TMDB id → [{ id, cat, n }] (every version of a work in the synced catalogue, server order; n is the
  // normalised name). Rebuilt when a sync changes meta.at; the promise is memoised.
  var mapMemo = {};
  function buildMap(index) {
    var map = {};
    index.forEach(function (r) { if (r[3]) (map[r[3]] || (map[r[3]] = [])).push({ id: r[1], cat: r[2], n: r[0] }); });
    return map;
  }
  function tmdbMap(type) {
    return KP.db.getMeta().then(function (m) {
      var at = m && m.at, memo = mapMemo[type];
      if (memo && memo.at === at) return memo.p;
      mapMemo[type] = { at: at, p: KP.db.getIndex(type).then(buildMap) };
      return mapMemo[type].p;
    });
  }
  function versionLang(v) { return KP.lang.ofTitle(String(v.n).toUpperCase()); }
  // The version in the owner's first synced language, else the first one.
  function pickVersion(versions, langs) {
    var want = langs && langs[0];
    if (want) for (var i = 0; i < versions.length; i++) if (versionLang(versions[i]) === want) return versions[i];
    return versions[0];
  }
  // The catalogue versions of a title (same TMDB id, FR-16) as [{ v, label }], current one included; [] when alone.
  // label: the language from the title prefix, else the category's name.
  function versions(type, it) {
    if (!it.tmdb) return Promise.resolve([]);
    return Promise.all([tmdbMap(type), KP.db.getCats(type)]).then(function (r) {
      var vs = r[0][it.tmdb] || [], names = {};
      if (vs.length < 2) return [];
      r[1].forEach(function (c) { names[c.id] = c.name; });
      return vs.map(function (v) { var l = versionLang(v); return { v: v, label: l ? KP.lang.label(l) : names[v.cat] || 'Autre' }; });
    });
  }
  function nextVersion(list, id) {
    var i = 0;
    list.forEach(function (x, k) { if (String(x.v.id) === String(id)) i = k; });
    return list[(i + 1) % list.length];
  }
  // Replaces the fiche on top with the same title's other version.
  function switchVersion(type, x) {
    return item(type, x.v).then(function (it) {
      if (!it) return;
      app().back();
      app().push(type === 'vod' ? 'film' : 'serie', it);
    });
  }
  // TMDB works [{ tmdb, title, year, poster }] kept to those in the catalogue, each with its versions; selfId left out.
  function inCatalog(works, map, selfId) {
    var seen = {};
    return works.map(function (w) {
      if (!map[w.tmdb] || String(w.tmdb) === String(selfId) || seen[w.tmdb]) return null;
      seen[w.tmdb] = true;
      return { w: w, versions: map[w.tmdb] };
    }).filter(Boolean);
  }

  // The synced item behind an index row. The last few categories read stay in memory: a row of similar titles
  // often hits the same ones. ponytail: 4 categories; raise it if the TV has memory to spare.
  // Keyed on the sync too, so a new sync never serves an old category; a failed read is not kept.
  var catCache = [];
  function item(type, v) {
    return KP.db.getMeta().then(function (m) {
      var k = (m && m.at) + ':' + type + ':' + v.cat, hit = catCache.filter(function (c) { return c.k === k; })[0];
      if (!hit) {
        hit = { k: k };
        hit.p = KP.db.getItems(type, v.cat).catch(function (e) { catCache = catCache.filter(function (c) { return c !== hit; }); throw e; });
        catCache.unshift(hit);
        if (catCache.length > 4) catCache.pop();
      }
      return hit.p;
    }).then(function (list) {
      return list.filter(function (it) { return String(it.id) === String(v.id); })[0] || null;
    });
  }
  var ico = {
    check: '<svg class="ico" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.2 4.2L19 7"></path></svg>',
    later: '<svg class="ico" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3.5h10a1 1 0 0 1 1 1v16l-6-4.2-6 4.2v-16a1 1 0 0 1 1-1z"></path></svg>',
    version: '<svg class="ico" width="28" height="28" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h13l-3-3M20 16H7l3 3"></path></svg>'
  };
  // A title's language as the panel prefixes it ("FR - …", "EN - …"), shown once the prefix is cut from the
  // name: VF, EN, MULTI…; '' when the title states none.
  function langTag(name) {
    var c = KP.lang.ofTitle(name);
    return !c ? '' : c === 'fr' ? 'VF' : c.toUpperCase();
  }
  function langChip(name) { var t = langTag(name); return t ? '<span class="lchip">' + t + '</span>' : ''; }
  // The panel's rating as a badge in the poster's top right corner; none for a missing one or a fake 10 (TOP_MAX).
  function rateChip(r) {
    r = Number(r) || 0;
    return r > 0 && r < TOP_MAX ? '<span class="pscore">' + String(Math.round(r * 10) / 10).replace('.', ',') + '</span>' : '';
  }
  // The tick drawn on a watched poster or episode.
  var TICK = '<span class="tick" aria-label="Vu">' + ico.check + '</span>';

  return {
    sortItems: sortItems, initial: initial, letterJump: letterJump, year: year,
    watched: watched, isWatched: isWatched, seenLast: seenLast, setWatched: setWatched, epKey: epKey, upToKeys: upToKeys,
    hiddenCats: hiddenCats, without: without, watchlist: watchlist, inWatchlist: inWatchlist, toggleWatchlist: toggleWatchlist,
    rowsAcc: rowsAcc, decadeLabel: decadeLabel, homeRows: homeRows,
    buildMap: buildMap, tmdbMap: tmdbMap, versionLang: versionLang, pickVersion: pickVersion, versions: versions, nextVersion: nextVersion, switchVersion: switchVersion, inCatalog: inCatalog, item: item,
    langTag: langTag, langChip: langChip, rateChip: rateChip, thumb: thumb, setArt: setArt, cancelArt: cancelArt, POSTER_WAIT_UP: POSTER_WAIT_UP, orderCats: orderCats, saveOrder: saveOrder, holdOk: holdOk, ico: ico, TICK: TICK, sorts: SORTS, prog: prog, tintOf: tintOf, posterTint: posterTint
  };
})();
