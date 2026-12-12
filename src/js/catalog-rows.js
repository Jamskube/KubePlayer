// Building blocks of the catalogue screens: a poster row (similar titles, saga, home rows), the stack of rows under
// a fiche, and a small action menu opened with the Info key.
var KP = self.KP || (self.KP = {});

// Liquid Glass bits shared by the catalogue screens (glass.css primitives).
KP.glassCat = {
  // A poster or thumbnail with an image wears .kp-skel until the image loads or fails (then the title shows).
  // load/error do not bubble: one capturing listener per screen covers every image it will ever hold. On error
  // app.js has already removed the image (document capture runs first): the parent comes from the event path.
  skel: function (root) {
    function done(e) {
      var p = e.composedPath()[1];
      if (e.target.tagName === 'IMG' && p && p.classList) p.classList.remove('kp-skel');
    }
    root.addEventListener('load', done, true);
    root.addEventListener('error', done, true);
  },
  // n grey posters (or episode thumbnails) standing for a row that is still loading.
  skelRow: function (n, html) { var s = ''; for (var i = 0; i < n; i++) s += html; return s; },
  // Returns set(el): el's text scrolls (KP.ui.marquee) and the previous one stops; set(null) stops it.
  marquee: function () {
    var cur = null;
    return function (el) {
      if (el === cur) return;
      if (cur) KP.ui.marquee(cur, false);
      cur = el;
      if (el) KP.ui.marquee(el, true);
    };
  },
  // Ambient tint of a fiche: its .tint layer takes the poster's colour once sampled (catalog-lib.js
  // posterTint); without one the fiche keeps its usual look. Never waited for.
  tint: function (root, url) {
    KP.catlib.posterTint(url).then(function (c) {
      if (!c) return;
      var t = root.querySelector('.tint'), rgb = c.join(',');
      t.style.background = 'radial-gradient(70% 80% at 20% 30%,rgba(' + rgb + ',.30) 0%,rgba(' + rgb + ',.10) 55%,rgba(' + rgb + ',0) 100%)';
      t.classList.add('on');
    });
  },
  // A rating label ("IMDb 9,3/10", omdb.js labels) as a small glass chip: source dimmed, score bright.
  rating: function (label) {
    // The score starts at the first digit after a space: "Rotten Tomatoes" | "93 %".
    var esc = KP.app.esc, m = /^(.*?) (\d.*)$/.exec(String(label));
    return '<span class="rchip">' + (m ? '<span>' + esc(m[1]) + '</span>' + esc(m[2]) : esc(String(label))) + '</span>';
  },
  // .kp-empty: icon (KP.icons markup), then title and help, both already escaped.
  empty: function (icon, title, help) {
    return '<div class="kp-empty"><span class="kp-empty-ic">' + icon + '</span><b>' + title + '</b><span>' + help + '</span></div>';
  }
};

// A titled row of posters. Long collections can supply raw entries and makeCard, formatting only the window.
// key(act) returns false when the focus leaves upwards, 'down' downwards, 'left' past the first poster, else true.
KP.posterRow = function (title, makeCard) {
  'use strict';
  var A = KP.app, esc = A.esc, CARD_W = 172, LOGO_W = 246;
  var el = document.createElement('section');
  el.className = 'castrow prow';
  el.hidden = true;
  el.innerHTML = '<h2 class="h2"></h2><div class="strip"></div>';
  var strip = el.querySelector('.strip'), list = [], idx = 0, mq = KP.glassCat.marquee();
  el.querySelector('.h2').innerHTML = title;

  var focusedCard = null, shift = -1, first = 0, end = 0, ready = {};
  function card(i) {
    if (!makeCard || !list[i]) return list[i];
    return ready[i] || (ready[i] = makeCard(list[i]));
  }
  function html(i) {
    var x = card(i);
    return '<div class="slot' + (x.logo ? ' chl' : '') + '"><span class="poster kp-sheen' + (x.img ? ' kp-skel' : '') + '"><span class="pt">' + esc(x.title) + '</span>' +
      (x.img ? '<img src="' + esc(KP.catlib.thumb(x.img, 'w185')) + '" alt="" loading="lazy" decoding="async">' : '') + (x.lang ? '<span class="lchip">' + esc(x.lang) + '</span>' : '') + KP.catlib.rateChip(x.rate) + (x.tick ? KP.catlib.TICK : '') + '</span>' +
      '<span class="pn kp-marquee"><span>' + esc(x.title) + '</span></span>' + (x.sub ? '<span class="c3 pr">' + esc(x.sub) + '</span>' : '') + '</div>';
  }
  // Keep the overlap (including decoded posters) and two spare cards per side. The first margin
  // leaves each surviving poster at its original coordinate while the strip slides.
  function windowAt(start, n, w) {
    var from = Math.max(0, start - 2), to = Math.min(list.length, start + n + 2);
    if (first === from && end === to) return;
    if (strip.firstElementChild) strip.firstElementChild.style.marginLeft = '';
    while (first < end && first < from) { strip.firstElementChild.remove(); delete ready[first++]; }
    while (first < end && end > to) { strip.lastElementChild.remove(); delete ready[--end]; }
    if (first === end) first = end = from;
    var left = '', right = '';
    while (first > from) left = html(--first) + left;
    while (end < to) right += html(end++);
    if (left) strip.insertAdjacentHTML('afterbegin', left);
    if (right) strip.insertAdjacentHTML('beforeend', right);
    if (first) strip.firstElementChild.style.marginLeft = first * w + 'px';
  }
  function set(l, heading, saved) {
    mq(null);
    focusedCard = null;
    shift = -1;
    ready = {};
    first = end = 0;
    strip.innerHTML = '';
    list = l || [];
    if (heading) el.querySelector('.h2').innerHTML = heading;
    idx = Math.min(idx, Math.max(0, list.length - 1));
    if (saved && saved.id != null) {
      var at = list.findIndex(function (x) { return x.type === saved.type && String(x.id) === String(saved.id); });
      if (at >= 0) idx = at;
    }
    el.hidden = !list.length;
    if (list.length) paint(false);
  }

  function paint(on, moving) {
    var w = list[0] && list[0].logo ? LOGO_W : CARD_W, n = Math.floor(1728 / w);
    var start = Math.max(0, Math.min(idx - Math.floor(n / 2), list.length - n)), x = start * w;
    if (shift !== x) {
      windowAt(start, n, w);
      shift = x;
      strip.style.transform = 'translateX(' + -x + 'px)';
    }
    var next = on ? strip.children[idx - first] : null;
    if (focusedCard !== next) {
      if (focusedCard) focusedCard.classList.remove('focus');
      if (next) next.classList.add('focus');
      focusedCard = next;
    }
    mq(!moving && next ? next.querySelector('.kp-marquee') : null);
  }

  function key(act, defer) {
    if (act === 'up' || act === 'back') return false;
    if (act === 'down') return 'down';
    if (act === 'left') { if (idx === 0) return 'left'; idx--; }
    else if (act === 'right') idx = Math.min(list.length - 1, idx + 1);
    else if (act === 'enter' && list[idx]) card(idx).run();
    if (!defer) paint(true);
    return true;
  }

  return { el: el, set: set, paint: paint, key: key, has: function () { return list.length > 0; }, focused: function () { return card(idx); } };
};

// Rows below a fiche's fold (Distribution, Titres similaires, Saga), one column. While row k has the focus the
// fiche lifts so that row sits where the Distribution row alone used to (class `low`, app.css).
KP.sheetRows = function (root, rows) {
  'use strict';
  // ROW_TOP: where the focused row sits once lifted, whatever the box's resting top (it peeks on a film).
  var ROW_TOP = 660, ROW_H = 400, MOVED = '.sheet,.seasons,.eps,.none,.below';
  var box = document.createElement('div');
  box.className = 'below';
  rows.forEach(function (r) { box.appendChild(r.el); });
  // Before the top edge and the clock, so lifted rows pass under them.
  var edge = root.querySelector('.kp-edge');
  if (edge && edge.parentNode === root) root.insertBefore(box, edge); else root.appendChild(box);
  var cur = 0;
  KP.fiche.peek(root);

  function shown() { return rows.filter(function (r) { return r.has(); }); }
  function lift(k) {
    // OK on an actor opens their page before the row repaints: off screen offsetTop reads 0, and the
    // fiche would come back pushed down. The lift already in place is the right one to come back to.
    if (!box.isConnected) return;
    var y = k < 0 ? '' : 'translateY(' + -(box.offsetTop - ROW_TOP + k * ROW_H) + 'px)';
    Array.prototype.forEach.call(root.querySelectorAll(MOVED), function (e) { e.style.transform = y; });
    // The lifted fiche fades under the top edge (.kp-edge, catalog.css).
    root.classList.toggle('scrolled', k >= 0);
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
  // Titres similaires puts the watched films last; Saga keeps its release order.
  function cards(list, seenLast) {
    var w = C.watched(), out = list.map(function (x) {
      return { title: x.w.title, sub: x.w.year, img: x.w.poster, run: function () { open(x.versions); },
        tick: type === 'vod' && x.versions.some(function (v) { return C.isWatched('vod', v.id, w); }) };
    });
    return (seenLast ? C.seenLast(out, function (c) { return c.tick; }) : out).slice(0, 20);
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
      similar.set(cards(C.inCatalog(d.similar, map, tmdbId), true));
      if (d.collection) {
        KP.tmdb.collection(d.collection.id).then(function (c) {
          saga.set(cards(C.inCatalog(c.parts, map, tmdbId)), 'Saga <span class="c3">· ' + esc(c.name || d.collection.name) + '</span>');
        }, function () { /* no saga row */ });
      }
    }).catch(function () { /* TMDB unreachable: the fiche keeps the server's data */ });
  }

  return { load: load, rows: function () { return rows; }, has: function () { return !!rows && rows.has(); } };
};

// Held OK on a poster: what its fiche offers, without opening it (the owner's request, 2026-12-05): the fiche,
// favourites, watched (films) and À voir. Resolves the open menu; changed() runs after a mark changes.
KP.posterMenu = function (root, type, it, changed) {
  'use strict';
  var A = KP.app, C = KP.catlib, film = type === 'vod';
  return KP.db.favs.has(type, it.id).then(function (fav) {
    var seen = film && C.isWatched('vod', it.id), later = C.inWatchlist(type, it.id), rows = [];
    function after(msg) { A.toast(msg); if (changed) changed(); }
    rows.push({ label: 'Voir la fiche', run: function () { A.push(film ? 'film' : 'serie', it); } });
    rows.push({ label: fav ? 'Retirer des favoris' : 'Ajouter aux favoris', run: function () {
      KP.db.favs.toggle({ type: type, id: it.id, name: it.name, icon: it.icon, rating: it.rating, ext: it.ext }).then(function (f) {
        after(f ? 'Ajouté aux favoris' : 'Retiré des favoris');
      });
    } });
    if (film) rows.push({ label: seen ? 'Marquer comme non vu' : 'Marquer comme vu', run: function () {
      C.setWatched(['vod:' + it.id], !seen);
      after(seen ? 'Marqué comme non vu' : 'Marqué comme vu');
    } });
    rows.push({ label: later ? 'Retirer de « À voir »' : 'Ajouter à « À voir »', run: function () {
      after(C.toggleWatchlist(type, it) ? 'Ajouté à « À voir » : retrouvez-le dans Découvrir' : 'Retiré de « À voir »');
    } });
    rows.push({ label: 'Annuler', run: function () {} });
    return KP.catmenu(root, KP.fmt.title(it.name).title, rows);
  });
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

// A fiche's action buttons. Items with `text` are secondary: they keep their label while the row fits the
// sheet, and fold into round icons from the right when it does not (resume + restart + trailer + version
// + the round ones is wider than the sheet). A folded button's label shows under the row like the others'.
KP.fiche = {
  acts: function (box, list) {
    'use strict';
    var esc = KP.app.esc;
    list.forEach(function (a) { if (a.text) { a.icon = false; a.label = ''; } });
    box.innerHTML = list.map(function (a) {
      return '<button class="btn' + (a.icon ? ' icon' + (a.fav ? ' fav' : a.on ? ' on' : '') : '') + '"' + (a.label ? ' aria-label="' + esc(a.label) + '"' : '') + '>' +
        a.html + (a.text ? '<span class="bl">' + esc(a.text) + '</span>' : '') + '</button>';
    }).join('');
    for (var i = list.length - 1; i >= 0 && box.scrollWidth > box.clientWidth; i--) {
      if (!list[i].text) continue;
      list[i].icon = true;
      list[i].label = list[i].text;
      box.children[i].classList.add('icon');
      box.children[i].setAttribute('aria-label', list[i].text);
    }
  },
  // A film's rows peek in at 904px (catalog.css), or lower when a two-line title or the resume bar makes the
  // sheet taller. Not while lifted: the lift is measured from this top on the next repaint.
  peek: function (root) {
    var box = root.querySelector('.below'), sheet = root.querySelector('.sheet');
    if (!box || !sheet || !root.classList || !root.classList.contains('film') || root.classList.contains('scrolled')) return;
    box.style.top = Math.max(904, sheet.offsetTop + sheet.offsetHeight + 48) + 'px';
  }
};
