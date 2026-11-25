// Page acteur (FR-16). arg: { id, name, photo, kicker? } from the Distribution row or Recherche.
// Lists the actor's films and series that are on the subscription, found through the TMDB ids saved at sync,
// newest first, one card per work even when the panel has it in several versions.
KP.screens.actor = function (who) {
  'use strict';
  var A = KP.app, esc = A.esc, CARD_W = 172;
  var el = document.createElement('div');
  el.className = 'scr actor';
  el.innerHTML =
    '<div class="clock glass"></div>' +
    '<header class="who-head"><span class="face big">' + (who.photo ? '<img src="' + esc(who.photo) + '" alt="">' : '') + '</span>' +
    '<span class="col"><span class="c2 kicker">' + esc(who.kicker || 'Distribution') + '</span><h1>' + esc(who.name) + '</h1><span class="c2 sub">Recherche dans votre abonnement…</span></span></header>' +
    '<section class="latest works"><div class="strip">' +
    KP.glassCat.skelRow(10, '<div class="slot"><span class="poster kp-skel"></span></div>') + '</div></section>';
  var $ = function (s) { return el.querySelector(s); };
  var strip = $('.strip'), works = [], cards = [], idx = 0, stopClock = null, mq = KP.glassCat.marquee();
  KP.glassCat.skel(el);

  function load() {
    var C = KP.catlib;
    Promise.all([KP.tmdb.person(who.id), C.tmdbMap('vod'), C.tmdbMap('series'), KP.db.getMeta()]).then(function (r) {
      var p = r[0], maps = { vod: r[1], series: r[2] }, langs = r[3] && r[3].langs, seen = C.watched();
      // One card per work; it opens the version in the owner's first synced language (FR-16).
      works = p.works.map(function (w) {
        var vs = maps[w.kind][w.tmdb] || [], v = vs.length && C.pickVersion(vs, langs);
        return v ? { w: w, hit: { type: w.kind, id: v.id, cat: v.cat }, vu: w.kind === 'vod' && vs.some(function (x) { return C.isWatched('vod', x.id, seen); }) } : null;
      }).filter(Boolean);
      if (!who.photo && p.photo) $('.face').innerHTML = '<img src="' + esc(p.photo) + '" alt="">';
      $('.sub').textContent = works.length ? (works.length > 1 ? works.length + ' titres sur votre abonnement' : '1 titre sur votre abonnement') :
        'Aucun de ses films ou séries n’est sur votre abonnement.';
      strip.innerHTML = works.map(function (x) {
        // Grey until the panel's own item gives (or not) its poster.
        return '<div class="slot"><span class="poster kp-sheen kp-skel' + (x.vu ? ' seen' : '') + '"><span class="pt">' + esc(x.w.title) + '</span>' + (x.vu ? C.TICK : '') + '</span>' +
          '<span class="pn kp-marquee"><span>' + esc(x.w.title) + '</span></span><span class="c3 pr">' + (x.hit.type === 'vod' ? 'Film' : 'Série') + (x.w.year ? ' · ' + x.w.year : '') + '</span></div>';
      }).join('');
      cards = Array.prototype.slice.call(strip.children);
      paint();
      works.forEach(function (x, i) { poster(x, cards[i]); });
    }, function () { strip.innerHTML = ''; $('.sub').textContent = 'TMDB ne répond pas. Réessayez dans un instant.'; });
  }

  // The panel's own item gives the poster and what the fiche needs (ext, rating…).
  function item(x) { return KP.catlib.item(x.hit.type, x.hit); }
  function poster(x, card) {
    item(x).then(function (it) {
      x.it = it;
      var p = card.querySelector('.poster');
      if (it && it.icon) p.querySelector('.pt').insertAdjacentHTML('afterend', '<img src="' + esc(KP.catlib.thumb(it.icon, 'w185')) + '" alt="">');
      else p.classList.remove('kp-skel');
    }, function () { card.querySelector('.poster').classList.remove('kp-skel'); });
  }

  function paint() {
    A.focus(cards, idx);
    mq(cards[idx] ? cards[idx].querySelector('.kp-marquee') : null);
    var shift = Math.max(0, Math.min(idx - 5, works.length - 10)) * CARD_W;
    strip.style.transform = 'translateX(' + -shift + 'px)';
  }

  return {
    el: el,
    enter: function () { stopClock = A.clock(el); if (!works.length) load(); else paint(); },
    leave: function () { if (stopClock) stopClock(); },
    key: function (act) {
      if (act === 'back') return false;
      if (act === 'left') idx = Math.max(0, idx - 1);
      else if (act === 'right') idx = Math.min(works.length - 1, idx + 1);
      else if (act === 'enter' && works[idx]) {
        var x = works[idx];
        (x.it ? Promise.resolve(x.it) : item(x)).then(function (it) { if (it) A.push(x.hit.type === 'vod' ? 'film' : 'serie', it); });
      }
      paint();
      return true;
    }
  };
};
