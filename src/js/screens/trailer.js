// TV playback stays on one fixed HD track. The desktop preview retains the optional YouTube relay.
KP.screens.trailer = function (arg) {
  'use strict';
  var A = KP.app, P = KP.player, OSD_MS = 4000, READY_MS = 12000, STEP_S = 10;
  var mode = 'search', ids = [], request, offs = [], hd = null;
  var height = 0, MAX_LOOKUPS = 6, PREPARE_MS = 6000, LOOKUP_MS = 10000, HD_READY_MS = 19000, START_MS = 26000, RETRY_MS = 650;
  var relayOrigin = new URL(KP.trailer.relay).origin;

  var el = document.createElement('div');
  el.className = 'scr trailer';
  el.innerHTML =
    '<div class="wait tr-wait" role="status">' + KP.ui.waitMessage('Chargement') + '</div>' +
    '<div class="tr-osd on"><span class="c2 kick">Bande-annonce</span><h1 class="ttl"></h1>' +
    '<p class="c3 tr-hint">Retour pour annuler</p></div>' +
    '<div class="tr-fail glass-menu" hidden><h2>Lecture impossible</h2><p class="c2 tr-why"></p>' +
    '<p class="c3">OK ou Retour pour fermer</p></div>';
  var $ = function (s) { return el.querySelector(s); };
  var frame, osd = $('.tr-osd'), hint = $('.tr-hint'), loader = $('.tr-wait');
  var ready = false, playing = false, now = 0, osdTimer = null, readyTimer = null, guard = null, at = 0;
  $('.ttl').textContent = arg.title || '';

  function found(list) {
    if (mode !== 'search') return;
    clearTimeout(readyTimer);
    ids = list;
    if (!ids.length) { A.back(); A.toast('Aucune bande-annonce trouvée pour ce titre.'); return; }
    if (!self.tizen && !(self.webapis && self.webapis.avplay)) { desktopChoice(); return; }
    resolve(0, 0);
  }

  // Share one deadline and one silent retry across candidate changes. Manual retry starts afresh.
  function resolve(index, position, attempt) {
    attempt = attempt || { until: Date.now() + START_MS, retried: false, count: 0, skip: [] };
    function remaining() { return Math.max(0, attempt.until - Date.now()); }
    function nextClip(i) {
      while (i < ids.length && attempt.skip[i]) i++;
      return i < ids.length && attempt.count < MAX_LOOKUPS ? i : -1;
    }
    function transient() { unavailable({ retryable: true }); }
    mode = 'resolve';
    ready = playing = false;
    if (!position) height = 0;
    showOsd();
    if (!self.AbortController || !remaining()) { unavailable(); return; }
    request = new AbortController();
    var signal = request.signal;
    attempt.count++;
    // Leave enough time to open an already usable 720p pair when another lookup stalls.
    var lookupMs = Math.min(LOOKUP_MS, remaining() - (attempt.reserve ? PREPARE_MS : 0));
    readyTimer = setTimeout(transient, Math.max(0, lookupMs));
    KP.trailer.direct(ids[index], signal).then(function (media) {
      if (signal.aborted || mode !== 'resolve') return;
      clearTimeout(readyTimer);
      if (!remaining() || !media || media.retryable !== undefined) { unavailable(media); return; }
      // A manual resume never changes clips or silently drops the resolution.
      if (position) {
        var same = height === 720 ? media.reserve || media.hd : media.hd;
        if (same) play(same);
        else unavailable({ noPair: true });
        return;
      }
      if (media.hd) { play(media.hd); return; }
      if (media.skip) {
        attempt.skip[index] = true;
        if (attempt.reserve && attempt.reserve.index === index) attempt.reserve = null;
      } else if (media.reserve && !attempt.reserve) attempt.reserve = { index: index, pair: media.reserve };
      var next = nextClip(index + 1);
      if (next >= 0 && (!attempt.reserve || remaining() > 8000)) {
        request.abort();
        resolve(next, 0, attempt);
      } else unavailable({ retryable: !!self.MediaSource, noPair: true });
    }, function () { if (mode === 'resolve') transient(); });

    function play(pair) {
      height = pair[0].height;
      attempt.reserve = null;
      mode = 'native';
      showOsd();
      try { hd = KP.trailerHD.create(pair, unavailable, P.position); } catch (e) { transient(); return; }
      document.body.classList.add('video');
      el.classList.add('native');
      offs.push(P.on('error', unavailable), P.on('ended', function () { A.back(); }), P.on('state', function (state) {
        if (state === 'buffering') { showOsd(); return; }
        if (state !== 'playing' && state !== 'paused') return;
        clearTimeout(readyTimer);
        ready = true;
        playing = state === 'playing';
        showOsd();
      }));
      readyTimer = setTimeout(transient, Math.min(HD_READY_MS, remaining()));
      try { P.open(hd.url, { seekable: true, retries: 0, trailer: true, trailerHeight: height, videoHost: el, start: position }); }
      catch (e) { transient(); }
    }

    function unavailable(err) {
      if ((signal && signal.aborted) || (mode !== 'native' && mode !== 'resolve')) return;
      var resume = ready ? (err && err.position) || P.position() || position : position;
      // 'playing' can precede the first frame. Reopen a fresh decoder only while still at zero.
      var localError = err && /^PLAYER_ERROR_(CONNECTION_FAILED|TIMEOUT|PLAY|NOT_SUPPORTED_FORMAT)$/.test(err.code);
      var recoverable = localError || (err && err.retryable === true);
      // On instant failures allow a cold decoder to settle. Don't add this delay to a normal start.
      var elapsed = START_MS - remaining();
      var delay = Math.max(RETRY_MS, 2000 - elapsed);
      var first = nextClip(0);
      var retry = !resume && !position && recoverable && !attempt.retried && first >= 0 &&
        remaining() >= delay + (attempt.reserve ? 8000 : 2000);
      // Only use the best 720p pair after the Full HD search. Never overrule a refusal.
      if (!retry && recoverable && mode === 'resolve' && attempt.reserve && remaining()) {
        clearTimeout(readyTimer);
        request.abort();
        request = new AbortController();
        signal = request.signal;
        index = attempt.reserve.index;
        play(attempt.reserve.pair);
        return;
      }
      var http = err && Number(err.http);
      var stage = mode === 'resolve' ? 'recherche' : 'lecture';
      var cause = http ? 'HTTP ' + http : err && err.noPair ? 'pistes HD absentes' :
        localError ? 'décodeur' : recoverable ? 'chargement interrompu' : 'source indisponible';
      mode = 'choice';
      clearTimeout(readyTimer);
      clearTimeout(osdTimer);
      stopDirect();
      ready = playing = false;
      if (retry) {
        attempt.retried = true;
        mode = 'retry';
        showOsd();
        readyTimer = setTimeout(function () {
          // Match the manual button: re-evaluate the original list, not just the last fallback.
          if (mode === 'retry') resolve(first, 0, attempt);
        }, delay);
        return;
      }
      if (KP.errlog) KP.errlog.record('Bande-annonce · ' + stage + ' · ' + cause +
        (attempt.retried ? ' · après relance' : '') + ' · ' + elapsed + ' ms');
      loader.hidden = true;
      osd.classList.remove('on');
      var why = http === 403 || http === 401 ? 'Accès à la bande-annonce refusé (HTTP ' + http + ').' :
        http === 429 ? 'Trop de demandes. Réessayez plus tard (HTTP 429).' :
        err && err.noPair ? 'Aucune piste 1080p ou 720p compatible pour cette bande-annonce.' :
        'La bande-annonce n’a pas pu démarrer en HD.';
      A.ask(resume ? 'Lecture interrompue' : 'Chargement impossible',
        resume ? 'Réessayer pour reprendre en ' + height + 'p au même endroit.' : why,
        ['Réessayer', 'Retour'], function (answer) {
          if (mode !== 'choice') return;
          if (answer === 0) resolve(resume ? index : 0, resume);
          else A.back();
        });
    }
  }

  function stopDirect() {
    if (request) { request.abort(); request = null; }
    if (!offs.length) return;
    offs.forEach(function (off) { off(); });
    offs = [];
    P.stop();
    if (hd) { hd.close(); hd = null; }
    document.body.classList.remove('video');
    el.classList.remove('native');
  }

  function desktopChoice() {
    mode = 'choice';
    loader.hidden = true;
    osd.classList.remove('on');
    A.ask('Lecture directe indisponible', 'Le lecteur YouTube peut afficher des publicités. La vidéo restera dans KubePlayer.',
      ['Retour', 'Lire avec YouTube'], function (answer) {
        if (mode !== 'choice') return;
        if (answer === 1) embed(); else A.back();
      });
  }
  function embed() {
    mode = 'embed';
    frame = document.createElement('iframe');
    frame.className = 'yt';
    frame.tabIndex = -1;
    frame.setAttribute('allow', 'autoplay; encrypted-media');
    el.insertBefore(frame, osd);
    self.addEventListener('message', onMessage);
    load(0);
    // The remote reaches the app only while focus is outside the frame.
    guard = setInterval(function () { if (document.activeElement === frame) { frame.blur(); self.focus(); } }, 500);
    showOsd();
  }
  function send(func, args) {
    try { frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), relayOrigin); } catch (e) { /* frame gone */ }
  }
  function load(i) {
    at = i;
    ready = false;
    clearTimeout(readyTimer);
    readyTimer = setTimeout(function () { if (!ready) fail('YouTube ne répond pas.'); }, READY_MS);
    frame.src = KP.trailer.relay + '?v=' + encodeURIComponent(ids[i]);
  }
  function showOsd() {
    var buffering = mode === 'native' && P.state() === 'buffering';
    loader.hidden = ready || mode === 'embed';
    var label = mode === 'native' && height ? height + 'p · ' : '';
    hint.textContent = label + (ready && !buffering ? 'OK pour ' + (playing ? 'mettre en pause' : 'reprendre') +
      ' · ◀ ▶ 10 s · Retour pour fermer' : loader.hidden ? 'Chargement… · Retour pour annuler' : 'Retour pour annuler');
    osd.classList.add('on');
    clearTimeout(osdTimer);
    if (playing && !buffering) osdTimer = setTimeout(function () { osd.classList.remove('on'); }, OSD_MS);
  }
  function fail(why) {
    if (mode !== 'embed') return;
    mode = 'failed';
    clearTimeout(readyTimer);
    frame.src = 'about:blank';
    osd.classList.remove('on');
    $('.tr-why').textContent = why;
    $('.tr-fail').hidden = false;
  }

  // Embed error codes: 2 bad id, 5 HTML5 error, 100 removed or private, 101/150 embedding refused by the owner,
  // 153 no referrer (relay page missing, or served without one).
  function onMessage(e) {
    if (mode !== 'embed' || e.origin !== relayOrigin || e.source !== frame.contentWindow) return;
    var m;
    try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (!m || !m.event) return;
    if (m.event === 'onReady') { ready = true; clearTimeout(readyTimer); send('unMute'); send('playVideo'); }
    else if (m.event === 'onError') {
      var code = Number(m.info);
      // 153 is the relay itself: every other id would fail the same way.
      if (code !== 153 && at + 1 < ids.length) { load(at + 1); return; }
      fail(code === 100 ? 'Cette vidéo n’existe plus sur YouTube.' :
        code === 101 || code === 150 ? 'Son auteur n’autorise sa lecture que sur YouTube.' :
        'YouTube refuse de la lire dans cette application (code ' + code + ').');
    } else if (m.event === 'infoDelivery' && m.info) {
      if (typeof m.info.currentTime === 'number') now = m.info.currentTime;
      if (typeof m.info.playerState === 'number') {
        ready = true;
        clearTimeout(readyTimer);
        var was = playing;
        playing = m.info.playerState === 1;
        if (m.info.playerState === 0) A.back();
        else if (was !== playing) showOsd();
      }
    }
  }

  return {
    el: el,
    enter: function () {
      // Returning from e.g. a live reminder must not restart an abandoned trailer.
      if (mode === 'closed') { A.back(); return; }
      showOsd();
      var mine = KP.trailer.id(arg.providerId);
      readyTimer = setTimeout(function () { found(mine ? [mine] : []); }, 4000);
      KP.trailer.candidates(arg.kind, arg.tmdbId, arg.providerId).then(found);
    },
    leave: function () {
      mode = 'closed';
      loader.hidden = true;
      stopDirect();
      self.removeEventListener('message', onMessage);
      clearTimeout(osdTimer);
      clearTimeout(readyTimer);
      clearInterval(guard);
      if (frame) frame.src = 'about:blank';
    },
    key: function (act) {
      if (act === 'back' || act === 'stop') { A.back(); return true; }
      if (mode === 'failed' && act === 'enter') { A.back(); return true; }
      if (!ready || (mode !== 'native' && mode !== 'embed')) return true;
      var native = mode === 'native';
      if (act === 'enter' || act === 'playPause') act = playing ? 'pause' : 'play';
      if (act === 'play') { if (native) P.resume(); else send('playVideo'); }
      else if (act === 'pause') { if (native) P.pause(); else send('pauseVideo'); }
      else if (act === 'left' || act === 'rewind' || act === 'right' || act === 'fastForward') {
        var delta = act === 'left' || act === 'rewind' ? -STEP_S : STEP_S;
        if (native) P.seek(Math.max(0, Math.min(P.position() + delta * 1000, P.duration() || Infinity)));
        else send('seekTo', [Math.max(0, now + delta), true]);
      }
      showOsd();
      return true;
    }
  };
};
