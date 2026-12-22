var KP = self.KP || (self.KP = {});
// In the worker nothing is loaded yet; Node tests load the modules themselves before this file.
if (!KP.xtream) importScripts('xtream.js', 'search.js', 'db.js', 'lang.js', 'names.js', 'genres.js');

KP.sync = (function () {
  'use strict';

  var X = KP.xtream;
  var AUTH_MS = 15000, LIST_MS = 240000, CAT_MS = 60000;
  // Keep only one request outstanding, including the language picker and 429 retries.
  var GAP_MS = 250;
  var OTHER_ID = '__autres', OTHER_NAME = 'Autres';
  var TYPES = [
    { type: 'live', cats: 'get_live_categories', items: 'get_live_streams', slim: X.slimLive, labels: ['Catégories des chaînes', 'Chaînes'] },
    { type: 'vod', cats: 'get_vod_categories', items: 'get_vod_streams', slim: X.slimVod, labels: ['Catégories des films', 'Films'] },
    { type: 'series', cats: 'get_series_categories', items: 'get_series', slim: X.slimSeries, labels: ['Catégories des séries', 'Séries'] }
  ];

  function fail(reason, message) { var e = new Error(message); e.reason = reason; return e; }

  // A panel that limits its request rate answers 429 (one panel, after ~70 category requests, 2026-12-05), or 503 (nginx's
  // default for the same limit, another panel the same day); 502 and 504 say the panel behind its proxy is busy. The same
  // request is asked again after the wait its Retry-After states, or else these, instead of failing the sync.
  var BUSY_MS = [5000, 15000, 30000, 60000, 60000];
  var BUSY = { 429: 1, 502: 1, 503: 1, 504: 1 };

  function getJson(env, url, ms, tries) {
    tries = tries || 0;
    var now = Date.now(), limit = X.requestDelay(env.starts, now);
    var delay = Math.max(env.nextStart - now, limit);
    if (limit > GAP_MS) env.post({ type: 'progress', wait: Math.ceil(delay / 1000), local: true, label: 'Limite de KubePlayer' });
    if (delay > 0) return env.pace(delay).then(function () { return request(env, url, ms, tries); });
    return request(env, url, ms, tries);
  }

  function request(env, url, ms, tries) {
    var started = Date.now();
    env.starts.push(started);
    env.nextStart = started + GAP_MS;
    var ctl = new AbortController();
    var timer = setTimeout(function () { ctl.abort(); }, ms);
    // The timer stays armed through the body download, which is the long part for the big lists.
    if (env.onRequest) env.onRequest(started);
    return env.fetch(url, X.apiOptions(ctl.signal)).then(function (r) {
      if (BUSY[r.status]) {
        var after = X.retryAfter(r);
        if (tries >= BUSY_MS.length || after > 120000) {
          var error = fail('busy', 'le serveur limite les demandes (HTTP ' + r.status + '). Réessayez plus tard.');
          error.status = r.status;
          error.retryMs = after;
          throw error;
        }
        clearTimeout(timer);
        var wait = after || BUSY_MS[tries];
        env.post({ type: 'progress', wait: Math.ceil(wait / 1000), status: r.status, label: 'Le serveur demande une pause' });
        return env.wait(wait).then(function () { return getJson(env, url, ms, tries + 1); });
      }
      if (!r.ok) {
        var denied = httpFail(r.status);
        denied.retryMs = X.retryAfter(r);
        denied.ref = X.refusalRef(r);
        throw denied;
      }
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

  // What an error status means for the owner; the code stays in the message for the provider's support.
  function httpFail(status) {
    var why = status === 401 || status === 403 ? 'accès refusé par le serveur' :
      status === 404 ? 'aucun serveur Xtream à cette adresse' :
      status >= 520 && status <= 526 ? 'le relais du serveur (Cloudflare) ne le joint pas, réessayez plus tard' :
      'le serveur a répondu une erreur';
    var e = fail('http', why + ' (HTTP ' + status + ')');
    e.status = status;
    return e;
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

  // Tries each candidate origin in turn (https, then http): a transport failure, an error status or a page that is
  // not JSON moves on to the next; the account's own answer (refused, expired) stops there. Past the last one, the
  // most telling failure is reported (a status beats « injoignable »).
  function authenticate(env, account) {
    var candidates = X.normalizeServer(account.server), i = 0, last = null;
    function next() {
      if (i >= candidates.length) return Promise.reject(last || fail('network', 'serveur injoignable'));
      var acc = { server: candidates[i++], user: account.user, pass: account.pass };
      env.phase = 'Connexion';
      return getJson(env, X.apiUrl(acc, null), AUTH_MS).then(function (json) {
        var parsed = X.parseAccount(json, env.now());
        if (!parsed.ok) throw authError(parsed);
        return { account: acc, info: parsed };
      }, function (e) {
        if (e.status === 401 || e.status === 403) throw e;
        if (['network', 'timeout', 'http', 'format'].indexOf(e.reason) < 0) throw e;
        if (!last || last.reason === 'network' || last.reason === 'timeout') last = e;
        return next();
      });
    }
    return next();
  }

  function fetchList(env, acc, action, params, ms) {
    TYPES.forEach(function (t) {
      if (action === t.cats) env.phase = t.labels[0];
      if (action === t.items) env.phase = t.labels[1];
    });
    return getJson(env, X.apiUrl(acc, action, params), ms).then(function (json) {
      if (json && json.user_info && !Array.isArray(json)) throw fail('auth', 'identifiants refusés');
      if (Array.isArray(json)) return json;
      if (json == null || (typeof json === 'object' && Object.keys(json).length === 0)) return [];
      throw fail('format', 'réponse du serveur illisible');
    });
  }

  function categoriesOf(rawCats) {
    var seen = {}, out = [];
    rawCats.forEach(function (c) {
      var id = String(c && c.category_id != null ? c.category_id : '').trim();
      if (!id || seen[id]) return;
      seen[id] = true;
      var name = String(c.category_name == null ? '' : c.category_name).trim() || 'Sans nom';
      out.push({ id: id, name: name, lang: KP.lang.ofCategory(name) });
    });
    return out;
  }

  // Categories that read the same once cleaned ("Action [FR]", "Action [EN]") become one, in server order, under
  // the id of the first; an item listed twice in it counts once. With languages chosen, an item is kept when its
  // category is wanted and its title is in one of them; otherwise unknown categories land in "Autres". A film or series
  // whose category and title state no language ("TOP 500 IMDB", "NETFLIX KIDS": a platform pick) is kept; a channel is
  // not, since thousands of foreign ones state none.
  // countries (live only): a channel is kept by the country of its category, else of its name; the languages then
  // play no part, so Belgian channels, whose names state no language, are kept.
  function group(type, cats, parts, slim, langs, skip, countries) {
    var byId = {}, merged = {}, order = [], items = {}, inCat = {}, seen = {}, flat = [];
    function target(key, id, name, country) {
      if (!merged[key]) order.push(merged[key] = { id: id, name: name, country: country, count: 0 });
      return merged[key];
    }
    cats.forEach(function (c) {
      var n = KP.names.category(c.name), country = type === 'live' ? n.country : '';
      byId[c.id] = { cat: target(country + '\n' + n.name, c.id, n.name, country), lang: c.lang };
    });
    parts.forEach(function (part) {
      part.list.forEach(function (raw) {
        if (!raw || typeof raw !== 'object' || X.isSeparator(raw.name)) return;
        // Listed under the requested category when it belongs there, possibly through category_ids only.
        var own = categoryId(raw);
        if (skip[own]) return;
        var src = byId[part.cid && belongs(raw, part.cid) ? part.cid : own];
        var tl = src ? KP.lang.ofTitle(raw.name, src.lang) : '';
        if (countries) { if (countries.indexOf(src && src.cat.country || KP.names.countryOf(raw.name)) < 0) return; }
        else if (langs && (!src || (src.lang && langs.indexOf(src.lang) < 0) || (langs.indexOf(tl) < 0 && (tl || type === 'live')))) return;
        var cat = src ? src.cat : target('\n' + OTHER_NAME, OTHER_ID, OTHER_NAME, '');
        var s = slim(raw);
        if (inCat[cat.id + '\n' + s.id]) return;
        inCat[cat.id + '\n' + s.id] = true;
        cat.count++;
        (items[type + ':' + cat.id] || (items[type + ':' + cat.id] = [])).push(s);
        if (seen[s.id]) return;
        seen[s.id] = true;
        flat.push({ id: s.id, name: s.name, catId: cat.id, tmdb: s.tmdb });
      });
      part.list = null;
    });
    return {
      cats: order.filter(function (c) { return c.count > 0; }),
      items: items,
      index: KP.search.buildIndex(flat, 'catId'),
      count: flat.length
    };
  }

  // Films and series land in the app's own categories (genres.js), not the panel's: a title goes in every genre and
  // platform its panel categories name (and, for a series, its genre field), in Nouveautés when a category says so or
  // when it is among the NEWEST most recently added, and in Autres when nothing places it. The language rule is
  // group()'s, on a category the title belongs to.
  var NEWEST = 300;
  function classify(type, cats, parts, slim, langs, skip) {
    var byId = {}, kept = {}, order = [];
    var series = type === 'series', anime = KP.genres.MANGA.id, animeIds = new Set();
    cats.forEach(function (c) { byId[c.id] = { lang: c.lang, tags: KP.genres.tags(c.name, type), adult: KP.genres.adultCat(c.name) }; });
    function add(t, list) { list.forEach(function (id) { if (!t.cats[id]) { t.cats[id] = true; t.order.push(id); } }); }
    parts.forEach(function (part) {
      part.list.forEach(function (raw) {
        if (!raw || typeof raw !== 'object' || X.isSeparator(raw.name)) return;
        var own = categoryId(raw);
        if (skip[own]) return;
        var src = byId[part.cid && belongs(raw, part.cid) ? part.cid : own];
        var tl = src ? KP.lang.ofTitle(raw.name, src.lang) : '';
        if (langs && (!src || (src.lang && langs.indexOf(src.lang) < 0) || (langs.indexOf(tl) < 0 && tl))) return;
        var s = slim(raw), t = kept[s.id];
        if (!t) { t = kept[s.id] = { s: s, cats: {}, order: [] }; order.push(t); }
        // Per-category answers bring a title once per category it is in: each brings that category's tags.
        [part.cid, own].concat(Array.isArray(raw.category_ids) ? raw.category_ids : []).forEach(function (id) {
          var c = id != null && byId[String(id).trim()];
          if (c) add(t, c.tags);
          if (c && c.adult) t.adult = true;
        });
        if (KP.genres.adultTitle(raw.name)) t.adult = true;
        if (raw.genre) add(t, KP.genres.tags(raw.genre, type).filter(function (id) { return id.indexOf('g-') === 0; }));
        if (series && (KP.genres.animeLabel(raw.name) || (t.cats['g-animation'] && KP.genres.japanese(raw)))) {
          add(t, ['g-animation', anime]);
        }
      });
      // Let the worker release the raw records before sorting and building the index.
      part.list = null;
    });
    // Keep VF and VO together even when only one version has provider tags.
    if (series) order.forEach(function (t) {
      if (t.cats[anime] && !t.adult && t.s.tmdb) animeIds.add(t.s.tmdb);
    });
    order.filter(function (t) { return !t.adult; }).sort(function (a, b) { return (b.s.added || 0) - (a.s.added || 0); }).slice(0, NEWEST).forEach(function (t) { add(t, ['new']); });

    var items = {}, count = {}, flat = [];
    order.forEach(function (t) {
      // An adult film is in Porno only: never in a genre, a platform, Nouveautés or Autres (genres.js).
      if (t.adult) t.order = [KP.genres.ADULT_ID];
      else if (series && animeIds.has(t.s.tmdb)) add(t, ['g-animation', anime]);
      else if (!t.order.length) add(t, [OTHER_ID]);
      t.order.forEach(function (id) {
        count[id] = (count[id] || 0) + 1;
        (items[type + ':' + id] || (items[type + ':' + id] = [])).push(t.s);
      });
      flat.push({ id: t.s.id, name: t.s.name, catId: t.order[0], tmdb: t.s.tmdb });
    });
    var out = KP.genres.all(type).concat([{ id: OTHER_ID, name: OTHER_NAME }, { id: KP.genres.ADULT_ID, name: KP.genres.ADULT_NAME }]).filter(function (c) { return count[c.id]; })
      .map(function (c) { return { id: c.id, name: c.name, country: '', count: count[c.id] }; });
    // Every title once more in its id bucket (KP.xtream.bucket), out of the 'type:' key range the category scans read.
    order.forEach(function (t) { var k = 'byid:' + type + ':' + X.bucket(t.s.id); (items[k] || (items[k] = [])).push(t.s); });
    return { cats: out, items: items, index: KP.search.buildIndex(flat, 'catId'), count: flat.length };
  }

  function categoryId(raw) { return String(raw.category_id == null ? '' : raw.category_id).trim(); }
  function belongs(raw, id) {
    return categoryId(raw) === id || (Array.isArray(raw.category_ids) && raw.category_ids.some(function (v) { return String(v).trim() === id; }));
  }

  // Match a filtered panel's category order, including titles listed only through category_ids.
  // Keep references only. classify() reads all tags from one row, while live needs each channel in every group.
  function localParts(list, wanted, live) {
    var byId = Object.create(null);
    var parts = wanted.map(function (c, rank) {
      byId[c.id] = { cid: c.id, rank: rank, list: [] };
      return byId[c.id];
    });
    list.forEach(function (raw) {
      if (!raw) return;
      var first = byId[categoryId(raw)];
      if (Array.isArray(raw.category_ids)) raw.category_ids.forEach(function (id) {
        var part = byId[String(id).trim()];
        if (!part || part === first) return;
        if (live) part.list.push(raw);
        else if (!first || part.rank < first.rank) first = part;
      });
      if (first) first.list.push(raw);
    });
    return parts;
  }
  // Most items of the answer belong to the requested category.
  function inCategory(list, id) {
    var hits = 0;
    list.forEach(function (raw) { if (raw && belongs(raw, id)) hits++; });
    return hits * 2 >= list.length;
  }

  // One request per wanted category. A panel that ignores category_id answers with the whole list: that answer is
  // used as such and the remaining requests are skipped.
  async function byCategory(env, acc, t, wanted, step) {
    var parts = [];
    for (var k = 0; k < wanted.length; k++) {
      var c = wanted[k];
      var list = await fetchList(env, acc, t.items, { category_id: c.id }, CAT_MS);
      if (!inCategory(list, c.id)) return [{ cid: null, list: list }];
      parts.push({ cid: c.id, list: list });
      env.post({ type: 'progress', step: step, label: t.labels[1], part: k + 1, parts: wanted.length });
    }
    return parts;
  }

  // A 4K TV cannot play 8K: omit these categories even when downloading a whole list.
  // ponytail: fixed; make it a setting if an 8K TV ever runs the app.
  var UHD8 = /(^|[^A-Z0-9])8K([^A-Z0-9]|$)/i;
  // Past this share of categories wanted, the whole list in one request beats one request per category: on one panel
  // 644 of 701 live categories were wanted, 15 MB in 644 requests against 17 MB in one of 0.6 s.
  // Keep tiny selections cheap in memory. Beyond four, one list avoids
  // a burst of 24 category requests. Process one media type at a time.
  var WHOLE_SHARE = 0.75, MAX_CATEGORY_REQUESTS = 4;

  function syncType(env, acc, t, step, langs, countries) {
    countries = t.type === 'live' ? countries : null;
    env.post({ type: 'progress', step: step, label: t.labels[0] });
    return fetchList(env, acc, t.cats, null, LIST_MS).then(function (rawCats) {
      var skip = {};
      var cats = categoriesOf(rawCats).filter(function (c) {
        if (UHD8.test(c.name.normalize('NFKC'))) skip[c.id] = true;
        return !skip[c.id];
      });
      var wanted = langs ? cats.filter(function (c) { return !c.lang || langs.indexOf(c.lang) >= 0; }) : cats;
      env.post({ type: 'progress', step: step + 1, label: t.labels[1] });
      // Live by country: the whole list, as channel names often tell the country their category does not.
      var filtered = langs && !countries;
      var got = filtered && wanted.length <= MAX_CATEGORY_REQUESTS && wanted.length < cats.length * WHOLE_SHARE
        ? byCategory(env, acc, t, wanted, step + 1)
        : fetchList(env, acc, t.items, null, LIST_MS).then(function (list) {
          return [{ cid: null, list: list }];
        });
      return got.then(function (parts) {
        if (filtered && parts.length === 1 && parts[0].cid === null) return localParts(parts[0].list, wanted, t.type === 'live');
        return parts;
      }).then(function (parts) {
        return (t.type === 'live' ? group : classify)(t.type, cats, parts, t.slim, langs, skip, countries);
      });
    });
  }

  function defaults(env) {
    env = env || {};
    env.fetch = env.fetch || function (u, o) { return self.fetch(u, o); };
    env.db = env.db || KP.db;
    env.nextStart = 0;
    env.starts = env.starts || [];
    env.pace = env.pace || function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); };
    env.post = env.post || function (m) { self.postMessage(m); };
    env.now = env.now || Date.now;
    env.wait = env.wait || function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
    return env;
  }

  function reportError(env) {
    return function (e) {
      var msg = { type: 'error', reason: e.reason || 'unknown', message: e.reason ? e.message : 'erreur inattendue pendant la synchronisation' };
      if (e.status) {
        msg.phase = env.phase || 'Connexion';
        msg.status = e.status;
        msg.retryMs = e.retryMs || 0;
        msg.message = msg.phase + ' · ' + msg.message;
        if (e.ref) { msg.ref = e.ref; msg.message += ' · Réf. ' + e.ref; }
      }
      env.post(msg);
      return msg;
    };
  }

  // langs: language codes to keep ('' = not stated); null downloads everything.
  // countries: names of the countries whose channels are kept (names.js); null keeps live by language.
  // types: the types to download again ('vod', 'series', 'live'), the others keeping what the last sync stored, in the
  // languages of that sync so the catalogue stays in one set of languages; null, or no catalogue yet, downloads the three.
  function run(account, env, langs, countries, types) {
    env = defaults(env);
    langs = Array.isArray(langs) ? langs : null;
    countries = Array.isArray(countries) ? countries : null;
    var acc, info, groups = [], todo = TYPES, old = null;

    return Promise.resolve(Array.isArray(types) ? env.db.getMeta() : null).catch(function () { return null; }).then(function (m) {
      var part = m && m.counts ? TYPES.filter(function (t) { return types.indexOf(t.type) >= 0; }) : [];
      if (part.length && part.length < TYPES.length) {
        old = m;
        todo = part;
        langs = Array.isArray(m.langs) ? m.langs : null;
      }
      return authenticate(env, account);
    }).then(function (a) {
      acc = a.account;
      info = a.info;
      var chain = Promise.resolve();
      todo.forEach(function (t, i) {
        chain = chain.then(function () { return syncType(env, acc, t, 2 * i + 1, langs, countries); }).then(function (g) { groups[i] = g; });
      });
      return chain;
    }).then(function () {
      var counts = {}, cats = {}, index = {}, items = {};
      if (old) {
        Object.keys(old.counts).forEach(function (k) { counts[k] = old.counts[k]; });
        if (todo[0].type !== 'live') countries = old.countries || null;
      }
      todo.forEach(function (t, i) {
        var g = groups[i];
        counts[t.type] = g.count;
        cats[t.type] = g.cats;
        index[t.type] = g.index;
        Object.keys(g.items).forEach(function (k) { items[k] = g.items[k]; });
      });
      groups = null;
      var catalog = {
        meta: { at: env.now(), counts: counts, langs: langs, countries: countries, account: { exp: info.exp, maxConn: info.maxConn, status: info.status }, tzOff: info.tzOff },
        cats: cats,
        items: items,
        index: index
      };
      if (old) catalog.types = todo.map(function (t) { return t.type; });
      return Promise.resolve(env.db.writeCatalog(catalog)).catch(function (e) {
        throw fail('storage', e && e.name === 'QuotaExceededError'
          ? 'Espace insuffisant. Le catalogue précédent est conservé. Choisissez moins de langues ou synchronisez les films et séries séparément.'
          : 'enregistrement du catalogue impossible sur le téléviseur');
      }).then(function () {
        // Cleanup only: a failure leaves a few orphans until the next sync, never a broken catalog.
        return Promise.resolve(env.db.pruneOrphans()).catch(function () {});
      }).then(function () {
        var done = { type: 'done', counts: counts, server: acc.server };
        env.post(done);
        return done;
      });
    }).catch(reportError(env));
  }

  async function readCategories(env, acc) {
    var lists = [];
    for (var i = 0; i < TYPES.length; i++) lists.push(await fetchList(env, acc, TYPES[i].cats, null, LIST_MS));
    return lists;
  }

  // First launch: the languages found in the three category lists, with their number of categories per type and up to
  // three film or series category names as examples (ex), so a tag like MULTISUB says what it holds.
  // No item is downloaded; French, English, VO and "not stated" come first, then the others by size.
  function languages(account, env) {
    env = defaults(env);
    var FIRST = ['fr', 'en', 'multi', ''];
    function rank(row) { var i = FIRST.indexOf(row.code); return i < 0 ? FIRST.length : i; }
    function size(row) { return row.cats.live + row.cats.vod + row.cats.series; }

    var server;
    return authenticate(env, account).then(function (a) {
      server = a.account.server;
      return readCategories(env, a.account);
    }).then(function (lists) {
      var by = {};
      lists.forEach(function (raw, i) {
        categoriesOf(raw).forEach(function (c) {
          var row = by[c.lang] || (by[c.lang] = { code: c.lang, label: KP.lang.label(c.lang), cats: { live: 0, vod: 0, series: 0 }, ex: [] });
          row.cats[TYPES[i].type]++;
          var n = KP.names.category(c.name).name;
          if (TYPES[i].type !== 'live' && row.ex.length < 3 && row.ex.indexOf(n) < 0) row.ex.push(n);
        });
      });
      var rows = Object.keys(by).map(function (k) { return by[k]; }).sort(function (a, b) {
        return rank(a) - rank(b) || size(b) - size(a);
      });
      var msg = { type: 'langs', langs: rows, server: server };
      env.post(msg);
      return msg;
    }).catch(reportError(env));
  }

  return { run: run, languages: languages };
})();

if (typeof importScripts === 'function') {
  self.onmessage = function (e) {
    var d = e.data || {};
    if (!d.account) return;
    // Report only the start time, including attempts after a wait or transport fallback.
    var env = { starts: d.starts || [], onRequest: function (at) { self.postMessage({ type: 'request', at: at }); } };
    if (d.ask === 'langs') KP.sync.languages(d.account, env);
    else KP.sync.run(d.account, env, d.langs, d.countries, d.types);
  };
}
