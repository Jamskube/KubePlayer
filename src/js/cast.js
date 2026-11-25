// The Distribution row of a fiche (FR-16): up to 15 actors from TMDB, OK opens the actor's page.
// Sits under the fiche, below the fold: the screen lifts by LIFT_PX (class `low`) while the row has the focus.
// Without a TMDB key, or without a TMDB id, the row stays empty and hidden.
var KP = self.KP || (self.KP = {});
KP.cast = function (kind, tmdbId) {
  'use strict';
  var A = KP.app, esc = A.esc, CARD_W = 172;
  var el = document.createElement('section');
  el.className = 'castrow';
  el.hidden = true;
  el.innerHTML = '<h2 class="h2">Distribution</h2><div class="strip"></div>';
  var strip = el.querySelector('.strip'), people = [], cards = [], idx = 0, mq = KP.glassCat.marquee();

  function initials(name) {
    return String(name).split(/[\s-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function load() {
    if (!tmdbId || !KP.tmdb.enabled()) return Promise.resolve();
    return KP.tmdb.cast(kind, tmdbId).then(function (list) {
      people = list;
      strip.innerHTML = list.map(function (p) {
        return '<div class="slot"><span class="poster face kp-sheen' + (p.photo ? ' kp-skel">' + '<img src="' + esc(p.photo) + '" alt="" loading="lazy">' : '"><span class="pt initials">' + esc(initials(p.name)) + '</span>') + '</span>' +
          '<span class="pn kp-marquee"><span>' + esc(p.name) + '</span></span><span class="c3 pr">' + esc(p.role) + '</span></div>';
      }).join('');
      cards = Array.prototype.slice.call(strip.children);
      el.hidden = !list.length;
    }, function () { /* TMDB unreachable: the fiche keeps the server's names */ });
  }

  function paint(on) {
    A.focus(cards, on ? idx : -1);
    mq(on && cards[idx] ? cards[idx].querySelector('.kp-marquee') : null);
    var shift = Math.max(0, Math.min(idx - 5, people.length - 10)) * CARD_W;
    strip.style.transform = 'translateX(' + -shift + 'px)';
  }

  // Returns false when the key leaves the row upwards, 'down' downwards (catalog-rows.js KP.sheetRows).
  function key(act) {
    if (act === 'up' || act === 'back') return false;
    if (act === 'down') return 'down';
    if (act === 'left') idx = Math.max(0, idx - 1);
    else if (act === 'right') idx = Math.min(people.length - 1, idx + 1);
    else if (act === 'enter' && people[idx]) A.push('actor', people[idx]);
    paint(true);
    return true;
  }

  return { el: el, load: load, paint: paint, key: key, has: function () { return people.length > 0; } };
};
