var KP = self.KP || (self.KP = {});
// Start-up checks: FR-11 expiry alert, FR-13 last channel, and the catalogue kept fresh (freshen).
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

  // A key pressed before the last-channel offer is ready drops it (the owner has started doing something).
  var keyed = false;
  function touch() { keyed = true; }

  // The catalogue is downloaded again in the background once older than STALE_MS: the provider adds titles every
  // night, and nothing else re-synced after the first login (two films added at 03:20 on 2026-11-27 were missing
  // all day while another app showed them). The catalogue is replaced in one transaction (db.writeCatalog): a
  // screen reads the old one or the new one, never half of each. Started only while no stream plays.
  // ponytail: a film started during the download shares the TV's link with it for about a minute.
  var STALE_MS = 6 * 3600000, CHECK_MS = 3600000, bg = null;
  function freshen() {
    var A = KP.app, a = A.load('account');
    if (bg || !a || !self.Worker) return Promise.resolve(false);
    return KP.db.getMeta().then(function (meta) {
      if (bg || !meta || Date.now() - meta.at < STALE_MS || KP.player.state() !== 'idle') return false;
      var before = meta.counts || {};
      bg = new Worker('js/sync-worker.js');
      bg.onmessage = function (e) {
        var m = e.data || {};
        if (m.type === 'progress') return;
        bg.terminate();
        bg = null;
        if (m.type !== 'done') { if (KP.errlog) KP.errlog.record('Mise à jour du catalogue : ' + (m.message || 'échec')); return; }
        var films = (m.counts.vod || 0) - (before.vod || 0), series = (m.counts.series || 0) - (before.series || 0);
        var said = (films > 0 ? films + (films > 1 ? ' nouveaux films' : ' nouveau film') : '') +
          (films > 0 && series > 0 ? ' · ' : '') + (series > 0 ? series + (series > 1 ? ' nouvelles séries' : ' nouvelle série') : '');
        if (said) A.toast(said, { title: 'Catalogue mis à jour' });
      };
      // The languages of the last sync (null: all of them), as « Synchroniser maintenant » would.
      bg.postMessage({ account: { server: a.resolved || a.server, user: a.user, pass: a.pass }, langs: 'langs' in meta ? meta.langs : A.settings().langs || ['fr'], countries: A.liveCountries() });
      return true;
    }, function () { return false; });
  }

  // Once the first screen is up; meta is the synced catalogue's (null before the first sync).
  function boot(meta) {
    if (!meta) return;
    checkExpiry(meta);
    offerLast();
    freshen();
    setInterval(freshen, CHECK_MS);
  }

  return { boot: boot, freshen: freshen, touch: touch, expiryDue: expiryDue, expiryText: expiryText, dayKey: dayKey, findChannel: findChannel, offerLast: offerLast };
})();
