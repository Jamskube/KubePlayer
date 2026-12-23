// Catalogue helpers shared by the Films/Séries grid, the fiches, Accueil and the actor page: sort and letter jump,
// watched marks (data key `watched`), the À voir list (`watchlist`), hidden categories (setting `hiddenCats`),
// the TMDB id → catalogue versions map, and the precomputed home rows. Every stored key may be missing.
var KP = self.KP || (self.KP = {});
KP.catlib = (function () {
  'use strict';
  var SORTS = [['recent', 'Récents'], ['az', 'A-Z'], ['year', 'Année'], ['rating', 'Note']];
  // 50 titles per top or decade row: the owner wanted to go further than the first 12 (2026-11-27).
  var ROW_KEEP = 50, DECADE_MIN = 8;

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

  // The big picture behind a hero or a fiche: a landscape backdrop (wide), else the poster whole on the right. The same
  // picture, reduced to 6x4 dots and smoothed up to 48x27, is stretched over the whole screen by CSS as ambient light:
  // the upscaling is the blur, no filter on a large surface. Drawing an image needs no CORS (only reading pixels does).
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
  // TMDB makes that size on demand (530 ms, measured 2026-11-29) while it serves w1280 from its cache (35 ms): a
  // backdrop shows at QUICK first, and sharpens when the other is in.
  var BACKDROP = 'w1920_and_h1080_bestv2', QUICK = 'w1280';

  // The owner's category order per type (local key `catOrder`: ids, set by moving a chip). Categories it does not
  // list (new on the panel, or hidden when the order was saved) follow, in the panel's order.
  function orderCats(type, list) {
    var o = (app().load('catOrder') || {})[type], pos = {};
    if (!o) return list;
    o.forEach(function (id, i) { pos[String(id)] = i; });
    if (type === 'series' && KP.genres && pos[KP.genres.MANGA.id] == null && pos['g-animation'] != null) {
      pos[KP.genres.MANGA.id] = pos['g-animation'] + 0.5;
    }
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
  // so nothing flashes black or draws itself while loading. The latest call wins.
  // The picture asked last for this backdrop, if still on its way, is dropped (a key moved on before it showed).
  function cancelArt(art) {
    var box = art.parentNode;
    box.kpTok = (box.kpTok || 0) + 1;
    clearTimeout(box.kpSharp);
    box.kpSharp = 0;
    if (!box.kpPending) return;
    box.kpPending.forEach(function (img) {
      img.onload = img.onerror = null;
      if (!img.complete) img.removeAttribute('src');
    });
    box.kpPending = null;
  }
  function artSlots(art) {
    var box = art.parentNode, slots = box.kpSlots;
    if (!slots) {
      var twin = art.cloneNode(false);
      twin.style.backgroundImage = '';
      box.insertBefore(twin, art.nextSibling);
      slots = box.kpSlots = [art, twin].map(function (a) {
        var c = document.createElement('canvas');
        c.className = 'proj';
        c.width = 48;
        c.height = 27;
        box.insertBefore(c, box.firstChild);
        return { art: a, amb: c, url: '' };
      });
      box.kpLive = 0;
    }
    return slots;
  }
  // Seed the fiche before its first paint. The visible layer owns the identity, not the latest request:
  // OK during a fast scroll can open a title whose neighbour is still on screen.
  function carryArt(from, to, type, it) {
    var box = from.querySelector('.backdrop');
    var src = box && box.kpSlots && box.kpSlots[box.kpLive];
    if (!src || !src.url || it.id == null || src.key !== type + ':' + it.id) return;
    var dst = artSlots(to.querySelector('.art'))[0];
    dst.url = src.url;
    dst.key = src.key;
    dst.art.style.backgroundImage = src.art.style.backgroundImage;
    dst.art.className = src.art.className;
    dst.amb.getContext('2d').drawImage(src.amb, 0, 0);
    dst.amb.className = src.amb.className;
  }
  function setArt(art, url, wide, key) {
    cancelArt(art);
    var box = art.parentNode, tok = box.kpTok, slots = artSlots(art);
    if (!url) {
      var cur = slots[box.kpLive];
      cur.art.classList.remove('shown');
      cur.amb.classList.remove('shown');
      cur.url = '';
      return;
    }
    function on(u) {
      var l = slots[box.kpLive];
      if (l.url !== u || !l.art.classList.contains('shown')) return false;
      l.key = key;
      return true;
    }
    // Give the smaller backdrop a head start. Never hide a valid layer on a failed load.
    var steps = wide && TMDB_SIZE.test(url) ? [thumb(url, QUICK), thumb(url, BACKDROP)] : [url], best = -1, lit = false;
    if (on(steps[steps.length - 1])) return;
    var pending = box.kpPending = [];
    function load(rank) {
      var u = steps[rank];
      if (box.kpTok !== tok || on(u)) { best = rank; return; }
      var img = new Image();
      pending.push(img);
      function done() {
        img.onload = img.onerror = null;
        var i = pending.indexOf(img);
        if (i !== -1) pending.splice(i, 1);
      }
      function show() {
        done();
        if (box.kpTok !== tok || rank < best) return;
        best = rank;
        var live = slots[box.kpLive], next = slots[1 - box.kpLive];
        // Use the exact decoded URL. Encoding an existing % escape again triggers a second, different request.
        next.art.style.backgroundImage = 'url(' + JSON.stringify(img.src) + ')';
        next.art.className = 'art shown' + (wide ? '' : ' poster-art');
        next.amb.className = 'proj';
        var x = next.amb.getContext('2d');
        // The sharper copy of a picture already shown keeps its light: nothing to average again.
        if (lit) x.drawImage(live.amb, 0, 0);
        else {
          x.imageSmoothingQuality = 'high';
          x.drawImage(img, 0, 0, 6, 4);
          x.drawImage(next.amb, 0.5, 0.5, 5, 3, 0, 0, 48, 27);
          // Capped, so a white picture never lights the screen up to the point of hiding its text.
          x.globalCompositeOperation = 'darken';
          x.fillStyle = '#969696';
          x.fillRect(0, 0, 48, 27);
          x.globalCompositeOperation = 'source-over';
          lit = true;
        }
        next.amb.classList.add('shown');
        next.url = u;
        next.key = key;
        live.art.classList.remove('shown');
        live.amb.classList.remove('shown');
        box.kpLive = 1 - box.kpLive;
      }
      // decode() decodes off the main thread; without it drawImage (and the first paint) decode the JPEG on it.
      img.onload = function () {
        // A newer picture was asked meanwhile, or the sharper one is in: this one is never shown, so not decoded either.
        if (box.kpTok !== tok || rank < best) { done(); return; }
        if (img.decode) img.decode().then(show, show);
        else show();
      };
      img.onerror = function () {
        done();
        if (rank === 0 && box.kpSharp && box.kpTok === tok) {
          clearTimeout(box.kpSharp);
          sharpen();
        } else if (box.kpTok === tok && best < 0 && !pending.length) clearOther(art, key);
      };
      img.src = u;
    }
    function sharpen() {
      box.kpSharp = 0;
      load(1);
    }
    box.kpSharp = steps.length === 2 ? setTimeout(sharpen, 220) : 0;
    load(0);
  }
  // A title without any picture: the one before it must not stand for it. Its own, carried from the grid, stays.
  function clearOther(art, key) {
    var box = art.parentNode, live = artSlots(art)[box.kpLive];
    if (key && live.url && live.key !== key) setArt(art, '');
  }
  // A title's picture once its info is in (app.info resolves {} on failure): its backdrop, else its poster. Never the
  // poster first then the backdrop: on the TV the info and the 1920 px backdrop come after any wait worth setting,
  // and the poster, cut by its projection, gave way to the backdrop seconds later on every title (2026-11-27).
  function infoArt(art, inf, poster, key) {
    var bd = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
    if (bd) setArt(art, bd, true, key);
    else if (poster) setArt(art, poster, false, key);
    else clearOther(art, key);
  }
  // The picture behind title `it` ({ id, tmdb }), asked as soon as the title is known: its backdrop's address comes
  // from TMDB while the panel's info is still on its way; without a TMDB key, id or backdrop, the panel's info
  // decides as before (app.info is kept in memory: the screen's own request is the same one). live() is false once
  // the screen has moved on to another title.
  function titleArt(art, type, it, poster, live, preview) {
    if (!live()) return;
    cancelArt(art);
    var box = art.parentNode, tok = box.kpTok, key = type + ':' + it.id;
    function current() { return box.kpTok === tok && live(); }
    function panel() {
      function ready() {
        if (!current()) return;
        app().info(type, it.id, true, current).then(function (r) {
          if (current()) infoArt(art, (r && r.info) || {}, poster, key);
        });
      }
      // Fast TMDB artwork stays immediate. Don't fetch full sheets for each passing poster.
      if (preview) setTimeout(ready, 270);
      else ready();
    }
    if (!it.tmdb || !KP.tmdb || !KP.tmdb.enabled()) { panel(); return; }
    KP.tmdb.backdrop(type, it.tmdb).then(function (u) {
      if (!current()) return;
      if (u) setArt(art, u, true, key); else panel();
    }, function () { if (current()) panel(); });
  }


  // A title's own lettering (its TMDB logo) in place of its name, as on a streaming service. The name is held back
  // LOGO_MS at most; a logo that comes later serves the next visit, so a title never changes under the eyes.
  // Refused, the name shows: no logo in a language that suits, a dark one (unreadable here), a host without CORS.
  var LOGO_MS = 500, LOGO_AREA = 72000, LOGO_W = 540, LOGO_H = 156, logos = {};
  function readable(px) {
    var light = 0, alpha = 0;
    for (var i = 0; i + 3 < px.length; i += 4) {
      light += (px[i] * 0.21 + px[i + 1] * 0.72 + px[i + 2] * 0.07) * px[i + 3];
      alpha += px[i + 3];
    }
    return alpha > 0 && light / alpha > 100;
  }
  function logoOf(type, id, title) {
    // The title counts: a French and an English copy of one film do not take the same logo.
    var k = type + ':' + id + ':' + title;
    return logos[k] || (logos[k] = KP.tmdb.logo(type, id, title).then(function (url) {
      return url ? new Promise(function (done) {
        var img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = function () {
          try {
            var c = document.createElement('canvas'), x = c.getContext('2d');
            c.width = 48; c.height = 24;
            x.drawImage(img, 0, 0, 48, 24);
            done(readable(x.getImageData(0, 0, 48, 24).data) ? { url: url, ratio: img.width / img.height } : null);
          } catch (e) { done(null); }
        };
        img.onerror = function () { done(null); };
        img.src = url;
      }) : null;
    }).catch(function () { delete logos[k]; return null; }));
  }
  // changed(): the heading's height may differ from the name's.
  function titleLogo(h1, type, it, title, live, changed) {
    var my = h1.kpLogo = (h1.kpLogo || 0) + 1, late = false;
    h1.textContent = title;
    h1.style.opacity = '';
    if (!it.tmdb || !KP.tmdb || !KP.tmdb.enabled()) return;
    h1.style.opacity = '0';
    function show() {
      late = true;
      if (h1.kpLogo !== my) return;
      h1.style.opacity = '';
      KP.ui.rise(h1);
    }
    var timer = setTimeout(show, LOGO_MS);
    logoOf(type, it.tmdb, title).then(function (l) {
      if (late || h1.kpLogo !== my) return;
      clearTimeout(timer);
      if (l && live()) {
        // Equal areas: a long line of letters and a squat emblem weigh the same.
        var w = Math.min(LOGO_W, Math.sqrt(LOGO_AREA * l.ratio), LOGO_H * l.ratio);
        h1.innerHTML = '<img class="title-logo" crossorigin="anonymous" src="' + app().esc(l.url) + '" alt="' + app().esc(title) + '" style="width:' + Math.round(w) + 'px;height:' + Math.round(w / l.ratio) + 'px">';
        // app.js drops a picture that fails: without this the heading would stay empty.
        h1.querySelector('img').onerror = function () {
          if (h1.kpLogo !== my) return;
          h1.textContent = title;
          if (changed) changed();
        };
        if (changed) changed();
      }
      show();
    });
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
  // Porno (genres.js) stays hidden unless Réglages shows it, and always for a child profile.
  var ADULT = KP.genres ? KP.genres.ADULT_ID : 'x-porno';
  function hiddenCats(type) {
    var s = app().settings() || {}, set = idSet((s.hiddenCats || {})[type]);
    if (type !== 'live' && (!s.showAdult || (KP.profiles && KP.profiles.restricted()))) set[ADULT] = true;
    return set;
  }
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
  // topScore(it): { score, vote } when TMDB ranks the top row (weighted), null to leave the title out of it;
  // without topScore the top row ranks by the panel's rating, as the decade rows always do.
  var TOP_MAX = 9.8;
  function rowsAcc(topScore) {
    var top = [], dec = {}, seen = {};
    function keep(arr, x, k) {
      if (arr.length >= ROW_KEEP && x[k] <= arr[arr.length - 1][k]) return;
      var i = arr.length;
      while (i > 0 && arr[i - 1][k] < x[k]) i--;
      arr.splice(i, 0, x);
      if (arr.length > ROW_KEEP) arr.pop();
    }
    return {
      add: function (it, cat) {
        var r = Number(it.rating) || 0;
        // 9.8 and above is no audience's average: panels give 10 to new titles nobody has rated yet.
        // One card per work: its versions (FR and EN copies, same TMDB id or same title and year) count once.
        var n = KP.fmt.title(it.name), work = it.tmdb ? 't' + it.tmdb : 'n' + n.title.toLowerCase() + '|' + n.year;
        var rated = r > 0 && r < TOP_MAX, t = topScore ? topScore(it) : rated ? { score: r, vote: r } : null;
        if (seen[it.id] || seen[work] || (!rated && !t)) return;
        seen[it.id] = seen[work] = true;
        var x = { id: it.id, name: it.name, icon: it.icon, rating: r, ext: it.ext, added: it.added, tmdb: it.tmdb, cat: cat };
        // The top card shows the note it was ranked by.
        if (t) keep(top, Object.assign({}, x, { rating: t.vote, score: t.score }), 'score');
        if (!rated) return;
        var y = year(it);
        if (y < 1920 || y > 2100) return;
        var d = y - y % 10, b = dec[d] || (dec[d] = { n: 0, list: [] });
        b.n++;
        keep(b.list, x, 'rating');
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
      var tm = !!(KP.tmdb && KP.tmdb.enabled());
      var sig = JSON.stringify([6, m && m.at, Object.keys(hiddenCats(type)).sort(), tm]), memo = rowsMemo[type];
      if (memo && memo.sig === sig) return memo.p;
      var stored = (app().load('homeRows') || {})[type];
      var p = stored && stored.sig === sig ? Promise.resolve(stored.r) : scanRows(type, tm).then(function (r) {
        // Rows ranked without TMDB because it failed are not kept: the next start asks again.
        if (r.fallback) return r;
        var s = app().load('homeRows') || {};
        s[type] = { sig: sig, r: r };
        app().save('homeRows', s);
        return r;
      }, function (e) { delete rowsMemo[type]; throw e; });
      rowsMemo[type] = { sig: sig, p: p };
      return p;
    });
  }
  // The panel's rating says nothing of how many rated it: a 9.5 from three viewers topped the row. With a TMDB key
  // the top row takes TMDB's titles rated by at least TOP_VOTES people, weighted by their count (the IMDb Top 250
  // formula): (v·R + m·C) / (v + m), m = TOP_WEIGHT and C = TOP_PRIOR, about TMDB's average note: few votes pull a
  // title toward an ordinary film. The list's own mean (8.5 for series) pulled too little: a 9.6 from 436 viewers
  // ranked above Chernobyl on the owner's catalogue (2026-11-27).
  // ponytail: TOP_PAGES × 20 best averages only; a catalogue holding few of them gets a short row.
  var TOP_VOTES = { vod: 1000, series: 200 }, TOP_WEIGHT = { vod: 5000, series: 2000 }, TOP_PRIOR = 7, TOP_PAGES = 20;
  function weighted(scores, m) {
    if (!Object.keys(scores).length) return null;
    var titles = titleIndex(scores);
    return function (it) {
      var id = tmdbFor(it, titles), s = id && scores[id];
      return s ? { score: (s.votes * s.vote + m * TOP_PRIOR) / (s.votes + m), vote: s.vote } : null;
    };
  }
  function scanRows(type, tm) {
    var hidden = hiddenCats(type), v = TOP_VOTES[type] || 1000, m = TOP_WEIGHT[type] || 5000;
    var scores = tm ? KP.tmdb.wellRated(type === 'series' ? 'tv' : 'movie', v, TOP_PAGES).then(function (s) { return weighted(s, m); }, function () { return false; }) : Promise.resolve(null);
    return scores.then(function (f) {
      var acc = rowsAcc(f || undefined);
      return KP.db.eachCategory(type, function (list, cat) {
        // Porno never ranks in the home rows, shown or not (the owner's request, 2026-12-05).
        if (!hidden[cat] && cat !== ADULT) list.forEach(function (it) { acc.add(it, cat); });
      }).then(function () { var r = acc.result(); if (f === false) r.fallback = true; return r; });
    });
  }

  // Panels file many titles under no genre (« Netflix », « 4K », « Nouveautés »): with a TMDB key, a genre category
  // also lists the catalogue's titles TMDB files under that genre, whatever their category. The query comes from
  // genres.js, keyed by the app's category id ('g-horreur').
  // ponytail: TMDB's GENRE_PAGES most voted and most popular pages per genre (about 340 of the owner's English
  // horror films), asked again at each start of the app; titles without TMDB id in the list are not found this way.
  var GENRE_PAGES = 30, genreMemo = {};
  function genreQuery(type, catId) { return KP.genres ? KP.genres.tmdbQuery(type, catId) : ''; }
  // null when the category is no genre or there is no TMDB key; else a promise of the catalogue's titles of that
  // genre (hidden categories left out, each title once), kept until the next sync.
  function genreItems(type, cat) {
    var q = genreQuery(type, cat && cat.id);
    if (!q || !KP.tmdb || !KP.tmdb.enabled()) return null;
    return KP.db.getMeta().then(function (m) {
      var hidden = hiddenCats(type), sig = JSON.stringify([m && m.at, Object.keys(hidden).sort()]), k = type + q, memo = genreMemo[k];
      if (memo && memo.sig === sig) return memo.p;
      var manga = cat.id === KP.genres.MANGA.id;
      var p = KP.tmdb.byGenre(type === 'series' ? 'tv' : 'movie', q, GENRE_PAGES, manga ? 4 : undefined).then(function (ids) {
        var out = [], seen = {}, titles = titleIndex(ids);
        return KP.db.eachCategory(type, function (list, c) {
          if (hidden[c] || c === ADULT) return;
          list.forEach(function (it) { var id = tmdbFor(it, titles); if (id && ids[id] && !seen[it.id]) { seen[it.id] = true; out.push(it); } });
        }).then(function () { return out; });
      });
      genreMemo[k] = { sig: sig, p: p };
      p.catch(function () { if (genreMemo[k] && genreMemo[k].p === p) delete genreMemo[k]; });
      return p;
    });
  }

  // TMDB id → [{ id, cat, n }] (every version of a work in the synced catalogue, server order; n is the
  // normalised name). Rebuilt when a sync changes meta.at; the promise is memoised.
  // Panels whose lists carry no TMDB id (two of the three tried on 2026-12-05): a row without one is filed under its
  // title and year instead, so the TMDB works of an actor, a saga or Découvrir still find it.
  // ponytail: exact title after normalisation, year within one; a title translated otherwise than TMDB's French or
  // original one is missed. Index rows hold the normalised (lower-case) name: raised again for fmt's prefix rules.
  var mapMemo = {};
  function titleKey(title, year) {
    var t = KP.search.normalize(title).replace(/[^a-z0-9]+/g, ' ').trim();
    return t ? 't:' + t + '|' + (year || '') : '';
  }
  // TMDB results { id: { title, original, year } } by title and year, French and original names alike.
  function titleIndex(byId) {
    var t = {};
    Object.keys(byId).forEach(function (id) {
      var w = byId[id];
      if (w && typeof w === 'object' && w.year) [w.title, w.original].forEach(function (n) { var k = titleKey(n || '', w.year); if (k) t[k] = id; });
    });
    return t;
  }
  // A catalogue item's TMDB id: its own, else the result its title names with its year within one (a list without
  // TMDB ids, as two panels of 2026-12-05 have). No year, no match: a bare title is too often shared.
  function tmdbFor(it, titles) {
    if (it.tmdb) return it.tmdb;
    var n = KP.fmt.title(String(it.name).toUpperCase()), y = Number(n.year);
    if (!y) return null;
    return titles[titleKey(n.title, y)] || titles[titleKey(n.title, y - 1)] || titles[titleKey(n.title, y + 1)] || null;
  }
  function nameKey(name) { var t = KP.fmt.title(String(name).toUpperCase()); return titleKey(t.title, t.year); }
  function buildMap(index) {
    var map = {};
    index.forEach(function (r) {
      var k = r[3] || nameKey(r[0]);
      if (k) (map[k] || (map[k] = [])).push({ id: r[1], cat: r[2], n: r[0] });
    });
    return map;
  }
  // One card per work in a list (the owner's choice, 2026-12-05): copies of a title (VF, VO, 4K: same TMDB id, else same
  // title and year) show once, the copy in the owner's first synced language first; the fiche's Versions holds the others.
  function onePerWork(list, langs) {
    var want = langs && langs[0], at = {}, out = [];
    list.forEach(function (it) {
      var k = it.tmdb ? String(it.tmdb) : nameKey(KP.search.normalize(it.name)) || 'id:' + it.id, i = at[k];
      if (i == null) { at[k] = out.length; out.push(it); return; }
      if (want && KP.lang.ofTitle(it.name) === want && KP.lang.ofTitle(out[i].name) !== want) out[i] = it;
    });
    return out;
  }
  // The catalogue versions of a TMDB work { tmdb, title, original, year }: by id, else by title and year; null when absent.
  function versionsOf(map, w) {
    if (map[w.tmdb]) return map[w.tmdb];
    var y = Number(w.year) || 0, years = y ? [y, y - 1, y + 1, ''] : [''], names = [w.title, w.original];
    for (var i = 0; i < names.length; i++) {
      for (var j = 0; names[i] && j < years.length; j++) {
        var hit = map[titleKey(names[i], years[j])];
        if (hit) return hit;
      }
    }
    return null;
  }
  // The index rows of a type, read once per sync for every screen (Découvrir, Recherche, the player, Reprendre).
  // ponytail: about 10 MB kept for 78 000 titles; drop it on leaving the app if the TV runs short.
  var indexMemo = {};
  function index(type) {
    return KP.db.getMeta().then(function (m) {
      var at = m && m.at, memo = indexMemo[type];
      if (memo && memo.at === at) return memo.p;
      indexMemo[type] = { at: at, p: KP.db.getIndex(type).catch(function (e) { delete indexMemo[type]; throw e; }) };
      return indexMemo[type].p;
    });
  }
  function tmdbMap(type) {
    return KP.db.getMeta().then(function (m) {
      var at = m && m.at, memo = mapMemo[type];
      if (memo && memo.at === at) return memo.p;
      mapMemo[type] = { at: at, p: index(type).then(buildMap) };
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
  // label: the language from the title prefix (the categories are the app's genres since 2026-12-05: they no longer
  // tell a copy from another).
  function versions(type, it) {
    var key = it.tmdb || nameKey(KP.search.normalize(it.name));
    if (!key) return Promise.resolve([]);
    return tmdbMap(type).then(function (map) {
      var vs = map[key] || [];
      if (vs.length < 2) return [];
      return vs.map(function (v) { return { v: v, label: KP.lang.label(versionLang(v)) }; });
    });
  }
  // What tells copies of one title apart besides the language: "4K · HDR · VOSTFR".
  var VERSION_TAG = /(?:^|[^A-Z0-9])(2160P|1080P|720P|4K|UHD|FHD|HDR10\+?|HDR|DOLBY VISION|DV|ATMOS|HEVC|H265|3D|IMAX|MULTI|VOSTFR|VOST|VFF|VFQ|EXTENDED|REMASTERED|DIRECTOR'?S CUT)(?=[^A-Z0-9]|$)/g;
  function versionTags(name) {
    var s = String(name || '').normalize('NFKC').toUpperCase(), out = [], m;
    VERSION_TAG.lastIndex = 0;
    while ((m = VERSION_TAG.exec(s))) if (out.indexOf(m[1]) < 0) out.push(m[1]);
    return out;
  }
  // The versions as rows of a choice [{ x, label, sub, current }], their names read from the synced items.
  function versionRows(type, list, id) {
    return Promise.all(list.map(function (x) { return item(type, x.v).catch(function () { return null; }); })).then(function (its) {
      return list.map(function (x, i) {
        var name = its[i] ? its[i].name : x.v.n, t = KP.fmt.title(name);
        return { x: x, label: [x.label].concat(versionTags(name)).join(' · '), sub: t.title + (t.year ? ' (' + t.year + ')' : ''), current: String(x.v.id) === String(id) };
      });
    });
  }
  // The synced item of an id (a Reprendre entry), null when the last sync dropped it.
  function itemById(type, id) {
    return index(type).then(function (rows) {
      var r = rows.filter(function (x) { return String(x[1]) === String(id); })[0];
      return r ? item(type, { id: r[1], cat: r[2] }) : null;
    });
  }
  // The TMDB id alone, read in the index: no bucket of titles to load.
  function tmdbOf(type, id) {
    return index(type).then(function (rows) {
      var r = rows.filter(function (x) { return String(x[1]) === String(id); })[0];
      return r && r[3];
    });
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
      var vs = versionsOf(map, w);
      if (!vs || String(w.tmdb) === String(selfId) || seen[w.tmdb]) return null;
      seen[w.tmdb] = true;
      return { w: w, versions: vs };
    }).filter(Boolean);
  }

  // The synced item behind an index row. The last few categories read stay in memory: a row of similar titles
  // often hits the same ones. ponytail: 4 categories; raise it if the TV has memory to spare.
  // Keyed on the sync too, so a new sync never serves an old category; a failed read is not kept.
  var catCache = [];
  function same(v) { return function (it) { return String(it.id) === String(v.id); }; }
  // A film or series comes from its id bucket (a few hundred titles); a catalogue synced before the buckets, and the
  // live channels, from the category.
  function item(type, v) {
    if (type === 'live' || !KP.db.getBucket) return fromCat(type, v);
    return KP.db.getBucket(type, v.id).then(function (b) { return b ? b.filter(same(v))[0] || null : fromCat(type, v); });
  }
  function fromCat(type, v) {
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
      return list.filter(same(v))[0] || null;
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
    hiddenCats: hiddenCats, ADULT: ADULT, without: without, watchlist: watchlist, inWatchlist: inWatchlist, toggleWatchlist: toggleWatchlist,
    ROW_KEEP: ROW_KEEP, genreQuery: genreQuery, genreItems: genreItems, rowsAcc: rowsAcc, weighted: weighted, decadeLabel: decadeLabel, homeRows: homeRows,
    buildMap: buildMap, versionsOf: versionsOf, onePerWork: onePerWork, tmdbMap: tmdbMap, versionLang: versionLang, pickVersion: pickVersion, versions: versions, versionTags: versionTags, versionRows: versionRows, switchVersion: switchVersion, itemById: itemById, tmdbOf: tmdbOf, index: index, inCatalog: inCatalog, item: item,
    langTag: langTag, langChip: langChip, rateChip: rateChip, thumb: thumb, setArt: setArt, cancelArt: cancelArt, carryArt: carryArt, titleArt: titleArt, orderCats: orderCats, saveOrder: saveOrder, holdOk: holdOk, ico: ico, TICK: TICK, sorts: SORTS, prog: prog, titleLogo: titleLogo
  };
})();
