// M0 test bench (architecture §8): measures on the TV what the PC cannot tell, before the real screens exist.
// Throwaway: replaced by the app once M0 is done.
var KP = self.KP || (self.KP = {});
KP.m0 = (function () {
  'use strict';

  var T0 = Date.now();
  var FIELDS = ['server', 'user', 'pass', 'pc'];
  var FITS = [['auto', 'Automatique'], ['bars', 'Bandes noires'], ['fill', 'Plein écran étiré']];
  var IME_DONE = 65376, IME_CANCEL = 65385;
  var fitIdx = 0, focusIdx = 0, worker = null, lines = [];
  var report = { info: {}, sync: null, lectures: [] };
  // What is playing: its list lets CH+/CH- walk through the category, and tells which streams fail.
  var cur = null, playT0 = 0;

  function $(id) { return document.getElementById(id); }
  function load(k) { try { return localStorage.getItem('kp.m0.' + k) || ''; } catch (e) { return ''; } }
  function save(k, v) { try { localStorage.setItem('kp.m0.' + k, v); } catch (e) { /* fields are just not remembered */ } }
  function account() { return { server: $('server').value.trim(), user: $('user').value.trim(), pass: $('pass').value }; }

  // Nothing identifying leaves the TV: the user, the password and the host are replaced in every form.
  function redact(s) {
    var a = account(), out = String(s);
    var host = a.server.replace(/^https?:\/\//i, '').replace(/[\/?#].*$/, '');
    [[a.pass, '«mot-de-passe»'], [a.user, '«utilisateur»'], [host, '«serveur»'], [load('resolved').replace(/^https?:\/\//i, ''), '«serveur»']].forEach(function (p) {
      if (!p[0] || p[0].length < 3) return;
      // Raw, URL-encoded, and as JSON.stringify escapes it inside the report.
      [p[0], encodeURIComponent(p[0]), JSON.stringify(p[0]).slice(1, -1)].forEach(function (v) { out = out.split(v).join(p[1]); });
    });
    return out;
  }

  function log(msg) {
    lines.push(((Date.now() - T0) / 1000).toFixed(1) + ' s  ' + redact(msg));
    $('log').textContent = lines.slice(-14).join('\n');
  }
  function status(msg) { $('status').textContent = msg; }

  function mem() {
    var parts = [];
    try { parts.push('libre ' + Math.round(self.tizen.systeminfo.getAvailableMemory() / 1048576) + ' Mo'); } catch (e) { /* not on the TV */ }
    if (self.performance && performance.memory) parts.push('tas JS ' + Math.round(performance.memory.usedJSHeapSize / 1048576) + ' Mo');
    return parts.join(', ') || 'inconnue';
  }

  function info() {
    var w = self.webapis, t = self.tizen, i = report.info, m = /Chrome\/([\d.]+)/.exec(navigator.userAgent);
    i.chromium = m ? m[1] : '?';
    i.userAgent = navigator.userAgent;
    i.webapis = !!w;
    i.avplay = !!(w && w.avplay);
    try { i.modele = w.productinfo.getRealModel ? w.productinfo.getRealModel() : w.productinfo.getModel(); } catch (e) { i.modele = '?'; }
    try { i.firmware = w.productinfo.getFirmware(); } catch (e) { i.firmware = '?'; }
    try { i.tizen = t.systeminfo.getCapability('http://tizen.org/feature/platform.version'); } catch (e) { i.tizen = '?'; }
    try { i.memoireTotaleMo = Math.round(t.systeminfo.getTotalMemory() / 1048576); } catch (e) { i.memoireTotaleMo = '?'; }
    i.ecran = screen.width + '×' + screen.height + ', page ' + innerWidth + '×' + innerHeight + ', ratio ' + devicePixelRatio;
    i.touches = KP.keys.register();
    $('info').textContent = [
      'Chromium ' + i.chromium + ' · Tizen ' + i.tizen + ' · ' + i.modele,
      'webapis : ' + (i.webapis ? 'oui' : 'non') + ' · avplay : ' + (i.avplay ? 'oui' : 'non') + ' · touches : ' + i.touches,
      'Mémoire : ' + i.memoireTotaleMo + ' Mo au total, ' + mem(),
      'Écran : ' + i.ecran
    ].join('\n');
  }

  function focusables() { return Array.prototype.slice.call(document.querySelectorAll('#ui input, #ui button')); }
  function paint() {
    focusables().forEach(function (el, i) { el.classList.toggle('focus', i === focusIdx); });
  }

  function sync() {
    var a = account();
    if (!a.server || !a.user) { log('Renseignez le serveur et l’utilisateur.'); return; }
    if (worker) worker.terminate();
    var t0 = Date.now();
    log('Synchronisation français + anglais… mémoire : ' + mem());
    worker = new Worker('js/sync-worker.js');
    worker.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === 'progress') { status(m.label + (m.parts ? ' ' + m.part + ' / ' + m.parts : '')); return; }
      worker.terminate();
      worker = null;
      var s = (Date.now() - t0) / 1000;
      if (m.type === 'done') {
        save('resolved', m.server);
        report.sync = { secondes: s, titres: m.counts, memoireApres: mem() };
        log('Synchro faite en ' + s.toFixed(1) + ' s : ' + m.counts.live + ' chaînes, ' + m.counts.vod + ' films, ' + m.counts.series + ' séries. Mémoire : ' + mem());
        status('Catalogue prêt');
      } else {
        report.sync = { secondes: s, erreur: m.reason + ' : ' + m.message };
        log('Échec de la synchro après ' + s.toFixed(1) + ' s : ' + m.message);
        status('');
      }
    };
    worker.onerror = function (e) { log('Erreur du worker : ' + (e.message || 'inconnue')); };
    worker.postMessage({ account: a, langs: ['fr', 'en'] });
  }

  function streamAccount() {
    var a = account();
    return { server: load('resolved') || KP.xtream.normalizeServer(a.server)[0], user: a.user, pass: a.pass };
  }

  // The first category matching `want` (else the first one), with its items.
  function pick(type, want) {
    return KP.db.getCats(type).then(function (cats) {
      var c = cats.filter(want)[0] || cats[0];
      if (!c) throw new Error('catalogue vide : synchronisez d’abord');
      return KP.db.getItems(type, c.id).then(function (items) { return { cat: c, items: items }; });
    });
  }

  function playAt(i) {
    var it = cur.items[(i + cur.items.length) % cur.items.length];
    cur.idx = cur.items.indexOf(it);
    cur.title = it.name;
    var kind = cur.type === 'live' ? 'live' : 'movie';
    var url = KP.xtream.streamUrl(streamAccount(), kind, it.id, cur.ext || it.ext);
    playT0 = Date.now();
    log('Lecture : ' + it.name + ' · ' + url);
    document.body.className = 'playing';
    hud();
    KP.player.open(url, { seekable: cur.type !== 'live' });
  }

  function start(type, want, ext) {
    pick(type, want).then(function (r) {
      // Panels insert fake channels like "##### GENERAL #####" as section headers; they never play.
      var items = r.items.filter(function (it) { return !/#{3,}|={3,}|-{4,}|\*{3,}/.test(it.name); });
      if (!items.length) throw new Error('catégorie vide');
      cur = { type: type, cat: r.cat.name, items: items, idx: 0, ext: ext };
      playAt(0);
    }).catch(function (e) { log(e.message); });
  }

  function stopPlaying() {
    KP.player.stop();
    document.body.className = '';
    playT0 = 0;
  }

  function hud() {
    if (!cur) return;
    var pos = KP.player.position(), dur = KP.player.duration();
    function t(ms) { var s = Math.floor(ms / 1000); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
    $('hudText').textContent = cur.title + '  ·  ' + cur.cat + ' (' + (cur.idx + 1) + '/' + cur.items.length + ')\n' +
      KP.player.state() + '  ·  format ' + FITS[fitIdx][1] + (dur > 0 ? '  ·  ' + t(pos) + ' / ' + t(dur) : '');
  }

  function setFit(i) {
    fitIdx = i;
    var got = KP.player.setFit(FITS[i][0]);
    $('fit').textContent = 'Format d’image : ' + FITS[i][1];
    log('Format demandé ' + FITS[i][1] + ', appliqué : ' + (got || 'refusé'));
    hud();
  }

  function sendReport() {
    var pc = $('pc').value.trim().replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
    if (!pc) { log('Renseignez l’adresse du PC (par exemple 192.168.1.20:8780).'); return; }
    report.journal = lines.slice();
    report.memoireFin = mem();
    // text/plain keeps it a simple request: no CORS preflight for the PC to answer.
    fetch('http://' + pc + '/report', { method: 'POST', body: redact(JSON.stringify(report, null, 1)) }).then(function (r) {
      log(r.ok ? 'Rapport envoyé au PC.' : 'Le PC a répondu HTTP ' + r.status);
    }, function () { log('PC injoignable : vérifiez l’adresse, et que le serveur de démo tourne sur le PC.'); });
  }

  // Tells apart a wrong address, a CORS refusal, and a refusal only inside workers (where the sync runs).
  function netTest() {
    var a = account(), cands = KP.xtream.normalizeServer(a.server);
    if (!cands.length) { log('Renseignez le serveur.'); return; }
    log('Adresses essayées : ' + cands.join('  |  '));
    cands.forEach(function (base) {
      var u = base + '/player_api.php?username=' + encodeURIComponent(a.user) + '&password=' + encodeURIComponent(a.pass);
      var tag = /^https/i.test(base) ? '[https] ' : '[http] ';
      fetch(u, { cache: 'no-store' }).then(function (r) { log(tag + 'page fetch → HTTP ' + r.status); },
        function (err) { log(tag + 'page fetch → ' + err.name + ' : ' + err.message); });
      var x = new XMLHttpRequest();
      x.open('GET', u);
      x.onload = function () { log(tag + 'page XHR → HTTP ' + x.status + ', ' + x.responseText.length + ' caractères'); };
      x.onerror = function () { log(tag + 'page XHR → erreur réseau'); };
      x.send();
      var w = new Worker('js/m0-net-worker.js');
      w.onmessage = function (e) { log(tag + e.data); };
      w.onerror = function (e) { log(tag + 'worker impossible : ' + (e.message || '?')); };
      w.postMessage({ url: u });
    });
  }

  var ACTIONS = {
    net: netTest,
    sync: sync,
    liveTs: function () { start('live', function (c) { return c.country === 'France'; }, 'ts'); },
    liveM3u8: function () { start('live', function (c) { return c.country === 'France'; }, 'm3u8'); },
    film: function () { start('vod', function (c) { return c.name === 'Nouveautés'; }, ''); },
    fit: function () { setFit((fitIdx + 1) % FITS.length); },
    report: sendReport,
    demo: function () {
      var pc = $('pc').value.trim();
      if (!pc) { log('Renseignez d’abord l’adresse du PC.'); return; }
      $('server').value = 'http://' + pc.replace(/^https?:\/\//i, '');
      $('user').value = 'demo';
      $('pass').value = 'demo';
      FIELDS.forEach(function (k) { save(k, $(k).value); });
      save('resolved', '');
      log('Serveur de démo du PC sélectionné.');
    },
    clear: function () { KP.db.clearAll().then(function () { log('Catalogue effacé.'); }, function (e) { log('Effacement impossible : ' + e.message); }); }
  };

  function onPlayerKey(act) {
    if (act === 'back' || act === 'stop') { stopPlaying(); log('Lecture arrêtée.'); return; }
    if (act === 'red') return setFit(0);
    if (act === 'green') return setFit(1);
    if (act === 'yellow') return setFit(2);
    if (act === 'chUp' || act === 'chDown') return playAt(cur.idx + (act === 'chUp' ? 1 : -1));
    if (act === 'left' || act === 'right') return KP.player.seek(KP.player.position() + (act === 'right' ? 30000 : -30000));
    if (act === 'playPause') return KP.player.state() === 'paused' ? KP.player.resume() : KP.player.pause();
    if (act === 'play') return KP.player.resume();
    if (act === 'pause') return KP.player.pause();
    if (act === 'info') log('Pistes : ' + JSON.stringify(KP.player.getTracks()));
  }

  function onMenuKey(act) {
    var els = focusables(), el = els[focusIdx];
    if (act === 'up' || act === 'down') {
      focusIdx = (focusIdx + (act === 'down' ? 1 : -1) + els.length) % els.length;
      paint();
    } else if (act === 'left' || act === 'right') {
      // Inputs are column 1, buttons column 2: left/right jumps between the two.
      var inputs = els.filter(function (x) { return x.tagName === 'INPUT'; }).length;
      focusIdx = act === 'right' ? Math.max(focusIdx, inputs) : Math.min(focusIdx, inputs - 1);
      paint();
    } else if (act === 'enter') {
      if (el.tagName === 'INPUT') el.focus();
      else if (ACTIONS[el.getAttribute('data-act')]) ACTIONS[el.getAttribute('data-act')]();
    } else if (act === 'back') {
      try { self.tizen.application.getCurrentApplication().exit(); } catch (e) { /* not on the TV */ }
    }
  }

  function onKey(e) {
    var el = document.activeElement;
    // While a field is edited, the keyboard owns the keys; Enter or the IME's Done/Cancel give them back.
    if (el && el.tagName === 'INPUT') {
      if (e.keyCode === 13 || e.keyCode === IME_DONE || e.keyCode === IME_CANCEL) {
        save(el.id, el.value);
        el.blur();
        e.preventDefault();
      }
      return;
    }
    var act = KP.keys.action(e);
    if (!act) return;
    e.preventDefault();
    if (document.body.className === 'playing') onPlayerKey(act);
    else onMenuKey(act);
  }

  function init() {
    FIELDS.forEach(function (k) {
      $(k).value = load(k);
      $(k).addEventListener('change', function () { save(k, $(k).value); });
    });
    info();
    paint();
    document.addEventListener('keydown', onKey);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) KP.player.suspend(); else KP.player.restore();
    });
    KP.player.on('state', function (s) {
      hud();
      if (s !== 'playing' || !playT0) return;
      var sec = (Date.now() - playT0) / 1000;
      playT0 = 0;
      report.lectures.push({ titre: cur.title, type: cur.type, extension: cur.ext || cur.items[cur.idx].ext, secondes: sec, format: FITS[fitIdx][0] });
      log('Lecture lancée en ' + sec.toFixed(1) + ' s');
    });
    KP.player.on('time', hud);
    KP.player.on('error', function (e) {
      report.lectures.push({ titre: cur && cur.title, type: cur && cur.type, erreur: e.code });
      log('Erreur de lecture : ' + e.code + ' (' + e.message + ')');
      document.body.className = '';
    });
    log('Prêt.');
  }

  init();
  return { redact: redact };
})();
