// Fiche film. arg: a synced film { id, name, icon, rating, ext, added }.
KP.screens.film = function (it) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, esc = A.esc;
  var n = F.title(it.name);
  var el = document.createElement('div');
  el.className = 'scr film';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art poster-art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div><div class="layer vignette" aria-hidden="true"></div>' +
    '<div class="clock glass"></div>' +
    '<section class="sheet"><span class="c2 kicker">Film</span><h1>' + esc(n.title) + '</h1><div class="c2 meta"></div>' +
    '<p class="c2 plot"></p><div class="who"></div><div class="acts"></div>' +
    '<div class="progress" hidden><div class="track"><span></span></div><span class="c3 left"></span></div></section>';
  var $ = function (s) { return el.querySelector(s); };
  var acts = [], cur = 0, resume = null, trailer = '', tmdbId = '', inf = {}, fav = false, stopClock = null, cast = null, zone = 'acts';
  if (it.icon) $('.art').style.backgroundImage = 'url("' + encodeURI(it.icon) + '")';

  function paintInfo() {
    var genres = String(inf.genre || '').split(/\s*[,/]\s*/).filter(Boolean).slice(0, 3);
    $('.kicker').textContent = ['Film'].concat(genres).join(' · ');
    var year = n.year || String(inf.releasedate || inf.release_date || '').slice(0, 4);
    var dur = Number(inf.duration_secs) || F.seconds(inf.duration);
    var r = Number(inf.rating) || it.rating;
    $('.meta').innerHTML = '<span>' + [year, dur ? F.duration(dur) : ''].filter(Boolean).join(' · ') + '</span>' +
      (r ? (year || dur ? '<span class="sep">·</span>' : '') + I.star + '<span>' + F.rating(r) + '</span>' : '');
    $('.plot').textContent = inf.plot || inf.description || '';
    var rows = [];
    if (inf.director) rows.push('<span class="c3">Réalisation</span><span class="c2">' + esc(inf.director) + '</span>');
    var cast = String(inf.cast || inf.actors || '').split(/\s*,\s*/).filter(Boolean).slice(0, 5).join(', ');
    if (cast) rows.push('<span class="c3">Avec</span><span class="c2">' + esc(cast) + '</span>');
    $('.who').innerHTML = rows.join('');
    var bd = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
    if (bd) { $('.art').style.backgroundImage = 'url("' + encodeURI(bd) + '")'; $('.art').className = 'art'; }
    trailer = inf.youtube_trailer || inf.trailer || '';
    tmdbId = inf.tmdb_id || inf.tmdb || it.tmdb || '';
  }

  function buildActs() {
    var list = [];
    if (resume) {
      list.push({ html: I.play + '<span>Reprendre</span><span class="c3 time">' + F.clock(resume.pos) + '</span>', run: function () { play(resume.pos); } });
      list.push({ html: I.restart + 'Depuis le début', run: function () { play(0); } });
    } else list.push({ html: I.play + 'Regarder', run: function () { play(0); } });
    if (KP.trailer.available(tmdbId, trailer)) list.push({ html: I.trailer + 'Bande-annonce', run: function () { KP.trailer.show('vod', tmdbId, trailer, F.title(it.name).title); } });
    list.push({ html: I.heart, icon: true, label: fav ? 'Retirer des favoris' : 'Ajouter aux favoris', run: toggleFav });
    $('.acts').innerHTML = list.map(function (a) {
      return '<button class="btn' + (a.icon ? ' icon' + (fav ? ' fav' : '') : '') + '"' + (a.label ? ' aria-label="' + a.label + '"' : '') + '>' + a.html + '</button>';
    }).join('');
    acts = list;
    cur = Math.min(cur, list.length - 1);
    A.focus($('.acts').children, cur);
    $('.progress').hidden = !resume;
    if (resume) {
      $('.progress .track span').style.width = (resume.dur ? Math.round(resume.pos / resume.dur * 100) : 0) + '%';
      $('.left').textContent = resume.dur ? 'reste ' + F.duration((resume.dur - resume.pos) / 1000) : '';
    }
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

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      Promise.all([
        KP.db.resume.get('vod', it.id), KP.db.favs.has('vod', it.id), A.info('vod', it.id)
      ]).then(function (r) {
        resume = r[0] || null;
        fav = r[1];
        inf = r[2].info || {};
        paintInfo();
        buildActs();
        if (!cast) { cast = KP.cast('vod', tmdbId); el.appendChild(cast.el); cast.load(); }
      });
      buildActs();
    },
    leave: function () { if (stopClock) stopClock(); },
    key: function (act) {
      if (zone === 'cast') {
        if (!cast.key(act)) { zone = 'acts'; el.classList.remove('low'); cast.paint(false); A.focus($('.acts').children, cur); }
        return true;
      }
      if (act === 'back') return false;
      if (act === 'down' && cast && cast.has()) { zone = 'cast'; el.classList.add('low'); A.focus($('.acts').children, -1); cast.paint(true); return true; }
      if (act === 'left') cur = Math.max(0, cur - 1);
      else if (act === 'right') cur = Math.min(acts.length - 1, cur + 1);
      else if (act === 'enter' && acts[cur]) acts[cur].run();
      A.focus($('.acts').children, cur);
      return true;
    }
  };
};
