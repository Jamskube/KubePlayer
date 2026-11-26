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
  var art = $('.art'), rows = [KP.posterRow('Films'), KP.posterRow('Séries')], TYPES = ['vod', 'series'];
  rows.forEach(function (r) { $('.dstack').appendChild(r.el); });
  var mIdx = 0, zone = 'rows', peeked = null, infoTimer = null, gen = 0, stopClock = null;

  function card(type, it, seen) {
    var n = F.title(it.name), sub = (type === 'vod' ? 'Film' : 'Série') + (n.year ? ' · ' + n.year : '');
    return { type: type, id: it.id, title: n.title, lang: C.langTag(it.name), sub: sub, img: it.icon, rate: it.rating,
      tick: type === 'vod' && !!seen['vod:' + it.id], meta: [sub, it.rating ? I.star + F.rating(it.rating) : ''].filter(Boolean).join(' · '),
      run: function () { A.push(type === 'vod' ? 'film' : 'serie', it); } };
  }
  function shown() { return rows.filter(function (r) { return r.has(); }); }

  function load() {
    Promise.all([KP.db.favs.list('vod'), KP.db.favs.list('series')]).then(function (r) {
      var seen = C.watched();
      rows.forEach(function (row, i) {
        // A child profile also loses the favourites listed in a locked category (profiles.js).
        var list = KP.profiles ? KP.profiles.filter(TYPES[i], r[i]) : r[i];
        row.set(list.slice().reverse().map(function (it) { return card(TYPES[i], it, seen); }));
      });
      var s = shown();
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
    infoTimer = setTimeout(function () {
      if (x.img) C.setArt(art, x.img, false, $('.backdrop .art.shown') ? C.POSTER_WAIT_UP - INFO_MS : 0);
      A.info(x.type, x.id).then(function (r) {
        if (my !== gen) return;
        var inf = r.info || {}, bd = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
        $('.peek .plot').textContent = inf.plot || inf.description || '';
        if (bd) C.setArt(art, bd, true);
      }, function () { /* the card's own lines stay */ });
    }, INFO_MS);
  }

  function paint() {
    rail.paint(el, zone === 'rail');
    var s = shown();
    mIdx = Math.min(mIdx, Math.max(0, s.length - 1));
    s.forEach(function (r, i) { r.paint(zone === 'rows' && i === mIdx); });
    $('.dstack').style.transform = 'translateY(' + -mIdx * ROW_H + 'px)';
  }

  function key(act) {
    var s = shown();
    if (zone === 'rail') {
      var r = rail.key(act);
      if ((r === 'leave' || act === 'back') && s.length) zone = 'rows';
      else if (act === 'back') return false;
    } else if (act === 'back') {
      if (mIdx > 0) mIdx = 0; else return false;
    } else {
      var res = s[mIdx] ? s[mIdx].key(act) : 'left';
      if (res === false) { if (mIdx > 0) mIdx--; }
      else if (res === 'down') { if (mIdx < s.length - 1) mIdx++; }
      else if (res === 'left') zone = 'rail';
    }
    paint();
    peek();
    return true;
  }

  return {
    el: el,
    // Every entry re-reads the favourites: a fiche opened from here may have removed its title.
    enter: function () { stopClock = A.clock(el); paint(); load(); },
    leave: function () { if (stopClock) stopClock(); clearTimeout(infoTimer); gen++; },
    key: key
  };
};
