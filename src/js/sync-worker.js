var KP = self.KP || (self.KP = {});
// In the worker nothing is loaded yet; Node tests load the three modules themselves before this file.
if (!KP.xtream) importScripts('xtream.js', 'search.js', 'db.js');

KP.sync = (function () {
  'use strict';

  var X = KP.xtream;
  var AUTH_MS = 15000, LIST_MS = 240000;
  var OTHER_ID = '__autres', OTHER_NAME = 'Autres';
  var STEPS = [
    ['get_live_categories', 'Catégories des chaînes'],
    ['get_live_streams', 'Chaînes'],
    ['get_vod_categories', 'Catégories des films'],
    ['get_vod_streams', 'Films'],
    ['get_series_categories', 'Catégories des séries'],
    ['get_series', 'Séries']
  ];

  function fail(reason, message) { var e = new Error(message); e.reason = reason; return e; }

  function getJson(env, url, ms) {
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms);
    // The timer stays armed through the body download, which is the long part for the big lists.
    return env.fetch(url, { signal: ctl.signal, cache: 'no-store' }).then(function (r) {
      if (!r.ok) throw fail('http', 'le serveur a répondu une erreur (HTTP ' + r.status + ')');
      return r.json().catch(function () { throw fail('format', 'réponse du serveur illisible'); });
    }).then(function (json) {
      clearTimeout(timer);
      return json;
    }, function (e) {
      clearTimeout(timer);
      if (e.reason) throw e;
      if (e.name === 'AbortError') throw fail('timeout', 'serveur injoignable (délai dépassé)');
      throw fail('network', 'serveur injoignable');
    });
  }

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function authError(acc) {
    if (acc.reason === 'expired') {
      var d = new Date(acc.exp);
      return fail('expired', acc.exp ? 'abonnement expiré le ' + pad2(d.getDate()) + '/' + pad2(d.getMonth() + 1) + '/' + d.getFullYear() : 'abonnement expiré');
    }
    if (acc.reason === 'disabled') return fail('disabled', 'compte désactivé');
    if (acc.reason === 'banned') return fail('banned', 'compte bloqué par le fournisseur');
    return fail('auth', 'identifiants refusés');
  }

  // Tries each candidate origin in turn; only a transport failure moves on to the next one.
  function authenticate(env, account) {
    var candidates = X.normalizeServer(account.server), i = 0, last = fail('network', 'serveur injoignable');
    function next() {
      if (i >= candidates.length) return Promise.reject(last);
      var acc = { server: candidates[i++], user: account.user, pass: account.pass };
      return getJson(env, X.apiUrl(acc, null), AUTH_MS).then(function (json) {
        var parsed = X.parseAccount(json, env.now());
        if (!parsed.ok) throw authError(parsed);
        return { account: acc, info: parsed };
      }, function (e) {
        if (e.reason !== 'network' && e.reason !== 'timeout') throw e;
        last = e;
        return next();
      });
    }
    return next();
  }

  function asList(v) {
    if (Array.isArray(v)) return v;
    if (v == null || (typeof v === 'object' && Object.keys(v).length === 0)) return [];
    throw fail('format', 'réponse du serveur illisible');
  }

  // Server order is kept; empty categories are dropped; items whose category is unknown land in "Autres".
  function group(type, rawCats, rawItems, slim) {
    var byId = {}, order = [], items = {}, flat = [];
    rawCats.forEach(function (c) {
      var id = String(c && c.category_id != null ? c.category_id : '').trim();
      if (!id || byId[id]) return;
      byId[id] = { id: id, name: String(c.category_name == null ? '' : c.category_name).trim() || 'Sans nom', count: 0 };
      order.push(byId[id]);
    });
    rawItems.forEach(function (raw) {
      if (!raw || typeof raw !== 'object') return;
      var s = slim(raw), cid = String(raw.category_id == null ? '' : raw.category_id).trim();
      if (!byId[cid]) {
        cid = OTHER_ID;
        if (!byId[cid]) byId[cid] = { id: OTHER_ID, name: OTHER_NAME, count: 0 };
      }
      byId[cid].count++;
      (items[type + ':' + cid] || (items[type + ':' + cid] = [])).push(s);
      flat.push({ id: s.id, name: s.name, catId: cid });
    });
    if (byId[OTHER_ID]) order.push(byId[OTHER_ID]);
    return {
      cats: order.filter(function (c) { return c.count > 0; }),
      items: items,
      index: KP.search.buildIndex(flat, 'catId'),
      count: flat.length
    };
  }

  function run(account, env) {
    env = env || {};
    env.fetch = env.fetch || function (u, o) { return self.fetch(u, o); };
    env.db = env.db || KP.db;
    env.post = env.post || function (m) { self.postMessage(m); };
    env.now = env.now || Date.now;
    var acc, info, raw = [];

    return authenticate(env, account).then(function (a) {
      acc = a.account;
      info = a.info;
      var chain = Promise.resolve();
      STEPS.forEach(function (step, i) {
        chain = chain.then(function () {
          env.post({ type: 'progress', step: i + 1, label: step[1] });
          return getJson(env, X.apiUrl(acc, step[0]), LIST_MS);
        }).then(function (json) {
          if (json && json.user_info && !Array.isArray(json)) throw fail('auth', 'identifiants refusés');
          raw[i] = asList(json);
        });
      });
      return chain;
    }).then(function () {
      var live = group('live', raw[0], raw[1], X.slimLive);
      var vod = group('vod', raw[2], raw[3], X.slimVod);
      var series = group('series', raw[4], raw[5], X.slimSeries);
      raw = null;
      var counts = { live: live.count, vod: vod.count, series: series.count };
      var items = {};
      [live, vod, series].forEach(function (g) { Object.keys(g.items).forEach(function (k) { items[k] = g.items[k]; }); });
      var catalog = {
        meta: { at: env.now(), counts: counts, account: { exp: info.exp, maxConn: info.maxConn, status: info.status }, tzOff: info.tzOff },
        cats: { live: live.cats, vod: vod.cats, series: series.cats },
        items: items,
        index: { live: live.index, vod: vod.index, series: series.index }
      };
      return Promise.resolve(env.db.writeCatalog(catalog)).catch(function () {
        throw fail('storage', 'enregistrement du catalogue impossible sur le téléviseur');
      }).then(function () {
        // Cleanup only: a failure leaves a few orphans until the next sync, never a broken catalog.
        return Promise.resolve(env.db.pruneOrphans()).catch(function () {});
      }).then(function () {
        var done = { type: 'done', counts: counts, server: acc.server };
        env.post(done);
        return done;
      });
    }).catch(function (e) {
      var msg = { type: 'error', reason: e.reason || 'unknown', message: e.reason ? e.message : 'erreur inattendue pendant la synchronisation' };
      env.post(msg);
      return msg;
    });
  }

  return { run: run, group: group };
})();

if (typeof importScripts === 'function') {
  self.onmessage = function (e) {
    if (e.data && e.data.account) KP.sync.run(e.data.account);
  };
}
