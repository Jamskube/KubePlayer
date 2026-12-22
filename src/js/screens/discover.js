// Découvrir: the À voir list, then what the app suggests from what this profile watches (KP.discover). With a TMDB
// key, the recommendations of the titles in progress, watched, liked or saved, kept to the catalogue and merged into
// « Recommandé pour vous », then one row per recent title; without one too, the best rated of the categories those
// titles come from. The focused title shows on top with the reason it is suggested.
KP.screens.discover = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib, D = KP.discover, esc = A.esc;
  // SEEDS: titles asked to TMDB (one cached request each); BECAUSE: rows « Parce que… »; CAT_ROWS: category rows.
  var SEEDS = 8, BECAUSE = 2, CAT_ROWS = 2, ROW_N = 20, MIN_ROW = 4, ROW_H = 360, INFO_MS = 400;
  var rail = A.rail('discover');

  var el = document.createElement('div');
  el.className = 'scr discover';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-c" aria-hidden="true"></div>' +
    '<h1 class="page">Découvrir <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<section class="peek" hidden><div class="c2 meta"></div><h2></h2><p class="why"></p><p class="c2 plot"></p></section>' +
    '<div class="drows"><div class="dstack"></div></div><div class="none" hidden></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  var stack = $('.dstack'), art = $('.art');
  var place = A.position('discover'), restoring = !!place.row;
  var rows = {}, order = [], mIdx = 0, zone = 'rows', peeked = null, infoTimer = null, gen = 0, loadGen = 0, stopClock = null;
  // The id tables of the catalogue outlive the screen (rebuilt on each visit, they cost about a second on the TV,
  // 2026-12-05): kept on the factory until the next sync. ponytail: a few MB for 78 000 titles.
  var ctx = null, sigDone = null, memoOf = KP.screens.discover;

  function kind(type) { return type === 'vod' ? 'Film' : 'Série'; }
  function meta(type, year, rating) { return [kind(type), year, rating ? I.star + F.rating(rating) : ''].filter(Boolean).join(' · '); }
  function open(type, it) { A.push(type === 'vod' ? 'film' : 'serie', it); }

  // A card from a catalogue item (À voir, category rows) or from a TMDB work and the catalogue version picked for it.
  function itemCard(type, it, why) {
    var n = F.title(it.name);
    return { type: type, id: it.id, tmdb: it.tmdb, title: n.title, lang: C.langTag(it.name), sub: kind(type) + (n.year ? ' · ' + n.year : ''), img: it.icon,
      rate: it.rating, tick: type === 'vod' && !!ctx.w['vod:' + it.id], why: why, meta: meta(type, n.year, it.rating), run: function () { open(type, it); } };
  }
  function workCard(type, w, v, why) {
    return { type: type, id: v.id, tmdb: w.tmdb, title: w.title, sub: kind(type) + (w.year ? ' · ' + w.year : ''), img: w.poster, rate: w.vote, why: why,
      meta: meta(type, w.year, w.vote), run: function () { C.item(type, v).then(function (it) { if (it) open(type, it); }); } };
  }

  function byId(index) { var m = {}; (index || []).forEach(function (r) { m[String(r[1])] = { cat: r[2], tmdb: r[3] }; }); return m; }
  function entry(type, id) { return ctx.idx[type][String(id)] || null; }
  // Suggested only when not watched, not one of the profile's own titles, its category shown and allowed to it.
  function ok(type, id, cat) {
    if (type === 'vod' && ctx.w['vod:' + id]) return false;
    if (ctx.mine[type + ':' + id] || ctx.hidden[type][String(cat)]) return false;
    return !KP.profiles || KP.profiles.allowed(type, { id: id, cat: cat });
  }
  function why(s) {
    var t = '« ' + (ctx.names[s.type + ':' + s.id] || 'un titre') + ' »';
    return s.src === 'resume' ? 'Parce que vous regardez ' + t : s.src === 'watched' ? 'Parce que vous avez regardé ' + t :
      s.src === 'fav' ? 'Parce que vous aimez ' + t : 'Proche de ' + t + ', dans votre liste À voir';
  }

  function laterRow(later) {
    var list = later.vod.map(function (x) { return { t: 'vod', x: x }; }).concat(later.series.map(function (x) { return { t: 'series', x: x }; }))
      .sort(function (a, b) { return (b.x.at || 0) - (a.x.at || 0); })
      // A title the panel dropped since it was saved is left out (its fiche could not open).
      .filter(function (e) { var en = entry(e.t, e.x.id); return en && (!KP.profiles || KP.profiles.allowed(e.t, { id: e.x.id, cat: en.cat })); });
    list = C.seenLast(list, function (e) { return e.t === 'vod' && !!ctx.w['vod:' + e.x.id]; });
    return { key: 'later', title: 'À voir', cards: list.map(function (e) { return itemCard(e.t, e.x, 'Dans votre liste « À voir »'); }) };
  }

  // TMDB rows: the seeds' recommendations ranked per kind (a film and a series may share an id), merged by score.
  function tmdbRows() {
    var use = ctx.seeds.filter(function (s) { var e = entry(s.type, s.id); return e && e.tmdb; }).slice(0, SEEDS);
    if (!KP.tmdb.enabled() || !use.length) return Promise.resolve([]);
    return Promise.all([C.tmdbMap('vod'), C.tmdbMap('series')].concat(use.map(function (s) {
      return KP.tmdb.details(s.type, entry(s.type, s.id).tmdb).then(function (d) { return { seed: s, works: d.similar || [] }; },
        function () { return { seed: s, works: [] }; });
    })).concat(use.map(function (s) {
      return C.item(s.type, { id: s.id, cat: entry(s.type, s.id).cat }).then(function (it) {
        if (it) ctx.names[s.type + ':' + s.id] = F.title(it.name).title;
      }, function () { /* no name: « un titre » */ });
    }))).then(function (r) {
      var maps = { vod: r[0], series: r[1] }, recs = r.slice(2, 2 + use.length);
      function cards(ranked, n) {
        var out = [];
        for (var i = 0; i < ranked.length && out.length < n; i++) {
          var x = ranked[i], vs = (C.versionsOf(maps[x.type], x.w) || []).filter(function (v) { return ok(x.type, v.id, v.cat); });
          if (vs.length) out.push(workCard(x.type, x.w, C.pickVersion(vs, ctx.langs), why(x.by)));
        }
        return out;
      }
      function ranked(list) {
        var all = [];
        ['vod', 'series'].forEach(function (type) {
          D.rank(list.filter(function (x) { return x.seed.type === type; }), ctx.skip[type]).forEach(function (x) { x.type = type; all.push(x); });
        });
        return all.sort(function (a, b) { return b.score - a.score; });
      }
      var top = cards(ranked(recs), ROW_N), out = [{ key: 'top', title: 'Recommandé pour vous', cards: top }];
      // « Parce que… » rows leave out what « Recommandé pour vous » already shows in view.
      var shown = {};
      top.slice(0, 8).forEach(function (c) { shown[c.type + ':' + c.id] = true; });
      recs.filter(function (x) { return x.seed.src !== 'later' && x.works.length; }).slice(0, BECAUSE).forEach(function (x) {
        var list = cards(ranked([x]), ROW_N + 8).filter(function (c) { return !shown[c.type + ':' + c.id]; }).slice(0, ROW_N);
        var name = esc(ctx.names[x.seed.type + ':' + x.seed.id] || '');
        if (name) out.push({ key: 'by:' + x.seed.type + ':' + x.seed.id, title: (x.seed.src === 'resume' ? 'Parce que vous regardez' : x.seed.src === 'fav' ? 'Parce que vous aimez' : 'Parce que vous avez regardé') + ' <span class="c3">« ' + name + ' »</span>', cards: list });
      });
      return out;
    });
  }

  // Category rows: the best rated of the categories the profile's titles come from (no TMDB needed).
  function catRows() {
    var top = D.topCats(ctx.seeds, function (s) { var e = entry(s.type, s.id); return e ? s.type + ':' + e.cat : null; })
      .filter(function (k) { var i = k.indexOf(':'); return !ctx.hidden[k.slice(0, i)][k.slice(i + 1)] && k.slice(i + 1) !== C.ADULT; }).slice(0, CAT_ROWS);
    return Promise.all(top.map(function (k) {
      var i = k.indexOf(':'), type = k.slice(0, i), cat = k.slice(i + 1), name = ctx.cats[k] || '';
      return KP.db.getItems(type, cat).then(function (items) {
        var acc = C.rowsAcc();
        (items || []).forEach(function (it) { if (ok(type, it.id, cat)) acc.add(it, cat); });
        var best = acc.result().top.slice(0, ROW_N);
        return { key: 'cat:' + k, title: 'Le meilleur de <span class="c3">« ' + esc(name) + ' »</span>',
          cards: best.map(function (it) { return itemCard(type, it, 'Vous regardez souvent « ' + name + ' »'); }) };
      }, function () { return null; });
    }));
  }

  function rowFor(key) {
    if (!rows[key]) { rows[key] = KP.posterRow(''); rows[key].id = key; }
    return rows[key];
  }
  function shown() { return order.filter(function (r) { return r.has(); }); }
  function show(list) {
    var was = shown()[mIdx], keep = was && was.id, used = {};
    list = list.filter(function (x) { return x && x.cards.length >= (x.key === 'later' ? 1 : MIN_ROW); });
    list.forEach(function (x) { used[x.key] = true; });
    // A row shown again keeps its focus; its cards are rebuilt only when they changed.
    Object.keys(rows).forEach(function (k) { if (!used[k]) { rows[k].set([]); rows[k].cards = null; } });
    order = [];
    list.forEach(function (x) {
      var r = rowFor(x.key);
      if (r.cards !== x.cards) {
        r.set(x.cards, x.title, restoring && x.key === place.row ? place : r.focused());
        r.cards = x.cards;
      }
      stack.appendChild(r.el);
      order.push(r);
    });
    var s = shown();
    mIdx = 0;
    s.forEach(function (r, i) { if (r.id === keep) mIdx = i; });
    if (restoring) {
      var at = s.indexOf(rows[place.row]);
      if (at >= 0) { mIdx = at; zone = 'rows'; restoring = false; scroll.snap(); }
    }
    $('.none').hidden = s.length > 0;
    if (!s.length) {
      $('.none').innerHTML = KP.glassCat.empty(I.discover, 'Rien à vous conseiller pour l’instant',
        'Découvrir apprend de ce que vous regardez. Lancez un film ou une série, ou ajoutez-en à « À voir » avec le marque-page de leur fiche.');
      if (zone === 'rows') zone = 'rail';
    }
    paint();
    peek();
  }

  function load() {
    var my = ++loadGen;
    Promise.all([KP.db.resume.recent(40), KP.db.favs.list('vod'), KP.db.favs.list('series'), KP.db.getMeta()]).then(function (r) {
      if (my !== loadGen) return null;
      var later = { vod: C.watchlist('vod'), series: C.watchlist('series') }, w = C.watched(), m = r[3] || {};
      // Back from a fiche with nothing changed: the rows and the focus stay as they are.
      var sig = JSON.stringify([m.at, r[0].map(function (x) { return x.type + x.id + x.at; }), r[1].length, r[2].length, later, Object.keys(w).length,
        C.hiddenCats('vod'), C.hiddenCats('series'), KP.profiles ? KP.profiles.active().id : 0, KP.tmdb.enabled()]);
      if (sig === sigDone) return null;
      restoring = !!place.row;
      var seeds = D.seeds({ resume: r[0], watched: w, favs: { vod: r[1], series: r[2] }, later: later });
      var idxMemo = memoOf.idx;
      return (idxMemo && idxMemo.at === m.at ? Promise.resolve(idxMemo) :
        Promise.all([C.index('vod'), C.index('series'), KP.db.getCats('vod'), KP.db.getCats('series')]).then(function (x) {
          var cats = {};
          (x[2] || []).forEach(function (c) { cats['vod:' + c.id] = c.name; });
          (x[3] || []).forEach(function (c) { cats['series:' + c.id] = c.name; });
          return (memoOf.idx = { at: m.at, idx: { vod: byId(x[0]), series: byId(x[1]) }, cats: cats });
        })).then(function (memo) {
        if (my !== loadGen) return null;
        ctx = { w: w, seeds: seeds, idx: memo.idx, cats: memo.cats, langs: m.langs, names: {}, mine: {}, skip: { vod: {}, series: {} },
          hidden: { vod: C.hiddenCats('vod'), series: C.hiddenCats('series') } };
        seeds.forEach(function (s) {
          ctx.mine[s.type + ':' + s.id] = true;
          var e = entry(s.type, s.id);
          if (e && e.tmdb) ctx.skip[s.type][e.tmdb] = true;
        });
        Object.keys(w).forEach(function (k) { var e = k.indexOf('vod:') === 0 && entry('vod', k.slice(4)); if (e && e.tmdb) ctx.skip.vod[e.tmdb] = true; });
        var first = laterRow(later);
        // À voir shows at once; the suggestions follow.
        show([first]);
        $('.sub').textContent = seeds.length ? 'Vos conseils se préparent…' : '';
        // The suggestions outlive the screen while nothing they depend on changed (sig): computing them again
        // blocked the TV for about a second on each visit (2026-12-05).
        var kept = memoOf.rows && memoOf.rows.sig === sig ? Promise.resolve(memoOf.rows.p) :
          Promise.all([tmdbRows().catch(function () { return []; }), catRows()]).then(function (p) { memoOf.rows = { sig: sig, p: p }; return p; });
        return kept.then(function (p) {
          if (my !== loadGen) return;
          sigDone = sig;
          show([first].concat(p[0], p[1]));
          restoring = false;
          $('.sub').textContent = KP.tmdb.enabled() ? '' : 'Ajoutez une clé TMDB (Réglages) pour des conseils plus fins';
        });
      });
    });
  }

  // The focused title on top; its plot and backdrop once the focus rests (one panel request, not one per key).
  function peek() {
    var row = shown()[mIdx], x = zone === 'rows' && row ? row.focused() : (peeked || null);
    if (x === peeked && !$('.peek').hidden) return;
    peeked = x;
    clearTimeout(infoTimer);
    C.cancelArt(art);
    var my = ++gen;
    $('.peek').hidden = !x;
    if (!x) return;
    $('.peek h2').textContent = x.title;
    $('.peek .meta').innerHTML = x.meta;
    $('.peek .why').textContent = x.why || '';
    $('.peek .plot').textContent = '';
    scroll.preview(function () {
      C.titleArt(art, x.type, x.item || x, x.img, function () { return my === gen && el.isConnected; }, true);
    });
    infoTimer = setTimeout(function () {
      A.info(x.type, x.id, false, function () { return my === gen && el.isConnected; }).then(function (r) {
        if (my !== gen) return;
        var inf = r.info || {};
        $('.peek .plot').textContent = inf.plot || inf.description || '';
      }, function () { /* the card's own lines stay */ });
    }, INFO_MS);
  }

  var lastRow = null, scroll = KP.scroll.create(el, function () { if (lastRow) lastRow.paint(true); });
  function paint() {
    rail.paint(el, zone === 'rail');
    var s = shown();
    mIdx = Math.min(mIdx, Math.max(0, s.length - 1));
    var row = zone === 'rows' && s[mIdx];
    if (lastRow && row !== lastRow) lastRow.paint(false);
    if (row) row.paint(true, scroll.held());
    lastRow = row;
    stack.style.transform = 'translateY(' + -mIdx * ROW_H + 'px)';
  }

  function key(act) {
    restoring = false;
    var s = shown();
    if (zone === 'rail') {
      var r = rail.key(act);
      if ((r === 'leave' || act === 'back') && s.length) zone = 'rows';
      else if (act === 'back') return false;
    } else if (act === 'back') {
      if (mIdx > 0) mIdx = 0; else return false;
    } else {
      var res = s[mIdx] ? s[mIdx].key(act, true) : 'left';
      if (res === false) { if (mIdx > 0) mIdx--; }
      else if (res === 'down') { if (mIdx < s.length - 1) mIdx++; }
      else if (res === 'left') zone = 'rail';
    }
    scroll.draw(paintMove);
    return true;
  }
  function paintMove() {
    paint();
    peek();
  }

  return {
    el: el, scroll: scroll,
    enter: function () { stopClock = A.clock(el); paint(); if (shown().length) peek(); load(); },
    leave: function () {
      var row = shown()[mIdx], x = row && row.focused();
      if (x && !restoring) { place.row = row.id; place.type = x.type; place.id = x.id; }
      if (stopClock) stopClock();
      clearTimeout(infoTimer); C.cancelArt(art); peeked = null; gen++;
    },
    key: key
  };
};
