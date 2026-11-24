var KP = self.KP || (self.KP = {});
// Start-up checks (FR-11 expiry alert, FR-13 last channel) and the screensaver.
KP.sys = (function () {
  'use strict';
  var DAY = 86400000, WARN_MS = 7 * DAY, CHECK_MS = 20000, MOVE_MS = 60000, SCAN_MAX = 8;
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function dateFr(ms) { var d = new Date(ms); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }

  // exp in ms (meta.account.exp). An account already expired is announced too.
  function expiryDue(exp, now, lastDay) { return !!exp && exp - now <= WARN_MS && dayKey(now) !== lastDay; }
  function expiryText(exp, now) {
    return exp > now ? 'Votre abonnement expire le ' + dateFr(exp) + '.' : 'Votre abonnement a expiré le ' + dateFr(exp) + '.';
  }

  function saverMin(s) { return s && s.screensaverMin != null ? Number(s.screensaverMin) || 0 : 10; }
  // A paused picture is a still screen too; only a stream that moves keeps the screensaver away.
  function saverDue(lastKey, now, min, playerState) {
    return min > 0 && now - lastKey >= min * 60000 && (playerState === 'idle' || playerState === 'paused');
  }

  function checkExpiry(meta) {
    var A = KP.app, exp = meta && meta.account && meta.account.exp, now = Date.now();
    if (!expiryDue(exp, now, A.load('expiryShown'))) return;
    A.save('expiryShown', dayKey(now));
    A.toast(expiryText(exp, now), { title: exp > now ? 'Abonnement bientôt expiré' : 'Abonnement expiré' });
  }

  function indexOfId(list, id) {
    for (var k = 0; k < (list || []).length; k++) if (list[k] && String(list[k].id) === String(id)) return k;
    return -1;
  }

  // { list, index } for the watch screen: the recentLive entry (no database read), else the last opened
  // category, else the first SCAN_MAX categories; null past that.
  function findChannel(id, firstCat, recent) {
    var r = indexOfId(recent, id);
    if (r >= 0) return Promise.resolve({ list: [recent[r]], index: 0 });
    return KP.db.getCats('live').then(function (cats) {
      var order = cats.map(function (c) { return c.id; }).filter(function (c) { return c !== firstCat; }).slice(0, SCAN_MAX), i = 0;
      if (firstCat != null) order.unshift(firstCat);
      function next() {
        if (i >= order.length) return null;
        return KP.db.getItems('live', order[i++]).then(function (list) {
          var k = indexOfId(list, id);
          return k >= 0 ? { list: list, index: k } : next();
        });
      }
      return next();
    });
  }

  // The offer only stands on the untouched start screen: a late lookup must not cover what the owner opened since.
  function offerLast() {
    var A = KP.app, s = A.settings();
    if (s.startLast === 'never' || s.lastLive == null) return;
    keyed = false;
    findChannel(s.lastLive, s.liveCat, A.load('recentLive')).then(function (found) {
      var names = A.stackNames();
      if (!found || keyed || names.length !== 1 || names[0] !== 'home') return;
      if (KP.profiles && !KP.profiles.allowed('live', found.list[found.index])) return;
      var ch = found.list[found.index], name = KP.fmt ? KP.fmt.title(ch.name).title : ch.name;
      A.ask('Reprendre ' + name + ' ?', 'Dernière chaîne regardée. Désactivable dans Réglages › Accueil.', ['Rester sur l’accueil', 'Regarder'], function (i) {
        if (i === 1) A.push('watch', { kind: 'live', list: found.list, index: found.index });
      });
    }, function () { /* no catalog: nothing to offer */ });
  }

  var lastKey = Date.now(), keyed = false, saver = null, moveTimer = null;

  function clockText() { var d = new Date(); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  function drift() {
    if (!saver) return;
    var c = saver.firstChild;
    c.querySelector('.sv-t').textContent = clockText();
    c.querySelector('.sv-d').textContent = dateFr(Date.now());
    // Moves the clock so no pixel stays lit in the same place.
    c.style.transform = 'translate(' + Math.round(Math.random() * 1300) + 'px,' + Math.round(Math.random() * 760) + 'px)';
  }
  function showSaver() {
    saver = document.createElement('div');
    saver.className = 'saver';
    saver.innerHTML = '<div class="sv-c"><span class="sv-t"></span><span class="sv-d"></span></div>';
    document.body.appendChild(saver);
    drift();
    // Next frame, so the opacity transition runs from 0.
    setTimeout(function () { if (saver) saver.classList.add('on'); }, 30);
    moveTimer = setInterval(drift, MOVE_MS);
  }
  function hideSaver() {
    clearInterval(moveTimer);
    if (saver && saver.parentNode) saver.parentNode.removeChild(saver);
    saver = null;
  }
  // Called on every key; true when the key only woke the screen up and must do nothing else.
  function touch() {
    lastKey = Date.now();
    keyed = true;
    if (!saver) return false;
    hideSaver();
    return true;
  }
  function check() {
    var state = KP.player ? KP.player.state() : 'idle';
    if (saver && state !== 'idle' && state !== 'paused') hideSaver();
    else if (!saver && saverDue(lastKey, Date.now(), saverMin(KP.app.settings()), state)) showSaver();
  }

  // Once the first screen is up; meta is the synced catalogue's (null before the first sync).
  function boot(meta) {
    setInterval(check, CHECK_MS);
    if (!meta) return;
    checkExpiry(meta);
    offerLast();
  }

  return { boot: boot, touch: touch, expiryDue: expiryDue, expiryText: expiryText, saverDue: saverDue, saverMin: saverMin,
    dayKey: dayKey, findChannel: findChannel, offerLast: offerLast, showSaver: showSaver };
})();
