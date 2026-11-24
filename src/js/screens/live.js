// Direct: category chips, a channel list, a preview window and the guide of the focused channel (FR-6).
// OK plays the channel in the preview; OK again goes full screen. Only one stream is ever open (NFR-6).
KP.screens.live = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, P = KP.player, esc = A.esc;
  var ROW_H = 92, VISIBLE = 9, EPG_MS = 400, EPG_TTL = 30 * 60000, PX_PER_HOUR = 240;
  var PREVIEW = { x: 864, y: 208, w: 960, h: 540 };
  var FAV = { id: '__fav', name: 'Favoris' };
  var rail = A.rail('live');
  var epgCache = {};

  var el = document.createElement('div');
  el.className = 'scr live';
  el.innerHTML =
    '<div class="preview"><span class="c3 pv-hint">OK : aperçu · OK de nouveau : plein écran</span></div>' +
    '<h1 class="page">Direct <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<div class="chips"><div class="chiprow"></div></div>' +
    '<div class="list"><div class="rows"></div></div><p class="c2 none" hidden></p>' +
    '<section class="onair"><h2></h2><span class="c3 when"></span><p class="c2 desc"></p></section>' +
    '<div class="timeline"></div><div class="chnum" hidden></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  var chipRow = $('.chiprow'), rows = $('.rows'), preview = $('.preview');
  var catTimer = null, catGen = 0, favIds = {}, NUM_MS = 1500, numBuf = '', numTimer = null;
  var cats = [], catIdx = 0, chipIdx = 0, chans = [], idx = 0, zone = 'list', playing = null, gen = 0, epgTimer = null, stopClock = null, toWatch = false, offErr = null;

  function label(c) {
    if (c === FAV) return I.heart + 'Favoris';
    var twin = cats.some(function (o) { return o !== c && o.name === c.name; });
    return esc(c.name + (twin && c.country ? ' · ' + c.country : ''));
  }
  function initials(name) {
    return F.title(name).title.split(/\s+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0); }).join('').toUpperCase();
  }

  function epg(ch) {
    var c = epgCache[ch.id];
    if (c && Date.now() - c.at < EPG_TTL) return c.p;
    var p = A.api('get_short_epg', { stream_id: ch.id, limit: 6 }).then(function (r) {
      return ((r && r.epg_listings) || []).map(KP.xtream.epgEntry).filter(function (e) { return e.end > Date.now(); });
    }, function () { delete epgCache[ch.id]; return []; });
    epgCache[ch.id] = { at: Date.now(), p: p };
    return p;
  }

  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  function renderRows() {
    // Only the rows around the focus exist: a category can hold hundreds of channels (architecture D5).
    var first = Math.max(0, Math.min(idx - 3, chans.length - VISIBLE)), last = Math.min(chans.length, first + VISIBLE + 1);
    var html = '';
    for (var i = first; i < last; i++) {
      var ch = chans[i];
      html += '<button class="ch' + (zone === 'list' && i === idx ? ' focus' : '') + (playing === ch.id ? ' on' : '') + '" style="transform:translateY(' + (i - first) * ROW_H + 'px)">' +
        '<span class="num">' + (ch.num || '') + '</span><span class="logo">' + esc(initials(ch.name)) + (ch.icon ? '<img src="' + esc(ch.icon) + '" alt="">' : '') + '</span>' +
        '<span class="txt"><span class="name">' + esc(F.title(ch.name).title) + (favIds[ch.id] ? I.heart : '') + '</span><span class="prog" data-id="' + ch.id + '"></span></span>' +
        '<span class="fkey"><span class="gdot"></span>' + (favIds[ch.id] ? 'Retirer' : 'Favori') + '</span></button>';
    }
    rows.innerHTML = html;
    // Programme lines of the rows on screen, from the cache only: no request per visible row.
    Array.prototype.forEach.call(rows.querySelectorAll('.prog'), function (p) {
      var c = epgCache[p.getAttribute('data-id')];
      if (c) c.p.then(function (list) { if (list[0]) p.textContent = list[0].title; });
    });
  }

  function paintChips() {
    var list = chipRow.children;
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('on', i === catIdx);
    A.focus(list, zone === 'chips' ? chipIdx : -1);
    var shift = list[Math.max(0, chipIdx - 4)];
    chipRow.style.transform = 'translateX(' + -(shift ? shift.offsetLeft : 0) + 'px)';
  }

  function paint() {
    rail.paint(el, zone === 'rail');
    paintChips();
    renderRows();
  }

  function guide() {
    var ch = chans[idx], my = ++gen;
    clearTimeout(epgTimer);
    $('.onair h2').textContent = ch ? F.title(ch.name).title : '';
    $('.when').textContent = '';
    $('.desc').textContent = '';
    $('.timeline').innerHTML = '';
    if (!ch) return;
    // Asked once the focus rests, 400 ms after the last move (architecture §5, guide).
    epgTimer = setTimeout(function () {
      epg(ch).then(function (list) {
        if (my !== gen) return;
        var cur = list[0];
        if (!cur) { $('.when').textContent = 'Pas de programme annoncé'; return; }
        var p = rows.querySelector('.prog[data-id="' + ch.id + '"]');
        if (p) p.textContent = cur.title;
        $('.onair h2').textContent = cur.title;
        var left = Math.max(0, Math.round((cur.end - Date.now()) / 60000));
        $('.when').textContent = hhmm(cur.start) + ' – ' + hhmm(cur.end) + (cur.start <= Date.now() ? ' · reste ' + F.duration(left * 60) : '');
        $('.desc').textContent = cur.desc;
        timeline(list);
      });
    }, EPG_MS);
  }

  // Programme blocks on a time scale starting at the hour before now (240 px per hour, as in the design). Each hour
  // label sits under the start of its hour, flush with the block that starts there.
  function timeline(list) {
    var t0 = new Date(); t0.setMinutes(0, 0, 0);
    var origin = t0.getTime(), x = function (ms) { return Math.round((ms - origin) / 3600000 * PX_PER_HOUR); };
    var html = '', now = Math.max(0, x(Date.now()) - 40);
    list.slice(0, 5).forEach(function (e, i) {
      var l = Math.max(0, x(e.start)), r = Math.min(960, x(e.end) - 4);
      if (r - l < 40) return;
      html += '<div class="blk' + (i === 0 ? ' cur' : '') + '" style="left:' + l + 'px;width:' + (r - l) + 'px">' + esc(e.title) + '</div>';
    });
    // An hour label under the "now" pill would be covered by it.
    for (var h = 0; h < 4; h++) if (Math.abs(h * PX_PER_HOUR - now) > 90) html += '<span class="tick" style="left:' + h * PX_PER_HOUR + 'px">' + hhmm(origin + h * 3600000) + '</span>';
    html += '<span class="nowmark" style="left:' + now + 'px">' + hhmm(Date.now()) + '</span>';
    $('.timeline').innerHTML = html;
  }

  // Moving along the chips opens each category after a short pause: a fast run down the row reads only the
  // last one, and catGen drops a slower read that lands after a newer one.
  function browseCat() {
    clearTimeout(catTimer);
    catTimer = setTimeout(function () { if (chipIdx !== catIdx) openCat(chipIdx); }, 250);
  }

  function openCat(i, focusId) {
    clearTimeout(catTimer);
    catIdx = i;
    var my = ++catGen;
    var c = cats[i];
    var p = c === FAV ? KP.db.favs.list('live') : KP.db.getItems('live', c.id);
    return p.then(function (list) {
      if (my !== catGen) return;
      chans = list || [];
      idx = 0;
      chans.forEach(function (ch, k) { if (ch.id === focusId) idx = k; });
      $('.sub').textContent = c === FAV ? 'Favoris' : c.name;
      $('.none').hidden = chans.length > 0;
      $('.none').textContent = c === FAV ? 'Aucune chaîne favorite : le bouton vert en ajoute une.' : 'Rien dans cette catégorie pour l’instant. Choisissez-en une autre au-dessus.';
      if (c !== FAV) A.setSetting('liveCat', c.id);
      guide();
      paint();
    });
  }

  function previewOn(on) {
    preview.classList.toggle('playing', on);
    document.body.classList.toggle('video', on);
  }

  function enterChannel() {
    var ch = chans[idx];
    if (!ch) return;
    A.setSetting('lastLive', ch.id);
    if (playing === ch.id && P.state() !== 'idle') {
      toWatch = true;
      A.push('watch', { kind: 'live', list: chans, index: idx, keep: PREVIEW });
      return;
    }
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
  function posOfNum(list, n) {
    for (var i = 0; i < list.length; i++) if (list[i].num === n) return i;
    return -1;
  }
  function goNum() {
    var n = Number(numBuf);
    numBuf = '';
    $('.chnum').hidden = true;
    var here = posOfNum(chans, n);
    if (here >= 0) { zone = 'list'; idx = here; enterChannel(); guide(); paint(); return; }
    Promise.all(cats.map(function (c) { return c === FAV ? [] : KP.db.getItems('live', c.id); })).then(function (all) {
      for (var i = 0; i < all.length; i++) {
        var k = posOfNum(all[i], n);
        if (k < 0) continue;
        zone = 'list';
        chipIdx = i;
        return openCat(i, all[i][k].id).then(enterChannel);
      }
      A.toast('Aucune chaîne n° ' + n);
    });
  }

  function key(act) {
    if (/^[0-9]$/.test(act)) { typeNum(act); return true; }
    if (zone === 'rail') {
      if (rail.key(act) === 'leave') zone = chans.length ? 'list' : 'chips';
      if (act === 'back') zone = 'list';
    } else if (zone === 'chips') {
      if (act === 'left') { if (chipIdx === 0) zone = 'rail'; else { chipIdx--; browseCat(); } }
      else if (act === 'right') { chipIdx = Math.min(cats.length - 1, chipIdx + 1); browseCat(); }
      else if (act === 'down' && chans.length && chipIdx === catIdx) zone = 'list';
      else if (act === 'down' || act === 'enter') { openCat(chipIdx).then(function () { if (chans.length) { zone = 'list'; paint(); } }); return true; }
      else if (act === 'back') return false;
    } else {
      if (act === 'up') { if (idx === 0) { zone = 'chips'; chipIdx = catIdx; } else idx--; }
      else if (act === 'down') idx = Math.min(chans.length - 1, idx + 1);
      else if (act === 'chUp' || act === 'chDown') idx = Math.max(0, Math.min(chans.length - 1, idx + (act === 'chDown' ? -8 : 8)));
      else if (act === 'left') zone = 'rail';
      else if (act === 'enter') { enterChannel(); return true; }
      else if (act === 'green') { toggleFav(); return true; }
      else if (act === 'back') {
        if (playing) { P.stop(); playing = null; previewOn(false); renderRows(); return true; }
        return false;
      }
      if (zone === 'list') guide();
    }
    paint();
    return true;
  }

  return {
    el: el,
    enter: function () {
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
        chans.forEach(function (ch, k) { if (ch.id === A.settings().lastLive) idx = k; });
        playing = P.state() === 'idle' ? null : (chans[idx] && chans[idx].id);
        previewOn(!!playing);
        guide();
        paint();
        return;
      }
      KP.db.favs.list('live').then(function (l) { favIds = {}; l.forEach(function (f) { favIds[f.id] = true; }); renderRows(); });
      KP.db.getCats('live').then(function (list) {
        cats = [FAV].concat(list || []);
        chipRow.innerHTML = cats.map(function (c) { return '<button class="chip">' + label(c) + '</button>'; }).join('');
        var s = A.settings(), start = cats.length > 1 ? 1 : 0;
        cats.forEach(function (c, i) { if (i > 0 && c.id === s.liveCat) start = i; });
        chipIdx = start;
        return openCat(start, s.lastLive);
      });
    },
    leave: function () {
      if (stopClock) stopClock();
      if (offErr) offErr();
      clearTimeout(epgTimer);
      clearTimeout(catTimer);
      clearTimeout(numTimer);
      numBuf = '';
      $('.chnum').hidden = true;
      if (!toWatch) { P.stop(); playing = null; previewOn(false); }
    },
    key: key
  };
};
