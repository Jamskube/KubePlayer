// Accueil (FR-18): the newest title of the chosen category in large, then "Reprendre" when there is one, then "Derniers arrivés".
KP.screens.home = function (arg) {
  'use strict';
  var A = KP.app, esc = A.esc, I = KP.icons;
  var ROTATE_MS = 8000, ROW_N = 12, POSTER_W = 208;
  var rail = A.rail('home');

  var el = document.createElement('div');
  el.className = 'scr home';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-b" aria-hidden="true"></div><div class="layer vignette" aria-hidden="true"></div>' +
    '<section class="hero" aria-label="À la une"><span class="c2 kicker"></span><h1></h1><div class="c2 meta"></div><p class="c2 plot"></p>' +
    '<div class="acts"><button class="btn">' + I.play + 'Regarder</button><button class="btn">Détails</button>' +
    '<button class="btn icon" aria-label="Ajouter aux favoris">' + I.heart + '</button></div></section>' +
    '<section class="latest" aria-label="Derniers arrivés"><h2 class="h2"></h2><div class="strip">' +
    KP.glassCat.skelRow(10, '<div class="slot"><span class="poster kp-skel"></span><span class="mark"></span></div>') + '</div></section>' +
    '<section class="resume" aria-label="Reprendre" hidden><h2 class="h2">Reprendre <span class="c3">· OK maintenu : fiche ou retirer</span></h2><div class="resume-window"><div class="cards"></div></div></section>' +
    '<div class="more"></div><div class="kp-edge" aria-hidden="true"></div><div class="clock glass"></div>' + rail.html +
    '<div class="empty" hidden></div>';

  var $ = function (s) { return el.querySelector(s); };
  var hero = $('.hero'), art = $('.art'), acts = el.querySelectorAll('.acts .btn'), strip = $('.strip');
  var cardsBox = $('.cards'), resumeTitle = $('.resume .h2');
  var RESUME_VISIBLE = 4, RESUME_STEP = 429, resumeOffset = -1;
  KP.glassCat.skel(el);
  var cat = null, type = 'vod', items = [], slots = [], resumes = [], cards = [];
  var zone = 'acts', beforeRail = 'acts', idx = { acts: 0, row: 0, resume: 0 }, featured = 0;
  var rotate = true, timer = null, stopClock = null, heroGen = 0, F = KP.fmt, C = KP.catlib, menu = null;
  // Rows under the fold, built from local data: recent channels (`recentLive`, written by the player), then the
  // top-rated titles and the decades (precomputed once per sync, catalog-lib.js homeRows).
  var MORE_H = 436, MORE_AT = 560, MOVED = '.hero,.latest,.resume,.more';
  var chRow = KP.posterRow('Chaînes récentes'), topVod = KP.posterRow('Films les mieux notés'), topSeries = KP.posterRow('Séries les mieux notées');
  var newEpisodes = KP.posterRow('Nouveaux épisodes · séries favorites');
  var seriesCheck = null, seriesTimer = null, checkPending = !!(arg && arg.checkSeries), visit = 0;
  var more = [newEpisodes, chRow, topVod, topSeries], decRows = [], mIdx = 0;
  more.forEach(function (r) { $('.more').appendChild(r.el); });

  // The rows below the hero (Mieux notés, decades…) show their focused title behind the page once the focus rests;
  // back in the hero row, the featured title's picture returns.
  var artGen = 0;
  function moreArt() {
    var my = ++artGen;
    C.cancelArt(art);
    var r = moreShown()[mIdx], x = zone === 'more' && r && r.focused();
    if (!x || !x.item) return;
    scroll.preview(function () {
      C.titleArt(art, x.type, x.item, x.item.icon, function () { return my === artGen && zone === 'more' && el.isConnected; }, true);
    });
  }

  function paintHero(i, fade) {
    var it = items[i];
    if (!it) return;
    featured = i;
    var my = ++heroGen, n = F.title(it.name);
    C.titleArt(art, type, it, it.icon, function () { return my === heroGen && zone !== 'more' && el.isConnected; });
    slots.forEach(function (s, k) { s.classList.toggle('now', k === i); });
    hero.classList.toggle('fading', !!fade);
    setTimeout(function () {
      if (my !== heroGen) return;
      $('.kicker').textContent = 'À la une' + (it.added ? ' · ' + F.arrived(it.added) : '');
      var h1 = hero.querySelector('h1');
      // A two-line title or a tall logo takes one line from the summary, so the block stays inside the safe area.
      function fit() { $('.plot').classList.toggle('two', h1.offsetHeight > 104); }
      C.titleLogo(h1, type, it, n.title, function () { return my === heroGen && el.isConnected; }, fit);
      fit();
      $('.plot').textContent = '';
      metaLine(it, n, {});
      hero.classList.remove('fading');
      // A heading that waits for its logo comes up by itself (titleLogo).
      [$('.kicker'), h1.style.opacity ? null : h1, $('.meta')].forEach(function (e, k) { if (e) KP.ui.rise(e, k * 60); });
      KP.db.favs.has(type, it.id).then(function (f) { if (my === heroGen) acts[2].classList.toggle('fav', f); });
      A.info(type, it.id, false, function () { return my === heroGen && el.isConnected; }, true).then(function (r) {
        var inf = r.info || {};
        if (my !== heroGen) return;
        $('.plot').textContent = inf.plot || inf.description || '';
        KP.ui.rise($('.plot'), 120);
        metaLine(it, n, inf);
      });
    }, fade ? 400 : 0);
  }
  function metaLine(it, n, inf) {
    var parts = [type === 'vod' ? 'Film' : 'Série'];
    var genre = String(inf.genre || '').split(/[,/]/)[0].trim();
    if (genre) parts.push(esc(genre));
    var year = n.year || String(inf.releasedate || inf.releaseDate || inf.release_date || '').slice(0, 4);
    if (year) parts.push(year);
    var dur = F.infoSeconds(inf);
    if (dur) parts.push(F.duration(dur));
    var rating = Number(inf.rating) || it.rating;
    $('.meta').innerHTML = '<span>' + parts.join(' · ') + '</span>' +
      (rating ? '<span class="sep">·</span>' + I.star + '<span>' + F.rating(rating) + '</span>' : '');
  }

  function schedule() {
    clearTimeout(timer);
    if (!rotate || items.length < 2) return;
    timer = setTimeout(function () {
      var next = fresh(featured + 1);
      if (zone !== 'more' && next !== featured) paintHero(next, true);
      schedule();
    }, ROTATE_MS);
  }

  var focusedRow = null;
  var scroll = KP.scroll.create(el, function () { if (focusedRow) focusedRow.paint(true); });
  function paint() {
    A.focus(acts, zone === 'acts' ? idx.acts : -1);
    A.focus(slots, zone === 'row' ? idx.row : -1);
    A.focus(cards, zone === 'resume' ? idx.resume : -1);
    var offset = Math.max(0, idx.resume + 1 - RESUME_VISIBLE);
    if (offset !== resumeOffset) {
      cardsBox.style.transform = 'translateX(' + -offset * RESUME_STEP + 'px)';
      resumeOffset = offset;
      for (var c = offset; c < Math.min(offset + RESUME_VISIBLE, cards.length); c++) {
        if (!cards[c].kpArt) { cards[c].kpArt = true; resumeArt(resumes[c], cards[c].querySelector('img')); }
      }
    }
    if (resumes.length > RESUME_VISIBLE) {
      var label = 'Reprendre · ' + (idx.resume + 1) + ' / ' + resumes.length + '  ';
      if (resumeTitle.firstChild.nodeValue !== label) resumeTitle.firstChild.nodeValue = label;
    }
    rail.paint(el, zone === 'rail');
    // The strip slides by whole posters so the focused one stays in view.
    var shift = Math.max(0, Math.min(idx.row - 4, items.length - 8)) * POSTER_W;
    strip.style.transform = 'translateX(' + -shift + 'px)';
    var shown = moreShown();
    mIdx = Math.min(mIdx, Math.max(0, shown.length - 1));
    // Keep off-screen poster rows out of the hot path on every remote repeat.
    var active = zone === 'more' && shown[mIdx];
    if (focusedRow && focusedRow !== active) focusedRow.paint(false);
    if (active) active.paint(true, scroll.held());
    focusedRow = active;
    // The rail opened from the rows leaves the page where it is.
    var low = zone === 'more' || (zone === 'rail' && beforeRail === 'more' && shown.length > 0);
    var y = low ? 'translateY(' + -(moreTop() + mIdx * MORE_H - MORE_AT) + 'px)' : '';
    Array.prototype.forEach.call(el.querySelectorAll(MOVED), function (e) { e.style.transform = y; });
    el.classList.toggle('scrolled', low);
    el.classList.toggle('on-row', zone === 'row' || (zone === 'rail' && beforeRail === 'row'));
  }
  // Where .more rests (catalog.css): under the new arrivals, lower when Reprendre comes first.
  function moreTop() { return resumes.length ? 1308 : 996; }
  function moreShown() { return more.filter(function (r) { return r.has(); }); }
  // Where the focus goes when its own rows are gone. The home category may be empty while the others are not.
  function land() { return items.length ? 'row' : resumes.length ? 'resume' : moreShown().length ? 'more' : 'rail'; }

  function card(type, it, w) {
    var y = C.year(it);
    return { type: type, item: it, title: F.title(it.name).title, lang: KP.catlib.langTag(it.name), sub: y || '', rate: it.rating, img: it.icon,
      tick: type === 'vod' && C.isWatched('vod', it.id, w), run: function () { A.push(type === 'vod' ? 'film' : 'serie', it); } };
  }
  // What the active profile may see (profiles.js: a child profile loses the locked categories).
  function allowed(kind, list) { return KP.profiles ? KP.profiles.filter(kind, list) : list; }
  // Watched films go to the end before the cut: a row shows them only when it has room left.
  function shownItems(type, list, w) {
    var l = allowed(type, C.without(list, C.hiddenCats(type), 'cat'));
    if (type === 'vod') l = C.seenLast(l, function (it) { return C.isWatched('vod', it.id, w); });
    return l.slice(0, C.ROW_KEEP);
  }
  // The featured title: the first one from i not watched, or i when they all are.
  function fresh(i) {
    var w = C.watched();
    for (var k = 0; k < items.length; k++) {
      var j = (i + k) % items.length;
      if (type !== 'vod' || !C.isWatched('vod', items[j].id, w)) return j;
    }
    return i % items.length;
  }
  var moreTimer = null, moreFor = null;
  function loadFavourites(my) {
    KP.db.favs.list('series').then(function (list) {
      if (my !== visit || !el.isConnected) return;
      var hidden = C.hiddenCats('series');
      function draw() {
        if (my !== visit || !el.isConnected) return;
        var active = zone === 'more' && moreShown()[mIdx];
        var updates = list.filter(function (f) {
          var s = f.status;
          return s && s.notice && s.cat != null && !hidden[s.cat] && s.cat !== C.ADULT && KP.profiles.allowed('series', f);
        });
        newEpisodes.set(updates.reverse().slice(0, ROW_N).map(function (f) {
          var x = card('series', f);
          x.sub = f.status.notice;
          return x;
        }));
        if (active) {
          mIdx = Math.max(0, moreShown().indexOf(active));
          if (!moreShown().length) zone = land();
        }
        if (updates.length || zone === 'more' || active) paint();
      }
      draw();
      if (!checkPending || !list.length) return;
      seriesTimer = setTimeout(function () {
        checkPending = false;
        seriesCheck = new AbortController();
        seriesTimer = setTimeout(function () { if (seriesCheck) seriesCheck.abort(); }, 15000);
        KP.seriesProgress.check(list, seriesCheck.signal, draw).catch(function () { /* offline: keep previous notices */ });
      }, 2000);
    });
  }
  function buildMore() {
    if (!el.isConnected) return;
    loadFavourites(visit);
    var recent = allowed('live', (A.load('recentLive') || []).filter(function (c) { return c && c.id != null; })).slice(0, ROW_N);
    var active = zone === 'more' && moreShown()[mIdx];
    var now = Date.now(), off = KP.liveEpg.offsetMs();
    chRow.set(recent.map(function (c, i) {
      var e = KP.liveEpg.onAir(c.id, now, off);
      return { title: c.name || '', sub: e ? e.title : '', img: c.icon, logo: true, run: function () { A.push('watch', { kind: 'live', list: recent, index: i, id: c.id, name: c.name, icon: c.icon }); } };
    }));
    if (active && moreShown().indexOf(active) !== mIdx) {
      mIdx = Math.max(0, moreShown().indexOf(active));
      if (!moreShown().length) zone = land();
      scroll.snap();
      paint();
    }
    // The scan runs once per sync; it waits for the home screen to be drawn and idle.
    clearTimeout(moreTimer);
    moreTimer = setTimeout(function () {
      Promise.all([C.homeRows('vod'), C.homeRows('series')]).then(function (r) {
        var w = C.watched(), sig = JSON.stringify([w, KP.profiles ? [KP.profiles.active().id, KP.profiles.state().locks] : 0]);
        // Back on Accueil with the same rows, ticks and profile: the ~150 posters stay as they are.
        if (moreFor && moreFor.vod === r[0] && moreFor.series === r[1] && moreFor.sig === sig) return;
        moreFor = { vod: r[0], series: r[1], sig: sig };
        topVod.set(shownItems('vod', r[0].top, w).map(function (it) { return card('vod', it, w); }));
        topSeries.set(shownItems('series', r[1].top, w).map(function (it) { return card('series', it, w); }));
        r[0].decades.forEach(function (d, i) {
          if (!decRows[i]) { decRows[i] = KP.posterRow(''); more.push(decRows[i]); $('.more').appendChild(decRows[i].el); }
          decRows[i].set(shownItems('vod', d.items, w).map(function (it) { return card('vod', it, w); }), 'Films · ' + esc(d.label));
        });
        paint();
      }, function () { /* no rows: the catalogue could not be read */ });
    }, items.length ? 1500 : 0);
  }

  // Info on a Reprendre card: take the title off the row. For a series every entry of it goes, so an older
  // episode does not take its place.
  function removeResume(r) {
    var p = r.seriesId == null ? KP.db.resume.remove(r.type, r.id) : KP.db.resume.recent(200).then(function (all) {
      return Promise.all(all.filter(function (x) { return String(x.seriesId) === String(r.seriesId); }).map(function (x) { return KP.db.resume.remove(x.type, x.id); }));
    });
    return p.then(buildResume).then(function () {
      if (!resumes.length) zone = items.length ? 'acts' : land();
      idx.resume = Math.min(idx.resume, Math.max(0, resumes.length - 1));
      paint();
      A.toast('Retiré de Reprendre');
    });
  }

  function buildRow() {
    var w = C.watched();
    $('.latest .h2').innerHTML = 'Derniers arrivés <span class="c3">· ' + esc(cat.name) + '</span>';
    strip.innerHTML = items.map(function (it) {
      var t = F.title(it.name).title, vu = type === 'vod' && C.isWatched('vod', it.id, w);
      return '<div class="slot"><span class="poster kp-sheen' + (it.icon ? ' kp-skel' : '') + '"><span class="pt">' + esc(t) + '</span>' +
        (it.icon ? '<img src="' + esc(C.thumb(it.icon, 'w185')) + '" alt="">' : '') + KP.catlib.langChip(it.name) + KP.catlib.rateChip(it.rating) + (vu ? C.TICK : '') + '</span><span class="mark"></span></div>';
    }).join('');
    slots = Array.prototype.slice.call(strip.children);
  }

  // A Reprendre card wears its title's landscape picture (TMDB), else its poster, cropped.
  function resumeArt(r, img) {
    function poster() { if (r.icon) img.src = C.thumb(r.icon, 'w500'); }
    if (!KP.tmdb.enabled()) { poster(); return; }
    var film = r.type === 'vod';
    (film ? Promise.resolve(r.tmdb) : C.tmdbOf('series', r.seriesId)).then(function (id) {
      return id ? KP.tmdb.backdrop(film ? 'vod' : 'series', id) : '';
    }).then(function (u) { if (u) img.src = C.thumb(u, 'w780'); else poster(); }, poster);
  }

  function buildResume() {
    return KP.db.resume.recent(100).then(function (all) {
      // One card per series: its newest entry, an episode in progress or the next one to watch.
      var seen = {};
      var list = all.filter(function (r) {
        if (KP.profiles && !KP.profiles.allowed(r.type === 'vod' ? 'vod' : 'episode', r)) return false;
        if (r.seriesId == null) return true;
        if (seen[r.seriesId]) return false;
        return (seen[r.seriesId] = true);
      }).slice(0, ROW_N);
      resumes = list;
      resumeOffset = -1;
      resumeTitle.firstChild.nodeValue = 'Reprendre ';
      $('.resume').hidden = !list.length;
      // What the household was watching comes one press under the featured title, before the new arrivals.
      el.classList.toggle('resume-first', list.length > 0);
      cardsBox.innerHTML = list.map(function (r) {
        // Episode names are "Series · S1 · É3" (serie.js).
        var parts = String(r.name).split(' · '), next = r.type === 'next';
        var title = r.type === 'vod' ? F.title(r.name).title : parts[0], ep = parts.slice(1).join(' · ');
        var left = r.dur ? 'reste ' + F.duration((r.dur - r.pos) / 1000) : '';
        var sub = r.type === 'vod' ? 'Film' + (left ? ' · ' + left : '') : ep + (next ? ' · à suivre' : left ? ' · ' + left : '');
        return '<button class="ct"><span class="thumb"><img alt=""></span>' +
          '<span class="ctx"><span class="ctt">' + esc(title) + '</span><span class="cts">' + esc(sub) + '</span>' +
          (next ? '' : C.prog(r.pos, r.dur)) + '</span></button>';
      }).join('');
      cards = Array.prototype.slice.call(cardsBox.children);
    });
  }

  // The home category: the one chosen in Réglages, else "Nouveautés" among the films, else the first film category.
  function load(my) {
    var pref = A.settings().home || {};
    rotate = A.settings().rotate !== false;
    type = pref.type === 'series' ? 'series' : 'vod';
    return KP.db.getCats(type).then(function (cats) {
      if (my !== visit) return [];
      cats = cats || [];
      // The fallback skips the categories hidden in Réglages (FR-14).
      var shown = C.without(cats, C.hiddenCats(type));
      cat = shown.filter(function (c) { return c.id === pref.cat; })[0] ||
        shown.filter(function (c) { return /nouveaut/i.test(c.name); })[0] || shown[0];
      if (!cat) return [];
      return KP.db.getItems(type, cat.id);
    }).then(function (list) {
      if (my !== visit) return;
      items = C.onePerWork(allowed(type, (list || []).slice()).sort(function (a, b) { return (b.added || 0) - (a.added || 0); }), A.settings().langs).slice(0, ROW_N);
      if (!items.length) {
        $('.empty').hidden = false;
        $('.empty').innerHTML = KP.glassCat.empty(I.films, 'Le catalogue est vide', 'Relancez la synchronisation depuis Réglages.');
        $('.latest').hidden = true;
        hero.hidden = true;
        zone = 'rail';
        paint();
        return;
      }
      hero.hidden = $('.latest').hidden = false;
      $('.empty').hidden = true;
      buildRow();
      paintHero(fresh(0), false);
      paint();
      schedule();
    });
  }

  function open(it) { A.push(type === 'vod' ? 'film' : 'serie', it); }

  function play(it, from) {
    if (type !== 'vod') { open(it); return; }
    KP.db.resume.find(it.id, it).then(function (r) {
      A.push('watch', { kind: 'vod', id: it.id, ext: it.ext, name: it.name, icon: it.icon, tmdb: it.tmdb, start: from != null ? from : (r ? r.pos : 0) });
    });
  }

  function playResume() {
    var r = resumes[idx.resume];
    if (!r) return;
    if (r.type === 'vod') A.push('watch', { kind: 'vod', id: r.id, ext: r.ext, name: r.name, icon: r.icon, tmdb: r.tmdb, start: r.pos });
    else A.push('watch', { kind: 'episode', id: r.type === 'next' ? r.ep : r.id, ext: r.ext, name: r.name, icon: r.icon, seriesId: r.seriesId, start: r.pos });
  }
  function resumeMenu() {
    var rr = resumes[idx.resume];
    if (!rr || menu) return;
    var film = rr.type === 'vod';
    menu = KP.catmenu(el, film ? F.title(rr.name).title : String(rr.name).split(' · ')[0], [
      { label: film ? 'Voir la fiche du film' : 'Voir la fiche de la série', run: function () { openFiche(rr); } },
      { label: 'Retirer de Reprendre', run: function () { removeResume(rr); } }, { label: 'Annuler', run: function () {} }]);
  }
  // The fiche of a Reprendre title without playing it (the owner's request, 2026-12-05).
  function openFiche(r) {
    var type = r.type === 'vod' ? 'vod' : 'series';
    C.itemById(type, type === 'vod' ? r.id : r.seriesId).then(function (it) {
      if (it) A.push(type === 'vod' ? 'film' : 'serie', it);
      else A.toast('Ce titre n’est plus dans le catalogue.');
    });
  }
  // OK on a Reprendre card: a tap resumes it, held it offers its fiche or to remove it (the owner's remote has no Info key).
  var resumeHold = KP.catlib.holdOk(playResume, resumeMenu);

  // Held OK on a poster of the rows: KP.posterMenu (fiche, favourites, watched, À voir); a tap does what it did.
  var posterAt = null, posterHold = C.holdOk(function () { if (posterAt) posterAt.tap(); }, function () {
    if (posterAt) KP.posterMenu(el, posterAt.type, posterAt.it).then(function (m) { menu = m; });
  });
  function holdPoster(type, it, tap) { posterAt = { type: type, it: it, tap: tap }; posterHold.press(); return true; }

  function key(act) {
    // Any key means someone is reading or choosing: the featured title stops changing under their finger.
    if (rotate) { rotate = false; clearTimeout(timer); }
    // The repeats of a held OK: swallowed until its keyup, so they never pick a row of the menu it opened.
    if (act === 'enter' && (resumeHold.held() || posterHold.held())) return true;
    if (menu) { if (!menu.key(act)) menu = null; return true; }
    if (act === 'info' && zone === 'resume' && resumes[idx.resume]) { resumeMenu(); return true; }
    if (act === 'back') {
      if (zone !== 'acts' && items.length) {
        var restoreHero = zone === 'more' || zone === 'rail';
        zone = 'acts';
        if (restoreHero) paintHero(featured, false);
        paint();
        return true;
      }
      return false;
    }
    var hasResume = resumes.length > 0;
    if (zone !== 'rail') beforeRail = zone;
    if (zone === 'rail') {
      if (rail.key(act) === 'leave') zone = items.length ? beforeRail : land();
    } else if (zone === 'acts') {
      if (act === 'left') { if (idx.acts === 0) zone = 'rail'; else idx.acts--; }
      else if (act === 'right') idx.acts = Math.min(2, idx.acts + 1);
      else if (act === 'down') { if (hasResume) zone = 'resume'; else { zone = 'row'; idx.row = featured; } }
      else if (act === 'enter') {
        var it = items[featured];
        if (idx.acts === 0) play(it);
        else if (idx.acts === 1) open(it);
        else KP.db.favs.toggle({ type: type, id: it.id, name: it.name, icon: it.icon }).then(function (f) {
          acts[2].classList.toggle('fav', f);
          A.toast(f ? 'Ajouté aux favoris' : 'Retiré des favoris');
        });
      }
    } else if (zone === 'row') {
      if (act === 'left') { if (idx.row === 0) zone = 'rail'; else idx.row--; }
      else if (act === 'right') idx.row = Math.min(items.length - 1, idx.row + 1);
      else if (act === 'up') zone = hasResume ? 'resume' : 'acts';
      else if (act === 'down' && moreShown().length) { zone = 'more'; mIdx = 0; }
      else if (act === 'enter') { var at = items[idx.row]; return at ? holdPoster(type, at, function () { open(at); }) : true; }
      // Moving in the row shows that title once the focus rests (FR-18): a held arrow must not fire an info request
      // and a backdrop per poster.
      if (zone === 'row') scroll.preview(function () {
        if (zone === 'row' && idx.row !== featured) paintHero(idx.row, false);
      });
    } else if (zone === 'resume') {
      if (act === 'left') { if (idx.resume === 0) zone = 'rail'; else idx.resume--; }
      else if (act === 'right') idx.resume = Math.min(resumes.length - 1, idx.resume + 1);
      else if (act === 'up') { if (items.length) zone = 'acts'; }
      else if (act === 'down' && items.length) { zone = 'row'; idx.row = featured; }
      else if (act === 'down' && moreShown().length) { zone = 'more'; mIdx = 0; }
      else if (act === 'enter' && resumes[idx.resume]) { resumeHold.press(); return true; }
    } else if (zone === 'more') {
      var shown = moreShown(), mr = shown[mIdx], fx = act === 'enter' && mr && mr.focused();
      if (fx && fx.item) return holdPoster(fx.type, fx.item, function () { mr.key('enter'); });
      var res = mr ? mr.key(act, true) : false;
      if (res === false) { if (mIdx > 0) mIdx--; else { zone = land(); idx.row = featured; artGen++; paintHero(featured, false); } }
      else if (res === 'down') mIdx = Math.min(shown.length - 1, mIdx + 1);
      else if (res === 'left') zone = 'rail';
    }
    scroll.draw(paintMove);
    return true;
  }
  function paintMove() {
    paint();
    if (zone === 'more') moreArt();
  }

  var loadedFor = null;
  return {
    el: el, scroll: scroll,
    enter: function () {
      var my = ++visit;
      stopClock = A.clock(el);
      // After a sync (langs.js shows Accueil) the locked ids are read again before anything is filtered with them.
      (KP.profiles ? KP.profiles.prepare() : Promise.resolve()).then(buildResume).then(function () {
        if (my !== visit) return;
        // First visit, or the home category, rotation or hidden titles changed since.
        var s = A.settings(), sig = JSON.stringify([s.home, s.rotate, s.hiddenCats]);
        if (sig !== loadedFor) {
          loadedFor = null;
          zone = beforeRail = 'acts';
          return load(my).then(function () { if (my === visit) loadedFor = sig; });
        }
        if (zone === 'rail' && items.length) {
          zone = beforeRail;
          if (zone === 'more') scroll.snap();
        }
        if (zone === 'more' && !moreShown().length) zone = items.length ? 'acts' : land();
        if (zone === 'resume' && !resumes.length) zone = land();
        idx.resume = Math.min(idx.resume, Math.max(0, resumes.length - 1));
        paint();
        if (zone === 'more') moreArt();
        // Painted again: leaving during its fade, or before its plot came, left it hidden or unfinished.
        else paintHero(zone === 'row' ? idx.row : featured, false);
        schedule();
      }).then(function () { if (my === visit) buildMore(); });
    },
    leave: function () {
      visit++;
      heroGen++;
      clearTimeout(seriesTimer);
      if (seriesCheck) { seriesCheck.abort(); seriesCheck = null; }
      stopClock(); clearTimeout(timer); C.cancelArt(art); clearTimeout(moreTimer); if (menu) { menu.close(); menu = null; } },
    key: key,
    release: function (act) { if (act === 'enter') { resumeHold.release(); posterHold.release(); } }
  };
};
