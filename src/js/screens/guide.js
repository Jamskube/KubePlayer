// Guide TV: the channels of a Direct category against the hours, days back on archive channels (replay, FR-10) and
// as far ahead as the panel's guide goes (get_simple_data_table, memoised per channel by KP.liveEpg).
// arg: { chans, index, title }. OK: watch what is on, replay a past programme, or be reminded of a coming one.
KP.screens.guide = function (arg) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, E = KP.liveEpg, esc = A.esc;
  var ROW_H = 84, VISIBLE = 8, PX_PER_HOUR = 432, SPAN = 3 * 3600000, HALF = 1800000, RANGE = 8 * E.DAY;
  var REST_MS = 400, PARALLEL = 2;
  var chans = arg.chans || [], r = Math.max(0, Math.min(arg.index || 0, chans.length - 1));
  // lists[id]: undefined = not asked, null = waiting or in flight, [] or entries = answered (a failure shows as []).
  var lists = {}, queue = [], inFlight = 0, restTimer = null, offGuide = null;
  var now0 = Date.now(), ft = now0, w0 = E.frame(now0, Math.floor(now0 / HALF) * HALF - HALF, SPAN), stopClock = null, tick = null, alive = false;

  var el = document.createElement('div');
  el.className = 'scr guide';
  var scroll = KP.scroll.create(el);
  el.innerHTML =
    '<h1 class="page">Guide TV <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<section class="g-info"><span class="c3 g-when"></span><h2 class="g-title"></h2><p class="c2 g-desc"></p><span class="g-act"></span></section>' +
    '<div class="g-head"><span class="g-day"></span><div class="g-ticks"></div></div>' +
    '<div class="g-grid"><div class="g-rows"></div><span class="g-now"></span></div>' +
    '<p class="c3 g-tip">OK : regarder, revoir ou me prévenir · ◀◀ ▶▶ : jour précédent / suivant · CH ± : page</p>';
  var $ = function (s) { return el.querySelector(s); };
  $('.sub').textContent = arg.title || '';

  function x(ms) { return Math.round((ms - w0) / 3600000 * PX_PER_HOUR); }
  function first() { return Math.max(0, Math.min(r - 3, chans.length - VISIBLE)); }
  function visible(k) { var top = first(); return k >= top && k < top + VISIBLE; }

  // Guides are asked once the focus rests, for the rows on screen only, two requests at a time; a row scrolled
  // away before its turn is dropped from the queue and asked again if it comes back.
  function askVisible() {
    var top = first();
    var keep = new Set(chans.slice(Math.max(0, top - VISIBLE), top + 2 * VISIBLE).map(function (ch) { return String(ch.id); }));
    Object.keys(lists).forEach(function (id) { if (!keep.has(id)) delete lists[id]; });
    for (var k = top; k < Math.min(chans.length, top + VISIBLE); k++) {
      if (lists[chans[k].id] === undefined) { lists[chans[k].id] = null; queue.push(k); }
    }
    pump();
  }
  function pump() {
    while (alive && inFlight < PARALLEL && queue.length) {
      var k = queue.shift(), ch = chans[k];
      if (!visible(k)) { delete lists[ch.id]; continue; }
      inFlight++;
      E.full(ch, relevant(k, lists)).then(done(k, ch, lists), done(k, ch, lists, true));
    }
  }
  function relevant(k, target) {
    return function () { return alive && target === lists && visible(k); };
  }
  function done(k, ch, target, failed) {
    return function (list) {
      inFlight--;
      if (target === lists && alive && visible(k)) {
        lists[ch.id] = failed ? [] : list;
        redrawRow(k);
      } else delete target[ch.id];
      pump();
    };
  }

  function focused() {
    var ch = chans[r], list = ch && lists[ch.id];
    if (!list || !list.length) return null;
    var i = E.at(list, ft), e = list[i];
    return e.end > w0 && e.start < w0 + SPAN ? e : null;
  }

  function reminderSet() {
    var set = {};
    KP.reminders.list().forEach(function (m) { set[m.chId + ':' + m.start] = true; });
    return set;
  }

  function rowHtml(k, top, now, fe, rem) {
    var ch = chans[k], list = lists[ch.id];
    var html = '<div class="g-row' + (k === r ? ' g-on' : '') + '" data-k="' + k + '" style="transform:translateY(' + (k - top) * ROW_H + 'px)">' +
      '<span class="g-ch"><span class="num">' + (ch.num || '') + '</span><span class="name">' + esc(F.title(ch.name).title) + '</span>' + (ch.arch ? '<span class="lbadge rp">' + I.restart + '</span>' : '') + '</span><span class="g-progs">';
    var cells = list ? E.cells(list, w0, w0 + SPAN, PX_PER_HOUR) : [];
    if (!cells.length) {
      html += '<span class="g-p k-empty' + (k === r ? ' focus' : '') + '" style="left:0;width:' + (x(w0 + SPAN) - 4) + 'px">' + (list ? 'Pas de programme annoncé' : 'Chargement…') + '</span>';
    }
    cells.forEach(function (c) {
      var kd = E.kind(ch, c.e, now), cls = 'g-p k-' + kd + (c.e === fe && k === r ? ' focus' : '') + (kd === 'remind' && rem[ch.id + ':' + c.e.start] ? ' bell' : '');
      html += '<span class="' + cls + '" style="left:' + c.x + 'px;width:' + Math.max(8, c.w - 4) + 'px">' + (kd === 'replay' ? I.restart : '') + esc(c.e.title) + '</span>';
    });
    return html + '</span></div>';
  }

  // One guide answered: only its row changes, unless it is the focused one (the panel above shows it too).
  function redrawRow(k) {
    if (k === r) { render(); return; }
    var row = $('.g-row[data-k="' + k + '"]');
    if (row) row.outerHTML = rowHtml(k, first(), Date.now(), focused(), reminderSet());
  }

  function render() {
    var top = first(), now = Date.now(), fe = focused(), rem = reminderSet(), html = '';
    for (var k = top; k < Math.min(chans.length, top + VISIBLE); k++) html += rowHtml(k, top, now, fe, rem);
    $('.g-rows').innerHTML = html;
    var nx = x(now);
    $('.g-now').hidden = nx < 0 || nx > x(w0 + SPAN);
    $('.g-now').style.transform = 'translateX(' + nx + 'px)';
    var ticks = '';
    for (var t = w0; t < w0 + SPAN; t += HALF) ticks += '<span class="ltick" style="left:' + x(t) + 'px">' + E.hhmm(t) + '</span>';
    $('.g-ticks').innerHTML = ticks;
    $('.g-day').textContent = E.dayLabel(ft, now);
    info(fe, now, rem);
  }

  function info(e, now, rem) {
    var ch = chans[r];
    if (!ch) { $('.g-title').textContent = 'Aucune chaîne'; return; }
    if (!e) {
      $('.g-when').textContent = F.title(ch.name).title;
      $('.g-title').textContent = lists[ch.id] ? 'Pas de programme annoncé' : 'Chargement du guide…';
      $('.g-desc').textContent = '';
      $('.g-act').textContent = 'OK : regarder la chaîne';
      return;
    }
    var k = E.kind(ch, e, now);
    $('.g-when').innerHTML = (k === 'live' ? '<span class="kp-live">EN DIRECT</span>' : '') + esc(F.title(ch.name).title + ' · ' + E.dayLabel(e.start, now) + ' · ' + E.hhmm(e.start) + ' – ' + E.hhmm(e.end));
    $('.g-title').textContent = e.title;
    $('.g-desc').textContent = e.desc;
    $('.g-act').textContent = k === 'live' ? 'OK : regarder' : k === 'replay' ? 'OK : revoir (replay)' :
      k === 'remind' ? (rem[ch.id + ':' + e.start] ? 'Rappel prévu · OK : l’annuler' : 'OK : me prévenir') : 'Programme passé, sans replay sur cette chaîne';
  }

  function moveTime(to) {
    ft = Math.max(now0 - RANGE, Math.min(now0 + RANGE, to));
    w0 = E.frame(ft, w0, SPAN);
  }

  function enter() {
    var ch = chans[r], e = focused();
    if (!ch) return;
    var k = e ? E.kind(ch, e, Date.now()) : 'live';
    if (k === 'live') A.push('watch', { kind: 'live', list: chans, index: r });
    else if (k === 'replay') A.push('watch', E.replayArg(ch, e));
    else if (k === 'remind') { KP.reminders.toggle(ch, e); render(); }
    else A.toast('Ce programme n’est pas disponible en replay');
  }

  function key(act) {
    var ch = chans[r], list = ch && lists[ch.id];
    if (act === 'back') return false;
    if (act === 'up') r = Math.max(0, r - 1);
    else if (act === 'down') r = Math.min(chans.length - 1, r + 1);
    else if (act === 'chUp' || act === 'chDown') r = Math.max(0, Math.min(chans.length - 1, r + (act === 'chDown' ? VISIBLE : -VISIBLE)));
    else if (act === 'left' || act === 'right') {
      var d = act === 'right' ? 1 : -1, fe = focused();
      // A programme cut by the window edge first scrolls into view before the focus leaves it.
      if (fe && d < 0 && fe.start < w0) moveTime(Math.max(fe.start, w0 - HALF));
      else if (fe && d > 0 && fe.end > w0 + SPAN) { w0 += HALF; ft = Math.max(ft, w0); }
      else moveTime(E.step(list || [], ft, d));
    }
    else if (act === 'rewind' || act === 'fastForward') moveTime(ft + (act === 'rewind' ? -E.DAY : E.DAY));
    else if (act === 'enter') { enter(); return true; }
    else return true;
    scroll.draw(render);
    clearTimeout(restTimer);
    restTimer = setTimeout(askVisible, REST_MS);
    return true;
  }

  return {
    el: el, scroll: scroll,
    enter: function () {
      alive = true;
      lists = {};
      if (KP.xmltv) offGuide = KP.xmltv.watch(function () {
        lists = {};
        queue = [];
        clearTimeout(restTimer);
        restTimer = setTimeout(askVisible, REST_MS);
      });
      if (KP.reminders) KP.reminders.start();
      stopClock = A.clock(el);
      render();
      restTimer = setTimeout(askVisible, REST_MS);
      // The "now" line and what counts as past move with the clock.
      tick = setInterval(render, 60000);
    },
    leave: function () {
      alive = false;
      if (offGuide) offGuide();
      if (stopClock) stopClock();
      clearInterval(tick);
      clearTimeout(restTimer);
      // Rows still waiting are asked again when the guide comes back.
      queue.forEach(function (k) { lists[chans[k].id] = undefined; });
      queue = [];
    },
    key: key
  };
};
