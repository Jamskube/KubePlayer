var KP = self.KP || (self.KP = {});
KP.app = (function () {
  'use strict';

  var IME_DONE = 65376, IME_CANCEL = 65385;
  var stack = [], root, toastEl, toastTimer;

  // The keys of profiles.js SCOPED belong to the active profile; `raw` reads or writes the name as given.
  function name(k, raw) { return raw || !KP.profiles ? k : KP.profiles.keyFor(k); }
  function load(k, raw) {
    try { return JSON.parse(localStorage.getItem('kp.' + name(k, raw))); } catch (e) { return null; }
  }
  function save(k, v, raw) {
    try { localStorage.setItem('kp.' + name(k, raw), JSON.stringify(v)); return true; } catch (e) { return false; }
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // The account as the API and stream URLs need it: the server that answered, not the one typed.
  function account() {
    var a = load('account');
    return a && a.user ? { server: a.resolved || KP.xtream.normalizeServer(a.server)[0], user: a.user, pass: a.pass } : null;
  }
  // As the active profile sees them (profiles.js settingsView); a write goes to the stored object, never the view.
  function settings() { var s = load('settings') || {}; return KP.profiles ? KP.profiles.settingsView(s) : s; }
  // The countries whose channels are downloaded (the owner's choice, 2026-12-05: French and Belgian, others on demand).
  function liveCountries() { return settings().countries || ['France', 'Belgique']; }
  function setSetting(k, v) {
    var where = KP.profiles ? KP.profiles.settingsKey(k) : 'settings', s = load(where) || {};
    s[k] = v;
    return save(where, s);
  }

  // A single queue for the guide, title sheets and post-sync checks. A refusal cancels
  // pending work. Only a successful manual connection/sync releases it (429 expires alone).
  var GAP_MS = 250, BUSY = { 429: 1, 502: 1, 503: 1, 504: 1 }, BUSY_WAIT = [2000, 5000];
  var tail = Promise.resolve(), nextStart = 0, generation = 0, syncing = false;
  var pendingRequest = null, jobs = [];
  function stops(status) { return status === 429 || KP.xtream.refused(status); }
  function same(a, b) {
    return !!a && !!b && a.user === b.user && a.pass === b.pass &&
      (a.resolved || a.server) === (b.resolved || b.server);
  }
  function wait(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }

  // Share the guard across household profiles. A typed host and its resolved HTTP fallback
  // identify the same subscription. Never persist credentials, host, or the request history.
  var panels = new Map();
  function panel(a) {
    var server = KP.xtream.normalizeServer(a.resolved || a.server)[0] || '';
    try {
      var u = new URL(server);
      server = (u.port === '80' || u.port === '443' ? u.hostname : u.host) + u.pathname;
    } catch (e) { /* invalid input */ }
    var id = JSON.stringify([server, String(a.user).trim()]);
    if (panels.has(id)) return panels.get(id);
    var key = KP.profiles && KP.profiles.sha256 ? 'panelPause.' + KP.profiles.sha256(id) : '';
    var rule = key && load(key, true);
    if (!rule || !stops(rule.status) || !Number.isFinite(rule.until) || rule.until < 0) rule = null;
    var p = { key: key, rule: rule, fails: {}, starts: [], total: 0, waitUntil: 0, queued: 0, skipped: 0, warnedUntil: 0, hits: 0, misses: 0, lastOK: 0 };
    panels.set(id, p);
    return p;
  }
  function remaining(p) { return Math.max(0, Math.max(p.rule ? p.rule.until : 0, p.waitUntil) - Date.now()); }
  function refused() { var a = account(); return !!(a && blocked(panel(a))); }
  function blocked(p) { return p.rule && (p.rule.status !== 429 || remaining(p) > 0); }
  function hold(p, status, until) {
    // Keep an earlier manual-only restriction if a recovery attempt is rate-limited.
    if (status === 429 && p.rule && p.rule.status !== 429) status = p.rule.status;
    p.rule = { status: status, until: Math.max(until, p.rule ? p.rule.until : 0) };
    if (p.key) save(p.key, p.rule, true);
  }
  function recovered(p) {
    if (!p.rule) return;
    p.rule = null;
    if (p.key) save(p.key, null, true);
  }
  // Any other failure says nothing of the account: it rests what failed, longer each time, and lifts by itself.
  // HTTP errors count per action (some panels answer 500 to every guide request while the sheets work); a dead link
  // counts once for all, under ''. OK on a title goes through the rest, and its success ends it.
  var FAILS_MAX = 3, FAIL_REST_MS = [60000, 300000, 900000];
  var LABELS = { get_vod_info: 'Fiche film', get_series_info: 'Fiche série', get_short_epg: 'Mini-guide', get_simple_data_table: 'Guide' };
  function resting(p, action) {
    return ['', 'flux', action].reduce(function (ms, k) { return Math.max(ms, p.fails[k] ? p.fails[k].until - Date.now() : 0); }, 0);
  }
  function failed(p, key, why) {
    var f = p.fails[key] || (p.fails[key] = { n: 0, until: 0 });
    // Tries made by hand during a rest do not lengthen it.
    if (f.until > Date.now() || ++f.n < FAILS_MAX) return;
    var ms = FAIL_REST_MS[Math.min(f.n - FAILS_MAX, FAIL_REST_MS.length - 1)];
    f.until = Date.now() + ms;
    // Written once per run of failures: the journal only keeps 30 lines.
    if (f.n === FAILS_MAX && KP.errlog) KP.errlog.record('Accès fournisseur · ' + (key ? (LABELS[key] || key) + ' · ' : '') + why +
      ' · ' + FAILS_MAX + ' échecs de suite, demandes automatiques en pause');
  }
  // A refused stream may only mean that the connection is taken: what is automatic rests a minute, OK still asks.
  function streamRefused(status) {
    var a = account();
    if (!a) return;
    var p = panel(a), until = Date.now() + FAIL_REST_MS[0];
    p.fails.flux = { n: 0, until: until };
    if (KP.errlog) KP.errlog.record('Accès fournisseur · Lecture · HTTP ' + status + ' · demandes automatiques en pause une minute');
  }
  // Back on the network: the failures of a dead link say nothing of the server.
  function linkBack() { panels.forEach(function (p) { delete p.fails['']; }); }
  // One start per actual fetch, including worker attempts. The queue is serial, so
  // the newest timestamp is the request refused, excluded from both prior counts.
  function countStart(p, at) {
    KP.xtream.requestDelay(p.starts, at);
    p.starts.push(at);
    p.total++;
  }
  function serverStats() {
    var a = account();
    if (!a) return null;
    var p = panel(a), delay = KP.xtream.requestDelay(p.starts, Date.now());
    return {
      status: blocked(p) ? p.rule.status : 0, wait: Math.ceil(Math.max(remaining(p), delay) / 1000),
      recent: p.starts.length, total: p.total, queued: p.queued, skipped: p.skipped,
      hits: p.hits, misses: p.misses, lastOK: p.lastOK,
      rest: Math.ceil(Object.keys(p.fails).reduce(function (ms, k) { return Math.max(ms, resting(p, k)); }, 0) / 1000),
      limit: KP.xtream.requestLimit, background: KP.xtream.backgroundLimit,
      incident: p.key && (load('errors') || []).find(function (e) { return e.panel === p.key; }) || null
    };
  }
  function notice(p) {
    var left = Math.ceil(remaining(p) / 1000);
    var message = p.rule.status === 429 ? 'Reprise dans ' + left + ' s.' :
      'Ouvrez Synchroniser pour réessayer' + (left ? ' dans ' + left + ' s.' : '.');
    toast(message, { title: 'Demandes suspendues · HTTP ' + p.rule.status });
  }
  function pause(p, status, action, delay, ref) {
    hold(p, status, Date.now() + Math.max(delay || 0, 60000));
    generation++;
    var counts = ' · API avant cet appel · ' + Math.max(0, p.starts.length - 1) + ' en 60 s · ' + Math.max(0, p.total - 1) + ' depuis le démarrage';
    if (KP.errlog) KP.errlog.record('Accès fournisseur · ' + (LABELS[action] || action) + ' · HTTP ' + status + counts +
      ' · demandes suspendues' + (ref ? ' · Réf. ' + ref : ''), p.key);
    if (!syncing && toastEl) notice(p);
  }
  // Choose at dispatch, so OK can promote even an already queued preview.
  // Never interrupt an in-flight call to make room for a different title.
  function enqueue(p, priority, run) {
    p.queued++;
    var result = new Promise(function (resolve, reject) {
      jobs.push({ panel: p, priority: priority, run: run, resolve: resolve, reject: reject });
    });
    tail = tail.then(function () {
      var best = 0;
      for (var i = 1; i < jobs.length; i++) if (jobs[i].priority() < jobs[best].priority()) best = i;
      var job = jobs.splice(best, 1)[0];
      job.panel.queued--;
      return Promise.resolve().then(job.run).then(job.resolve, job.reject);
    });
    return result;
  }
  function api(action, params, tries, signal, relevant, priority) {
    var a = account(), ticket = generation;
    if (!a) return Promise.reject(new Error('aucun compte'));
    // Only what OK opened says so (priority 0): it goes through the rests.
    var p = panel(a), asked = priority;
    priority = priority || function () { return tries === Infinity ? 2 : 0; };
    function valid() {
      if (blocked(p)) throw new Error('HTTP ' + p.rule.status);
      if (p.waitUntil > Date.now()) throw new Error('Serveur en pause');
      if (resting(p, action) && !(asked && asked() === 0)) { p.skipped++; throw new Error('Pause après plusieurs échecs'); }
      if (ticket !== generation || syncing || !same(a, account()) || (signal && signal.aborted) || (relevant && !relevant())) {
        throw new Error('Demande annulée');
      }
    }
    function send() {
      valid();
      var optional = priority() > 0;
      var delay = KP.xtream.requestDelay(p.starts, Date.now(), optional);
      if (delay) {
        if (optional) {
          p.skipped++;
          if (toastEl && priority() === 1 && Date.now() >= p.warnedUntil) {
            p.warnedUntil = Date.now() + 60000;
            toast('Appuyez sur OK pour ouvrir la fiche.', { title: 'Aperçus en pause pour limiter les demandes' });
          }
        } else if (toastEl) toast('Réessayez dans ' + Math.ceil(delay / 1000) + ' s.', { title: 'Limite de KubePlayer' });
        throw new Error('Limite locale de requêtes');
      }
      nextStart = Date.now() + GAP_MS;
      var ctl = new AbortController();
      pendingRequest = ctl;
      function abort() { ctl.abort(); }
      var timer = setTimeout(abort, 15000);
      if (signal) signal.addEventListener('abort', abort);
      function release() {
        clearTimeout(timer);
        if (signal) signal.removeEventListener('abort', abort);
        if (pendingRequest === ctl) pendingRequest = null;
      }
      countStart(p, Date.now());
      if (relevant && !tries && /_info$/.test(action)) p.misses++;
      // No answer, or 15 s of silence before or after the headers, unless the app dropped the request itself.
      function silent(e) {
        if (ticket === generation && !(signal && signal.aborted)) failed(p, '', 'serveur injoignable');
        throw e;
      }
      return fetch(KP.xtream.apiUrl(a, action, params), KP.xtream.apiOptions(ctl.signal)).then(function (r) {
        if (ticket !== generation || !same(a, account())) throw new Error('Demande annulée');
        if (r.ok) return r.text().then(function (text) {
          // The guide runs beside the queue: the account may have been refused while this answer was being read.
          if (ticket !== generation || !same(a, account())) throw new Error('Demande annulée');
          var data = null;
          try { data = JSON.parse(text); } catch (e) {
            // An empty body is a panel with nothing to say; a page of HTML is one that does not answer.
            if (text.trim()) failed(p, action, 'réponse illisible');
            throw e;
          }
          p.lastOK = Date.now(); recovered(p); delete p.fails['']; delete p.fails[action];
          return data;
        }, silent);
        release();
        var status = r.status, after = KP.xtream.retryAfter(r);
        // The wait holds the queue: only a 429, which speaks to everyone, or a request made with OK is worth it.
        var again = BUSY[status] && tries < BUSY_WAIT.length && after <= 10000 && (status === 429 || priority() === 0);
        // 404 and 410 speak of one title. One request is one failure, whatever its tries.
        if (!again && !stops(status) && status !== 404 && status !== 410) failed(p, action, 'HTTP ' + status);
        if (KP.xtream.refused(status) || (status === 429 && !again)) {
          pause(p, status, action, after, KP.xtream.refusalRef(r));
        } else if (again) {
          var ms = after || BUSY_WAIT[tries];
          if (status === 429) hold(p, status, Date.now() + ms);
          tries++;
          return wait(ms).then(send);
        }
        var error = new Error('HTTP ' + status);
        error.status = status;
        throw error;
      }, silent).then(function (result) { release(); return result; }, function (e) { release(); throw e; });
    }
    tries = tries || 0;
    return enqueue(p, priority, function () {
      valid();
      var ms = nextStart - Date.now();
      return ms > 0 ? wait(ms).then(send) : send();
    });
  }

  function guideKey() {
    var a = account();
    return a && panel(a).key;
  }
  // Only the start goes through the queue: a panel can take long to build the file, and OK must not wait for it.
  function scheduleGuide(owner, current, send) {
    var a = account(), ticket = generation;
    if (!a || !owner) return Promise.resolve(false);
    var p = panel(a);
    return enqueue(p, function () { return 2; }, async function () {
      if (nextStart > Date.now()) await wait(nextStart - Date.now());
      if (!current() || syncing || generation !== ticket || blocked(p) || remaining(p) ||
          resting(p, 'xmltv.php') || owner !== p.key || !same(a, account())) return false;
      if (KP.xtream.requestDelay(p.starts, Date.now(), true)) { p.skipped++; return false; }
      countStart(p, Date.now());
      nextStart = Date.now() + GAP_MS;
      send(a).then(function (r) { if (stops(r.status)) pause(p, r.status, 'Guide XMLTV', r.delay, r.ref); });
      return true;
    });
  }

  // A manual sync runs in its own worker, exclusively. Back cancels it, including any delayed start.
  function panelJob(data, notify) {
    var worker = null, stopped = false, a = data.account, waitUntil = 0;
    if (syncing) {
      Promise.resolve().then(function () {
        if (!stopped) notify({ type: 'error', message: 'Une synchronisation est déjà en cours.' });
      });
      return { terminate: function () { stopped = true; } };
    }
    var p = panel(a);
    function terminate() {
      if (stopped) return;
      stopped = true;
      if (worker) worker.terminate();
      if (waitUntil > Date.now()) p.waitUntil = waitUntil;
      syncing = false;
      generation++;
    }
    function receive(m) {
      if (stopped) return;
      if (m.type === 'request') { countStart(p, m.at); nextStart = m.at + GAP_MS; return; }
      if (m.type === 'progress') {
        if (m.wait && !m.local) waitUntil = Date.now() + m.wait * 1000;
        if (m.wait && m.status === 429) hold(p, 429, waitUntil);
      } else {
        if (stops(m.status)) pause(p, m.status, m.phase, m.retryMs, m.ref);
        if (m.type === 'done' || m.type === 'langs') {
          recovered(p);
          p.fails = {};
          p.lastOK = Date.now();
          nextStart = Date.now() + GAP_MS;
        }
        terminate();
      }
      notify(m);
    }
    syncing = true;
    if (KP.xmltv) KP.xmltv.cancel();
    if (pendingRequest) pendingRequest.abort();
    generation++;
    var left = remaining(p);
    if (left) {
      Promise.resolve().then(function () {
        receive({ type: 'error', message: 'Serveur en pause. Réessayez dans ' + Math.ceil(left / 1000) + ' s.' });
      });
    } else {
      tail.then(function () {
        var gap = nextStart - Date.now();
        if (!stopped && gap > 0) return wait(gap);
      }).then(function () {
        if (stopped) return;
        try {
          worker = new Worker('js/sync-worker.js');
          worker.onmessage = function (e) { receive(e.data || {}); };
          worker.onerror = function () { receive({ type: 'error', message: 'Erreur pendant la synchronisation.' }); };
          worker.postMessage(Object.assign({}, data, { starts: p.starts.slice() }));
        } catch (e) { receive({ type: 'error', message: 'Synchronisation indisponible.' }); }
      });
    }
    return { terminate: terminate };
  }

  // Screens are factories returning { el, key(action, event) -> handled, enter(), leave() }.
  // Only the top screen is in the DOM; the ones below keep their state for when Back returns to them.
  // Every (re)insertion replays the .kp-in fade; Back drops the leaving screen at once (a reverse fade would
  // keep two screens painted for its whole length).
  function mount(s) {
    root.innerHTML = '';
    s.el.classList.add('kp-in');
    root.appendChild(s.el);
    if (s.enter) s.enter();
  }
  function unmountTop() {
    var top = stack[stack.length - 1];
    if (top && top.scroll) top.scroll.cancel();
    if (KP.scroll) KP.scroll.stopMeter();
    if (top && top.leave) top.leave();
    // An unfinished hold dies with its screen; KP.ui.busy() still swallows OK until it is released.
    if (KP.ui) KP.ui.cancel();
  }
  function show(name, arg) {
    while (stack.length) { unmountTop(); stack.pop(); }
    push(name, arg);
  }
  function push(name, arg) {
    unmountTop();
    var s = KP.screens[name](arg);
    if (stack.length && (name === 'film' || name === 'serie')) {
      KP.catlib.carryArt(stack[stack.length - 1].el, s.el, name === 'film' ? 'vod' : 'series', arg);
    }
    s.name = name;
    stack.push(s);
    mount(s);
  }
  // A rail destination: everything above the bottom screen (Accueil) goes, then the section opens on top of it.
  function section(name, arg) {
    while (stack.length > 1) { unmountTop(); stack.pop(); }
    if (name === 'home' || !stack.length) { if (!stack.length) push('home'); else mount(stack[0]); return; }
    push(name, arg);
  }

  function back() {
    if (stack.length < 2) return askExit();
    unmountTop();
    stack.pop();
    mount(stack[stack.length - 1]);
  }
  // A modal question over the current screen. The focus starts on the first (harmless) button; Back answers -1.
  // A second question while one is open waits for it.
  var quit = null, asks = [];
  function ask(title, sub, labels, done) {
    if (quit) { asks.push([title, sub, labels, done]); return; }
    quit = { el: document.createElement('div'), i: 0, n: labels.length, done: done };
    quit.el.className = 'quit';
    quit.el.innerHTML = '<div class="quit-box glass-menu"><h2>' + esc(title) + '</h2>' + (sub ? '<p class="c2 quit-sub">' + esc(sub) + '</p>' : '') +
      '<div class="quit-acts">' + labels.map(function (l) { return '<button class="btn">' + esc(l) + '</button>'; }).join('') + '</div></div>';
    document.body.appendChild(quit.el);
    focus(quit.el.querySelectorAll('.btn'), 0);
  }
  function quitKey(act) {
    // ▲ ▼ page through a long text (the backup shown for copying).
    var sub = quit.el.querySelector('.quit-sub');
    if (sub && (act === 'up' || act === 'down')) { sub.scrollTop += (act === 'up' ? -1 : 1) * (sub.clientHeight - 72); return; }
    if (act === 'left' || act === 'right') { quit.i = Math.max(0, Math.min(quit.n - 1, quit.i + (act === 'left' ? -1 : 1))); focus(quit.el.querySelectorAll('.btn'), quit.i); return; }
    if (act !== 'enter' && act !== 'back') return;
    var q = quit;
    document.body.removeChild(q.el);
    quit = null;
    if (q.done) q.done(act === 'enter' ? q.i : -1);
    if (!quit && asks.length) ask.apply(null, asks.shift());
  }
  // Back on the bottom screen asks before closing the app; a stray OK or Back again stays.
  function askExit() {
    ask('Quitter KubePlayer ?', '', ['Rester', 'Quitter'], function (i) { if (i === 1) exit(); });
  }
  function exit() {
    try { tizen.application.getCurrentApplication().exit(); } catch (e) { /* Chrome: nothing to close */ }
  }

  // Plot, genre, duration, cast and backdrop are not in the synced lists: one API call per title shown, kept in memory.
  // Series entries can include hundreds of episodes, so keep their smaller budget separate.
  var sheets = { vod: new Map(), series: new Map() }, positions = {}, cacheAccount = null;
  var PREVIEW_BURST_MS = 1000, PREVIEW_REST_MS = 400, lastPreview = -Infinity, sustained = false;
  function clearSheets() { sheets.vod.clear(); sheets.series.clear(); lastPreview = -Infinity; sustained = false; }
  // Keep only small navigation markers, never a screen or its catalogue. Capture the profile on entry.
  function position(section) {
    var key = (KP.profiles ? KP.profiles.active().id : 1) + ':' + section;
    return positions[key] || (positions[key] = {});
  }
  function resetCatalog() {
    positions = {};
    clearSheets();
    if (KP.xmltv) KP.xmltv.reset();
    KP.liveEpg.clear();
  }
  // The screens already wait for the focus to settle. On consecutive misses, wait
  // a little longer outside the panel queue. OK can start the same sheet at once.
  function requestSheet(a, entry, action, params) {
    function relevant() { return !entry.current || entry.current(); }
    function send() {
      return api(action, params, 0, null, relevant, function () { return entry.current ? (entry.automatic ? 2 : 1) : 0; });
    }
    if (!a || !entry.current) return send();
    // A continuous browse at ~900 ms per title used to miss the 400 ms
    // debounce. Increase it only under pressure, never on a cold selection.
    var now = Date.now(), starts = panel(a).starts;
    sustained = now - lastPreview < 1300 && (sustained || (starts.length >= 8 && now - starts[starts.length - 8] < 12000));
    var moving = sustained || now - lastPreview < PREVIEW_BURST_MS;
    lastPreview = now;
    if (!moving) return send();
    var ticket = generation;
    return new Promise(function (resolve, reject) {
      entry.start = function () {
        clearTimeout(timer);
        entry.start = null;
        if (ticket !== generation || !same(a, account()) || !relevant()) reject(new Error('Demande annulée'));
        else resolve(send());
      };
      var timer = setTimeout(entry.start, sustained ? 800 : PREVIEW_REST_MS);
    });
  }
  // Persist metadata for browsing only. Never copy a panel response wholesale:
  // episode URLs, playback details and provider-specific fields may contain secrets.
  function summary(inf, a) {
    if (!inf) return null;
    var out = {};
    ['plot', 'description', 'genre', 'releasedate', 'releaseDate', 'release_date', 'duration',
      'duration_secs', 'episode_run_time', 'rating', 'tmdb', 'tmdb_id'].forEach(function (field) {
      var v = inf[field];
      if (typeof v === 'number' && isFinite(v)) out[field] = v;
      if (typeof v !== 'string' || /:\/\/|(?:username|password|token)=/i.test(v)) return;
      if ([a.user, a.pass, a.server].some(function (s) { return s && s.length >= 3 && v.indexOf(s) >= 0; })) return;
      out[field] = v.slice(0, field === 'plot' || field === 'description' ? 2800 : 100);
    });
    if (out.plot) delete out.description;
    var path = Array.isArray(inf.backdrop_path) ? inf.backdrop_path[0] : inf.backdrop_path;
    if (typeof path === 'string' && /^https:\/\/image\.tmdb\.org\/t\/p\/(?:w\d+|original)\/[a-zA-Z0-9._-]{1,100}$/.test(path)) out.backdrop_path = [path];
    return out.plot || out.description ? out : null;
  }

  function loadSheet(a, p, entry, type, id, action, params) {
    var key = p && p.key && KP.db && KP.db.preview && /^[0-9]+$/.test(id) ? p.key + ':' + id : '';
    var ticket = generation;
    function fetchSheet() {
      return requestSheet(a, entry, action, params).then(function (r) {
        if (key && ticket === generation) {
          var clean = summary(r && r.info, a);
          if (clean) KP.db.savePreview(type, key, clean).catch(function () { /* optional under quota */ });
        }
        return r;
      });
    }
    if (!key) return fetchSheet();
    return KP.db.preview(type, key).catch(function () { return null; }).then(function (cached) {
      if (ticket !== generation || !same(a, account()) || (entry.current && !entry.current())) throw new Error('Demande annulée');
      if (cached) {
        entry.fallback = { info: cached.info };
        entry.expires = cached.at + KP.db.previewTTL;
        if (entry.current || blocked(p)) {
          entry.partial = true;
          p.hits++;
          return entry.fallback;
        }
      }
      return fetchSheet();
    });
  }

  function info(type, id, raw, current, automatic) {
    var a = account();
    if (!same(a, cacheAccount)) {
      clearSheets();
      cacheAccount = a;
    }
    var infoCache = sheets[type], limit = type === 'series' ? 24 : 48;
    var k = String(id), entry = infoCache.get(k);
    var p = a && panel(a);
    // OK asks again for a title whose preview failed; its own failure then holds for the whole opening.
    if (entry && entry.retryAt && (Date.now() >= entry.retryAt || (entry.previewed && !current))) entry = null;
    if (entry && entry.partial && ((!current && !blocked(p)) || Date.now() >= entry.expires)) entry = null;
    infoCache.delete(k);
    if (!entry) {
      entry = { current: current, automatic: automatic };
      var action = type === 'vod' ? 'get_vod_info' : 'get_series_info';
      var params = type === 'vod' ? { vod_id: id } : { series_id: id };
      entry.raw = loadSheet(a, p, entry, type, k, action, params)
        .then(function (r) {
          entry.current = null;
          entry.ready = !!r;
          return r || {};
        }, function (e) {
          // A fast failure must not trigger the same request again for the plot.
          entry.previewed = !!entry.current;
          entry.current = null;
          if (e.status) entry.retryAt = Date.now() + 30000;
          else if (infoCache.get(k) === entry) infoCache.delete(k);
          return entry.fallback && same(a, account()) ? entry.fallback : {};
        });
    } else if (entry.current) {
      entry.current = current;
      if (automatic) entry.automatic = true;
      if (!current && entry.start) entry.start();
    } else if (p && entry.ready) p.hits++;
    infoCache.set(k, entry);
    if (infoCache.size > limit) infoCache.delete(infoCache.keys().next().value);
    if (raw) return entry.raw;
    if (!entry.full) entry.full = entry.raw.then(function (r) { return withTmdb(type, r); });
    return entry.full;
  }
  // A panel that gives no TMDB id (the second panel's series): TMDB is searched by title and year, into info.tmdb,
  // so the fiche, OpenSubtitles and the intro skip find the title as before.
  function withTmdb(type, r) {
    var inf = r.info;
    if (!inf || typeof inf !== 'object' || Array.isArray(inf) || KP.xtream.tmdbOf(inf) || !KP.tmdb.enabled()) return r;
    var n = KP.fmt.title(inf.name);
    var year = n.year || String(inf.releaseDate || inf.releasedate || '').slice(0, 4);
    return KP.tmdb.find(type, n.title, /^\d{4}$/.test(year) ? year : '').then(function (t) {
      if (t) inf.tmdb = t;
      return r;
    }, function () { return r; });
  }

  var RAIL = [
    // From two profiles on: the one watching (railWho), alone on top; OK opens « Qui regarde ? ».
    { id: 'who', label: 'Changer de profil', scr: 'profiles', go: function () { push('profiles'); } },
    { id: 'search', label: 'Recherche', icon: 'search', go: function () { section('search'); } },
    { id: 'home', label: 'Accueil', icon: 'home', go: function () { section('home'); } },
    { id: 'discover', label: 'Découvrir', icon: 'discover', go: function () { section('discover'); } },
    { id: 'favorites', label: 'Favoris', icon: 'fav', go: function () { section('favorites'); } },
    { id: 'live', label: 'Direct', icon: 'live', go: function () { section('live'); } },
    { id: 'vod', label: 'Films', icon: 'films', scr: 'catalog', go: function () { section('catalog', { type: 'vod' }); } },
    { id: 'series', label: 'Séries', icon: 'series', scr: 'catalog', go: function () { section('catalog', { type: 'series' }); } },
    // The whole catalogue again, new films and their posters included, with the languages and countries of Réglages;
    // or the films or the series alone, the rest of the catalogue staying as it is (the owner's ask, 2026-12-09).
    { id: 'sync', label: 'Synchroniser', icon: 'sync', go: function () {
      ask('Que synchroniser ?', 'Tout reprend aussi les chaînes. Films ou Séries seuls : plus rapide, le reste du catalogue est gardé.', ['Tout', 'Films', 'Séries'], function (i) {
        if (i >= 0) push('sync', { langs: settings().langs || ['fr'], again: true, types: [null, ['vod'], ['series']][i] });
      });
    } },
    { id: 'settings', label: 'Réglages', icon: 'settings', go: function () { push('settings'); } }
  ];
  // Copy of the app.css rail rules (.rail padding and gap, .ri height, Réglages margin). The puck is placed
  // from them, not from offsetTop: a screen paints before it is in the DOM, and a puck at 0 would slide on first open.
  var RAIL_PX = { pad: 12, item: 64, gap: 8, low: 16 };
  // From two profiles on, the rail shows the one watching.
  function railWho() {
    var P = KP.profiles;
    return P && KP.screens.profiles && P.list().length > 1 ? P.active() : null;
  }
  // The side rail shared by the main sections. key() handles up/down/enter while the rail has focus.
  function rail(active) {
    var cur = 0, who = null, whoSig = '';
    function items() { return who ? RAIL : RAIL.filter(function (r) { return r.id !== 'who'; }); }
    items().forEach(function (r, i) { if (r.id === active) cur = i; });
    // Réglages can add, rename or remove a profile while this screen waits under it: checked on every paint, the
    // button is rewritten only when what it shows changed, and the focus stays on the same entry.
    function syncWho(root) {
      var p = railWho(), sig = p ? [p.id, p.name, p.avatar, p.color].join('|') : '';
      if (sig === whoSig) return;
      var was = items()[cur], btn = root.querySelector('.ri.ri-who');
      who = p;
      whoSig = sig;
      btn.hidden = !p;
      // paint() marks visible entries only: a hidden button would keep an old focus.
      if (!p) btn.classList.remove('focus');
      if (p) {
        var P = KP.profiles;
        btn.setAttribute('aria-label', 'Profil ' + p.name + ', changer de profil');
        btn.innerHTML = '<span class="ri-av" style="' + (p.avatar ? 'background-image:url(' + P.avatarUrl(p.avatar) + ')">' :
          'background-color:' + P.color(p) + '">' + esc(p.name.charAt(0).toUpperCase())) + '</span><span class="rl glass">' + esc(p.name) + '</span>';
      }
      var k = items().indexOf(was);
      cur = k >= 0 ? k : Math.min(cur, items().length - 1);
    }
    // Icons only at rest; with the focus the rail widens over a dark veil and names each section. The profile sits
    // apart in the top-left corner, first in the focus order: ▲ from Recherche reaches it.
    var html = '<div class="rail-veil" aria-hidden="true"></div><button class="ri ri-who glass" hidden></button>' +
      '<nav class="rail glass" aria-label="Navigation principale"><span class="rail-puck"></span>' + RAIL.filter(function (r) { return r.id !== 'who'; }).map(function (r) {
      return '<button class="ri' + (r.id === active ? ' on' : '') + '" aria-label="' + r.label + '">' + KP.icons[r.icon] + '<span class="rl">' + r.label + '</span></button>';
    }).join('') + '</nav>';
    return {
      html: html,
      paint: function (root, focused) {
        syncWho(root);
        // Réglages stands apart at the bottom by RAIL_PX.low; the profile is outside the rail (no puck under it).
        var last = items().length - 1, onWho = !!who && cur === 0;
        focus(root.querySelectorAll('.ri:not([hidden])'), focused ? cur : -1);
        var y = RAIL_PX.pad + Math.max(0, cur - (who ? 1 : 0)) * (RAIL_PX.item + RAIL_PX.gap) + (cur === last ? RAIL_PX.low : 0);
        root.querySelector('.rail-puck').style.transform = 'translateY(' + y + 'px)';
        root.querySelector('.rail').classList.toggle('open', focused);
        root.querySelector('.rail').classList.toggle('on-who', onWho);
        root.querySelector('.rail-veil').classList.toggle('open', focused);
      },
      key: function (act) {
        var list = items(), r = list[cur];
        if (act === 'up') cur = Math.max(0, cur - 1);
        else if (act === 'down') cur = Math.min(list.length - 1, cur + 1);
        else if (act === 'enter') {
          if (r.id === active) return 'leave';
          if (!KP.screens[r.scr || r.id]) toast('L’écran « ' + r.label + ' » arrive bientôt.');
          else r.go();
        } else if (act === 'right') return 'leave';
        return 'stay';
      }
    };
  }

  // Marks items[i] as focused, the others not; returns i.
  function focus(items, i) {
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('focus', k === i);
    return i;
  }

  // Keeps a screen's .clock element on time while the screen is shown; returns the stop function.
  function clock(root) {
    function tick() {
      var el = root.querySelector('.clock'), d = new Date();
      if (el) el.textContent = d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2);
    }
    tick();
    var t = setInterval(tick, 15000);
    return function () { clearInterval(t); };
  }

  // Long enough to read: 3 s plus 40 ms per character, 8 s at most.
  function toastMs(msg, title) { return Math.min(8000, 3000 + 40 * (String(msg || '').length + String(title || '').length)); }
  // toast(msg) or toast(msg, { title, icon, ms }): the notification card; `icon` names a KP.icons entry, `ms` overrides
  // the display time (a reminder stays up long enough to press OK).
  function toast(msg, o) {
    o = o || {};
    var ic = o.icon && KP.icons[o.icon];
    toastEl.innerHTML = (ic ? '<span class="kp-note-ic">' + ic + '</span>' : '') + '<div class="kp-note-tx">' +
      (o.title ? '<div class="kp-note-tl"><b>' + esc(o.title) + '</b><span>maintenant</span></div>' : '') +
      '<div class="kp-note-ms">' + esc(msg) + '</div></div>';
    // The toast is blurred glass in the clock's spot: the clock steps aside so the screen keeps two blurs.
    toastEl.classList.add('on');
    document.body.classList.add('toasting');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('on');
      document.body.classList.remove('toasting');
    }, o.ms || toastMs(msg, o.title));
  }
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl.classList.remove('on');
    document.body.classList.remove('toasting');
  }

  // Colour buttons that open a section from anywhere (red, favourites, depends on the screen). Screens that use a
  // colour key themselves list it in `colors` on their screen object; OWN covers the screens that predate that.
  var COLOR_GO = {
    green: function () { section('search'); },
    yellow: function () { section('live'); },
    blue: function () { push('settings'); }
  };
  var ALL = ['red', 'green', 'yellow', 'blue'];
  var OWN = { login: ALL, langs: ALL, sync: ALL, watch: ALL, trailer: ALL, live: ['red', 'green'] };
  function colorShortcut(top, act) {
    if (!COLOR_GO[act] || !top) return false;
    var own = top.colors || OWN[top.name] || [];
    if (own.indexOf(act) >= 0) return false;
    if (top.name === { green: 'search', yellow: 'live', blue: 'settings' }[act]) return true;
    COLOR_GO[act]();
    return true;
  }

  // OK held repeats keydown. Some remotes never set KeyboardEvent.repeat, others lose the keyup.
  var OK_REPEAT_MS = 700, okAt = 0;
  function okHeld(act, e) {
    var now = Date.now(), again = act === 'enter' && (e.repeat || now - okAt < OK_REPEAT_MS);
    okAt = act === 'enter' ? now : 0;
    return again;
  }
  function onKey(e) {
    var top = stack[stack.length - 1];
    if (KP.sys) KP.sys.touch();
    var typing = document.activeElement && document.activeElement.tagName === 'INPUT';
    if (typing) {
      // The on-screen keyboard owns every key but these: they close it.
      if (e.keyCode === 13 || e.keyCode === IME_DONE || e.keyCode === IME_CANCEL || e.keyCode === KP.keys.CODE.BACK || e.keyCode === 27) {
        e.preventDefault();
        var input = document.activeElement;
        input.blur();
        if (top && top.typed) top.typed(input, e.keyCode !== IME_CANCEL && e.keyCode !== KP.keys.CODE.BACK && e.keyCode !== 27);
      }
      return;
    }
    var act = KP.keys.action(e);
    if (!act || !top) return;
    e.preventDefault();
    var again = okHeld(act, e);
    if (act === 'enter' && KP.ui && KP.ui.busy()) return;    // OK repeats of a hold (ui.js)
    // A question answered by a held OK could come back at once and be answered again, a request each time.
    if (quit) { if (!again) quitKey(act); return; }
    if (colorShortcut(top, act)) return;
    var timing = top.scroll && KP.scroll.enabled() && KP.scroll.arrows(act);
    var start = timing ? performance.now() : 0;
    if (top.scroll) top.scroll.press(act, e);
    if (top.key(act, e, again) === false && act === 'back') back();
    if (timing && top === stack[stack.length - 1]) KP.scroll.sample(start);
  }
  // A held key repeats keydown and ends with one keyup: KP.ui.hold, then the top screen's optional release().
  // A release may come with no matching press (its keydown went to another screen or a question).
  function onKeyUp(e) {
    var top = stack[stack.length - 1], act = KP.keys.action(e);
    if (act === 'enter') okAt = 0;
    if (!act || (document.activeElement && document.activeElement.tagName === 'INPUT')) return;
    if (top && top.scroll) top.scroll.release(act);
    if (KP.ui) KP.ui.release(act);
    if (top && top.release && !quit) top.release(act, e);
  }

  function start() {
    root = document.getElementById('app');
    toastEl = document.getElementById('toast');
    toastEl.classList.add('glass');
    KP.keys.register();
    KP.player.setFit(settings().fit || "auto");
    // A poster that fails to load leaves the gradient and title under it (inline onerror is barred by the CSP).
    document.addEventListener('error', function (e) { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('keyup', onKeyUp);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) KP.player.suspend();
      else { linkBack(); KP.player.restore(); }
    });
    if (self.addEventListener) self.addEventListener('online', linkBack);
    var a = load('account');
    // The hooks run even when the first screen throws; that error still reaches the error log.
    function hooks(meta) {
      try { if (KP.sys) KP.sys.boot(meta); } finally { if (KP.reminders) KP.reminders.start(); }
    }
    KP.db.getMeta().then(function (meta) {
      var P = KP.profiles;
      if (!(a && meta)) { try { show('login'); } finally { hooks(null); } return; }
      function home() {
        try {
          show('home');
          var p = panel(a);
          if (blocked(p)) notice(p);
        } finally { hooks(meta); }
      }
      // "Qui regarde ?" only once a second profile exists; the start-up checks wait for the choice.
      if (P && P.list().length > 1 && KP.screens.profiles) show('profiles', { start: true, done: home });
      else (P ? P.prepare() : Promise.resolve()).then(home, home);
    }, function () {
      try { show('login'); } finally { hooks(null); }
    });
  }

  return {
    load: load, save: save, esc: esc, account: account, settings: settings, liveCountries: liveCountries, setSetting: setSetting, api: api, panelJob: panelJob, serverStats: serverStats,
    guideKey: guideKey, scheduleGuide: scheduleGuide, refused: refused, streamRefused: streamRefused, linkBack: linkBack,
    ask: ask, colorShortcut: colorShortcut, stackNames: function () { return stack.map(function (s) { return s.name; }); }, show: show, push: push, back: back, section: section, position: position, info: info, resetCatalog: resetCatalog, rail: rail, clock: clock, exit: exit, focus: focus, toast: toast, toastMs: toastMs, hideToast: hideToast, start: start
  };
})();
KP.screens = KP.screens || {};
document.addEventListener('DOMContentLoaded', KP.app.start);
