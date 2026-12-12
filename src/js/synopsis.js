// Whole synopses. A fiche's cut synopsis, or an episode's summary, opens whole in a window (OK or Back closes it,
// ▲ ▼ scroll a long one). Episode summaries the panel lacks come from TMDB's season, in French, with the owner's
// key: one request per season shown, kept for the app's lifetime. Used by film.js and serie.js.
var KP = self.KP || (self.KP = {});
KP.synopsis = (function () {
  'use strict';
  var API = 'https://api.themoviedb.org/3', cache = {};

  // True when a clamped text hides some of its lines (measured, so a long word or a wide font counts).
  function cut(p) { return !!(p && p.textContent && p.scrollHeight > p.clientHeight + 2); }

  // episode_number -> { plot, name } of one TMDB season answer.
  function seasonMap(j) {
    var out = {};
    ((j && j.episodes) || []).forEach(function (e) {
      out[String(e.episode_number)] = { plot: String(e.overview || '').trim(), name: String(e.name || '') };
    });
    return out;
  }
  // Never fails: no key, no TMDB id or no answer is an empty map (a failure is asked again next time).
  function season(tmdbId, n) {
    var key = String((KP.app.settings() || {}).tmdbKey || '');
    if (!key || !tmdbId || n == null || n === '') return Promise.resolve({});
    var url = API + '/tv/' + encodeURIComponent(tmdbId) + '/season/' + encodeURIComponent(n) + '?api_key=' + encodeURIComponent(key) + '&language=fr-FR';
    if (!cache[url]) {
      cache[url] = fetch(url).then(function (r) { if (!r.ok) throw new Error('TMDB ' + r.status); return r.json(); })
        .then(seasonMap, function () { delete cache[url]; return {}; });
    }
    return cache[url];
  }
  // The panel's own summary first, else TMDB's for that episode number.
  function plotOf(e, map) {
    var own = String(((e && e.info) || {}).plot || '').trim();
    if (own) return own;
    var t = e && map && map[String(e.episode_num)];
    return t ? t.plot : '';
  }

  // A centred window with the whole text, over root: { key(act) -> false once closed, close() }.
  function open(root, kicker, title, text) {
    var esc = KP.app.esc, y = 0, STEP = 192;
    var el = document.createElement('div');
    el.className = 'sread';
    el.innerHTML = '<div class="sread-box"><span class="c2 sread-k">' + esc(kicker || '') + '</span><h2>' + esc(title || '') + '</h2>' +
      '<div class="sread-clip"><div class="sread-txt">' + String(text || '').split(/\s*\n\s*/).filter(Boolean)
        .map(function (l) { return '<p>' + esc(l) + '</p>'; }).join('') + '</div></div><p class="c3 sread-h"></p></div>';
    root.appendChild(el);
    var txt = el.querySelector('.sread-txt'), clip = el.querySelector('.sread-clip'), max = Math.max(0, txt.offsetHeight - clip.clientHeight);
    el.querySelector('.sread-h').textContent = (max ? '▲ ▼ : faire défiler · ' : '') + 'OK ou Retour : fermer';
    clip.classList.toggle('more', max > 0);
    function close() { if (el.parentNode) el.parentNode.removeChild(el); }
    return {
      key: function (act) {
        if (act === 'back' || act === 'enter') { close(); return false; }
        if (act === 'down') y = Math.min(max, y + STEP);
        else if (act === 'up') y = Math.max(0, y - STEP);
        txt.style.transform = 'translateY(' + -y + 'px)';
        clip.classList.toggle('more', y < max);
        return true;
      },
      close: close
    };
  }

  // The same window as a list to choose from (a title's versions, asked by the owner on 2026-12-05): ▲ ▼ move, OK
  // picks, Back closes. rows [{ label, sub, current, now (what the current row says, « affichée » by default) }]; the focus starts on the first row not shown already, so with
  // two versions OK OK switches as the former toggle did; start sets it instead (a channel list opens on the one
  // playing). { key(act) -> false once closed, close() }.
  function pick(root, kicker, title, rows, onPick, start, describe) {
    var esc = KP.app.esc, ROW = 112, SHOWN = 5, i = 0;
    if (start != null) i = Math.max(0, Math.min(rows.length - 1, start));
    else while (i < rows.length - 1 && rows[i].current) i++;
    var el = document.createElement('div');
    el.className = 'sread';
    el.innerHTML = '<div class="sread-box"><span class="c2 sread-k">' + esc(kicker || '') + '</span><h2>' + esc(title || '') + '</h2>' +
      '<div class="spick-clip"><div class="spick-list"></div></div><p class="c3 sread-h">▲ ▼ : choisir · OK : ouvrir · Retour : fermer</p></div>';
    root.appendChild(el);
    var list = el.querySelector('.spick-list'), buttons = list.children;
    // Keep five visible rows and two on either side. Each step recycles one button, even with thousands of channels.
    var size = Math.min(rows.length, SHOWN + 4), slots = [];
    list.style.height = Math.max(0, Math.min(rows.length, SHOWN) * ROW - 16) + 'px';
    for (var k = 0; k < size; k++) {
      var b = document.createElement('button');
      b.className = 'spick-row';
      b.innerHTML = '<span class="spick-l"></span><span class="c2 spick-s"></span>';
      list.appendChild(b);
    }
    function row(n) { return describe ? describe(rows[n], n) : rows[n]; }
    function paint() {
      var top = Math.max(0, Math.min(i - 2, rows.length - SHOWN));
      var first = Math.max(0, Math.min(top - 2, rows.length - size));
      for (var j = first; j < first + size; j++) {
        var slot = j % size;
        if (slots[slot] === j) continue;
        var r = row(j), button = buttons[slot];
        slots[slot] = j;
        button.style.top = (j * ROW) + 'px';
        button.classList.toggle('cur', !!r.current);
        button.children[0].textContent = r.label;
        button.children[1].textContent = [r.sub, r.current && (r.now || 'affichée')].filter(Boolean).join(' · ');
      }
      KP.app.focus(buttons, i % size);
      list.style.transform = 'translateY(' + -top * ROW + 'px)';
    }
    function close() { if (el.parentNode) el.parentNode.removeChild(el); }
    paint();
    return {
      key: function (act) {
        if (act === 'back') { close(); return false; }
        if (act === 'enter') { close(); if (rows.length && !row(i).current) onPick(rows[i], i); return false; }
        if (act === 'down') i = Math.min(rows.length - 1, i + 1);
        else if (act === 'up') i = Math.max(0, i - 1);
        paint();
        return true;
      },
      close: close
    };
  }

  return { cut: cut, season: season, seasonMap: seasonMap, plotOf: plotOf, open: open, pick: pick };
})();
