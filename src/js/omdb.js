// OMDb (omdbapi.com) with the owner's free key, typed in Réglages > Lecture: IMDb, Rotten Tomatoes and Metacritic
// ratings on a fiche. Nothing here works without a key, and every failure is silent.
var KP = self.KP || (self.KP = {});
KP.omdb = (function () {
  'use strict';
  var API = 'https://www.omdbapi.com/', STORE = 'omdb', MAX = 300, TTL = 7 * 864e5, TEST_ID = 'tt0111161';
  var mem = {}, stopDay = '';

  function key() { return String((KP.app.settings() || {}).omdbKey || ''); }
  function enabled() { return !!key(); }
  function url(id, k) { return API + '?i=' + encodeURIComponent(id) + '&apikey=' + encodeURIComponent(k); }
  // OMDb answers errors (bad key, quota) with a 401 and a JSON body; both are read.
  function getJSON(u) { return fetch(u).then(function (r) { return r.json(); }); }

  // What an answer means: 'ok', 'quota', 'key' (refused key), 'gone' (no such title, kept like an answer) or 'error'.
  function kind(j) {
    if (j && j.Response === 'True') return 'ok';
    var err = String(j && j.Error || '');
    if (/limit/i.test(err)) return 'quota';
    if (/api key/i.test(err)) return 'key';
    if (/not found|incorrect imdb id/i.test(err)) return 'gone';
    return 'error';
  }

  // 'ok', 'quota' (the key answered, today's calls are spent), 'key' (refused) or 'network'.
  function testKey(k) {
    return getJSON(url(TEST_ID, k)).then(function (j) {
      var res = kind(j);
      if (res === 'quota') stopDay = day(Date.now());
      return res === 'ok' || res === 'quota' || res === 'key' ? res : 'network';
    }, function () { return 'network'; });
  }

  // A panel's own IMDb id: `imdb_id`, `imdb`, or a `tt…` id in the TMDB field.
  function idFrom(info) {
    var i = info || {}, c = [i.imdb_id, i.imdb, i.tmdb_id, i.tmdb];
    for (var n = 0; n < c.length; n++) if (/^tt\d{5,}$/.test(String(c[n] || '').trim())) return String(c[n]).trim();
    return '';
  }

  // { imdb: 7.8, votes: 2900000, rt: 94, mc: 80 } with the "N/A" fields left out; null when OMDb has nothing.
  function parse(j) {
    if (!j || j.Response !== 'True') return null;
    var out = {}, m;
    var v = parseFloat(j.imdbRating);
    if (v > 0) out.imdb = v;
    var votes = parseInt(String(j.imdbVotes || '').replace(/[^0-9]/g, ''), 10);
    if (votes > 0) out.votes = votes;
    (j.Ratings || []).forEach(function (r) {
      var val = String(r && r.Value || '');
      if (r.Source === 'Rotten Tomatoes' && (m = /^(\d+)%$/.exec(val))) out.rt = Number(m[1]);
      if (r.Source === 'Metacritic' && (m = /^(\d+)\/100$/.exec(val))) out.mc = Number(m[1]);
    });
    if (out.mc == null && /^\d+$/.test(String(j.Metascore || ''))) out.mc = Number(j.Metascore);
    return Object.keys(out).length ? out : null;
  }

  // "IMDb 7,8/10" (as the TMDB vote), "Rotten Tomatoes 94 %", "Metacritic 80" (no-break space before %).
  function labels(r) {
    if (!r) return [];
    var out = [];
    if (r.imdb) out.push('IMDb ' + r.imdb.toFixed(1).replace('.', ',') + '/10');
    if (r.rt != null) out.push('Rotten Tomatoes ' + r.rt + ' %');
    if (r.mc != null) out.push('Metacritic ' + r.mc);
    return out;
  }

  // Stored cache, outside the profiles (`raw`): { stop: 'YYYY-MM-DD' of a quota error, e: { tt: { at, r } } }.
  function day(ms) { return new Date(ms).toISOString().slice(0, 10); }
  function stored() {
    var c = KP.app.load(STORE, true);
    if (!c || typeof c !== 'object' || !c.e || typeof c.e !== 'object') return { stop: '', e: {} };
    return { stop: typeof c.stop === 'string' ? c.stop : '', e: c.e };
  }
  // A stored entry someone else wrote (or a corrupt one) is ignored rather than trusted.
  function valid(x, now) {
    var r = x && x.r;
    return !!x && typeof x.at === 'number' && now - x.at < TTL && (r === null || (typeof r === 'object' && !Array.isArray(r) &&
      ['imdb', 'votes', 'rt', 'mc'].every(function (f) { return r[f] == null || typeof r[f] === 'number'; })));
  }
  // Oldest entries go first past MAX. A full storage only costs the cache: the boolean is returned, never relied on.
  function keep(c, now) {
    var ids = Object.keys(c.e).filter(function (id) { return valid(c.e[id], now); })
      .sort(function (a, b) { return c.e[b].at - c.e[a].at; }).slice(0, MAX), e = {};
    ids.forEach(function (id) { e[id] = c.e[id]; });
    c.e = e;
    return KP.app.save(STORE, c, true);
  }

  // Ratings of one IMDb id, or null. Answers (a "not found" too) are kept 7 days; a quota error stops every call
  // until the next UTC day, when OMDb resets it.
  function ratings(id) {
    if (!id || !enabled()) return Promise.resolve(null);
    if (mem[id]) return mem[id];
    var now = Date.now(), c = stored(), hit = c.e[id];
    if (valid(hit, now)) return (mem[id] = Promise.resolve(hit.r));
    if (c.stop === day(now) || stopDay === day(now)) return Promise.resolve(null);
    mem[id] = getJSON(url(id, key())).then(function (j) {
      var res = kind(j);
      if (res === 'quota') { delete mem[id]; stopDay = day(Date.now()); c = stored(); c.stop = stopDay; keep(c, Date.now()); return null; }
      if (res !== 'ok' && res !== 'gone') { delete mem[id]; return null; }
      var r = parse(j);
      c = stored();
      c.e[id] = { at: Date.now(), r: r };
      keep(c, Date.now());
      return r;
    }, function () { delete mem[id]; return null; });
    return mem[id];
  }

  return { enabled: enabled, testKey: testKey, idFrom: idFrom, parse: parse, labels: labels, ratings: ratings, MAX: MAX };
})();
