// Replay of a live channel (FR-10): its programmes day by day, as far back as the archive keeps, reachable with the
// arrows alone (the remotes sold since 2021 have no Info and no ◀◀ ▶▶ keys).
// arg: { ch } a synced channel { id, name, icon, num, arch, archDays }.
// ◀ ▶ in the list: previous / next day; ▲ on the first programme: the day chips; OK: revoir, regarder or me prévenir.
KP.screens.replay = function (arg) {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, E = KP.liveEpg, esc = A.esc;
  var ROW_H = 84, VISIBLE = 9, CHIP_VIEW = 1560;
  var ch = arg.ch || {}, list = null, failed = false, days = [], dIdx = 0, rows = [], i = 0, zone = 'list', stopClock = null, tick = null;

  var el = document.createElement('div');
  el.className = 'scr rp-scr';
  el.innerHTML =
    '<h1 class="page">Replay <span class="c3 sub"></span></h1><div class="clock glass"></div>' +
    '<div class="rp-days"><div class="rp-dayrow"></div></div>' +
    '<div class="rp-list"><div class="rp-rows"></div><p class="c2 rp-none" hidden></p></div>' +
    '<section class="rp-info"><span class="c3 rp-when"></span><h2 class="rp-title"></h2><p class="c2 rp-desc"></p><span class="rp-act"></span></section>' +
    '<p class="c3 rp-tip">◀ ▶ : jour précédent / suivant · OK : revoir · Retour : quitter</p>';
  var $ = function (s) { return el.querySelector(s); };
  $('.sub').textContent = F.title(ch.name || '').title;

  // Today: the last programme that can be replayed (what just ended), else the one on air.
  function todayFocus(now) {
    var best = -1;
    rows.forEach(function (e, k) { if (E.kind(ch, e, now) === 'replay') best = k; });
    if (best < 0) rows.forEach(function (e, k) { if (best < 0 && E.kind(ch, e, now) === 'live') best = k; });
    return Math.max(0, best);
  }

  // where: 'end' lands on the day's last programme (coming from a later day), 'start' on its first, else today's rule.
  function openDay(k, where) {
    dIdx = Math.max(0, Math.min(days.length - 1, k));
    rows = list ? E.ofDay(list, days[dIdx]) : [];
    var now = Date.now();
    i = where === 'end' ? rows.length - 1 : where === 'start' ? 0 : dIdx === days.length - 1 ? todayFocus(now) : rows.length - 1;
    i = Math.max(0, i);
    render();
  }

  function render() {
    var now = Date.now(), rem = {};
    KP.reminders.list().forEach(function (m) { rem[m.chId + ':' + m.start] = true; });
    $('.rp-dayrow').innerHTML = days.map(function (d, k) {
      return '<button class="chip' + (k === dIdx ? ' on' : '') + '">' + esc(E.dayLabel(d, now)) + '</button>';
    }).join('');
    $('.rp-rows').innerHTML = rows.map(function (e) {
      var k = E.kind(ch, e, now), state = k === 'replay' ? I.restart : k === 'live' ? '<span class="kp-live">EN DIRECT</span>' :
        k === 'remind' ? (rem[ch.id + ':' + e.start] ? '<span class="rp-st">Rappel prévu</span>' : '') : '<span class="rp-st">sans replay</span>';
      return '<div class="rp-row k-' + k + '"><span class="rp-time">' + E.hhmm(e.start) + ' – ' + E.hhmm(e.end) + '</span>' +
        '<span class="rp-t">' + esc(e.title) + '</span><span class="rp-state">' + state + '</span></div>';
    }).join('');
    var none = $('.rp-none');
    none.hidden = !!rows.length;
    none.textContent = failed ? 'Programmes indisponibles pour cette chaîne.' : !list ? 'Chargement des programmes…' : 'Aucun programme annoncé ce jour-là.';
    paint();
  }

  function paint() {
    var chips = $('.rp-dayrow').children, rowEls = $('.rp-rows').children;
    A.focus(chips, zone === 'days' ? dIdx : -1);
    // The chips run oldest to newest: the row slides to keep the chosen day in view, today flush right.
    var c = chips[dIdx], row = $('.rp-dayrow');
    if (c) {
      var end = c.offsetLeft - row.offsetLeft + c.offsetWidth + 48;
      row.style.transform = 'translateX(' + -Math.max(0, Math.min(row.scrollWidth - CHIP_VIEW, end - CHIP_VIEW)) + 'px)';
    }
    A.focus(rowEls, zone === 'list' ? i : -1);
    $('.rp-rows').style.transform = 'translateY(' + -Math.max(0, Math.min(i - 4, rows.length - VISIBLE)) * ROW_H + 'px)';
    info();
  }

  function info() {
    var e = rows[i], now = Date.now();
    if (!e) {
      $('.rp-when').textContent = '';
      $('.rp-title').textContent = F.title(ch.name || '').title;
      $('.rp-desc').textContent = ch.arch ? '' : 'Cette chaîne ne propose pas de replay.';
      $('.rp-act').textContent = '';
      return;
    }
    var k = E.kind(ch, e, now);
    $('.rp-when').innerHTML = (k === 'live' ? '<span class="kp-live">EN DIRECT</span>' : '') + esc(E.dayLabel(e.start, now) + ' · ' + E.hhmm(e.start) + ' – ' + E.hhmm(e.end));
    $('.rp-title').textContent = e.title;
    $('.rp-desc').textContent = e.desc || '';
    $('.rp-act').textContent = k === 'replay' ? 'OK : revoir' : k === 'live' ? 'OK : regarder en direct' :
      k === 'remind' ? (KP.reminders.has(ch.id, e.start) ? 'Rappel prévu · OK : l’annuler' : 'OK : me prévenir') :
      ch.arch ? 'Trop ancien pour le replay de cette chaîne' : 'Cette chaîne ne propose pas de replay';
  }

  function enter() {
    var e = rows[i];
    if (!e) return;
    var k = E.kind(ch, e, Date.now());
    if (k === 'replay') A.push('watch', E.replayArg(ch, e));
    else if (k === 'live') A.push('watch', { kind: 'live', list: [ch], index: 0 });
    else if (k === 'remind') { KP.reminders.toggle(ch, e); render(); }
    else A.toast(ch.arch ? 'Ce programme est trop ancien pour le replay.' : 'Cette chaîne ne propose pas de replay.');
  }

  function key(act) {
    if (act === 'back') return false;
    if (zone === 'days') {
      if (act === 'left' || act === 'right') { openDay(dIdx + (act === 'right' ? 1 : -1)); return true; }
      if (act === 'down' || act === 'enter') zone = 'list';
    } else {
      if (act === 'up') { if (i === 0) zone = 'days'; else i--; }
      else if (act === 'down') i = Math.min(rows.length - 1, i + 1);
      else if (act === 'left' && dIdx > 0) { openDay(dIdx - 1, 'end'); return true; }
      else if (act === 'right' && dIdx < days.length - 1) { openDay(dIdx + 1, dIdx + 1 === days.length - 1 ? null : 'start'); return true; }
      else if (act === 'enter') { enter(); return true; }
    }
    paint();
    return true;
  }

  function load() {
    E.archive(ch).then(function (l) {
      list = l || [];
      days = E.days(list, ch, Date.now());
      openDay(days.length - 1);
    }, function () {
      failed = true;
      list = [];
      days = E.days([], ch, Date.now());
      openDay(days.length - 1);
    });
  }

  return {
    el: el,
    enter: function () {
      if (KP.reminders) KP.reminders.start();
      stopClock = A.clock(el);
      if (!list) { days = E.days([], ch, Date.now()); render(); load(); } else render();
      // "En direct" and what can be replayed move with the clock.
      tick = setInterval(render, 60000);
    },
    leave: function () {
      if (stopClock) stopClock();
      clearInterval(tick);
    },
    key: key
  };
};
