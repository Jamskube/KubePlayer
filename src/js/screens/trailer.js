// The TV tries HD via MediaSource and then HLS via AVPlay. The optional embed needs the owner's HTTPS
// relay for its referrer (error 153 on file://). Neither route opens another application.
KP.screens.trailer = function (arg) {
  'use strict';
  var A = KP.app, P = KP.player, OSD_MS = 4000, READY_MS = 12000, STEP_S = 10;
  var mode = 'search', ids = [], request, offs = [], audioSet = false;
  var hd = null, master = '';
  var relayOrigin = new URL(KP.trailer.relay).origin;

  var el = document.createElement('div');
  el.className = 'scr trailer';
  el.innerHTML =
    '<div class="tr-osd on"><span class="c2 kick">Bande-annonce</span><h1 class="ttl"></h1>' +
    '<p class="c3 tr-hint">Chargement… · Retour pour annuler</p></div>' +
    '<div class="tr-fail glass-menu" hidden><h2>Lecture impossible</h2><p class="c2 tr-why"></p>' +
    '<p class="c3">OK ou Retour pour fermer</p></div>';
  var $ = function (s) { return el.querySelector(s); };
  var frame, osd = $('.tr-osd'), hint = $('.tr-hint');
  var ready = false, playing = false, now = 0, osdTimer = null, readyTimer = null, guard = null, at = 0;
  $('.ttl').textContent = arg.title || '';

  function found(list) {
    if (mode !== 'search') return;
    clearTimeout(readyTimer);
    ids = list;
    if (!ids.length) { A.back(); A.toast('Aucune bande-annonce trouvée pour ce titre.'); return; }
    mode = 'resolve';
    if (!self.webapis || !self.webapis.avplay || !self.AbortController) { fallback(); return; }
    request = new AbortController();
    readyTimer = setTimeout(fallback, 5000);
    KP.trailer.direct(ids[0], request.signal, A.settings().qualityCap).then(function (media) {
      if (mode !== 'resolve') return;
      if (!media) { fallback(); return; }
      clearTimeout(readyTimer);
      mode = 'native';
      master = media.hls;
      document.body.classList.add('video');
      el.classList.add('native');
      offs.push(P.on('error', playbackError), P.on('ended', function () { A.back(); }), P.on('state', function (state) {
        if (state !== 'playing' && state !== 'paused') return;
        clearTimeout(readyTimer);
        ready = true;
        playing = state === 'playing';
        showOsd();
        if (!hd && !audioSet && playing) {
          audioSet = true;
          var tracks = P.getTracks(), index = KP.playerLogic.audioFor(tracks, 'fr');
          if (index >= 0 && KP.playerLogic.activeAudio(tracks) !== index) P.selectTrack('AUDIO', index);
        }
      }));
      if (media.hd) {
        try { hd = KP.trailerHD.create(media.hd, playbackError); } catch (e) { hd = null; }
      }
      playDirect(0);
    }, fallback);
  }
  function playDirect(position) {
    readyTimer = setTimeout(playbackError, hd ? 6000 : READY_MS);
    P.open(hd ? hd.url : master, { seekable: true, retries: 0, trailer: true, start: position });
  }
  function playbackError(err) {
    if (mode !== 'native') return;
    if (!hd) { fallback(); return; }
    var position = (err && err.position) || P.position();
    clearTimeout(readyTimer);
    hd.close();
    hd = null;
    ready = playing = false;
    showOsd();
    playDirect(position);
  }
  function stopDirect() {
    if (request) { request.abort(); request = null; }
    if (!offs.length) return;
    offs.forEach(function (off) { off(); });
    offs = [];
    P.stop();
    if (hd) { hd.close(); hd = null; }
    master = '';
    document.body.classList.remove('video');
    el.classList.remove('native');
  }
  function fallback() {
    if (mode !== 'resolve' && mode !== 'native') return;
    mode = 'choice';
    clearTimeout(readyTimer);
    clearTimeout(osdTimer);
    stopDirect();
    playing = false;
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
    hint.textContent = ready ? 'OK pour ' + (playing ? 'mettre en pause' : 'reprendre') + ' · ◀ ▶ 10 s · Retour pour fermer' :
      'Chargement… · Retour pour annuler';
    osd.classList.add('on');
    clearTimeout(osdTimer);
    if (playing) osdTimer = setTimeout(function () { osd.classList.remove('on'); }, OSD_MS);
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
      var mine = KP.trailer.id(arg.providerId);
      readyTimer = setTimeout(function () { found(mine ? [mine] : []); }, 4000);
      KP.trailer.candidates(arg.kind, arg.tmdbId, arg.providerId).then(found);
    },
    leave: function () {
      mode = 'closed';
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
