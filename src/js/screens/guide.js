// Guide TV: the channels of a Direct category against the hours, days back on archive channels (replay, FR-10) and
// as far ahead as the panel's guide goes (get_simple_data_table, one request per channel shown, memoised).
// arg: { chans, index, title }. OK: watch what is on, replay a past programme, or be reminded of a coming one.
KP.screens.guide = function (arg) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, E = KP.liveEpg, esc = A.esc;
  var ROW_H = 84, VISIBLE = 8, PX_PER_HOUR = 432, SPAN = 3 * 3600000, HALF = 1800000, RANGE = 8 * E.DAY;
  var chans = arg.chans || [], r = Math.max(0, Math.min(arg.index || 0, chans.length - 1)), lists = {};
  var now0 = Date.now(), ft = now0, w0 = E.frame(now0, Math.floor(now0 / HALF) * HALF - HALF, SPAN), stopClock = null, tick = null, alive = false;

  var el = document.createElement('div');
  el.className = 'scr guide';
  el.innerHTML =
    '<h1 class="page">Guide TV <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<section class="g-info"><span class="c3 g-when"></span><h2 class="g-title"></h2><p class="c2 g-desc"></p><span class="g-act"></span></section>' +
    '<div class="g-head"><span class="g-day"></span><div class="g-ticks"></div></div>' +
    '<div class="g-grid"><div class="g-rows"></div><span class="g-now"></span></div>' +
    '<p class="c3 g-tip">OK : regarder, revoir ou me prévenir · ◀◀ ▶▶ : jour précédent / suivant · CH ± : page</p>';
  var $ = function (s) { return el.querySelector(s); };
  $('.sub').textContent = arg.title || '';

  function x(ms) { return Math.round((ms - w0) / 3600000 * PX_PER_HOUR); }

  function load(ch) {
    if (lists[ch.id] !== undefined) return;
    lists[ch.id] = null;
    E.full(ch).then(function (list) { lists[ch.id] = list; if (alive) render(); });
  }

  function first() { return Math.max(0, Math.min(r - 3, chans.length - VISIBLE)); }

  function focused() {
    var ch = chans[r], list = ch && lists[ch.id];
    if (!list || !list.length) return null;
    var i = E.at(list, ft), e = list[i];
    return e.end > w0 && e.start < w0 + SPAN ? e : null;
  }

  function render() {
    var top = first(), now = Date.now(), fe = focused(), html = '';
    for (var k = top; k < Math.min(chans.length, top + VISIBLE); k++) {
      var ch = chans[k], list = lists[ch.id];
      load(ch);
      html += '<div class="g-row' + (k === r ? ' g-on' : '') + '" style="transform:translateY(' + (k - top) * ROW_H + 'px)">' +
        '<span class="g-ch"><span class="num">' + (ch.num || '') + '</span><span class="name">' + esc(F.title(ch.name).title) + '</span>' + (ch.arch ? '<span class="lbadge rp">' + I.restart + '</span>' : '') + '</span><span class="g-progs">';
      var cells = list ? E.cells(list, w0, w0 + SPAN, PX_PER_HOUR) : [];
      if (!cells.length) {
        html += '<span class="g-p k-empty' + (k === r ? ' focus' : '') + '" style="left:0;width:' + (x(w0 + SPAN) - 4) + 'px">' + (list === null ? 'Chargement…' : 'Pas de programme annoncé') + '</span>';
      }
      cells.forEach(function (c) {
        var kd = E.kind(ch, c.e, now), cls = 'g-p k-' + kd + (c.e === fe && k === r ? ' focus' : '') + (kd === 'remind' && KP.reminders.has(ch.id, c.e.start) ? ' bell' : '');
        html += '<span class="' + cls + '" style="left:' + c.x + 'px;width:' + Math.max(8, c.w - 4) + 'px">' + (kd === 'replay' ? I.restart : '') + esc(c.e.title) + '</span>';
      });
      html += '</span></div>';
    }
    $('.g-rows').innerHTML = html;
    var nx = x(now);
    $('.g-now').hidden = nx < 0 || nx > x(w0 + SPAN);
    $('.g-now').style.transform = 'translateX(' + nx + 'px)';
    var ticks = '';
    for (var t = w0; t < w0 + SPAN; t += HALF) ticks += '<span class="tick" style="left:' + x(t) + 'px">' + E.hhmm(t) + '</span>';
    $('.g-ticks').innerHTML = ticks;
    $('.g-day').textContent = E.dayLabel(ft, now);
    info(fe, now);
  }

  function info(e, now) {
    var ch = chans[r];
    if (!ch) { $('.g-title').textContent = 'Aucune chaîne'; return; }
    if (!e) {
      $('.g-when').textContent = F.title(ch.name).title;
      $('.g-title').textContent = lists[ch.id] === null ? 'Chargement du guide…' : 'Pas de programme annoncé';
      $('.g-desc').textContent = '';
      $('.g-act').textContent = 'OK : regarder la chaîne';
      return;
    }
    var k = E.kind(ch, e, now);
    $('.g-when').textContent = F.title(ch.name).title + ' · ' + E.dayLabel(e.start, now) + ' · ' + E.hhmm(e.start) + ' – ' + E.hhmm(e.end) + (k === 'live' ? ' · en cours' : '');
    $('.g-title').textContent = e.title;
    $('.g-desc').textContent = e.desc;
    $('.g-act').textContent = k === 'live' ? 'OK : regarder' : k === 'replay' ? 'OK : revoir (replay)' :
      k === 'remind' ? (KP.reminders.has(ch.id, e.start) ? 'Rappel prévu · OK : l’annuler' : 'OK : me prévenir') : 'Programme passé, sans replay sur cette chaîne';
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
    else if (k === 'remind') {
      var on = KP.reminders.toggle(ch, e);
      A.toast(on ? 'Rappel : ' + e.title + ' à ' + E.hhmm(e.start) : 'Rappel annulé');
      render();
    } else A.toast('Ce programme n’est pas disponible en replay');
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
    render();
    return true;
  }

  return {
    el: el,
    enter: function () {
      alive = true;
      if (KP.reminders) KP.reminders.start();
      stopClock = A.clock(el);
      render();
      // The "now" line and what counts as past move with the clock.
      tick = setInterval(render, 60000);
    },
    leave: function () { alive = false; if (stopClock) stopClock(); clearInterval(tick); },
    key: key
  };
};
