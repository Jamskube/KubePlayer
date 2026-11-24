// Programme reminders (data key reminders): a toast when the programme starts; OK while it shows opens the channel.
var KP = self.KP || (self.KP = {});
KP.reminders = (function () {
  'use strict';

  var TICK_MS = 15000, SHOW_MS = 15000, MAX = 50;
  var timer = null, shown = null, shownMsg = '';

  function same(r, chId, start) { return String(r.chId) === String(chId) && r.start === start; }
  function list() { var l = KP.app.load('reminders'); return Array.isArray(l) ? l : []; }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  // Splits the reminders at `now`: those to announce (started, not over), those still to come; finished ones go.
  function due(l, now) {
    var fire = [], keep = [];
    l.forEach(function (r) {
      if (r.start > now) keep.push(r);
      else if (r.end > now) fire.push(r);
    });
    return { fire: fire, keep: keep };
  }

  function has(chId, start) { return list().some(function (r) { return same(r, chId, start); }); }

  // Adds the programme's reminder, or removes it when it was set, and says so in a toast. Returns 'on', 'off', or
  // 'full' when MAX reminders still to come leave no room (finished ones are dropped first).
  function toggle(ch, e) {
    var l = list();
    if (l.some(function (r) { return same(r, ch.id, e.start); })) {
      KP.app.save('reminders', l.filter(function (r) { return !same(r, ch.id, e.start); }));
      KP.app.toast('Rappel annulé');
      return 'off';
    }
    var now = Date.now();
    l = l.filter(function (r) { return r.end > now; });
    if (l.length >= MAX) {
      KP.app.toast('Déjà ' + MAX + ' rappels : annulez-en un pour en ajouter un autre.');
      return 'full';
    }
    l.push({ chId: ch.id, chName: ch.name, title: e.title, start: e.start, end: e.end });
    l.sort(function (a, b) { return a.start - b.start; });
    if (!KP.app.save('reminders', l)) { KP.app.toast('Rappel non enregistré : mémoire pleine.'); return 'full'; }
    KP.app.toast('Rappel : ' + e.title + ' à ' + hhmm(e.start) + ' sur ' + ch.name);
    start();
    return 'on';
  }

  // The channel as the synced list has it (icon, number, archive), found through the live index; {id, name} else.
  function item(r) {
    var bare = { id: r.chId, name: r.chName };
    if (!KP.db) return Promise.resolve(bare);
    return KP.db.getIndex('live').then(function (rows) {
      var row = rows.filter(function (x) { return String(x[1]) === String(r.chId); })[0];
      return row ? KP.db.getItems('live', row[2]) : [];
    }).then(function (l) {
      return l.filter(function (ch) { return String(ch.id) === String(r.chId); })[0] || bare;
    }, function () { return bare; });
  }

  // The top screen's leave() and the player's open() replace the current stream: no stop here, so a film being
  // watched keeps its resume position.
  function open(r) {
    hide();
    KP.app.hideToast();
    item(r).then(function (ch) { KP.app.push('watch', { kind: 'live', list: [ch], index: 0 }); });
  }

  // The app's notification card (app.js toast). OK opens the channel only while that card still shows this
  // reminder: it closes on its own clock, and any later toast takes its place.
  function show(r) {
    shown = r;
    shownMsg = r.title + ' commence sur ' + r.chName + ' · OK : regarder';
    KP.app.toast(shownMsg, { title: 'Rappel', icon: 'live', ms: SHOW_MS });
  }
  function onCard() {
    var t = document.getElementById('toast');
    return !!t && t.classList.contains('on') && t.textContent.indexOf(shownMsg) >= 0;
  }
  function hide() { shown = null; }

  function tick() {
    var l = list(), d = due(l, Date.now());
    if (d.keep.length !== l.length) KP.app.save('reminders', d.keep);
    // Several starting together: the latest wins, the toast has room for one.
    if (d.fire.length) show(d.fire[d.fire.length - 1]);
  }

  // Window capture runs before the app's own key handler, so OK on the toast does not also act on the screen.
  // A dialog (quit, ask, channel options) or a text field keeps its OK.
  function onKey(e) {
    if (!shown || e.keyCode !== 13) return;
    if (!onCard()) { hide(); return; }
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    if (document.querySelector('.quit, .lmenu:not([hidden])')) return;
    e.preventDefault();
    e.stopPropagation();
    open(shown);
  }

  function start() {
    if (timer) return;
    window.addEventListener('keydown', onKey, true);
    timer = setInterval(tick, TICK_MS);
    tick();
  }

  return { start: start, toggle: toggle, has: has, due: due, list: list };
})();
