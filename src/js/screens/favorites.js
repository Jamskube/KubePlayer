// Favoris: the profile's favourite films, then its favourite series, newest first; the focused title on top.
// Laid out as Découvrir (class `discover`, catalog.css). The favourite channels stay in Direct, where they zap.
KP.screens.favorites = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib;
  var ROW_H = 360, INFO_MS = 400;
  var rail = A.rail('favorites');

  var el = document.createElement('div');
  el.className = 'scr discover';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-c" aria-hidden="true"></div>' +
    '<h1 class="page">Favoris</h1><div class="clock glass"></div>' +
    '<section class="peek" hidden><div class="c2 meta"></div><h2></h2><p class="c2 plot"></p></section>' +
    '<div class="drows"><div class="dstack"></div></div><div class="none" hidden></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  var place = A.position('favorites'), seen = {}, TYPES = ['vod', 'series'];
  var art = $('.art'), rows = [KP.posterRow('Films', card), KP.posterRow('Séries', card)];
  rows.forEach(function (r) { $('.dstack').appendChild(r.el); });
  var mIdx = 0, zone = 'rows', peeked = null, infoTimer = null, gen = 0, stopClock = null;

  function card(it) {
    var type = it.type;
    var n = F.title(it.name), sub = (type === 'vod' ? 'Film' : 'Série') + (n.year ? ' · ' + n.year : '');
    return { type: type, id: it.id, item: it, title: n.title, lang: C.langTag(it.name), sub: sub, img: it.icon, rate: it.rating,
      tick: type === 'vod' && !!seen['vod:' + it.id], meta: [sub, it.rating ? I.star + F.rating(it.rating) : ''].filter(Boolean).join(' · '),
      run: function () { A.push(type === 'vod' ? 'film' : 'serie', it); } };
  }
  function shown() { return rows.filter(function (r) { return r.has(); }); }

  function load() {
    Promise.all([KP.db.favs.list('vod'), KP.db.favs.list('series')]).then(function (r) {
      if (!el.isConnected) return;
      seen = C.watched();
      var selected = shown()[mIdx], keep = selected && selected.focused() || place;
      rows.forEach(function (row, i) {
        // A child profile also loses the favourites listed in a locked category (profiles.js).
        var list = KP.profiles ? KP.profiles.filter(TYPES[i], r[i]) : r[i];
        row.set(list.slice().reverse(), null, row.focused() || (keep.type === TYPES[i] ? keep : null));
      });
      var s = shown();
      if (keep.type) {
        mIdx = Math.max(0, s.indexOf(rows[TYPES.indexOf(keep.type)]));
        if (!selected) scroll.snap();
      }
      $('.none').hidden = s.length > 0;
      if (!s.length) {
        $('.none').innerHTML = KP.glassCat.empty(I.heart, 'Aucun favori pour l’instant', 'Le cœur d’une fiche de film ou de série en ajoute un.');
        zone = 'rail';
      }
      paint();
      peek();
    });
  }

  // The focused title on top; its plot and backdrop once the focus rests (one panel request, not one per key).
  function peek() {
    var row = shown()[mIdx], x = zone === 'rows' && row ? row.focused() : peeked;
    if (x === peeked && !$('.peek').hidden) return;
    peeked = x;
    clearTimeout(infoTimer);
    C.cancelArt(art);
    var my = ++gen;
    $('.peek').hidden = !x;
    if (!x) return;
    $('.peek h2').textContent = x.title;
    $('.peek .meta').innerHTML = x.meta;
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
    $('.dstack').style.transform = 'translateY(' + -mIdx * ROW_H + 'px)';
  }

  // Held OK on a poster: KP.posterMenu (fiche, remove from favourites, watched, À voir), then the rows read again.
  var menu = null, held = null, hold = C.holdOk(function () { if (held) held.row.key('enter'); }, function () {
    if (held) KP.posterMenu(el, held.x.type, held.x.item, load).then(function (m) { menu = m; });
  });

  function key(act) {
    if (act === 'enter' && hold.held()) return true;
    if (menu) { if (!menu.key(act)) menu = null; return true; }
    var s = shown();
    if (zone === 'rail') {
      var r = rail.key(act);
      if ((r === 'leave' || act === 'back') && s.length) zone = 'rows';
      else if (act === 'back') return false;
    } else if (act === 'back') {
      if (mIdx > 0) mIdx = 0; else return false;
    } else {
      var fx = act === 'enter' && s[mIdx] && s[mIdx].focused();
      if (fx && fx.item) { held = { row: s[mIdx], x: fx }; hold.press(); return true; }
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
    // Every entry re-reads the favourites: a fiche opened from here may have removed its title.
    enter: function () { stopClock = A.clock(el); paint(); load(); },
    leave: function () {
      var row = shown()[mIdx], x = row && row.focused();
      if (x) { place.type = x.type; place.id = x.id; }
      if (stopClock) stopClock();
      clearTimeout(infoTimer); C.cancelArt(art); peeked = null; gen++;
      if (menu) { menu.close(); menu = null; }
    },
    key: key,
    release: function (act) { if (act === 'enter') hold.release(); }
  };
};
