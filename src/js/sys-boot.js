var KP = self.KP || (self.KP = {});
// Start-up checks: FR-11 expiry alert, FR-13 last channel.
KP.sys = (function () {
  'use strict';
  var DAY = 86400000, WARN_MS = 7 * DAY, SCAN_MAX = 8;
  var MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

  function dayKey(ms) { var d = new Date(ms); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function dateFr(ms) { var d = new Date(ms); return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear(); }

  // exp in ms (meta.account.exp). An account already expired is announced too.
  function expiryDue(exp, now, lastDay) { return !!exp && exp - now <= WARN_MS && dayKey(now) !== lastDay; }
  function expiryText(exp, now) {
    return exp > now ? 'Votre abonnement expire le ' + dateFr(exp) + '.' : 'Votre abonnement a expiré le ' + dateFr(exp) + '.';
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
    // The whole recent list, not the one channel: ▲ ▼ and the previous channel need neighbours (a list of one
    // reopened the same stream).
    if (r >= 0) return Promise.resolve({ list: recent, index: r });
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

  // A key pressed before the last-channel offer is ready drops it (the owner has started doing something).
  var keyed = false;
  function touch() { keyed = true; }

  // No background sync any more (the owner's choice, 2026-12-05): the one every 6 h started at each power-on of a
  // TV often off, downloaded the whole catalogue while the owner browsed, and left new films without their posters.
  // The rail's « Synchroniser » runs the full sync screen instead.

  // Once the first screen is up; meta is the synced catalogue's (null before the first sync).
  function boot(meta) {
    if (!meta) return;
    checkExpiry(meta);
    offerLast();
  }

  return { boot: boot, touch: touch, expiryDue: expiryDue, expiryText: expiryText, dayKey: dayKey, findChannel: findChannel, offerLast: offerLast };
})();
