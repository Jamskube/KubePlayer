// Programme reminders (data key reminders): a toast when the programme starts; OK while it shows opens the channel.
var KP = self.KP || (self.KP = {});
KP.reminders = (function () {
  'use strict';

  var TICK_MS = 15000, SHOW_MS = 15000, MAX = 50;
  var timer = null, box = null, shown = null, hideTimer = null;

  function same(r, chId, start) { return String(r.chId) === String(chId) && r.start === start; }
  function list() { var l = KP.app.load('reminders'); return Array.isArray(l) ? l : []; }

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

  // Adds the programme's reminder, or removes it when it was set; returns true when it is now set.
  function toggle(ch, e) {
    var l = list();
    if (l.some(function (r) { return same(r, ch.id, e.start); })) {
      KP.app.save('reminders', l.filter(function (r) { return !same(r, ch.id, e.start); }));
      return false;
    }
    l.push({ chId: ch.id, chName: ch.name, title: e.title, start: e.start, end: e.end });
    l.sort(function (a, b) { return a.start - b.start; });
    KP.app.save('reminders', l.slice(0, MAX));
    start();
    return true;
  }

  function open(r) {
    hide();
    KP.player.stop();
    KP.app.push('watch', { kind: 'live', list: [{ id: r.chId, name: r.chName }], index: 0 });
  }

  function show(r) {
    if (!box) {
      box = document.createElement('div');
      box.className = 'rmd-toast';
      box.setAttribute('role', 'status');
      document.body.appendChild(box);
    }
    shown = r;
    box.innerHTML = '<span class="rm-t"></span><span class="rm-k">OK : regarder</span>';
    box.firstChild.textContent = r.title + ' commence sur ' + r.chName;
    box.classList.add('on');
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, SHOW_MS);
  }
  function hide() {
    clearTimeout(hideTimer);
    shown = null;
    if (box) box.classList.remove('on');
  }

  function tick() {
    var l = list(), d = due(l, Date.now());
    if (d.keep.length !== l.length) KP.app.save('reminders', d.keep);
    // Several starting together: the latest wins, the toast has room for one.
    if (d.fire.length) show(d.fire[d.fire.length - 1]);
  }

  // Window capture runs before the app's own key handler, so OK on the toast does not also act on the screen.
  function onKey(e) {
    if (!shown || e.keyCode !== 13) return;
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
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
