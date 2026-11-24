// Simkl (api.simkl.com): PIN pairing, scrobble start/pause/stop by TMDB id. Settings simklClient (the owner's
// app client_id) and simklToken (secret). Neither ever goes into a message.
var KP = self.KP || (self.KP = {});
KP.simkl = (function () {
  'use strict';
  var api = { base: 'https://api.simkl.com', POST_GAP: 1000, SAME_GAP: 20000, PIN_URL: 'https://simkl.com/pin' };

  function q(client) { return 'client_id=' + encodeURIComponent(client) + '&app-name=kubeplayer&app-version=0.0.1'; }
  // Our errors carry fr (a French sentence); a network failure or a body that is not JSON becomes one too.
  function fail(msg) { var e = new Error(msg); e.fr = true; return e; }
  function getJson(u) {
    return fetch(u).then(function (r) {
      if (!r.ok) throw fail('Simkl ne répond pas (' + r.status + ').');
      return r.json();
    }).then(null, function (e) { throw e && e.fr ? e : fail('Connexion impossible à Simkl.'); });
  }
  // The "Enfant" profile (profiles builder) sends nothing to the owner's Simkl account.
  function child() { var Pr = KP.profiles; return !!(Pr && Pr.isChild && Pr.isChild()); }

  // onCode({ code, url, expiresAt }) once Simkl gives a code, then polls at the interval it asks for until the
  // owner enters it (done resolves with the token), the code expires, or cancel().
  function pair(client, onCode) {
    var stopped = false, timer = null;
    var done = getJson(api.base + '/oauth/pin?' + q(client)).then(function (r) {
      if (!r || !r.user_code) throw fail('Simkl refuse ce client_id.');
      var every = Math.max(1, Number(r.interval) || 5) * 1000, end = Date.now() + (Number(r.expires_in) || 900) * 1000;
      if (!stopped) onCode({ code: String(r.user_code), url: r.verification_url || api.PIN_URL, expiresAt: end });
      return new Promise(function (resolve, reject) {
        function poll() {
          if (stopped) return;
          if (Date.now() >= end) { reject(fail('Code expiré : recommencez l’association.')); return; }
          getJson(api.base + '/oauth/pin/' + encodeURIComponent(r.user_code) + '?' + q(client)).then(function (s) {
            if (stopped) return;
            if (s && s.result === 'OK' && s.access_token) resolve(String(s.access_token));
            else timer = setTimeout(poll, every);
          }, function () { if (!stopped) timer = setTimeout(poll, every); });
        }
        timer = setTimeout(poll, every);
      });
    });
    return { done: done, cancel: function () { stopped = true; clearTimeout(timer); } };
  }

  // t: { tmdb } (film) or { tmdb (series), season, episode }.
  function body(t, progress) {
    var b = { progress: Math.max(0, Math.min(100, Math.round(progress * 10) / 10)) };
    if (t.season != null) { b.show = { ids: { tmdb: Number(t.tmdb) } }; b.episode = { season: Number(t.season), number: Number(t.episode) }; }
    else b.movie = { ids: { tmdb: Number(t.tmdb) } };
    return b;
  }
  function history(t) {
    return t.season != null
      ? { shows: [{ ids: { tmdb: Number(t.tmdb) }, seasons: [{ number: Number(t.season), episodes: [{ number: Number(t.episode) }] }] }] }
      : { movies: [{ ids: { tmdb: Number(t.tmdb) } }] };
  }

  // Simkl takes one POST a second, and answers 400 to a second scrobble of the same title within 20 s. Each title
  // keeps only its latest wanted action; it goes out once both gaps have passed, and not at all when it repeats
  // the last one sent (start, pause, start inside 20 s sends nothing more).
  var pending = [], sent = {}, lastPost = -Infinity, timer = null;
  function tkey(t) { return t.tmdb + (t.season != null ? ':' + t.season + ':' + t.episode : ''); }

  function scrobble(cred, action, t, progress) {
    if (child() || !cred || !cred.client || !cred.token || !t || !t.tmdb) return;
    var k = tkey(t);
    pending = pending.filter(function (p) { return p.k !== k; });
    if (!(sent[k] && sent[k].action === action && action !== 'stop')) pending.push({ k: k, cred: cred, action: action, t: t, progress: progress });
    pump();
  }
  function readyAt(p) { return Math.max(lastPost + api.POST_GAP, sent[p.k] ? sent[p.k].at + api.SAME_GAP : -Infinity); }
  function pump() {
    clearTimeout(timer);
    timer = null;
    if (child()) pending = [];
    if (!pending.length) return;
    var now = Date.now(), best = 0;
    for (var i = 1; i < pending.length; i++) if (readyAt(pending[i]) < readyAt(pending[best])) best = i;
    var wait = readyAt(pending[best]) - now;
    if (wait > 0) { timer = setTimeout(pump, wait); return; }
    var p = pending.splice(best, 1)[0];
    lastPost = now;
    sent[p.k] = { action: p.action, at: now };
    post(p.cred, p.action === 'history' ? '/sync/history' : '/scrobble/' + p.action, p.action === 'history' ? history(p.t) : body(p.t, p.progress)).then(function (ok) {
      // A stop past 80 % marks the title watched; when Simkl refused it, the history says so instead.
      if (!ok && p.action === 'stop' && p.progress >= 80) scrobble(p.cred, 'history', p.t, 100);
    });
    if (pending.length) timer = setTimeout(pump, api.POST_GAP);
  }
  function post(cred, path, b) {
    return fetch(api.base + path + '?' + q(cred.client), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'simkl-api-key': cred.client, Authorization: 'Bearer ' + cred.token },
      body: JSON.stringify(b)
    }).then(function (r) { return r.ok; }, function () { return false; });
  }

  // For tests.
  function reset() { clearTimeout(timer); timer = null; pending = []; sent = {}; lastPost = -Infinity; }

  api.pair = pair;
  api.scrobble = scrobble;
  api.body = body;
  api.reset = reset;
  return api;
})();
