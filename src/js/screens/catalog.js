// Films or Séries: category chips, then a poster grid. arg.type: 'vod' | 'series'.
// The grid is virtual (architecture D5): only the rows around the focus exist, a category can hold thousands of titles.
KP.screens.catalog = function (arg) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, C = KP.catlib, esc = A.esc;
  var type = arg.type === 'series' ? 'series' : 'vod';
  var COLS = 7, ROW_H = 354, CELL_W = 237, BEFORE = 1, AFTER = 2, INFO_MS = 400;
  var rail = A.rail(type);
  // The sort is remembered per type (local key `catSort`).
  var sort = (A.load('catSort') || {})[type] || 'recent', raw = [], seen = {};
  // The language filter, remembered per type too (local key `catLang`): '' all, else a poster's tag (catlib.langTag).
  var LANGS = [['', 'Toutes'], ['VF', 'VF'], ['EN', 'EN']];
  var lang = (A.load('catLang') || {})[type] || '';

  var el = document.createElement('div');
  el.className = 'scr catalog';
  el.innerHTML =
    '<div class="backdrop" aria-hidden="true"><div class="art"></div></div>' +
    '<div class="shade-l" aria-hidden="true"></div><div class="shade-c" aria-hidden="true"></div>' +
    '<h1 class="page">' + (type === 'vod' ? 'Films' : 'Séries') + ' <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<div class="sortbar"><span class="az" hidden><b></b><span class="c3">CH+ CH− : lettre</span></span>' +
    '<div class="kp-seg sortseg langseg" aria-label="Langue"><span class="kp-seg-thumb"></span>' +
    LANGS.map(function (l) { return '<span class="kp-seg-item">' + l[1] + '</span>'; }).join('') + '</div>' +
    '<div class="kp-seg sortseg" aria-label="Tri"><span class="kp-seg-thumb"></span>' +
    C.sorts.map(function (s) { return '<span class="kp-seg-item">' + s[1] + '</span>'; }).join('') + '</div></div>' +
    '<section class="peek"><div class="c2 meta"></div><h2></h2><p class="c2 plot"></p></section>' +
    '<div class="chips"><div class="chiprow"></div></div>' +
    '<div class="grid"><div class="cells">' + skelCells() + '</div></div><div class="none" hidden></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  var chipRow = $('.chiprow'), cells = $('.cells'), art = $('.art'), seg = $('.sortseg:not(.langseg)'), lseg = $('.langseg');
  var lIdx = Math.max(0, LANGS.map(function (l) { return l[0]; }).indexOf(lang));
  KP.ui.seg(lseg, lIdx);
  var segIdx = Math.max(0, C.sorts.map(function (s) { return s[0]; }).indexOf(sort)), sortTimer = null;
  KP.ui.seg(seg, segIdx);
  KP.glassCat.skel(el);
  // searching: the open genre category is still asking TMDB for its other titles (catlib.genreItems).
  var catTimer = null, catGen = 0, searching = false;
  // Long OK on a category chip lifts it: left and right move it, any other key puts it down.
  var moving = false, okHold = C.holdOk(enterChip, function () {
    moving = true;
    A.toast('◀ ▶ pour déplacer la catégorie, OK pour la poser.');
    paint();
  });
  function enterChip() { openCat(chipIdx).then(function () { if (items.length) { zone = 'grid'; paint(); } }); }
  function moveKey(act) {
    var j = chipIdx + (act === 'left' ? -1 : act === 'right' ? 1 : 0);
    if (j === chipIdx) moving = false;
    else if (j >= 0 && j < cats.length) {
      var c = cats[chipIdx];
      cats[chipIdx] = cats[j];
      cats[j] = c;
      if (catIdx === chipIdx) catIdx = j; else if (catIdx === j) catIdx = chipIdx;
      chipIdx = j;
      C.saveOrder(type, cats);
      renderChips();
    }
    paint();
    return true;
  }
  var cats = [], catIdx = 0, chipIdx = 0, items = [], idx = 0, zone = 'grid', windowKey = '', made = {}, infoTimer = null, gen = 0, stopClock = null;

  // Two rows of grey posters until the first category is read.
  function skelCells() {
    var h = '';
    for (var i = 0; i < COLS * 2; i++) h += '<div class="cell" style="transform:translate(' + i % COLS * CELL_W + 'px,' + Math.floor(i / COLS) * ROW_H + 'px)"><span class="poster big kp-skel"></span></div>';
    return h;
  }
  function chips() { return chipRow.children; }
  function renderChips() {
    chipRow.innerHTML = cats.map(function (c) { return '<button class="chip">' + esc(c.name) + '</button>'; }).join('');
    chipsKey = '';
  }
  // paint() runs on every grid key; the chips change only with these, and their offsetLeft read forces a layout.
  var chipsKey = '';
  function paintChips() {
    var k = [zone === 'chips', chipIdx, catIdx, moving, chips().length].join();
    if (k === chipsKey) return;
    chipsKey = k;
    for (var i = 0; i < chips().length; i++) {
      chips()[i].classList.toggle('on', i === catIdx);
      chips()[i].classList.toggle('moving', moving && i === chipIdx);
    }
    A.focus(chips(), zone === 'chips' ? chipIdx : -1);
    var shift = Math.max(0, chipIdx - 4);
    // 30 = the left padding of .chips .chiprow (app.css): a shifted chip lands there, not on the clip edge.
    chipRow.style.transform = 'translateX(' + -Math.max(0, (chips()[shift] ? chips()[shift].offsetLeft : 0) - 30) + 'px)';
  }

  function renderWindow() {
    var row = Math.floor(idx / COLS), from = Math.max(0, row - BEFORE) * COLS, to = Math.min(items.length, (row + AFTER + 1) * COLS);
    var key = from + ':' + to + ':' + items.length;
    if (key !== windowKey) {
      // A new list ('' from arrange) starts empty; otherwise the cells still in the window are kept as they are
      // (picture loaded, nothing to lay out again) and only the row that came in is built.
      if (!windowKey) { cells.innerHTML = ''; made = {}; }
      windowKey = key;
      for (var j in made) if (Number(j) < from || Number(j) >= to) { cells.removeChild(made[j]); delete made[j]; }
      var html = '';
      for (var i = from; i < to; i++) {
        if (made[i]) continue;
        var it = items[i], vu = type === 'vod' && seen['vod:' + it.id];
        html += '<div class="cell" data-i="' + i + '" style="transform:translate(' + (i % COLS) * CELL_W + 'px,' + Math.floor(i / COLS) * ROW_H + 'px)">' +
          '<span class="poster big kp-sheen' + (it.icon ? ' kp-skel' : '') + '"><span class="pt">' + esc(F.title(it.name).title) + '</span>' +
          (it.icon ? '<img src="' + esc(C.thumb(it.icon, 'w342')) + '" alt="">' : '') + C.langChip(it.name) + C.rateChip(it.rating) + (vu ? C.TICK : '') + '</span></div>';
      }
      var box = document.createElement('div');
      box.innerHTML = html;
      while (box.firstChild) { made[box.firstChild.getAttribute('data-i')] = box.firstChild; cells.appendChild(box.firstChild); }
    }
    cells.style.transform = 'translateY(' + -row * ROW_H + 'px)';
    var list = cells.children;
    for (var k = 0; k < list.length; k++) {
      var at = Number(list[k].getAttribute('data-i'));
      list[k].classList.toggle('focus', zone === 'grid' && at === idx);
      list[k].classList.toggle('gone', Math.floor(at / COLS) < row);
    }
  }

  function peek() {
    var it = items[idx], my = ++gen;
    clearTimeout(infoTimer);
    if (!it) { $('.peek').hidden = true; return; }
    $('.peek').hidden = false;
    var n = F.title(it.name);
    $('.peek h2').textContent = n.title;
    $('.peek .meta').innerHTML = [n.year, it.rating ? I.star + F.rating(it.rating) : ''].filter(Boolean).join(' · ');
    $('.peek .plot').textContent = '';
    C.cancelArt(art);
    // Fetched only once the focus rests: holding an arrow key must not fire one request per poster, nor download and
    // decode one full-size picture per key. The previous title's picture stays until this one's is in.
    infoTimer = setTimeout(function () {
      C.titleArt(art, type, it, it.icon, function () { return my === gen; });
      A.info(type, it.id).then(function (r) {
        if (my !== gen) return;
        var inf = r.info || {};
        var genre = String(inf.genre || '').split(/\s*[,/]\s*/)[0];
        var year = n.year || String(inf.releasedate || inf.releaseDate || inf.release_date || '').slice(0, 4);
        var dur = F.infoSeconds(inf);
        var r2 = Number(inf.rating) || it.rating;
        $('.peek .meta').innerHTML = [esc(genre), year, dur ? F.duration(dur) : '', r2 ? I.star + F.rating(r2) : ''].filter(Boolean).join(' · ');
        $('.peek .plot').textContent = inf.plot || inf.description || '';
      });
    }, INFO_MS);
  }

  function paint() {
    rail.paint(el, zone === 'rail');
    paintChips();
    renderWindow();
    seg.classList.toggle('focus', zone === 'sort');
    lseg.classList.toggle('focus', zone === 'lang');
    $('.az').hidden = sort !== 'az' || !items.length;
    if (items[idx]) $('.az b').textContent = C.initial(items[idx].name);
  }

  function refreshTicks() {
    seen = C.watched();
    if (type !== 'vod') return;
    for (var j in made) {
      var p = made[j].querySelector('.poster'), t = p && p.querySelector('.tick'), vu = !!(items[j] && seen['vod:' + items[j].id]);
      if (vu && !t) p.insertAdjacentHTML('beforeend', C.TICK);
      else if (!vu && t) p.removeChild(t);
    }
  }
  // The category as shown: filtered, then sorted. The focus stays on the same title when it can.
  function arrange() {
    var keep = items[idx];
    seen = C.watched();
    items = raw;
    // A child profile also loses the titles listed in a locked category (profiles.js).
    if (KP.profiles) items = KP.profiles.filter(type, items);
    if (lang) items = items.filter(function (it) { return C.langTag(it.name) === lang; });
    items = C.sortItems(C.onePerWork(items, A.settings().langs), sort);
    idx = keep ? Math.max(0, items.indexOf(keep)) : 0;
    windowKey = '';
  }
  // Left and right on the segmented control move the thumb at once; the grid re-sorts once the choice rests,
  // so running across the four choices sorts only the last one.
  function setSort(i) {
    segIdx = i;
    KP.ui.seg(seg, i);
    clearTimeout(sortTimer);
    sortTimer = setTimeout(function () {
      sort = C.sorts[i][0];
      var all = A.load('catSort') || {};
      all[type] = sort;
      A.save('catSort', all);
      arrange();
      idx = 0;
      peek();
      paint();
    }, 250);
  }

  // Same rhythm as the sort: the thumb moves at once, the grid filters once the choice rests.
  function setLang(i) {
    lIdx = i;
    KP.ui.seg(lseg, i);
    clearTimeout(sortTimer);
    sortTimer = setTimeout(function () {
      lang = LANGS[i][0];
      var all = A.load('catLang') || {};
      all[type] = lang;
      A.save('catLang', all);
      arrange();
      idx = 0;
      noneText();
      peek();
      paint();
    }, 250);
  }
  function noneText() {
    $('.none').hidden = items.length > 0;
    $('.none').innerHTML = searching ? KP.glassCat.empty(type === 'vod' ? I.films : I.series, 'Recherche des titres de ce genre…', 'Les autres catégories sont parcourues.') :
      raw.length && lang ? KP.glassCat.empty(type === 'vod' ? I.films : I.series, 'Rien en ' + lang + ' dans cette catégorie', 'Choisissez « Toutes » en haut, ou une autre catégorie.') :
      KP.glassCat.empty(type === 'vod' ? I.films : I.series, 'Rien dans cette catégorie', 'Choisissez-en une autre au-dessus.');
  }

  // Moving along the chips opens each category after a short pause: a fast run down the row reads only the
  // last one, and catGen drops a slower read that lands after a newer one.
  function browseCat() {
    clearTimeout(catTimer);
    catTimer = setTimeout(function () { if (chipIdx !== catIdx) openCat(chipIdx); }, 250);
  }

  function openCat(i) {
    clearTimeout(catTimer);
    catIdx = i;
    var my = ++catGen;
    var c = cats[i];
    // No category (all hidden in Réglages): nothing to read.
    if (!c) return Promise.resolve();
    return KP.db.getItems(type, c.id).then(function (list) {
      if (my !== catGen) return;
      raw = list || [];
      items = [];
      var extra = C.genreItems(type, c);
      searching = !!extra;
      arrange();
      $('.sub').textContent = c.name;
      noneText();
      peek();
      paint();
      if (extra) extra.then(function (more) { addGenre(my, more); }, function (e) {
        if (KP.errlog) KP.errlog.record('Genre « ' + c.name + ' » : ' + (e && e.message || 'TMDB injoignable'));
        addGenre(my, []);
      });
    });
  }
  // The genre's titles found in the other categories join the open one. In the grid the focus stays on its title;
  // elsewhere the grid starts again from its first title.
  function addGenre(my, more) {
    if (my !== catGen) return;
    searching = false;
    var have = {}, was = items[idx];
    raw.forEach(function (it) { have[it.id] = true; });
    more = more.filter(function (it) { return !have[it.id]; });
    if (more.length) {
      raw = raw.concat(more);
      arrange();
      if (zone !== 'grid') idx = 0;
    }
    noneText();
    if (items[idx] !== was) peek();
    paint();
  }

  function open(it) {
    if (type === 'vod') A.push('film', it);
    else A.push('serie', it);
  }

  // OK on a poster: a tap opens the fiche, held it opens KP.posterMenu (favourites, watched, À voir).
  var menu = null, posterHold = C.holdOk(function () { if (items[idx]) open(items[idx]); }, function () {
    var it = items[idx];
    if (it) KP.posterMenu(el, type, it, function () { refreshTicks(); }).then(function (m) { menu = m; });
  });

  function key(act) {
    // The repeats of a held OK: swallowed until its keyup, so they never pick a row of the menu it opened.
    if (act === 'enter' && posterHold.held()) return true;
    if (menu) { if (!menu.key(act)) menu = null; return true; }
    if (zone === 'rail') {
      var r = rail.key(act);
      if (r === 'leave') zone = items.length ? 'grid' : 'chips';
      if (act === 'back') { zone = 'grid'; }
    } else if (zone === 'lang') {
      if (act === 'enter') setLang((lIdx + 1) % LANGS.length);
      else if (act === 'right') { if (lIdx < LANGS.length - 1) setLang(lIdx + 1); else zone = 'sort'; }
      else if (act === 'down') zone = 'chips';
      else if (act === 'left') { if (lIdx === 0) zone = 'rail'; else setLang(lIdx - 1); }
      else if (act === 'back') return false;
    } else if (zone === 'sort') {
      var si = segIdx;
      if (act === 'enter') setSort((si + 1) % C.sorts.length);
      else if (act === 'right') { if (si < C.sorts.length - 1) setSort(si + 1); }
      else if (act === 'down') zone = 'chips';
      else if (act === 'left') { if (si === 0) zone = 'lang'; else setSort(si - 1); }
      else if (act === 'back') return false;
    } else if (zone === 'chips') {
      if (moving) return act === 'enter' && okHold.held() ? true : moveKey(act);
      if (act === 'enter') { okHold.press(); return true; }
      if (act === 'left') { if (chipIdx === 0) zone = 'rail'; else { chipIdx--; browseCat(); } }
      else if (act === 'right') { chipIdx = Math.min(cats.length - 1, chipIdx + 1); browseCat(); }
      else if (act === 'down' && items.length && chipIdx === catIdx) zone = 'grid';
      else if (act === 'down') { openCat(chipIdx).then(function () { if (items.length) { zone = 'grid'; paint(); } }); }
      else if (act === 'up') zone = 'sort';
      else if (act === 'back') return false;
    } else {
      var col = idx % COLS;
      if (act === 'left') { if (col === 0) zone = 'rail'; else idx--; }
      else if (act === 'right') { if (col < COLS - 1 && idx + 1 < items.length) idx++; }
      else if (act === 'up') { if (idx < COLS) zone = 'chips'; else idx -= COLS; }
      else if (act === 'down') idx = Math.min(items.length - 1, idx + COLS);
      else if ((act === 'chUp' || act === 'chDown') && sort === 'az') idx = C.letterJump(items, idx, act === 'chDown' ? 1 : -1);
      else if (act === 'chUp' || act === 'chDown') idx = Math.max(0, Math.min(items.length - 1, idx + (act === 'chDown' ? 3 : -3) * COLS));
      else if (act === 'enter') { if (items[idx]) posterHold.press(); return true; }
      else if (act === 'back') { if (idx > 0) { idx = 0; } else return false; }
      if (zone === 'grid') peek();
    }
    paint();
    return true;
  }

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      KP.db.getCats(type).then(function (list) {
        // Every entry re-reads the hidden categories (Réglages may have changed them) and keeps the open one if shown.
        var was = cats[catIdx] && cats[catIdx].id, keep = -1;
        cats = C.orderCats(type, C.without(list || [], C.hiddenCats(type)));
        renderChips();
        cats.forEach(function (c, i) { if (was != null && c.id === was) keep = i; });
        if (keep >= 0) {
          catIdx = chipIdx = keep;
          // Back from a fiche: nothing there changes the order, only a watched tick may have. The cells stay (no
          // re-sort of the whole category, no posters loaded again). A child profile's locks may have changed in Réglages.
          if (KP.profiles && KP.profiles.restricted()) arrange(); else refreshTicks();
          $('.none').hidden = items.length > 0;
          peek();
          paint();
          return;
        }
        // The first category, in the owner's order (long OK on a chip moves them).
        chipIdx = 0;
        if (!cats.length) { zone = 'chips'; raw = []; arrange(); noneText(); paint(); return; }
        return openCat(0);
      });
    },
    leave: function () { if (stopClock) stopClock(); clearTimeout(infoTimer); clearTimeout(catTimer); moving = false; if (menu) { menu.close(); menu = null; } },
    key: key,
    release: function (act) { if (act === 'enter') { okHold.release(); posterHold.release(); } }
  };
};
