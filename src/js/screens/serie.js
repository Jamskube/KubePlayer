// Fiche série: seasons and episodes from get_series_info. arg: a synced series { id, name, icon, rating, added, tmdb }.
KP.screens.serie = function (it) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib, esc = A.esc;
  var EP_W = 432;
  // A held arrow runs through the seasons: the chip follows at once, the episode row (one picture per episode) is
  // rebuilt once the focus rests. Down or OK before that rebuilds it at once.
  var EPS_REST_MS = 250, epsTimer = null;
  function epsNow() { if (epsTimer) { clearTimeout(epsTimer); epsTimer = null; buildEps(); } }
  var n = F.title(it.name), hideSpoilers = !!A.settings().hideSpoilers, stats = null;
  var el = document.createElement('div');
  el.className = 'scr serie';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art poster-art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div><div class="layer tint" aria-hidden="true"></div>' +
    '<section class="sheet"><span class="c2 kicker">Série</span><h1>' + esc(n.title) + '</h1><div class="c2 meta"></div>' +
    '<p class="c2 plot"></p><div class="acts"></div></section>' +
    '<div class="seasons"><div class="sclip"><div class="chiprow"></div></div><span class="c3 shint">OK maintenu : marquer comme vu</span></div>' +
    // Grey episodes until get_series_info answers.
    '<div class="eps"><div class="eprow">' + KP.glassCat.skelRow(4, '<div class="ep"><span class="thumb kp-skel"></span></div>') + '</div></div>' +
    '<p class="c2 none" hidden></p><div class="kp-edge" aria-hidden="true"></div><div class="clock glass"></div>';
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  KP.glassCat.tint(el, it.icon);
  var inf = {}, seasons = [], byS = {}, sIdx = 0, sFocus = 0, epIdx = 0, eps = [], resumes = {}, last = null, trailer = '', tmdbId = '', fav = false;
  var zone = 'acts', actIdx = 0, acts = [], stopClock = null, menu = null, reader = null;
  // TMDB summaries by season, for the episodes the panel leaves without one (KP.synopsis.season).
  var tmBy = {};
  var extras = KP.sheetExtras('series', el), tm = null, versions = [], later = C.inWatchlist('series', it.id), seen = {};

  // "3  La Nuit", or just "Épisode 3" when the panel gives no title of its own.
  function epTitle(e) {
    var t = F.episodeTitle(e, n.title);
    return t ? '<span class="c3">' + esc(e.episode_num) + '</span>  ' + esc(t) : 'Épisode ' + esc(e.episode_num);
  }
  function epLabel(e) { return 'S' + e.season + ' · É' + e.episode_num; }

  function buildActs() {
    var list = [];
    if (last) list.push({ html: I.play + '<span>' + (last.next ? 'Épisode suivant' : 'Reprendre') + '</span><span class="c3 time">' + epLabel(last.ep) + '</span>', run: function () { play(last.ep, last.r.pos); } });
    else if (stats && stats.watched && stats.next) list.push({ html: I.play + '<span>Continuer</span><span class="c3 time">' + epLabel(stats.next) + '</span>', run: function () { play(stats.next, 0); } });
    else if (seasons.length) list.push({ html: I.play + 'Regarder', run: function () { var e = byS[seasons[0]][0]; if (e) play(e, 0); } });
    if (KP.trailer.available(tmdbId, trailer)) list.push({ html: I.trailer, text: 'Bande-annonce', run: function () { KP.trailer.show('series', tmdbId, trailer, n.title); } });
    if (versions.length) {
      // Every version in a window (synopsis.js pick), however many the panel has.
      list.push({ html: C.ico.version, text: 'Versions · ' + versions.length, run: function () {
        C.versionRows('series', versions, it.id).then(function (rows) {
          reader = KP.synopsis.pick(el, 'Versions', n.title, rows, function (r) { C.switchVersion('series', r.x); });
        });
      } });
    }
    list.push({ html: I.heart, icon: true, fav: fav, label: fav ? 'Retirer des favoris et ne plus suivre' : 'Ajouter aux favoris et suivre les épisodes', run: toggleFav });
    list.push({ html: C.ico.later, icon: true, on: later, label: later ? 'Retirer de « À voir »' : 'Ajouter à « À voir »', run: toggleLater });
    acts = list;
    KP.fiche.acts($('.acts'), list);
    actIdx = Math.min(actIdx, list.length - 1);
  }

  var seasonKey = '', focusedEp = null;
  var scroll = KP.scroll.create(el, function () { if (zone === 'eps') paint(); });
  function buildSeasons() {
    seasonKey = '';
    $('.chiprow').innerHTML = seasons.map(function (s) { return '<button class="chip">Saison ' + esc(s) + '</button>'; }).join('');
  }
  function refreshProgress() {
    seen = C.watched();
    if (last && last.next && seen[C.epKey(last.ep)]) last = null;
    stats = KP.seriesProgress.summary({ list: seasons, byS: byS }, seen);
    paintInfo();
    buildActs();
  }
  function buildEps() {
    focusedEp = null;
    eps = byS[seasons[sIdx]] || [];
    $('.eprow').innerHTML = eps.map(function (e) {
      var ei = e.info || {}, r = resumes[e.id], dur = F.infoSeconds(ei), vu = !!seen[C.epKey(e)];
      var hidden = hideSpoilers && !vu;
      if (hidden) ei = {};
      var state = r ? 'reste ' + F.duration((r.dur - r.pos) / 1000) : vu ? 'Vu' : '';
      // The panel gives TMDB stills at w185 (185x104) for this 400x225 card: w500 is the first width that covers it.
      return '<div class="ep"><span class="thumb kp-sheen' + (ei.movie_image ? ' kp-skel"><img src="' + esc(C.thumb(ei.movie_image, 'w500')) + '" alt="" loading="lazy">' : '">') +
        (hidden ? '<span class="ep-hidden">' + I.eyeOff + '</span>' : '') +
        (r && r.dur ? '<span class="pbar">' + C.prog(r.pos, r.dur) + '</span>' : '') + (vu ? C.TICK : '') + '</span>' +
        '<span class="ept">' + (hidden ? 'Épisode ' + esc(e.episode_num) : epTitle(e)) + '</span>' +
        '<span class="epm">' + [dur ? F.duration(dur) : '', state].filter(Boolean).join(' · ') + '</span>' +
        '<p class="c2 epp">' + esc(hidden ? '' : KP.synopsis.plotOf(e, tmBy[String(seasons[sIdx])])) + '</p></div>';
    }).join('');
    epIdx = Math.min(epIdx, Math.max(0, eps.length - 1));
    epPlots();
  }
  // Summaries missing from the panel come from TMDB once per season; they fill the cards in place (no rebuild).
  function epPlots() {
    var s = String(seasons[sIdx]);
    if (tmBy[s] || !eps.some(function (e) { return (!hideSpoilers || seen[C.epKey(e)]) && !String((e.info || {}).plot || '').trim(); })) return;
    KP.synopsis.season(tmdbId, s).then(function (map) {
      tmBy[s] = map;
      if (String(seasons[sIdx]) !== s) return;
      var cards = $('.eprow').children;
      eps.forEach(function (e, i) {
        var p = cards[i] && cards[i].querySelector('.epp');
        if (p && !p.textContent && (!hideSpoilers || seen[C.epKey(e)])) p.textContent = KP.synopsis.plotOf(e, map);
      });
      paint();
    });
  }
  function epCut() {
    var c = $('.eprow').children[epIdx];
    return KP.synopsis.cut(c && c.querySelector('.epp'));
  }
  function openEp() {
    var e = eps[epIdx], t = e && (tmBy[String(seasons[sIdx])] || {})[String(e.episode_num)];
    if (!e || (hideSpoilers && !seen[C.epKey(e)])) return;
    var dur = F.infoSeconds(e.info || {});
    reader = KP.synopsis.open(el, [epLabel(e), dur ? F.duration(dur) : ''].filter(Boolean).join(' · '),
      F.episodeTitle(e, n.title) || (t && t.name) || 'Épisode ' + e.episode_num, KP.synopsis.plotOf(e, tmBy[String(seasons[sIdx])]));
  }

  function paintSeasons() {
    var key = [sIdx, sFocus, zone === 'seasons'].join();
    if (seasonKey === key) return;
    seasonKey = key;
    var chips = $('.chiprow').children;
    for (var i = 0; i < chips.length; i++) chips[i].classList.toggle('on', i === sIdx);
    A.focus(chips, zone === 'seasons' ? sFocus : -1);
    // Past a dozen seasons the chips run past the clip: the row slides to keep the focused (or chosen) one in view.
    // The clip shrinks to its chips, so a row that fits never slides (the shift is capped by what overflows).
    var c = chips[zone === 'seasons' ? sFocus : sIdx], row = $('.chiprow'), view = $('.sclip').clientWidth - 24;
    if (c) {
      var end = c.offsetLeft - row.offsetLeft + c.offsetWidth + 48;
      row.style.transform = 'translateX(' + -Math.max(0, Math.min(row.scrollWidth - view, end - view)) + 'px)';
    }
  }

  function paint() {
    A.focus($('.acts').children, zone === 'acts' ? actIdx : -1);
    paintSeasons();
    // A cut summary is a focus stop: the series' (▲ from the buttons) and the focused episode's (▼ from it).
    var cards = $('.eprow').children;
    var next = zone === 'eps' || zone === 'epsum' ? cards[epIdx] : null;
    if (focusedEp !== next) {
      if (focusedEp) focusedEp.classList.remove('focus', 'sum');
      if (next) next.classList.add('focus');
      focusedEp = next;
    }
    if (next) next.classList.toggle('sum', zone === 'epsum');
    $('.plot').classList.toggle('focus', zone === 'plot');
    $('.eprow').style.transform = 'translateX(' + -Math.max(0, epIdx - 2) * EP_W + 'px)';
    var a = zone === 'acts' && acts[actIdx];
    $('.shint').textContent = zone === 'plot' || zone === 'epsum' ? 'OK : lire tout le résumé' : a && a.label ? a.label :
      zone === 'acts' ? (KP.synopsis.cut($('.plot')) ? '▲ : lire tout le résumé' : '') :
      zone === 'eps' && !scroll.held() && epCut() ? '▼ : lire tout le résumé' : zone === 'eps' || zone === 'seasons' ? 'OK maintenu : marquer comme vu' : '';
  }

  function play(e, from) {
    A.push('watch', { kind: 'episode', id: e.id, ext: e.container_extension, name: n.title + ' · ' + epLabel(e), icon: it.icon, seriesId: it.id, start: from });
  }
  function acknowledge() {
    if (!fav || !stats || !stats.total || !el.isConnected) return;
    var status = KP.seriesProgress.status(null, stats, null, true);
    KP.db.favs.seriesStatus(it.id, status).catch(function () { /* a later sync can set the baseline */ });
  }
  function toggleFav() {
    KP.db.favs.toggle({ type: 'series', id: it.id, name: it.name, icon: it.icon }).then(function (f) {
      fav = f;
      acknowledge();
      buildActs();
      paint();
      A.toast(f ? 'Ajoutée aux favoris · épisodes suivis' : 'Retiré des favoris');
    });
  }
  function toggleLater() {
    later = C.toggleWatchlist('series', it);
    buildActs();
    paint();
    A.toast(later ? 'Ajoutée à « À voir » : retrouvez-la dans Découvrir' : 'Retirée de « À voir »');
  }

  // OK held (or Info, on a remote that has it) on an episode or a season: mark it, everything up to it, or the
  // whole season, watched or not. The owner's remote has no Info key (LES-20261125-003).
  function openMenu() {
    var e = zone === 'eps' ? eps[epIdx] : null, season = seasons[zone === 'eps' ? sIdx : sFocus], all = (byS[season] || []).map(C.epKey);
    var seasonSeen = all.length && all.every(function (k) { return seen[k]; });
    var rows = [];
    function mark(keys, on, msg) { return function () { C.setWatched(keys, on); refreshProgress(); buildEps(); paint(); A.toast(msg); }; }
    if (e) {
      var vu = !!seen[C.epKey(e)];
      // OK resumes a started episode; its start is here, as « Depuis le début » is on a film's fiche.
      if (resumes[e.id]) rows.push({ label: 'Lire depuis le début', run: function () { play(e, 0); } });
      rows.push({ label: vu ? 'Marquer comme non vu' : 'Marquer comme vu', run: mark([C.epKey(e)], !vu, vu ? 'Épisode marqué comme non vu' : 'Épisode marqué comme vu') });
      rows.push({ label: 'Vu jusqu’ici', run: mark(C.upToKeys(seasons, byS, e), true, 'Épisodes marqués comme vus jusqu’à ' + epLabel(e)) });
    }
    rows.push(seasonSeen
      ? { label: 'Saison ' + season + ' non vue', run: mark(all, false, 'Saison ' + season + ' marquée comme non vue') }
      : { label: 'Saison ' + season + ' vue', run: mark(all, true, 'Saison ' + season + ' marquée comme vue') });
    menu = KP.catmenu(el, e ? epLabel(e) : 'Saison ' + season, rows);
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
    $('.kicker').textContent = ['Série', KP.catlib.langTag(it.name)].concat(genres).filter(Boolean).join(' · ');
    var year = n.year || String(inf.releaseDate || inf.releasedate || '').slice(0, 4);
    var r = Number(inf.rating) || it.rating, cert = tm && KP.tmdb.certLabel(tm.cert);
    // As on the film fiche: the TMDB vote only when IMDb's is missing.
    var votes = (tm && tm.omdb ? KP.omdb.labels(tm.omdb) : []);
    if (tm && tm.votes && !(tm.omdb && tm.omdb.imdb)) votes.unshift('TMDB ' + F.rating(tm.vote));
    $('.meta').innerHTML = '<span>' + [year, seasons.length ? seasons.length + (seasons.length > 1 ? ' saisons' : ' saison') : '', r ? I.star + F.rating(r) : '']
      .filter(Boolean).join(' · ') + '</span>' + (stats && stats.watched ? '<span class="ep-count">' + (stats.watched === stats.total ? 'À jour' : stats.watched + ' / ' + stats.total + ' épisodes') + '</span>' : '') + votes.map(KP.glassCat.rating).join('') + (cert ? '<span class="cert">' + esc(cert) + '</span>' : '');
    $('.plot').textContent = inf.plot || '';
    trailer = inf.youtube_trailer || '';
    tmdbId = KP.xtream.tmdbOf(inf, it);
  }

  var loaded = false;
  function load() {
    return Promise.all([A.info('series', it.id), KP.db.favs.has('series', it.id), C.versions('series', it)]).then(function (r) {
      // Left before the answer came: nothing drawn or asked further, and the next enter loads again.
      if (!el.isConnected) { loaded = false; return; }
      inf = r[0].info || {};
      fav = r[1];
      versions = r[2];
      var ss = KP.xtream.seasons(r[0]);
      byS = ss.byS;
      seasons = ss.list;
      $('.none').hidden = seasons.length > 0;
      $('.none').textContent = 'Aucun épisode disponible pour cette série.';
      paintInfo();
      extras.load(tmdbId, function (d) { tm = d; paintInfo(); }, inf);
      return loadResumes();
    }).then(function () {
      if (!el.isConnected) { loaded = false; return; }
      refreshProgress();
      var focusEp = last ? last.ep : stats.watched && stats.next;
      if (focusEp) sIdx = sFocus = Math.max(0, seasons.indexOf(String(focusEp.season)));
      buildSeasons();
      buildEps();
      acknowledge();
      if (focusEp) epIdx = Math.max(0, eps.indexOf(focusEp));
      paint();
    });
  }

  // On an episode or a season, OK acts on its keyup (a tap) or opens the marking menu once held.
  var okHold = KP.catlib.holdOk(function () { keyNow('enter'); }, function () { if (!menu) openMenu(); });

  return {
    el: el, scroll: scroll,
    enter: function () {
      seasonKey = '';
      stopClock = A.clock(el);
      // One picture, not the poster then the backdrop, and asked before the info is in (KP.catlib.titleArt).
      KP.catlib.titleArt($('.art'), 'series', it, it.icon, function () { return el.isConnected; });
      // One line, so the buttons never reach the season row: smaller type for a long title, then an ellipsis.
      var h1 = $('.sheet h1');
      h1.classList.toggle('long', h1.scrollWidth > h1.clientWidth);
      buildActs();
      paint();
      if (!loaded) { loaded = true; load(); return; }
      loadResumes().then(function () { refreshProgress(); buildEps(); paint(); });
    },
    leave: function () {
      C.cancelArt($('.art'));
      clearTimeout(epsTimer);
      epsTimer = null;
      if (stopClock) stopClock();
      if (menu) { menu.close(); menu = null; }
      if (reader) { reader.close(); reader = null; }
    },
    key: function (act) {
      // The repeats of a held OK: swallowed until its keyup, so they never pick a row of the menu it opened.
      if (act === 'enter' && okHold.held()) return true;
      if (act === 'enter' && !menu && !reader && (zone === 'eps' || zone === 'seasons') && seasons.length) { okHold.press(); return true; }
      return keyNow(act);
    },
    release: function (act) { if (act === 'enter') okHold.release(); }
  };

  function keyNow(act) {
    if (menu) { if (!menu.key(act)) menu = null; return true; }
    if (reader) { if (!reader.key(act)) reader = null; return true; }
    if (zone === 'below') {
      if (!extras.rows().key(act)) { zone = 'eps'; paint(); }
      return true;
    }
    if (act === 'back') { if (zone !== 'acts') { zone = 'acts'; paint(); return true; } return false; }
    if (act === 'info' && (zone === 'eps' || zone === 'seasons') && seasons.length) { openMenu(); return true; }
    if (zone === 'plot') {
      if (act === 'enter') reader = KP.synopsis.open(el, 'Résumé', n.title, $('.plot').textContent);
      else if (act === 'down') zone = 'acts';
    } else if (zone === 'acts') {
      if (act === 'left') actIdx = Math.max(0, actIdx - 1);
      else if (act === 'right') actIdx = Math.min(acts.length - 1, actIdx + 1);
      else if (act === 'up' && KP.synopsis.cut($('.plot'))) zone = 'plot';
      else if (act === 'down' && seasons.length) { zone = 'seasons'; sFocus = sIdx; }
      else if (act === 'enter' && acts[actIdx]) acts[actIdx].run();
    } else if (zone === 'epsum') {
      // ◀ ▶ read on through the episodes while their summary is cut; one that shows whole hands back the card.
      if (act === 'left' || act === 'right') {
        epIdx = act === 'left' ? Math.max(0, epIdx - 1) : Math.min(eps.length - 1, epIdx + 1);
        if (!epCut()) zone = 'eps';
      } else if (act === 'up') zone = 'eps';
      else if (act === 'down' && extras.has()) { zone = 'below'; paint(); extras.rows().enter(); return true; }
      else if (act === 'enter') openEp();
    } else if (zone === 'seasons') {
      if (act === 'left') sFocus = Math.max(0, sFocus - 1);
      else if (act === 'right') sFocus = Math.min(seasons.length - 1, sFocus + 1);
      else if (act === 'up') zone = 'acts';
      if (sFocus !== sIdx && (act === 'left' || act === 'right' || act === 'enter')) {
        sIdx = sFocus;
        epIdx = 0;
        clearTimeout(epsTimer);
        epsTimer = setTimeout(function () { epsTimer = null; buildEps(); paint(); }, EPS_REST_MS);
      }
      if (act === 'down' || act === 'enter') epsNow();
      if ((act === 'down' || act === 'enter') && eps.length) zone = 'eps';
    } else {
      if (act === 'left') epIdx = Math.max(0, epIdx - 1);
      else if (act === 'right') epIdx = Math.min(eps.length - 1, epIdx + 1);
      else if (act === 'up') { zone = 'seasons'; sFocus = sIdx; }
      else if (act === 'down' && epCut()) zone = 'epsum';
      else if (act === 'down' && extras.has()) { zone = 'below'; paint(); extras.rows().enter(); return true; }
      else if (act === 'enter' && eps[epIdx]) { var r = resumes[eps[epIdx].id]; play(eps[epIdx], r ? r.pos : 0); }
    }
    scroll.draw(paint);
    return true;
  }
};
