// Direct: category chips, a channel list, a preview window and the guide of the focused channel (FR-6).
// OK plays the channel in the preview; OK again goes full screen. Only one stream is ever open (NFR-6).
// Right on a channel walks its programmes (OK on a coming one sets a reminder), and Left from the one on air opens
// the channel's replay, day by day (FR-10, arrows only: recent remotes have no Info key); yellow opens the channel
// options (pin, hide, rename, personal groups, replay); Info opens the guide grid.
KP.screens.live = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, P = KP.player, E = KP.liveEpg, C = KP.liveCustom, esc = A.esc;
  var ROW_H = 92, VISIBLE = 9, EPG_MS = 400, PX_PER_HOUR = 240, MENU_ROWS = 9;
  var PREVIEW = { x: 864, y: 208, w: 960, h: 540 };
  var FAV = { id: '__fav', name: 'Favoris' };
  var rail = A.rail('live');
  var place = A.position('live'), loadedCat = null;

  var el = document.createElement('div');
  el.className = 'scr live';
  el.innerHTML =
    '<div class="preview"><span class="c3 pv-hint">OK : aperçu · OK de nouveau : plein écran</span></div>' +
    '<h1 class="page">Direct <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<p class="c3 lhint">OK maintenu : options et guide TV · ▶ : programmes, puis ◀ : replay</p>' +
    '<div class="chips"><div class="chiprow"></div></div>' +
    '<div class="list"><div class="rows"></div></div><p class="c2 none" hidden></p>' +
    '<section class="onair"><h2></h2><span class="c3 when"></span><p class="c2 desc"></p></section>' +
    '<div class="timeline"></div><div class="chnum glass-menu" hidden></div><div class="lmenu" hidden></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  var scroll = KP.scroll.create(el);
  var chipRow = $('.chiprow'), rows = $('.rows'), preview = $('.preview'), menuEl = $('.lmenu');
  var catTimer = null, catGen = 0, favIds = {}, NUM_MS = 1500, numBuf = '', numTimer = null;
  var cats = [], dbCats = [], catIdx = 0, chipIdx = 0, chans = [], idx = 0, zone = 'list', playing = null, gen = 0, epgTimer = null, stopClock = null, toWatch = false, offErr = null;
  var cust = C.norm(A.load('liveCustom')), showHidden = false, indexP = null, tl = [], tIdx = 0, menu = null;

  function same(a, b) { return String(a) === String(b); }
  function isGroup(c) { return c && c.group != null; }
  function isCat(c) { return c && c !== FAV && !isGroup(c); }

  function label(c) {
    if (c === FAV) return I.heart + 'Favoris';
    if (isGroup(c)) return esc(c.name);
    var twin = cats.some(function (o) { return o !== c && o.name === c.name; });
    return esc(c.name + (twin && c.country ? ' · ' + c.country : ''));
  }
  function initials(name) {
    return F.title(name).title.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
  }

  // FR-14: categories hidden in Réglages are left out; personal groups come right after Favoris.
  function buildChips() {
    var hid = ((A.settings().hiddenCats || {}).live || []).map(String);
    var groups = cust.groups.map(function (g, i) { return { group: i, name: g.name }; });
    cats = [FAV].concat(groups, KP.catlib.orderCats('live', dbCats.filter(function (c) { return hid.indexOf(String(c.id)) < 0; })));
    renderChips();
  }
  var chipsKey = '';
  function renderChips() { chipsKey = ''; chipRow.innerHTML = cats.map(function (c) { return '<button class="chip">' + label(c) + '</button>'; }).join(''); }
  // Long OK on a category chip lifts it: left and right move it among the panel's categories (Favoris and the
  // owner's groups stay first), any other key puts it down.
  var moving = false, okHold = KP.catlib.holdOk(enterChip, function () {
    moving = true;
    A.toast('◀ ▶ pour déplacer la catégorie, OK pour la poser.');
    paint();
  });
  // Long OK on a channel: its options (favourite, guide TV, replay…), the owner's remote having no Info key and
  // its colour keys only behind the 123 pad (LES-20261125-003). A tap still previews, then goes full screen.
  var chanHold = KP.catlib.holdOk(enterChannel, options);
  function firstMovable() { return 1 + cust.groups.length; }
  function enterChip() { openCat(chipIdx).then(function () { if (chans.length) { zone = 'list'; paint(); } }); }
  function moveKey(act) {
    var j = chipIdx + (act === 'left' ? -1 : act === 'right' ? 1 : 0);
    if (j === chipIdx) moving = false;
    else if (j >= firstMovable() && j < cats.length) {
      var c = cats[chipIdx];
      cats[chipIdx] = cats[j];
      cats[j] = c;
      if (catIdx === chipIdx) catIdx = j; else if (catIdx === j) catIdx = chipIdx;
      chipIdx = j;
      KP.catlib.saveOrder('live', cats.slice(firstMovable()));
      renderChips();
    }
    paint();
    return true;
  }

  function saveCust() { A.save('liveCustom', cust); }

  function index() { return indexP || (indexP = KP.db.getIndex('live')); }

  // A group holds channel ids only: the index tells each one's category, and only those categories are read.
  function groupChans(g) {
    return index().then(function (rowsIdx) {
      var catOf = {}, need = [];
      rowsIdx.forEach(function (r) { catOf[r[1]] = r[2]; });
      g.ids.forEach(function (id) { var c = catOf[id]; if (c != null && need.indexOf(c) < 0) need.push(c); });
      return Promise.all(need.map(function (c) { return KP.db.getItems('live', c); })).then(function (lists) {
        var byId = {};
        lists.forEach(function (l) { l.forEach(function (ch) { byId[ch.id] = ch; }); });
        return g.ids.map(function (id) { return byId[id]; }).filter(Boolean);
      });
    });
  }

  function rowHtml(ch, i) {
    var badges = (ch.pinned && isCat(cats[catIdx]) ? '<span class="lbadge">' + I.star + '</span>' : '') +
      (ch.arch ? '<span class="lbadge rp" title="Replay">' + I.restart + '</span>' : '');
    return '<button class="ch' + (zone === 'list' && i === idx ? ' focus' : '') + (playing === ch.id ? ' on' : '') + (ch.hidden ? ' masked' : '') + '" style="transform:translateY(' + i * ROW_H + 'px)">' +
      '<span class="num">' + (ch.num || '') + '</span><span class="logo">' + esc(initials(ch.name)) + (ch.icon ? '<img src="' + esc(ch.icon) + '" alt="">' : '') + '</span>' +
      '<span class="txt"><span class="name">' + esc(F.title(ch.name).title) + (favIds[ch.id] ? I.heart : '') + '</span><span class="prog" data-id="' + ch.id + '">' + (ch.hidden ? 'Masquée' : '') + '</span></span>' +
      badges + '<span class="fkey"><span class="gdot"></span>' + (favIds[ch.id] ? 'Retirer' : 'Favori') + '</span></button>';
  }

  function firstRow() { return Math.max(0, Math.min(idx - 3, chans.length - VISIBLE)); }
  // Keep the overlapping channels and their decoded logos. Move one strip, not ten buttons.
  var visible = {}, drawn = {};
  function renderRows(reuse) {
    var first = firstRow(), from = Math.max(0, first - 1), last = Math.min(chans.length, first + VISIBLE + 1);
    var focus = zone === 'list' ? idx : -1;
    var now = Date.now(), minute = Math.floor(now / 60000), off = reuse && drawn.chans === chans ? drawn.off : E.offsetMs();
    var reset = !reuse || drawn.chans !== chans;
    if (reset) {
      rows.innerHTML = '';
      visible = {};
    } else {
      if (drawn.focus !== focus && visible[drawn.focus]) visible[drawn.focus].classList.remove('focus');
      for (var k in visible) {
        if (+k < from || +k >= last) {
          visible[k].remove();
          delete visible[k];
        }
      }
    }
    for (var i = from; i < last; i++) {
      var ch = chans[i], row = visible[i];
      if (!row) {
        rows.insertAdjacentHTML('beforeend', rowHtml(ch, i));
        row = visible[i] = rows.lastElementChild;
      } else {
        if (i === focus && drawn.focus !== i) row.classList.add('focus');
        if (playing !== drawn.playing) row.classList.toggle('on', playing === ch.id);
        if (drawn.minute === minute && drawn.off === off) continue;
      }
      if (!ch.hidden) {
        var e = E.onAir(ch.id, now, off);
        row.querySelector('.prog').textContent = e ? Math.ceil((e.end - now) / 60000) + ' min · ' + e.title : '';
      }
    }
    if (reset || drawn.first !== first) {
      rows.classList.toggle('kp-slide', !reset && Math.abs(first - drawn.first) === 1);
      rows.style.transform = 'translateY(' + -first * ROW_H + 'px)';
    }
    drawn = { chans: chans, first: first, focus: focus, playing: playing, minute: minute, off: off };
  }

  function paintChips() {
    var key = [zone === 'chips', chipIdx, catIdx, moving].join();
    if (chipsKey === key) return;
    chipsKey = key;
    var list = chipRow.children;
    for (var i = 0; i < list.length; i++) {
      list[i].classList.toggle('on', i === catIdx);
      list[i].classList.toggle('moving', moving && i === chipIdx);
    }
    A.focus(list, zone === 'chips' ? chipIdx : -1);
    var shift = list[Math.max(0, chipIdx - 4)];
    // 30 = the left padding of .chips .chiprow (app.css): a shifted chip lands there, not on the clip edge.
    chipRow.style.transform = 'translateX(' + -Math.max(0, (shift ? shift.offsetLeft : 0) - 30) + 'px)';
  }

  function paintTimeline() {
    var blks = el.querySelectorAll('.timeline .blk');
    A.focus(blks, zone === 'tl' ? tIdx : -1);
  }

  // paint() runs on every key; a move in the timeline, the chips or the rail leaves the rows as they are. Every other
  // change to them (favourite, playing channel, new list) calls renderRows itself.
  function paint() {
    rail.paint(el, zone === 'rail');
    paintChips();
    if (drawn.chans !== chans || drawn.first !== firstRow() || drawn.focus !== (zone === 'list' ? idx : -1) || drawn.playing !== playing) renderRows(true);
    paintTimeline();
  }

  function showProg(e) {
    var now = Date.now(), ch = chans[idx], k = ch ? E.kind(ch, e, now) : '';
    $('.onair h2').textContent = e.title;
    var left = Math.max(0, Math.round((e.end - now) / 60000));
    var hint = k === 'remind' ? (KP.reminders.has(ch.id, e.start) ? ' · Rappel prévu (OK : annuler)' : ' · OK : me prévenir') : '';
    $('.when').innerHTML = (k === 'live' ? '<span class="kp-live">EN DIRECT</span>' : '') + esc(E.hhmm(e.start) + ' – ' + E.hhmm(e.end) + (k === 'live' ? ' · reste ' + F.duration(left * 60) : '') + hint +
      (k === 'live' && ch.arch ? (zone === 'tl' ? ' · ◀ : programmes passés' : ' · ▶ puis ◀ : programmes passés') : ''));
    $('.desc').textContent = e.desc;
  }

  var offGuide = null, guideTick = null;
  function guide() {
    var ch = chans[idx], my = ++gen;
    clearTimeout(epgTimer);
    $('.onair h2').textContent = ch ? F.title(ch.name).title : '';
    if ($('.when').textContent) $('.when').textContent = '';
    if ($('.desc').textContent) $('.desc').textContent = '';
    if ($('.timeline').firstChild) $('.timeline').innerHTML = '';
    if (tl.length) tl = [];
    if (!ch) return;
    // Asked once the focus rests, 400 ms after the last move (architecture §5, guide).
    epgTimer = setTimeout(function () {
      function current() { return my === gen && chans[idx] === ch; }
      if (KP.xmltv) {
        $('.when').textContent = 'Chargement du guide…';
        var first = firstRow();
        var near = chans.slice(first, first + VISIBLE).filter(function (c) { return c !== ch && !c.hidden; });
        Promise.all(near.map(function (c) { return E.warm(c, current); })).then(function () {
          if (!current()) return;
          drawn.minute = null;
          renderRows(true);
        });
      }
      E.short(ch, current).then(function (list) {
        if (my !== gen || chans[idx] !== ch) return;
        var cur = list[0];
        if (!cur) { $('.when').textContent = 'Pas de programme annoncé'; return; }
        var p = rows.querySelector('.prog[data-id="' + ch.id + '"]');
        if (p && !ch.hidden && cur.start <= Date.now()) p.textContent = Math.ceil((cur.end - Date.now()) / 60000) + ' min · ' + cur.title;
        showProg(cur);
        timeline(list);
      });
    }, EPG_MS);
  }

  // Programme blocks on a time scale starting at the hour before now (240 px per hour, as in the design). Each hour
  // label sits under the start of its hour, flush with the block that starts there.
  function timeline(list) {
    var t0 = new Date(); t0.setMinutes(0, 0, 0);
    var origin = t0.getTime(), x = function (ms) { return Math.round((ms - origin) / 3600000 * PX_PER_HOUR); };
    var html = '', now = Math.max(0, x(Date.now()) - 40), ch = chans[idx];
    tl = [];
    list.slice(0, 5).forEach(function (e, i) {
      var l = Math.max(0, x(e.start)), r = Math.min(960, x(e.end) - 4);
      if (r - l < 40) return;
      tl.push(e);
      var bell = ch && KP.reminders.has(ch.id, e.start) ? ' bell' : '';
      html += '<div class="blk' + (i === 0 ? ' cur' : '') + bell + '" style="left:' + l + 'px;width:' + (r - l) + 'px">' + esc(e.title) + '</div>';
    });
    // An hour label under the "now" pill would be covered by it.
    for (var h = 0; h < 4; h++) if (Math.abs(h * PX_PER_HOUR - now) > 90) html += '<span class="ltick" style="left:' + h * PX_PER_HOUR + 'px">' + E.hhmm(origin + h * 3600000) + '</span>';
    html += '<span class="nowmark" style="left:' + now + 'px">' + E.hhmm(Date.now()) + '</span>';
    $('.timeline').innerHTML = html;
    tIdx = Math.min(tIdx, Math.max(0, tl.length - 1));
    paintTimeline();
  }

  // Moving along the chips opens each category after a short pause: a fast run down the row reads only the
  // last one, and catGen drops a slower read that lands after a newer one.
  function browseCat() {
    clearTimeout(catTimer);
    catTimer = setTimeout(function () { if (chipIdx !== catIdx) openCat(chipIdx); }, 250);
  }

  function chansOf(c) {
    if (c === FAV) return KP.db.favs.list('live');
    if (isGroup(c)) return groupChans(cust.groups[c.group]);
    return KP.db.getItems('live', c.id);
  }

  function openCat(i, focusId, restoring) {
    clearTimeout(catTimer);
    catIdx = i;
    var my = ++catGen;
    var c = cats[i];
    return chansOf(c).then(function (list) {
      if (my !== catGen || !el.isConnected) return;
      loadedCat = c;
      chans = C.view(list || [], cust, { showHidden: showHidden, pinTop: isCat(c) });
      // A child profile also loses the channels listed in a locked category (profiles.js).
      if (KP.profiles) chans = KP.profiles.filter('live', chans);
      idx = 0;
      chans.forEach(function (ch, k) { if (same(ch.id, focusId)) idx = k; });
      if (!chans.length && zone === 'list') zone = 'chips';
      $('.sub').textContent = c.name;
      $('.none').hidden = chans.length > 0;
      $('.none').textContent = c === FAV ? 'Aucune chaîne favorite : OK maintenu sur une chaîne l’ajoute aux favoris.' :
        isGroup(c) ? 'Ce groupe est vide : OK maintenu sur une chaîne l’y ajoute.' : 'Rien dans cette catégorie pour l’instant. Choisissez-en une autre au-dessus.';
      if (isCat(c)) A.setSetting('liveCat', c.id);
      if (restoring) scroll.snap();
      guide();
      paint();
      return my;
    });
  }

  function previewOn(on) {
    preview.classList.toggle('playing', on);
    document.body.classList.toggle('video', on);
  }

  function enterChannel() {
    var ch = chans[idx];
    if (!ch) return;
    if (playing === ch.id && P.state() !== 'idle') {
      A.setSetting('lastLive', ch.id);
      toWatch = true;
      A.push('watch', { kind: 'live', list: chans, index: idx, keep: PREVIEW });
      return;
    }
    var last = A.settings().lastLive;
    if (last != null && !same(last, ch.id)) A.save('prevLive', last);
    A.setSetting('lastLive', ch.id);
    playing = ch.id;
    previewOn(true);
    P.open(KP.xtream.streamUrl(A.account(), 'live', ch.id, 'ts'), { rect: PREVIEW });
    renderRows();
  }

  function toggleFav() {
    var ch = chans[idx];
    if (!ch) return;
    KP.db.favs.toggle({ type: 'live', id: ch.id, name: ch.name, icon: ch.icon }).then(function (f) {
      if (f) favIds[ch.id] = true; else delete favIds[ch.id];
      renderRows();
      A.toast(f ? ch.name + ' ajoutée aux favoris' : ch.name + ' retirée des favoris');
      if (cats[catIdx] === FAV) openCat(catIdx);
    });
  }

  // Remote digits type a channel number (4 at most), shown large; 1.5 s after the last one the channel opens in the
  // preview, from its own category when it is not in this one. Xtream numbers are global to the account.
  function typeNum(d) {
    numBuf = (numBuf + d).slice(-4);
    $('.chnum').textContent = numBuf;
    $('.chnum').hidden = false;
    clearTimeout(numTimer);
    numTimer = setTimeout(goNum, NUM_MS);
  }
  function posOf(list, match) {
    for (var i = 0; i < list.length; i++) if (match(list[i])) return i;
    return -1;
  }
  // Opens the first channel that matches, from this list or else from the first category that holds it.
  function seek(match, missing) {
    var here = posOf(chans, match), request = ++catGen;
    if (here >= 0) { zone = 'list'; idx = here; enterChannel(); guide(); paint(); return; }
    Promise.all(cats.map(function (c) { return isCat(c) ? KP.db.getItems('live', c.id) : []; })).then(function (all) {
      if (request !== catGen || !el.isConnected) return;
      for (var i = 0; i < all.length; i++) {
        var v = C.view(all[i], cust, {}), k;
        if (KP.profiles) v = KP.profiles.filter('live', v);
        k = posOf(v, match);
        if (k < 0) continue;
        zone = 'list';
        chipIdx = i;
        return openCat(i, v[k].id).then(function (opened) {
          if (opened === catGen && el.isConnected && chans[idx] && match(chans[idx])) enterChannel();
        });
      }
      A.toast(missing);
    });
  }
  function goNum() {
    var n = Number(numBuf);
    numBuf = '';
    $('.chnum').hidden = true;
    seek(function (ch) { return ch.num === n; }, 'Aucune chaîne n° ' + n);
  }
  function prevChannel() {
    var p = A.load('prevLive');
    if (p == null) { A.toast('Aucune chaîne précédente'); return; }
    seek(function (ch) { return same(ch.id, p); }, 'La chaîne précédente n’est plus dans la liste');
  }

  function openReplay() {
    var ch = chans[idx];
    if (ch) A.push('replay', { ch: ch });
  }

  function openGuide() {
    if (!chans.length) return;
    A.push('guide', { chans: chans, index: idx, title: cats[catIdx] ? cats[catIdx].name : '' });
  }

  // Channel options. Items: { text, run } or { text, input, done } for a name typed on the on-screen keyboard.
  function paintMenu() {
    var items = menuEl.querySelectorAll('.lm-it');
    A.focus(items, menu.i);
    var shift = Math.max(0, menu.i - MENU_ROWS + 1) * 80;
    menuEl.querySelector('.lm-list').style.transform = 'translateY(' + -shift + 'px)';
  }
  function openMenu(title, items) {
    menu = { items: items, i: 0 };
    menuEl.innerHTML = '<div class="lm-box glass-menu"><h2></h2><div class="lm-clip"><div class="lm-list">' + items.map(function (it) {
      return '<button class="lm-it' + (it.input != null ? ' in' : '') + '">' + (it.input != null ? '<span class="lm-lab">' + esc(it.text) + '</span><input autocomplete="off" spellcheck="false" placeholder="' + esc(it.hint) + '" value="' + esc(it.input) + '">' : esc(it.text)) + '</button>';
    }).join('') + '</div></div><p class="c3 lm-tip">OK : choisir · Retour : fermer</p></div>';
    menuEl.querySelector('h2').textContent = title;
    menuEl.hidden = false;
    paintMenu();
  }
  function closeMenu() { menu = null; menuEl.hidden = true; menuEl.innerHTML = ''; }

  function changed(focusId, toast) {
    saveCust();
    closeMenu();
    var key = cats[catIdx];
    buildChips();
    var i = posOf(cats, function (c) { return c === key || (isGroup(c) && isGroup(key) && c.name === key.name) || (isCat(c) && isCat(key) && c.id === key.id); });
    chipIdx = i < 0 ? 0 : i;
    if (toast) A.toast(toast);
    return openCat(chipIdx, focusId);
  }

  function options() {
    var ch = chans[idx], c = cats[catIdx];
    if (!ch) return;
    var id = ch.id, items = [];
    items.push({ text: favIds[id] ? 'Retirer des favoris' : 'Ajouter aux favoris', run: function () { closeMenu(); toggleFav(); } });
    if (isCat(c)) items.push({ text: ch.pinned ? 'Ne plus épingler' : 'Épingler en haut de la catégorie', run: function () { cust.pinned = C.toggle(cust.pinned, id); changed(id, ch.pinned ? 'Chaîne désépinglée' : 'Chaîne épinglée en haut'); } });
    items.push({ text: ch.hidden ? 'Ne plus masquer' : 'Masquer la chaîne', run: function () { cust.hidden = C.toggle(cust.hidden, id); changed(id, ch.hidden ? ch.name + ' est de nouveau visible' : ch.name + ' est masquée'); } });
    items.push({ text: 'Renommer', hint: 'vide : nom d’origine', input: cust.names[id] || '', done: function (v) { C.rename(cust, id, v); changed(id, v ? 'Chaîne renommée' : 'Nom d’origine rétabli'); } });
    cust.groups.forEach(function (g, gi) {
      if (!C.has(g.ids, id)) items.push({ text: 'Ajouter au groupe « ' + g.name + ' »', run: function () { C.addTo(cust, gi, id); changed(id, 'Ajoutée à « ' + g.name + ' »'); } });
    });
    items.push({ text: 'Nouveau groupe', hint: 'son nom, puis OK', input: '', done: function (v) {
      var gi = C.group(cust, v);
      if (gi < 0) { closeMenu(); return; }
      C.addTo(cust, gi, id);
      changed(id, 'Groupe « ' + cust.groups[gi].name + ' » : chaîne ajoutée');
    } });
    if (isGroup(c)) {
      var g = cust.groups[c.group];
      items.push({ text: 'Retirer du groupe « ' + g.name + ' »', run: function () { C.removeFrom(cust, c.group, id); changed(null, 'Retirée de « ' + g.name + ' »'); } });
      items.push({ text: 'Supprimer le groupe « ' + g.name + ' »', run: function () { C.dropGroup(cust, c.group); catIdx = 0; changed(null, 'Groupe supprimé'); } });
    }
    if (ch.arch) items.push({ text: 'Replay (programmes passés)', run: function () { closeMenu(); openReplay(); } });
    items.push({ text: 'Guide TV', run: function () { closeMenu(); openGuide(); } });
    // The owner's remote has no PreviousChannel key.
    if (A.load('prevLive') != null) items.push({ text: 'Chaîne précédente', run: function () { closeMenu(); prevChannel(); } });
    if (cust.hidden.length) items.push({ text: showHidden ? 'Cacher les chaînes masquées' : 'Afficher les chaînes masquées (' + cust.hidden.length + ')', run: function () { showHidden = !showHidden; changed(id); } });
    openMenu(F.title(ch.name).title, items);
  }

  function menuKey(act) {
    var it = menu.items[menu.i];
    if (act === 'up') menu.i = Math.max(0, menu.i - 1);
    else if (act === 'down') menu.i = Math.min(menu.items.length - 1, menu.i + 1);
    else if (act === 'back') { closeMenu(); return true; }
    else if (act === 'enter') {
      if (it.input != null) menuEl.querySelectorAll('.lm-it')[menu.i].querySelector('input').focus();
      else it.run();
      return true;
    }
    paintMenu();
    return true;
  }

  function progKey(act) {
    var ch = chans[idx], e = tl[tIdx];
    if (act === 'left') {
      // Further left than the programme on air is the past: the channel's replay.
      if (tIdx === 0 && ch && ch.arch) { openReplay(); return true; }
      if (tIdx === 0) zone = 'list'; else tIdx--;
    }
    else if (act === 'right') tIdx = Math.min(tl.length - 1, tIdx + 1);
    else if (act === 'back' || act === 'up' || act === 'down') zone = 'list';
    else if (act === 'enter' && e) {
      var k = E.kind(ch, e, Date.now());
      if (k === 'live') { enterChannel(); return true; }
      if (k === 'remind') {
        KP.reminders.toggle(ch, e);
        timeline(E.peek(ch.id) || tl);
      }
    }
    if (zone === 'tl' && tl[tIdx]) showProg(tl[tIdx]);
    else if (tl[0]) showProg(tl[0]);
    paint();
    return true;
  }

  function paintChannel() {
    guide();
    renderRows(true);
  }

  function key(act) {
    // The repeats of a held OK: swallowed until its keyup, so they never pick a row of the menu it opened.
    if (act === 'enter' && chanHold.held()) return true;
    if (menu) return menuKey(act);
    if (/^[0-9]$/.test(act)) { typeNum(act); return true; }
    if (act === 'prevCh') { prevChannel(); return true; }
    if (zone === 'rail') {
      if (rail.key(act) === 'leave') zone = chans.length ? 'list' : 'chips';
      if (act === 'back') zone = 'list';
    } else if (zone === 'chips') {
      if (moving) return act === 'enter' && okHold.held() ? true : moveKey(act);
      if (act === 'enter' && chipIdx >= firstMovable()) { okHold.press(); return true; }
      if (act === 'left') { if (chipIdx === 0) zone = 'rail'; else { chipIdx--; browseCat(); } }
      else if (act === 'right') { chipIdx = Math.min(cats.length - 1, chipIdx + 1); browseCat(); }
      else if (act === 'down' && chans.length && chipIdx === catIdx) zone = 'list';
      else if (act === 'down' || act === 'enter') { openCat(chipIdx).then(function () { if (chans.length) { zone = 'list'; paint(); } }); return true; }
      else if (act === 'back') return false;
    } else if (zone === 'tl') {
      return progKey(act);
    } else {
      var before = idx;
      if (act === 'up') { if (idx === 0) { zone = 'chips'; chipIdx = catIdx; } else idx--; }
      else if (act === 'down') idx = Math.min(chans.length - 1, idx + 1);
      else if (act === 'chUp' || act === 'chDown') idx = Math.max(0, Math.min(chans.length - 1, idx + (act === 'chDown' ? -8 : 8)));
      else if (act === 'left') zone = 'rail';
      else if (act === 'right') { if (tl.length) { zone = 'tl'; tIdx = 0; showProg(tl[0]); paint(); } return true; }
      else if (act === 'enter') { chanHold.press(); return true; }
      else if (act === 'green') { toggleFav(); return true; }
      else if (act === 'yellow') { options(); return true; }
      else if (act === 'info') { openGuide(); return true; }
      else if (act === 'back') {
        if (playing) { P.stop(); playing = null; previewOn(false); renderRows(); return true; }
        return false;
      }
      if (zone === 'list') {
        if (idx !== before) {
          clearTimeout(epgTimer);
          scroll.draw(paintChannel);
        }
        return true;
      }
    }
    paint();
    return true;
  }

  return {
    el: el, scroll: scroll,
    enter: function () {
      if (KP.reminders) KP.reminders.start();
      if (KP.xmltv) {
        offGuide = KP.xmltv.watch(function () { if (zone !== 'tl') guide(); });
        guideTick = setInterval(function () {
          if (document.hidden || zone === 'tl' || !chans.length) return;
          renderRows(true);
          if (tl.length && tl[0].end <= Date.now()) guide();
        }, 60000);
      }
      stopClock = A.clock(el);
      offErr = P.on('error', function (e) {
        if (toWatch) return;
        A.toast(e.message);
        playing = null;
        previewOn(false);
        renderRows();
      });
      if (toWatch) {
        // Back from full screen: the stream kept playing and is in the preview again, maybe on another channel.
        toWatch = false;
        idx = Math.min(idx, chans.length - 1);
        chans.forEach(function (ch, k) { if (same(ch.id, A.settings().lastLive)) idx = k; });
        playing = P.state() === 'idle' ? null : (chans[idx] && chans[idx].id);
        previewOn(!!playing);
        guide();
        paint();
        return;
      }
      KP.db.favs.list('live').then(function (l) { favIds = {}; l.forEach(function (f) { favIds[f.id] = true; }); renderRows(); });
      KP.db.getCats('live').then(function (list) {
        if (!el.isConnected) return;
        dbCats = list || [];
        var s = A.settings(), keep = loadedCat || place.cat;
        buildChips();
        // Only restore a group or category that is still available. Never start its stream.
        var start = cats.length > 1 ? 1 : 0;
        var focusId = s.lastLive;
        if (keep) cats.forEach(function (c, i) {
          if (isGroup(keep) ? isGroup(c) && c.name === keep.name : keep.id === c.id) {
            start = i;
            focusId = chans[idx] ? chans[idx].id : place.id;
          }
        });
        chipIdx = start;
        return openCat(start, focusId, !!keep);
      });
    },
    leave: function () {
      if (offGuide) offGuide();
      clearInterval(guideTick);
      catGen++;
      gen++;
      if (loadedCat) {
        place.cat = isGroup(loadedCat) ? { group: loadedCat.group, name: loadedCat.name } : { id: loadedCat.id };
        place.id = chans[idx] && chans[idx].id;
      }
      if (stopClock) stopClock();
      if (offErr) offErr();
      clearTimeout(epgTimer);
      clearTimeout(catTimer);
      clearTimeout(numTimer);
      numBuf = '';
      $('.chnum').hidden = true;
      closeMenu();
      if (!toWatch) { P.stop(); playing = null; previewOn(false); }
    },
    // The name field of the options closes: OK keeps the name typed, Back drops it.
    typed: function (input, ok) {
      var it = menu && menu.items[menu.i];
      if (!it || it.done == null) return;
      if (ok) it.done(input.value); else paintMenu();
    },
    // Green (favourite) and yellow (options) act on the focused channel here, not as global shortcuts.
    colors: ['green', 'yellow'],
    key: key,
    release: function (act) { if (act === 'enter') { okHold.release(); chanHold.release(); } }
  };
};
