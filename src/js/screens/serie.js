// Fiche série: seasons and episodes from get_series_info. arg: a synced series { id, name, icon, rating, added }.
KP.screens.serie = function (it) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, esc = A.esc;
  var EP_W = 432;
  var n = F.title(it.name);
  var el = document.createElement('div');
  el.className = 'scr serie';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art poster-art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div>' +
    '<div class="clock glass"></div>' +
    '<section class="sheet"><span class="c2 kicker">Série</span><h1>' + esc(n.title) + '</h1><div class="c2 meta"></div>' +
    '<p class="c2 plot"></p><div class="acts"></div></section>' +
    '<div class="seasons"><div class="chiprow"></div></div>' +
    '<div class="eps"><div class="eprow"></div></div><p class="c2 none">Chargement des épisodes…</p>';
  var $ = function (s) { return el.querySelector(s); };
  if (it.icon) $('.art').style.backgroundImage = 'url("' + encodeURI(it.icon) + '")';
  var inf = {}, seasons = [], byS = {}, sIdx = 0, sFocus = 0, epIdx = 0, eps = [], resumes = {}, last = null, trailer = '', tmdbId = '', fav = false;
  var zone = 'acts', actIdx = 0, acts = [], stopClock = null, cast = null;

  // "3  La Nuit", or just "Épisode 3" when the panel gives no title of its own.
  function epTitle(e) {
    var t = F.episodeTitle(e, n.title);
    return t ? '<span class="c3">' + esc(e.episode_num) + '</span>  ' + esc(t) : 'Épisode ' + esc(e.episode_num);
  }
  function epLabel(e) { return 'S' + e.season + ' · É' + e.episode_num; }

  function buildActs() {
    var list = [];
    if (last) list.push({ html: I.play + '<span>' + (last.next ? 'Épisode suivant' : 'Reprendre') + '</span><span class="c3 time">' + epLabel(last.ep) + '</span>', run: function () { play(last.ep, last.r.pos); } });
    else if (seasons.length) list.push({ html: I.play + 'Regarder', run: function () { var e = byS[seasons[0]][0]; if (e) play(e, 0); } });
    if (KP.trailer.available(tmdbId, trailer)) list.push({ html: I.trailer + 'Bande-annonce', run: function () { KP.trailer.show('series', tmdbId, trailer, n.title); } });
    list.push({ html: I.heart, icon: true, run: toggleFav });
    acts = list;
    $('.acts').innerHTML = list.map(function (a) {
      return '<button class="btn' + (a.icon ? ' icon' + (fav ? ' fav' : '') : '') + '"' + (a.icon ? ' aria-label="' + (fav ? 'Retirer des favoris' : 'Ajouter aux favoris') + '"' : '') + '>' + a.html + '</button>';
    }).join('');
    actIdx = Math.min(actIdx, list.length - 1);
  }

  function buildSeasons() {
    $('.chiprow').innerHTML = seasons.map(function (s) { return '<button class="chip">Saison ' + esc(s) + '</button>'; }).join('');
  }
  function buildEps() {
    eps = byS[seasons[sIdx]] || [];
    $('.eprow').innerHTML = eps.map(function (e) {
      var ei = e.info || {}, r = resumes[e.id], dur = Number(ei.duration_secs) || F.seconds(ei.duration);
      var state = r ? 'reste ' + F.duration((r.dur - r.pos) / 1000) : '';
      return '<div class="ep"><span class="thumb">' + (ei.movie_image ? '<img src="' + esc(ei.movie_image) + '" alt="">' : '') +
        (r && r.dur ? '<span class="pbar"><span style="width:' + Math.round(r.pos / r.dur * 100) + '%"></span></span>' : '') + '</span>' +
        '<span class="ept">' + epTitle(e) + '</span>' +
        '<span class="epm">' + [dur ? F.duration(dur) : '', state].filter(Boolean).join(' · ') + '</span>' +
        '<p class="c2 epp">' + esc(ei.plot || '') + '</p></div>';
    }).join('');
    epIdx = Math.min(epIdx, Math.max(0, eps.length - 1));
  }

  function paint() {
    A.focus($('.acts').children, zone === 'acts' ? actIdx : -1);
    var chips = $('.chiprow').children;
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', i === sIdx);
    A.focus(chips, zone === 'seasons' ? sFocus : -1);
    A.focus($('.eprow').children, zone === 'eps' ? epIdx : -1);
    $('.eprow').style.transform = 'translateX(' + -Math.max(0, epIdx - 2) * EP_W + 'px)';
  }

  function play(e, from) {
    A.push('watch', { kind: 'episode', id: e.id, ext: e.container_extension, name: n.title + ' · ' + epLabel(e), icon: it.icon, seriesId: it.id, start: from });
  }
  function toggleFav() {
    KP.db.favs.toggle({ type: 'series', id: it.id, name: it.name, icon: it.icon }).then(function (f) {
      fav = f;
      buildActs();
      paint();
      A.toast(f ? 'Ajouté aux favoris' : 'Retiré des favoris');
    });
  }

  // Resume entries of this series' episodes; the newest one, or the next-episode pointer left by a watched
  // episode, becomes the main button.
  function loadResumes() {
    return KP.db.resume.recent(200).then(function (list) {
      resumes = {};
      last = null;
      list.forEach(function (r) {
        if (r.seriesId !== it.id || (r.type !== 'episode' && r.type !== 'next')) return;
        var epId = r.type === 'next' ? r.ep : r.id;
        if (r.type === 'episode') resumes[r.id] = r;
        if (last) return;
        Object.keys(byS).forEach(function (s) {
          byS[s].forEach(function (e) { if (String(e.id) === String(epId)) last = { r: r, ep: e, next: r.type === 'next' }; });
        });
      });
    });
  }

  function paintInfo() {
    var genres = String(inf.genre || '').split(/\s*[,/]\s*/).filter(Boolean).slice(0, 3);
    $('.kicker').textContent = ['Série'].concat(genres).join(' · ');
    var year = n.year || String(inf.releaseDate || inf.releasedate || '').slice(0, 4);
    var r = Number(inf.rating) || it.rating;
    $('.meta').innerHTML = [year, seasons.length ? seasons.length + (seasons.length > 1 ? ' saisons' : ' saison') : '', r ? I.star + F.rating(r) : ''].filter(Boolean).join(' · ');
    $('.plot').textContent = inf.plot || '';
    var bd = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
    if (bd) { $('.art').style.backgroundImage = 'url("' + encodeURI(bd) + '")'; $('.art').className = 'art'; }
    trailer = inf.youtube_trailer || '';
    tmdbId = inf.tmdb || inf.tmdb_id || it.tmdb || '';
  }

  var loaded = false;
  function load() {
    return Promise.all([A.info('series', it.id), KP.db.favs.has('series', it.id)]).then(function (r) {
      inf = r[0].info || {};
      fav = r[1];
      var ss = KP.xtream.seasons(r[0]);
      byS = ss.byS;
      seasons = ss.list;
      $('.none').hidden = seasons.length > 0;
      $('.none').textContent = 'Aucun épisode disponible pour cette série.';
      paintInfo();
      cast = KP.cast('series', tmdbId);
      el.appendChild(cast.el);
      cast.load();
      return loadResumes();
    }).then(function () {
      if (last) sIdx = sFocus = Math.max(0, seasons.indexOf(String(last.ep.season)));
      buildActs();
      buildSeasons();
      buildEps();
      if (last) epIdx = Math.max(0, eps.indexOf(last.ep));
      paint();
    });
  }

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      buildActs();
      paint();
      if (!loaded) { loaded = true; load(); return; }
      loadResumes().then(function () { buildActs(); buildEps(); paint(); });
    },
    leave: function () { if (stopClock) stopClock(); },
    key: function (act) {
      if (zone === 'cast') {
        if (!cast.key(act)) { zone = 'eps'; el.classList.remove('low'); cast.paint(false); paint(); }
        return true;
      }
      if (act === 'back') { if (zone !== 'acts') { zone = 'acts'; paint(); return true; } return false; }
      if (zone === 'acts') {
        if (act === 'left') actIdx = Math.max(0, actIdx - 1);
        else if (act === 'right') actIdx = Math.min(acts.length - 1, actIdx + 1);
        else if (act === 'down' && seasons.length) { zone = 'seasons'; sFocus = sIdx; }
        else if (act === 'enter' && acts[actIdx]) acts[actIdx].run();
      } else if (zone === 'seasons') {
        if (act === 'left') sFocus = Math.max(0, sFocus - 1);
        else if (act === 'right') sFocus = Math.min(seasons.length - 1, sFocus + 1);
        else if (act === 'up') zone = 'acts';
        else if (act === 'down' && eps.length) zone = 'eps';
        if (sFocus !== sIdx && (act === 'left' || act === 'right' || act === 'enter')) { sIdx = sFocus; epIdx = 0; buildEps(); }
        if (act === 'enter' && eps.length) zone = 'eps';
      } else {
        if (act === 'left') epIdx = Math.max(0, epIdx - 1);
        else if (act === 'right') epIdx = Math.min(eps.length - 1, epIdx + 1);
        else if (act === 'up') { zone = 'seasons'; sFocus = sIdx; }
        else if (act === 'down' && cast && cast.has()) { zone = 'cast'; el.classList.add('low'); paint(); cast.paint(true); return true; }
        else if (act === 'enter' && eps[epIdx]) { var r = resumes[eps[epIdx].id]; play(eps[epIdx], r ? r.pos : 0); }
      }
      paint();
      return true;
    }
  };
};
