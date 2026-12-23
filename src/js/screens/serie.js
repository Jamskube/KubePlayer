// Fiche série: seasons and episodes from get_series_info. arg: a synced series { id, name, icon, rating, added, tmdb }.
KP.screens.serie = function (it) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib, esc = A.esc;
  var EP_W = 432, EP_WINDOW = 8, JUMP_MIN = 11;
  // A held arrow runs through the seasons: the chip follows at once, the episode row (one picture per episode) is
  // rebuilt once the focus rests. Down or OK before that rebuilds it at once.
  var EPS_REST_MS = 250, epsTimer = null;
  function epsNow() { if (epsTimer) { clearTimeout(epsTimer); epsTimer = null; buildEps(); paint(); } }
  var n = F.title(it.name), hideSpoilers = !!A.settings().hideSpoilers, stats = null;
  var el = document.createElement('div');
  el.className = 'scr serie';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art poster-art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div>' +
    '<section class="sheet"><span class="c2 kicker">Série</span><h1>' + esc(n.title) + '</h1><div class="c2 meta"></div>' +
    '<p class="c2 plot"></p><div class="acts"></div></section>' +
    '<div class="seasons"><div class="sclip"><div class="chiprow"></div></div><span class="c2 ep-position" hidden></span><span class="c3 shint"></span></div>' +
    // Grey episodes until get_series_info answers.
    '<div class="eps"><div class="eprow">' + KP.glassCat.skelRow(4, '<div class="ep"><span class="thumb kp-skel"></span></div>') + '</div></div>' +
    '<p class="c2 none" hidden></p><div class="kp-edge" aria-hidden="true"></div><div class="clock glass"></div>';
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  var inf = {}, seasons = [], byS = {}, sIdx = 0, sFocus = 0, epIdx = 0, eps = [], resumes = {}, last = null, trailer = '', tmdbId = '', fav = false;
  var zone = 'acts', actIdx = 0, acts = [], stopClock = null, menu = null, reader = null;
  var loaded = false, reading = false, pendingPlay = false, generation = 0, canJump = false;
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
    // Until the episode and resume are known, OK can only request playback, never toggle a favourite.
    if (!loaded) {
      KP.fiche.acts($('.acts'), [{ html: I.play + (pendingPlay ? 'Lecture dès que possible…' : 'Chargement des épisodes…') }]);
      return;
    }
    var list = [];
    if (last) list.push({ html: I.play + '<span>' + (last.next ? 'Épisode suivant' : 'Reprendre') + '</span><span class="c3 time">' + epLabel(last.ep) + '</span>', run: function () { play(last.ep, last.r.pos); } });
    else if (stats && stats.watched && stats.next) list.push({ html: I.play + '<span>Continuer</span><span class="c3 time">' + epLabel(stats.next) + '</span>', run: function () { play(stats.next, 0); } });
    else if (seasons.length) list.push({ html: I.play + 'Regarder', run: function () { var e = byS[seasons[0]][0]; if (e) play(e, 0); } });
    else list.push({ html: 'Retour', run: A.back });
    if (canJump) list.push({ html: I.list, text: 'Aller à l’épisode', run: jump });
    if (KP.trailer.available(tmdbId, trailer)) list.push({ html: I.trailer, text: 'Bande-annonce', run: function () { KP.trailer.show('series', tmdbId, trailer, n.title); } });
    if (versions.length) {
      // Every version in a window (synopsis.js pick), however many the panel has.
      list.push({ html: C.ico.version, text: 'Versions · ' + versions.length, run: function () {
        var my = generation, selected = actIdx;
        C.versionRows('series', versions, it.id).then(function (rows) {
          if (my !== generation || reader || zone !== 'acts' || selected !== actIdx) return;
          reader = KP.synopsis.pick(el, 'Versions', n.title, rows, function (r) { C.switchVersion('series', r.x); });
        });
      } });
    }
    list.push({ html: I.heart, icon: true, fav: fav, label: fav == null ? 'Favoris indisponibles' : fav ? 'Retirer des favoris et ne plus suivre' : 'Ajouter aux favoris et suivre les épisodes', run: toggleFav });
    list.push({ html: C.ico.later, icon: true, on: later, label: later ? 'Retirer de « À voir »' : 'Ajouter à « À voir »', run: toggleLater });
    acts = list;
    KP.fiche.acts($('.acts'), list);
    actIdx = Math.min(actIdx, list.length - 1);
  }

  var seasonKey = '', focusedEp = null, epRow = $('.eprow'), position = $('.ep-position'), offset = 0;
  var scroll = KP.scroll.create(el, function () { if (loaded) paint(); });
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
    clearTimeout(epsTimer);
    epsTimer = null;
    focusedEp = null;
    eps = byS[seasons[sIdx]] || [];
    epIdx = Math.min(epIdx, Math.max(0, eps.length - 1));
    epRow.innerHTML = '';
    epRow.classList.add('windowed');
    for (var i = 0; i < Math.min(eps.length, EP_WINDOW); i++) epRow.appendChild(document.createElement('div'));
    position.hidden = eps.length < JUMP_MIN;
    seasonKey = '';
    epPlots();
  }
  function fillCard(card, i) {
    var e = eps[i], ei = e.info || {}, r = resumes[e.id], dur = F.infoSeconds(ei), vu = !!seen[C.epKey(e)];
    var hidden = hideSpoilers && !vu;
    var state = r ? 'reste ' + F.duration((r.dur - r.pos) / 1000) : vu ? 'Vu' : '';
    var old = card.querySelector('img');
    if (old && !old.complete) old.removeAttribute('src');
    if (card === focusedEp) focusedEp = null;
    card.className = 'ep';
    card.kpIndex = i;
    card.style.left = (8 + i * EP_W) + 'px';
    card.kpSrc = !hidden && ei.movie_image ? C.thumb(ei.movie_image, 'w500') : '';
    card.innerHTML = '<span class="thumb kp-sheen">' + (hidden ? '<span class="ep-hidden">' + I.eyeOff + '</span>' : '') +
      (r && r.dur ? '<span class="pbar">' + C.prog(r.pos, r.dur) + '</span>' : '') + (vu ? C.TICK : '') + '</span>' +
      '<span class="ept">' + (hidden ? 'Épisode ' + esc(e.episode_num) : epTitle(e)) + '</span>' +
      '<span class="epm">' + [dur ? F.duration(dur) : '', state].filter(Boolean).join(' · ') + '</span>' +
      '<p class="c2 epp">' + esc(hidden ? '' : KP.synopsis.plotOf(e, tmBy[String(seasons[sIdx])])) + '</p>';
  }
  // Four visible episodes plus two on either side. An ordinary step only recycles the card leaving the buffer.
  function paintEpisodes() {
    if (!loaded || epsTimer) return;
    var start = Math.max(0, epIdx - 2), cards = epRow.children, size = cards.length;
    var first = Math.max(0, Math.min(start - 2, eps.length - size));
    for (var i = first; i < first + size; i++) {
      var card = cards[i % size];
      if (card.kpIndex !== i) fillCard(card, i);
      if (card.kpSrc && (!scroll.held() || i === epIdx)) {
        var image = document.createElement('img'), thumb = card.firstElementChild;
        image.alt = '';
        image.decoding = 'async';
        thumb.classList.add('kp-skel');
        thumb.insertBefore(image, thumb.firstChild);
        image.src = card.kpSrc;
        card.kpSrc = '';
      }
    }
    if (offset !== start) {
      // A direct jump has no intervening cards to animate through.
      if (Math.abs(start - offset) > 2) scroll.snap();
      offset = start;
      epRow.style.transform = 'translateX(' + -offset * EP_W + 'px)';
    }
    if (!position.hidden) position.textContent = (epIdx + 1) + ' / ' + eps.length;
  }
  // Summaries missing from the panel come from TMDB once per season; they fill the cards in place (no rebuild).
  function epPlots() {
    var s = String(seasons[sIdx]);
    if (tmBy[s] || !eps.some(function (e) { return (!hideSpoilers || seen[C.epKey(e)]) && !String((e.info || {}).plot || '').trim(); })) return;
    KP.synopsis.season(tmdbId, s).then(function (map) {
      tmBy[s] = map;
      if (String(seasons[sIdx]) !== s || epsTimer || !el.isConnected) return;
      Array.prototype.forEach.call(epRow.children, function (card) {
        var e = eps[card.kpIndex], p = card.querySelector('.epp');
        if (p && !p.textContent && (!hideSpoilers || seen[C.epKey(e)])) p.textContent = KP.synopsis.plotOf(e, map);
      });
      paint();
    });
  }
  function epCut() {
    var c = epRow.children[epIdx % EP_WINDOW];
    if (c && c.kpIndex !== epIdx) paintEpisodes();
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
    paintEpisodes();
    paintSeasons();
    // A cut summary is a focus stop: the series' (▲ from the buttons) and the focused episode's (▼ from it).
    var next = zone === 'eps' || zone === 'epsum' ? epRow.children[epIdx % EP_WINDOW] : null;
    if (focusedEp !== next) {
      if (focusedEp) focusedEp.classList.remove('focus', 'sum');
      if (next) next.classList.add('focus');
      focusedEp = next;
    }
    if (next) next.classList.toggle('sum', zone === 'epsum');
    $('.plot').classList.toggle('focus', zone === 'plot');
    var a = zone === 'acts' && acts[actIdx];
    $('.shint').textContent = zone === 'plot' || zone === 'epsum' ? 'OK : lire tout le résumé' : a && a.label ? a.label :
      zone === 'acts' ? (KP.synopsis.cut($('.plot')) ? '▲ : lire tout le résumé' : '') :
      zone === 'eps' && !scroll.held() && epCut() ? '▼ : lire tout le résumé' : zone === 'eps' || zone === 'seasons' ? 'OK maintenu : options' : '';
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
    if (fav == null) return;
    var my = generation, was = fav;
    fav = null;
    KP.db.favs.toggle({ type: 'series', id: it.id, name: it.name, icon: it.icon }).then(function (f) {
      fav = f;
      if (my !== generation) return;
      acknowledge();
      buildActs();
      paint();
      A.toast(f ? 'Ajoutée aux favoris · épisodes suivis' : 'Retiré des favoris');
    }, function () {
      fav = was;
      if (my === generation) A.toast('Impossible de modifier les favoris.');
    });
  }
  function toggleLater() {
    later = C.toggleWatchlist('series', it);
    buildActs();
    paint();
    A.toast(later ? 'Ajoutée à « À voir » : retrouvez-la dans Découvrir' : 'Retirée de « À voir »');
  }

  // At most ten choices per level. Ranges follow the available episodes, even with gaps in their numbering.
  function jump() {
    epsNow();
    if (!eps.length) return;
    var picker, trail = [];
    function page(from, end, at) {
      var step = 1, rows = [];
      while (step * 10 < end - from) step *= 10;
      for (var i = from; i < end; i += step) {
        var to = Math.min(end, i + step), e = eps[i], single = i + 1 === to;
        var label = single ? 'Épisode ' + e.episode_num : 'Épisodes ' + e.episode_num + ' à ' + eps[to - 1].episode_num;
        var name = single && (!hideSpoilers || seen[C.epKey(e)]) ? F.episodeTitle(e, n.title) : '';
        rows.push({ from: i, end: to, label: label, sub: name === label ? '' : name });
      }
      picker = KP.synopsis.pick(el, 'Saison ' + seasons[sIdx], 'Aller à l’épisode', rows, function (r) {
        if (r.from + 1 === r.end) {
          epIdx = r.from;
          zone = 'eps';
          paint();
        } else {
          trail.push([from, end, r.from]);
          page(r.from, r.end, at >= r.from && at < r.end ? at : r.from);
        }
      }, Math.floor((at - from) / step));
    }
    page(0, eps.length, epIdx);
    reader = {
      key: function (act) {
        var current = picker;
        if (current.key(act)) return true;
        if (act === 'back' && trail.length) page.apply(null, trail.pop());
        return current !== picker;
      },
      close: function () { picker.close(); }
    };
  }

  // OK held (or Info, on a remote that has it) on an episode or a season: mark it, everything up to it, or the
  // whole season, watched or not. The owner's remote has no Info key (LES-20261125-003).
  function openMenu() {
    epsNow();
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
    if (eps.length >= JUMP_MIN) rows.push({ label: 'Aller à l’épisode', run: jump });
    menu = KP.catmenu(el, e ? epLabel(e) : 'Saison ' + season, rows);
  }

  // Resume entries of this series' episodes; the newest one, or the next-episode pointer left by a watched
  // episode, becomes the main button.
  function readResumes(list) {
    reading = false;
    if (!list) {
      pendingPlay = false;
      A.toast('Position de reprise indisponible.');
      return;
    }
    resumes = {};
    last = null;
    list.forEach(function (r) {
      if (String(r.seriesId) !== String(it.id) || (r.type !== 'episode' && r.type !== 'next')) return;
      var epId = r.type === 'next' ? r.ep : r.id;
      if (r.type === 'episode') resumes[r.id] = r;
      if (last) return;
      seasons.some(function (s) {
        var ep = byS[s].find(function (e) { return String(e.id) === String(epId); });
        if (ep) last = { r: r, ep: ep, next: r.type === 'next' };
        return !!ep;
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

  function load(my, recent) {
    return Promise.all([A.info('series', it.id), KP.db.favs.has('series', it.id).catch(function () { return null; }),
      C.versions('series', it).catch(function () { return []; }), recent]).then(function (r) {
      if (my !== generation || !el.isConnected) return;
      inf = r[0].info || {};
      fav = r[1];
      versions = r[2];
      var ss = KP.xtream.seasons(r[0]);
      byS = ss.byS;
      seasons = ss.list;
      canJump = seasons.some(function (s) { return byS[s].length >= JUMP_MIN; });
      loaded = true;
      $('.none').hidden = seasons.length > 0;
      $('.none').textContent = 'Aucun épisode disponible pour cette série.';
      readResumes(r[3]);
      refreshProgress();
      var focusEp = last ? last.ep : stats.watched && stats.next;
      if (focusEp) {
        sIdx = sFocus = Math.max(0, seasons.indexOf(String(focusEp.season)));
        epIdx = Math.max(0, byS[seasons[sIdx]].indexOf(focusEp));
      }
      buildSeasons();
      buildEps();
      acknowledge();
      paint();
      extras.load(tmdbId, function (d) { tm = d; paintInfo(); }, inf);
      if (pendingPlay && seasons.length) acts[0].run();
      pendingPlay = false;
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
      C.titleLogo($('h1'), 'series', it, n.title, function () { return el.isConnected; });
      // One line, so the buttons never reach the season row: smaller type for a long title, then an ellipsis.
      var h1 = $('.sheet h1');
      h1.classList.toggle('long', h1.scrollWidth > h1.clientWidth);
      buildActs();
      paint();
      reading = true;
      var my = ++generation, recent = KP.db.resume.recent(200).catch(function () { return null; });
      if (!loaded) { load(my, recent); return; }
      recent.then(function (list) {
        if (my !== generation || !el.isConnected) return;
        readResumes(list);
        refreshProgress();
        buildEps();
        paint();
        if (pendingPlay && !menu && !reader) keyNow('enter');
        pendingPlay = false;
      });
    },
    leave: function () {
      generation++;
      pendingPlay = false;
      C.cancelArt($('.art'));
      clearTimeout(epsTimer);
      epsTimer = null;
      if (stopClock) stopClock();
      if (menu) { menu.close(); menu = null; }
      if (reader) { reader.close(); reader = null; }
    },
    key: function (act) {
      if (!loaded) {
        if (act === 'back') return false;
        var request = act === 'enter';
        if (pendingPlay !== request) { pendingPlay = request; buildActs(); paint(); }
        return true;
      }
      if (act !== 'enter') pendingPlay = false;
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
    // On return from the player, keep the fiche visible while its fresh resume is read.
    if (reading && act === 'enter' && (zone === 'eps' || (zone === 'acts' && actIdx === 0))) { pendingPlay = true; return true; }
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
