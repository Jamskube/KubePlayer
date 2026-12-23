// Only a manifest and recently visible stations live on the UI thread.
var KP = self.KP || (self.KP = {});
KP.xmltv = (function () {
  'use strict';
  var PERIOD = 12 * 3600000, ROWS = 24;
  var state = null, job = null, listeners = new Set(), timer = null;

  function cancel() { if (job) job.stop(); }
  function reset() { cancel(); job = null; state = null; }
  function session() {
    var owner = KP.app.guideKey();
    if (state && state.owner === owner) return state;
    reset();
    var s = state = { owner: owner, rows: new Map(), head: null, due: 0, error: '' };
    var last = KP.app.load('xmlAttempt.' + owner, true);
    if (last > 0 && last <= Date.now()) s.due = last + PERIOD;
    s.ready = KP.db.guideHead().then(function (h) {
      if (h && h.owner === owner && h.at <= Date.now()) {
        s.head = h;
        s.due = Math.max(s.due, h.at + PERIOD);
      }
    }).catch(function () { /* guide is optional */ });
    return s;
  }

  function download(s, manual) {
    var w, release, deadline, done;
    var active = job = { stop: function () { finish({ error: 'cancel' }); } };
    var result = new Promise(function (resolve) { done = resolve; });
    function current() { return job === active && state === s; }
    function finish(m) {
      if (job !== active || active.finished) return;
      active.finished = true;
      clearTimeout(deadline);
      if (w) w.terminate();
      if (release) release(m);
      done(m);
    }
    function send(a) {
      return new Promise(function (resolve) {
        release = resolve;
        KP.app.save('xmlAttempt.' + s.owner, Date.now(), true);
        s.due = Date.now() + PERIOD;
        clearTimeout(deadline);
        // Until the headers: some panels build the whole file first. The queue does not wait for it.
        deadline = setTimeout(active.stop, 60000);
        w.postMessage({ account: a });
      });
    }
    try {
      w = new Worker('js/xmltv-worker.js');
      deadline = setTimeout(active.stop, 30000);
      w.onerror = function (e) { e.preventDefault(); finish({ error: 'guide' }); };
      w.onmessage = function (e) {
        var m = e.data;
        if (m.ready) {
          KP.app.scheduleGuide(s.owner, function () { return current() && !active.finished; }, send).then(function (sent) {
            if (!sent) finish({ error: 'pause' });
          }, active.stop);
        } else if (m.downloading) {
          clearTimeout(deadline);
          deadline = setTimeout(active.stop, 150000);
          release(m);
          release = null;
        } else finish(m);
      };
      w.postMessage({ owner: s.owner });
    } catch (e) { finish({ error: 'guide' }); }

    active.result = result.then(async function (m) {
      if (!current()) return false;
      if (!m.updated) {
        s.error = m.status ? 'HTTP ' + m.status : m.error;
        s.due = Math.max(s.due, Date.now() + 60000);
        return false;
      }
      var h = await KP.db.guideHead();
      if (!current() || !h || h.owner !== s.owner) return false;
      var replace = manual || !!s.head || !!s.error;
      s.head = h;
      s.error = '';
      s.rows.clear();
      if (replace) {
        KP.liveEpg.clear();
        listeners.forEach(function (fn) { fn(); });
      }
      return true;
    }).catch(function () { return false; }).then(function (ok) {
      if (job === active) job = null;
      return ok;
    });
    return active.result;
  }

  async function ensure(s, manual) {
    await s.ready;
    if (s !== state || !s.owner) return false;
    if (job) return job.result;
    if (!manual && (Date.now() < s.due || document.hidden)) return false;
    var stats = KP.app.serverStats && KP.app.serverStats();
    if (stats && stats.status) { s.error = 'HTTP ' + stats.status; return false; }
    return download(s, manual);
  }

  function row(s, slot, off) {
    var k = slot + ':' + off, cached = s.rows.get(k);
    if (cached) s.rows.delete(k);
    else {
      cached = KP.db.guideRow(s.head.at, slot).then(function (bytes) {
        if (!bytes) return [];
        return JSON.parse(new TextDecoder().decode(bytes)).map(function (e) {
          return { start: e[0] * 1000 + off, end: e[1] * 1000 + off, title: e[2], desc: e[3] || '', arch: false };
        });
      }).catch(function () { s.rows.delete(k); return []; });
    }
    s.rows.set(k, cached);
    if (s.rows.size > ROWS) s.rows.delete(s.rows.keys().next().value);
    return cached;
  }

  async function get(ch, off, current) {
    var s = session();
    await s.ready;
    var pending = ensure(s, false);
    // A cached station is readable throughout an update. Only a cold start waits.
    if (!s.head || s.head.until + off <= Date.now()) await pending;
    if (s !== state || !s.head || s.head.until + off <= Date.now() || (current && !current())) return [];
    var n = KP.xmlKey.name(ch.name);
    if (KP.xmlKey.shifted(n)) return [];
    var h = s.head, slot = h.names[n];
    if (!Number.isInteger(slot)) slot = h.ids[KP.xmlKey.id(ch.epgId)];
    if (!Number.isInteger(slot)) return [];
    var list = await row(s, slot, off);
    return s === state && list.length && list[list.length - 1].end > Date.now() ? list : [];
  }

  function watch(fn) {
    listeners.add(fn);
    if (!timer) timer = setInterval(function () { if (!document.hidden) ensure(session(), false); }, 60000);
    return function () {
      listeners.delete(fn);
      if (!listeners.size) { clearInterval(timer); timer = null; }
    };
  }
  function status() {
    var s = session(), h = s.head;
    if (job) return 'Actualisation du guide en cours…';
    var note = h ? h.stations + ' grilles · ' + new Date(h.at).toLocaleString('fr-FR') : 'Mise à jour automatique dans Direct toutes les 12 h.';
    if (h && h.until <= Date.now()) note = 'Guide expiré · ' + note;
    if (!s.error) return note;
    var reason = { pause: 'Serveur en pause', quota: 'Stockage insuffisant', catalogue: 'Synchronisez les chaînes', cancel: 'Mise à jour interrompue' };
    return (reason[s.error] || (s.error === 'HTTP 404' ? 'Ce fournisseur ne propose pas de guide' :
      'Guide indisponible' + (s.error === 'guide' ? '' : ' (' + s.error + ')'))) + (h ? ' · ' + note : '');
  }

  return { get: get, watch: watch, reset: reset, cancel: cancel, status: status,
    ready: function () { return session().ready; }, refresh: function () { return ensure(session(), true); } };
})();
