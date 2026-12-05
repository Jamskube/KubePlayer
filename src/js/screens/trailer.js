// Bande-annonce inside the app: YouTube's own embed player, driven by postMessage (no remote script runs in the
// app's page). arg: { ids: YouTube ids, best first, title }.
// On the TV the app runs from file:// and YouTube refuses an embed without a referrer (error 153, measured on
// 2026-11-23), so the player sits inside the owner's https relay page (tools/trailer-relay, KP.trailer.relay),
// which passes messages both ways. When YouTube refuses a video the next id plays; after the last, OK hands over to the YouTube app.
KP.screens.trailer = function (arg) {
  'use strict';
  var A = KP.app, OSD_MS = 4000, READY_MS = 12000, STEP_S = 10;

  var el = document.createElement('div');
  el.className = 'scr trailer';
  el.innerHTML =
    '<iframe class="yt" tabindex="-1" allow="autoplay; encrypted-media" src="about:blank"></iframe>' +
    '<div class="tr-osd on"><span class="c2 kick">Bande-annonce</span><h1 class="ttl"></h1>' +
    '<p class="c3 tr-hint">OK : pause · ◀ ▶ : 10 s · ▲ : ouvrir dans YouTube (publicité passable) · Retour : fermer</p></div>' +
    '<div class="tr-fail glass-menu" hidden><h2>Lecture impossible ici</h2><p class="c2 tr-why"></p>' +
    '<p class="c3">OK : ouvrir dans l’application YouTube · Retour : fermer</p></div>';
  var $ = function (s) { return el.querySelector(s); };
  var frame = $('.yt'), osd = $('.tr-osd');
  var ready = false, failed = false, playing = false, now = 0, osdTimer = null, readyTimer = null, guard = null, at = 0;
  $('.ttl').textContent = arg.title || '';

  function send(func, args) {
    try { frame.contentWindow.postMessage(JSON.stringify({ event: 'command', func: func, args: args || [] }), '*'); } catch (e) { /* frame gone */ }
  }
  function load(i) {
    at = i;
    ready = false;
    clearTimeout(readyTimer);
    readyTimer = setTimeout(function () { if (!ready) fail('YouTube ne répond pas.'); }, READY_MS);
    frame.src = KP.trailer.relay + '?v=' + encodeURIComponent(arg.ids[i]);
  }
  function showOsd() {
    osd.classList.add('on');
    clearTimeout(osdTimer);
    if (playing) osdTimer = setTimeout(function () { osd.classList.remove('on'); }, OSD_MS);
  }
  function fail(why) {
    if (failed) return;
    failed = true;
    clearTimeout(readyTimer);
    frame.src = 'about:blank';
    osd.classList.remove('on');
    $('.tr-why').textContent = why;
    $('.tr-fail').hidden = false;
  }

  // Embed error codes: 2 bad id, 5 HTML5 error, 100 removed or private, 101/150 embedding refused by the owner,
  // 153 no referrer (relay page missing, or served without one).
  function onMessage(e) {
    if (e.source !== frame.contentWindow) return;
    var m;
    try { m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
    if (!m || !m.event) return;
    if (m.event === 'onReady') { ready = true; clearTimeout(readyTimer); send('unMute'); send('playVideo'); }
    else if (m.event === 'onError') {
      var code = Number(m.info);
      // 153 is the relay itself: every other id would fail the same way.
      if (code !== 153 && at + 1 < arg.ids.length) { load(at + 1); return; }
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
      self.addEventListener('message', onMessage);
      load(0);
      // Keys reach the app only while focus is on its own page, never inside the frame.
      guard = setInterval(function () { if (document.activeElement === frame) { frame.blur(); self.focus(); } }, 500);
      showOsd();
    },
    leave: function () {
      self.removeEventListener('message', onMessage);
      clearTimeout(osdTimer);
      clearTimeout(readyTimer);
      clearInterval(guard);
      frame.src = 'about:blank';
    },
    key: function (act) {
      if (act === 'back' || act === 'stop') { A.back(); return true; }
      if (failed) {
        if (act === 'enter') { A.back(); KP.trailer.open(arg.ids[at], A.toast); }
        return true;
      }
      // YouTube now shows ads in embeds, and their « Passer l'annonce » sits inside YouTube's frame, out of the
      // remote's reach (2026-12-05): ▲ hands the trailer over to the TV's YouTube app (TizenTube first), where it is.
      if (act === 'up') { A.back(); KP.trailer.open(arg.ids[at], A.toast); return true; }
      if (act === 'enter' || act === 'playPause') send(playing ? 'pauseVideo' : 'playVideo');
      else if (act === 'play') send('playVideo');
      else if (act === 'pause') send('pauseVideo');
      else if (act === 'left' || act === 'rewind') send('seekTo', [Math.max(0, now - STEP_S), true]);
      else if (act === 'right' || act === 'fastForward') send('seekTo', [now + STEP_S, true]);
      showOsd();
      return true;
    }
  };
};
