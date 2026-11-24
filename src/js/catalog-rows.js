// Building blocks of the catalogue screens: a poster row (similar titles, saga, home rows), the stack of rows under
// a fiche, and a small action menu opened with the Info key.
var KP = self.KP || (self.KP = {});

// A titled row of posters. set(list) with list = [{ title, sub, img, tick, logo, run }].
// key(act) returns false when the focus leaves upwards, 'down' downwards, 'left' past the first poster, else true.
KP.posterRow = function (title) {
  'use strict';
  var A = KP.app, esc = A.esc, CARD_W = 172, LOGO_W = 246;
  var el = document.createElement('section');
  el.className = 'castrow prow';
  el.hidden = true;
  el.innerHTML = '<h2 class="h2"></h2><div class="strip"></div>';
  var strip = el.querySelector('.strip'), list = [], cards = [], idx = 0;
  el.querySelector('.h2').innerHTML = title;

  function set(l, heading) {
    list = l || [];
    if (heading) el.querySelector('.h2').innerHTML = heading;
    strip.innerHTML = list.map(function (x) {
      return '<div class="slot' + (x.logo ? ' chl' : '') + '"><span class="poster"><span class="pt">' + esc(x.title) + '</span>' +
        (x.img ? '<img src="' + esc(x.img) + '" alt="">' : '') + (x.tick ? KP.catlib.TICK : '') + '</span>' +
        '<span class="pn">' + esc(x.title) + '</span>' + (x.sub ? '<span class="c3 pr">' + esc(x.sub) + '</span>' : '') + '</div>';
    }).join('');
    cards = Array.prototype.slice.call(strip.children);
    idx = Math.min(idx, Math.max(0, list.length - 1));
    el.hidden = !list.length;
  }

  function paint(on) {
    A.focus(cards, on ? idx : -1);
    var w = list[0] && list[0].logo ? LOGO_W : CARD_W, n = Math.floor(1728 / w);
    strip.style.transform = 'translateX(' + -Math.max(0, Math.min(idx - Math.floor(n / 2), list.length - n)) * w + 'px)';
  }

  function key(act) {
    if (act === 'up' || act === 'back') return false;
    if (act === 'down') return 'down';
    if (act === 'left') { if (idx === 0) return 'left'; idx--; }
    else if (act === 'right') idx = Math.min(list.length - 1, idx + 1);
    else if (act === 'enter' && list[idx]) list[idx].run();
    paint(true);
    return true;
  }

  return { el: el, set: set, paint: paint, key: key, has: function () { return list.length > 0; } };
};

// Rows below a fiche's fold (Distribution, Titres similaires, Saga), one column. While row k has the focus the
// fiche lifts so that row sits where the Distribution row alone used to (class `low`, app.css).
KP.sheetRows = function (root, rows) {
  'use strict';
  var LIFT = 440, ROW_H = 400, MOVED = '.sheet,.seasons,.eps,.none,.below';
  var box = document.createElement('div');
  box.className = 'below';
  rows.forEach(function (r) { box.appendChild(r.el); });
  root.appendChild(box);
  var cur = 0;

  function shown() { return rows.filter(function (r) { return r.has(); }); }
  function lift(k) {
    var y = k < 0 ? '' : 'translateY(' + -(LIFT + k * ROW_H) + 'px)';
    Array.prototype.forEach.call(root.querySelectorAll(MOVED), function (e) { e.style.transform = y; });
  }
  function paint(on) {
    var s = shown();
    cur = Math.min(cur, Math.max(0, s.length - 1));
    s.forEach(function (r, i) { r.paint(on && i === cur); });
    lift(on ? cur : -1);
  }

  return {
    has: function () { return shown().length > 0; },
    enter: function () { cur = 0; paint(true); },
    leave: function () { paint(false); },
    // false when the focus goes back up to the fiche.
    key: function (act) {
      var s = shown(), r = s[cur], res = r ? r.key(act) : false;
      if (res === false) { if (cur === 0) { paint(false); return false; } cur--; }
      else if (res === 'down' && cur < s.length - 1) cur++;
      paint(true);
      return true;
    }
  };
};

// What a fiche shows under its fold and next to its rating, from TMDB: Distribution, Titres similaires and Saga
// (kept to the catalogue), and the age rating, vote and OMDb ratings handed to onDetails. Invisible without a key.
KP.sheetExtras = function (type, root) {
  'use strict';
  var A = KP.app, C = KP.catlib, esc = A.esc;
  var similar = KP.posterRow('Titres similaires'), saga = KP.posterRow('Saga'), cast = null, rows = null;

  // The version in the owner's first synced language opens (FR-16).
  function open(versions) {
    KP.db.getMeta().then(function (m) { return C.item(type, C.pickVersion(versions, m && m.langs)); }).then(function (it) {
      if (it) A.push(type === 'vod' ? 'film' : 'serie', it);
    });
  }
  function cards(list) {
    var w = C.watched();
    return list.slice(0, 20).map(function (x) {
      return { title: x.w.title, sub: x.w.year, img: x.w.poster, run: function () { open(x.versions); },
        tick: type === 'vod' && x.versions.some(function (v) { return C.isWatched('vod', v.id, w); }) };
    });
  }

  // info: the panel's info, whose own IMDb id goes before TMDB's; TMDB's serves when the panel's gives no rating.
  // onDetails gets one object that grows as answers come: TMDB's details, then `omdb` (omdb.js ratings).
  function load(tmdbId, onDetails, info) {
    var out = {}, own = KP.omdb ? KP.omdb.idFrom(info) : '';
    function show(part) { Object.keys(part).forEach(function (k) { out[k] = part[k]; }); onDetails(out); }
    // Resolves the ratings shown, or null; never rejects.
    function ratings(id) {
      if (!id || !KP.omdb || !KP.omdb.enabled()) return Promise.resolve(null);
      return KP.omdb.ratings(id).then(function (r) { if (r) show({ omdb: r }); return r; }).catch(function () { return null; });
    }
    cast = KP.cast(type, tmdbId);
    rows = KP.sheetRows(root, [cast, similar, saga]);
    cast.load();
    var ownRatings = ratings(own);
    if (!tmdbId || !KP.tmdb.enabled()) return;
    Promise.all([KP.tmdb.details(type, tmdbId), C.tmdbMap(type)]).then(function (r) {
      var d = r[0], map = r[1];
      show(d);
      ownRatings.then(function (got) { if (!got && d.imdb && d.imdb !== own) ratings(d.imdb); });
      similar.set(cards(C.inCatalog(d.similar, map, tmdbId, C.hiddenTitles(type))));
      if (d.collection) {
        KP.tmdb.collection(d.collection.id).then(function (c) {
          saga.set(cards(C.inCatalog(c.parts, map, tmdbId, C.hiddenTitles(type))), 'Saga <span class="c3">· ' + esc(c.name || d.collection.name) + '</span>');
        }, function () { /* no saga row */ });
      }
    }).catch(function () { /* TMDB unreachable: the fiche keeps the server's data */ });
  }

  return { load: load, rows: function () { return rows; }, has: function () { return !!rows && rows.has(); } };
};

// A short list of actions over the screen. rows: [{ label, run }]. key(act) returns false once closed.
KP.catmenu = function (root, title, rows) {
  'use strict';
  var A = KP.app, esc = A.esc, idx = 0;
  var el = document.createElement('div');
  el.className = 'kmenu';
  el.innerHTML = '<div class="kmenu-box"><h2>' + esc(title) + '</h2>' +
    rows.map(function (r) { return '<button class="btn">' + esc(r.label) + '</button>'; }).join('') + '</div>';
  root.appendChild(el);
  var btns = el.querySelectorAll('.btn');
  A.focus(btns, 0);
  function close() { if (el.parentNode) el.parentNode.removeChild(el); }
  return {
    key: function (act) {
      if (act === 'back' || act === 'info') { close(); return false; }
      if (act === 'up') idx = Math.max(0, idx - 1);
      else if (act === 'down') idx = Math.min(rows.length - 1, idx + 1);
      else if (act === 'enter') { close(); rows[idx].run(); return false; }
      A.focus(btns, idx);
      return true;
    },
    close: close
  };
};
