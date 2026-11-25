// Fiche film. arg: a synced film { id, name, icon, rating, ext, added, tmdb }.
KP.screens.film = function (it) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib, esc = A.esc;
  var n = F.title(it.name);
  var el = document.createElement('div');
  el.className = 'scr film';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art poster-art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div><div class="layer tint" aria-hidden="true"></div><div class="layer vignette" aria-hidden="true"></div>' +
    '<section class="sheet"><span class="c2 kicker">Film</span><h1>' + esc(n.title) + '</h1><div class="c2 meta"></div>' +
    '<p class="c2 plot"></p><div class="who"></div><div class="acts"></div><p class="c3 ahint"></p>' +
    '<div class="progress" hidden><span class="kp-prog"><i></i></span><span class="c3 left"></span></div></section><div class="kp-edge" aria-hidden="true"></div><div class="clock glass"></div>';
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  KP.glassCat.tint(el, it.icon);
  var acts = [], cur = 0, resume = null, trailer = '', tmdbId = '', inf = {}, fav = false, stopClock = null, zone = 'acts', reader = null;
  var extras = KP.sheetExtras('vod', el), tm = null, versions = [], seen = C.isWatched('vod', it.id), hidden = C.isHidden('vod', it.id);
  // One picture, not the poster then the backdrop: the poster waits for the info (paintInfo) that brings the backdrop.
  KP.catlib.setArt($('.art'), it.icon, false, KP.catlib.POSTER_WAIT_UP);

  function paintInfo() {
    var genres = String(inf.genre || '').split(/\s*[,/]\s*/).filter(Boolean).slice(0, 3);
    $('.kicker').textContent = ['Film', KP.catlib.langTag(it.name)].concat(genres).filter(Boolean).join(' · ');
    var year = n.year || String(inf.releasedate || inf.release_date || '').slice(0, 4);
    var dur = F.infoSeconds(inf);
    var r = Number(inf.rating) || it.rating;
    var cert = tm && KP.tmdb.certLabel(tm.cert);
    // The TMDB vote steps aside for IMDb's: the line holds one 0-10 vote beside the panel's star.
    var votes = (tm && tm.omdb ? KP.omdb.labels(tm.omdb) : []);
    if (tm && tm.votes && !(tm.omdb && tm.omdb.imdb)) votes.unshift('TMDB ' + F.rating(tm.vote));
    $('.meta').innerHTML = '<span>' + [year, dur ? F.duration(dur) : ''].filter(Boolean).join(' · ') + '</span>' +
      (r ? (year || dur ? '<span class="sep">·</span>' : '') + I.star + '<span>' + F.rating(r) + '</span>' : '') +
      votes.map(KP.glassCat.rating).join('') +
      (cert ? '<span class="cert">' + esc(cert) + '</span>' : '') +
      (seen ? '<span class="cert">' + I.check + 'Vu</span>' : '');
    $('.plot').textContent = inf.plot || inf.description || '';
    var rows = [];
    if (inf.director) rows.push('<span class="c3">Réalisation</span><span class="c2">' + esc(inf.director) + '</span>');
    var cast = String(inf.cast || inf.actors || '').split(/\s*,\s*/).filter(Boolean).slice(0, 5).join(', ');
    if (cast) rows.push('<span class="c3">Avec</span><span class="c2">' + esc(cast) + '</span>');
    $('.who').innerHTML = rows.join('');
    var bd = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
    if (bd) KP.catlib.setArt($('.art'), bd, true);
    else KP.catlib.setArt($('.art'), it.icon, false, 0);
    trailer = inf.youtube_trailer || inf.trailer || '';
    tmdbId = inf.tmdb_id || inf.tmdb || it.tmdb || '';
    KP.fiche.peek(el);
  }

  function buildActs() {
    var list = [];
    if (resume) {
      list.push({ html: I.play + '<span>Reprendre</span><span class="c3 time">' + F.clock(resume.pos) + '</span>', run: function () { play(resume.pos); } });
      list.push({ html: I.restart, text: 'Depuis le début', run: function () { play(0); } });
    } else list.push({ html: I.play + 'Regarder', run: function () { play(0); } });
    if (KP.trailer.available(tmdbId, trailer)) list.push({ html: I.trailer, text: 'Bande-annonce', run: function () { KP.trailer.show('vod', tmdbId, trailer, F.title(it.name).title); } });
    if (versions.length) {
      var other = C.nextVersion(versions, it.id);
      list.push({ html: C.ico.version, text: 'Version · ' + other.label, run: function () { C.switchVersion('vod', other); } });
    }
    list.push({ html: I.heart, icon: true, fav: fav, label: fav ? 'Retirer des favoris' : 'Ajouter aux favoris', run: toggleFav });
    list.push({ html: C.ico.check, icon: true, on: seen, label: seen ? 'Marquer comme non vu' : 'Marquer comme vu', run: toggleSeen });
    list.push({ html: C.ico.hide, icon: true, on: hidden, label: hidden ? 'Afficher de nouveau ce titre' : 'Masquer ce titre', run: toggleHidden });
    KP.fiche.acts($('.acts'), list);
    acts = list;
    cur = Math.min(cur, list.length - 1);
    focusActs(zone === 'acts' ? cur : -1);
    $('.progress').hidden = !resume;
    if (resume) {
      KP.ui.prog($('.progress .kp-prog'), resume.dur ? resume.pos / resume.dur : 0);
      $('.left').textContent = resume.dur ? 'reste ' + F.duration((resume.dur - resume.pos) / 1000) : '';
    }
    KP.fiche.peek(el);
  }

  // An icon button says what it does under the row while it has the focus. A cut synopsis is a focus stop above
  // the buttons (zone 'plot'): the row says so while its button has nothing else to say.
  function focusActs(i) {
    A.focus($('.acts').children, i);
    $('.plot').classList.toggle('focus', zone === 'plot');
    $('.ahint').textContent = zone === 'plot' ? 'OK : lire tout le résumé' :
      i >= 0 && acts[i] && acts[i].label || (i >= 0 && KP.synopsis.cut($('.plot')) ? '▲ : lire tout le résumé' : '');
  }

  function play(from) {
    A.push('watch', { kind: 'vod', id: it.id, ext: inf.movie_data && inf.movie_data.container_extension || it.ext, name: it.name, icon: it.icon, start: from });
  }
  function toggleFav() {
    KP.db.favs.toggle({ type: 'vod', id: it.id, name: it.name, icon: it.icon, rating: it.rating, ext: it.ext }).then(function (f) {
      fav = f;
      buildActs();
      A.toast(f ? 'Ajouté aux favoris' : 'Retiré des favoris');
    });
  }
  function toggleSeen() {
    seen = !seen;
    C.setWatched(['vod:' + it.id], seen);
    buildActs();
    paintInfo();
    A.toast(seen ? 'Marqué comme vu' : 'Marqué comme non vu');
  }
  function toggleHidden() {
    hidden = C.toggleHidden('vod', it.id);
    buildActs();
    A.toast(hidden ? 'Titre masqué : il n’apparaît plus dans les listes ni à l’accueil' : 'Le titre apparaît de nouveau');
  }

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      // Watching to the end marks the film watched (db.js): back from the player the button must say so.
      seen = C.isWatched('vod', it.id);
      Promise.all([
        KP.db.resume.get('vod', it.id), KP.db.favs.has('vod', it.id), A.info('vod', it.id), C.versions('vod', it)
      ]).then(function (r) {
        // Left before the answer came (Back, or Play at once): nothing to draw, no backdrop, TMDB or OMDb asked. enter
        // asks again if the screen comes back.
        if (!el.isConnected) return;
        resume = r[0] || null;
        fav = r[1];
        inf = r[2].info || {};
        versions = r[3];
        paintInfo();
        buildActs();
        if (!extras.rows()) extras.load(tmdbId, function (d) { tm = d; paintInfo(); }, inf);
      });
      buildActs();
    },
    leave: function () { if (stopClock) stopClock(); if (reader) { reader.close(); reader = null; } },
    key: function (act) {
      if (reader) { if (!reader.key(act)) reader = null; return true; }
      if (zone === 'below') {
        if (!extras.rows().key(act)) { zone = 'acts'; focusActs(cur); }
        return true;
      }
      if (zone === 'plot') {
        if (act === 'enter') reader = KP.synopsis.open(el, 'Résumé', n.title, $('.plot').textContent);
        else if (act === 'down' || act === 'back') zone = 'acts';
        focusActs(zone === 'acts' ? cur : -1);
        return true;
      }
      if (act === 'back') return false;
      if (act === 'up' && KP.synopsis.cut($('.plot'))) { zone = 'plot'; focusActs(-1); return true; }
      if (act === 'down' && extras.has()) { zone = 'below'; focusActs(-1); extras.rows().enter(); return true; }
      if (act === 'left') cur = Math.max(0, cur - 1);
      else if (act === 'right') cur = Math.min(acts.length - 1, cur + 1);
      else if (act === 'enter' && acts[cur]) acts[cur].run();
      focusActs(cur);
      return true;
    }
  };
};
