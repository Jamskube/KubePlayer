// Generation-token guard adapted from chouette-tv (MIT), suspend-state rule and avplay surface from OpenIPTV (MIT): see NOTICE.md.
var KP = self.KP || (self.KP = {});
KP.player = (function () {
  'use strict';

  // STALL_MS: playhead still while playing; BUFFERING_MS: avplay refilling that never ends (it usually recovers
  // alone, and reopening shows black); OPEN_MS: a reopen that never answers.
  var ZAP_MS = 300, TICK_MS = 1000, STALL_MS = 15000, BUFFERING_MS = 30000, OPEN_MS = 20000;
  // Reconnect waits: a one-connection provider still counts the stream just closed for a few seconds and refuses
  // a reopen at once (APL-TV, MIT, player.js). Live tries 6 times (about a minute), VOD 3.
  var RETRY_MS = [2000, 5000, 10000];
  // Buffer avplay fills before playing, and again after a stall: the second is the cushion that stops the
  // freeze-play-freeze loop. Seconds, 4 at least, IDLE only (avplay reference; values from Samsung's example).
  var BUFFER_PLAY = 5, BUFFER_RESUME = { live: 10, vod: 15 };
  // opts.soft (films and episodes): a frozen picture first has avplay ask for the same place again, a new request
  // with the picture left on screen, after SOFT_MS; the reopen (black screen) stays the fallback at STALL_MS /
  // BUFFERING_MS. A refill whose percentage moves is alive and is left alone, REFILL_MAX_MS at most.
  // PAUSE_STALE_MS: a pause after which the server has most likely dropped the idle connection.
  // Frequent refills can be harmless, especially over the credits. Reopen for jerks only if the picture
  // falls behind the clock by FLAP_LAG_MS across FLAP_N refills. Leave a slow line alone for FLAP_REST_MS.
  // SOFT_WAIT_MS: what the soft try is given before the reopen, whatever avplay says meanwhile (a seek answers with
  // a refill, whose 30 s would otherwise delay the reopen that an expired address needs).
  var SOFT_MS = { playing: 8000, buffering: 12000 }, SOFT_WAIT_MS = 12000, REFILL_MAX_MS = 90000, PAUSE_STALE_MS = 300000;
  var FLAP_N = 4, FLAP_MS = 20000, FLAP_LAG_MS = 2000, FLAP_REST_MS = 120000, flaps = [], flapAt = 0;
  // opts.persist (the watch screen): once the quick tries are spent the stream is asked again every SLOW_MS, SLOW_MAX
  // times (about 5 min), then only when the viewer asks (retry): a TV left on overnight sent 950 requests to a server
  // that refused them. Off the network no try is spent at all: NET_POLL_MS until the link is back.
  var SLOW_MS = 30000, SLOW_MAX = 10, NET_POLL_MS = 2000, LOG_REFILL_MS = 3000;
  // Between two starts asked by hand: OK held on a server that refuses at once sent a request per key repeat.
  var MANUAL_GAP_MS = 5000, startedAt = 0, failedUrl = '';
  var SURFACE_ID = 'kp-avplay';
  // The only three modes avplay offers a TV app (no zoom or crop). Its own default is full screen, which
  // stretches films that are not 16:9: that is the "squashed film" seen in other apps, hence auto here.
  var FIT = { auto: 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO', bars: 'PLAYER_DISPLAY_MODE_LETTER_BOX', fill: 'PLAYER_DISPLAY_MODE_FULL_SCREEN' };
  var fit = 'auto';

  var av = null, clip = null, gen = 0, url = null, opts = {}, state = 'idle';
  // tries: quick reconnections spent, slows: slow ones, both forgotten once a stream has played STEADY_MS since it
  // opened (not in a row: a poor line refills); stopped: SLOW_MAX reached, nothing is asked any more.
  // STEADY_MS was 10 s: a server cutting every 12 s (account in use elsewhere) was reopened 250 times an hour.
  // ponytail: a cut every minute or more still reopens for ever; count reopens per hour if a provider does that.
  // lastGood: the last position reported.
  var GOOD_MS = 10000, STEADY_MS = 60000, slows = 0, stopped = false;
  var listeners = {}, zapTimer = null, zapOpts = null, watch = null, lastPos = -1, stillMs = 0, goodMs = 0, tries = 0, suspended = false;
  var retryTimer = null, openTimer = null, lastGood = 0, reportedPos = -1, buffered = -1, holdPaused = false;
  // Counters for "Infos du flux", since the last open(): rebuffers, reconnections; openedAt for the log.
  var stats = { rebuffers: 0, reconnects: 0 }, openedAt = 0;
  // played: this open() has shown pictures; rolling: so has the stream now open (three seconds of a playhead
  // that moves: a seek alone moves it once); softDone: the soft repair is spent until the film plays GOOD_MS;
  // softAt: the stillMs it was tried at; repair: the one under way, for the log; bufMs: how long this refill lasts.
  var played = false, rolling = false, softDone = false, softAt = 0, repair = null, bufMs = 0, bufAt = 0, pausedAt = 0, lastSaid = '', saidTry = -1;

  // The TV's link to its router (Samsung webapis.network; navigator.onLine off the TV). Unknown counts as up.
  function netUp() {
    try {
      if (self.webapis && self.webapis.network) return self.webapis.network.isConnectedToGateway() !== false;
      if (self.navigator && self.navigator.onLine === false) return false;
    } catch (e) { /* unknown */ }
    return true;
  }
  // 'câble', 'Wi-Fi 3/5' (the TV's own 1 to 5 level) or '' when the TV does not say.
  function netLabel() {
    try {
      var n = self.webapis.network, t = n.getActiveConnectionType();
      if (t === 3 || t === 'ETHERNET') return 'câble';
      if (t === 0 || t === 'DISCONNECTED') return 'hors réseau';
      if (t === 1 || t === 'WIFI') {
        var lvl = 0;
        try { lvl = Number(n.getWiFiSignalStrengthLevel()) || 0; } catch (e) { /* level unknown */ }
        return 'Wi-Fi' + (lvl ? ' ' + lvl + '/5' : '');
      }
    } catch (e) { /* not a TV */ }
    return '';
  }

  // One line per cut in Réglages › Journal: what avplay said, so a provider fault and ours can be told apart.
  function note(what) {
    // AVPlay can include a signed media URL in its diagnostic text.
    if (!KP.errlog || opts.trailer) return;
    var net = netLabel();
    KP.errlog.record('Lecture ' + (opts.seekable ? 'VOD' : 'direct') + ' : ' + what + ' · état ' + state +
      (buffered >= 0 ? ' · tampon ' + buffered + ' %' : '') + (net ? ' · ' + net : '') + ' · ' + Math.round((Date.now() - openedAt) / 1000) + ' s après ouverture');
  }

  function on(event, fn) {
    (listeners[event] || (listeners[event] = [])).push(fn);
    return function () { listeners[event] = listeners[event].filter(function (f) { return f !== fn; }); };
  }
  function emit(event, data) {
    (listeners[event] || []).forEach(function (fn) {
      try { fn(data); } catch (e) { /* a UI listener must never break playback */ }
    });
  }
  function setState(s) { if (s !== state) { state = s; emit('state', s); } }

  // Shown as is to the viewer: a sentence, never the code.
  var refusal = 0, refusedMs = 0, asleep = false, parked = false, cancelResolve = null;
  function messageFor(code) {
    if (refusal) return 'Lecture refusée par le serveur (HTTP ' + refusal + '). Réessayez plus tard.';
    if (/NOT_SUPPORTED|UNSUPPORTED|NotSupported|CODEC|FORMAT/i.test(code)) return 'Ce téléviseur ne sait pas lire ce format.';
    if (/CONNECTION|NETWORK|INVALID_URI|TIMEOUT|STALL/i.test(code)) return 'Le flux ne répond pas. Réessayez dans un instant.';
    return 'La lecture a échoué. Réessayez dans un instant.';
  }

  // The avplay picture lives on a hardware plane bound to this element; there must be exactly one.
  function ensureSurface() {
    var doc = self.document;
    if (!doc || !doc.body || doc.getElementById(SURFACE_ID)) return;
    var el = doc.createElement('object');
    el.id = SURFACE_ID;
    el.setAttribute('type', 'application/avplayer');
    el.setAttribute('style', 'position:absolute;top:0;left:0;width:1920px;height:1080px;pointer-events:none;');
    doc.body.insertBefore(el, doc.body.firstChild);
  }

  // HTML5 backend for desktop development and for the TV's temporary MediaSource trailer.
  function videoBackend(doc, fixedHeight, host) {
    var v = doc.createElement('video'), L = {}, st = 'NONE', tr = null, shift = 0, shifted = 0;
    // Put the trailer above the idle AVPlay surface and below its own controls.
    v.setAttribute('style', 'top:0;left:0;width:100%;height:100%;background:#000;' +
      (host ? 'position:absolute;' : 'position:fixed;z-index:-1;'));
    var parent = host || doc.body;
    parent.insertBefore(v, parent.firstChild);
    function call(name, arg, arg2) { if (L[name]) L[name](arg, arg2); }
    // External subtitles (a WebVTT blob URL here, a local .srt path on avplay): a hidden <track> whose cues are
    // handed to onsubtitlechange like avplay does, so the app draws them with its own style and offset.
    function dropTrack() { if (tr) { tr.track.oncuechange = null; v.removeChild(tr); tr = null; } }
    function moveCues() {
      var cues = tr && tr.track.cues, d = (shift - shifted) / 1000;
      if (!cues || !cues.length || !d) return;
      for (var i = 0; i < cues.length; i++) { cues[i].startTime = Math.max(0, cues[i].startTime + d); cues[i].endTime = Math.max(0, cues[i].endTime + d); }
      shifted = shift;
    }
    v.addEventListener('waiting', function () { call('onbufferingstart'); });
    v.addEventListener('playing', function () { call('onbufferingcomplete'); });
    v.addEventListener('timeupdate', function () { call('oncurrentplaytime', Math.floor(v.currentTime * 1000)); });
    v.addEventListener('ended', function () { call('onstreamcompleted'); });
    // Validate the decoded picture before showing the first frame and on any later size change.
    function expectedSize() { return v.videoWidth === (fixedHeight === 720 ? 1280 : 1920) && v.videoHeight === fixedHeight; }
    var waitingForSize = false;
    if (fixedHeight) {
      v.style.visibility = 'hidden';
      v.addEventListener('resize', function () {
        if (waitingForSize && v.oncanplay) { v.oncanplay(); return; }
        if ((st === 'PLAYING' || st === 'PAUSED') && !expectedSize()) {
          v.style.visibility = 'hidden';
          call('onerror', 'PLAYER_ERROR_RESOLUTION');
        }
      });
    }
    return {
      open: function (u) { v.src = u; st = 'IDLE'; },
      setDisplayRect: function (x, y, w, h) { v.style.left = x + 'px'; v.style.top = y + 'px'; v.style.width = w + 'px'; v.style.height = h + 'px'; },
      setDisplayMethod: function (m) { v.style.objectFit = m === FIT.fill ? 'fill' : 'contain'; },
      setListener: function (l) { L = l || {}; },
      prepareAsync: function (ok, ko) {
        v.oncanplay = function () {
          // A zero dimension is undecided. Keep the video hidden until resize or the startup deadline.
          waitingForSize = fixedHeight && (!v.videoWidth || !v.videoHeight);
          if (waitingForSize) return;
          v.oncanplay = null;
          if (fixedHeight && !expectedSize()) { ko({ name: 'PLAYER_ERROR_RESOLUTION' }); return; }
          if (fixedHeight) v.style.visibility = 'visible';
          st = 'READY';
          ok();
        };
        v.onerror = function () {
          var code = v.error && v.error.code === 4 ? 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' : 'PLAYER_ERROR_CONNECTION_FAILED';
          if (st === 'IDLE') ko({ name: code }); else call('onerror', code);
        };
        v.load();
      },
      play: function () {
        st = 'PLAYING';
        var p = v.play();
        if (p && p.catch) p.catch(function () { if (st === 'PLAYING') call('onerror', 'PLAYER_ERROR_PLAY'); });
      },
      pause: function () { st = 'PAUSED'; v.pause(); },
      stop: function () { v.oncanplay = v.onerror = null; dropTrack(); v.pause(); v.removeAttribute('src'); v.load(); st = 'IDLE'; },
      close: function () { st = 'NONE'; },
      dispose: function () { L = {}; v.remove(); },
      seekTo: function (ms, ok) { v.currentTime = ms / 1000; if (ok) ok(); },
      getState: function () { return st; },
      getCurrentTime: function () { return Math.floor(v.currentTime * 1000); },
      getDuration: function () { return isFinite(v.duration) ? Math.floor(v.duration * 1000) : 0; },
      suspend: function () { v.pause(); },
      restore: function () { var p = v.play(); if (p && p.catch) p.catch(function () {}); },
      getTotalTrackInfo: function () { return []; },
      setSelectTrack: function () {},
      setSilentSubtitle: function () {},
      setStreamingProperty: function () {},
      setExternalSubtitlePath: function (src) {
        dropTrack();
        shift = shifted = 0;
        tr = doc.createElement('track');
        tr.kind = 'subtitles';
        tr.src = src;
        v.appendChild(tr);
        tr.track.mode = 'hidden';
        tr.addEventListener('load', moveCues);
        // Every cue on screen, joined; none left sends an empty text, which clears the line.
        tr.track.oncuechange = function () {
          var cues = (tr && tr.track.activeCues) || [], text = [], end = v.currentTime;
          for (var i = 0; i < cues.length; i++) { text.push(cues[i].text); end = Math.max(end, cues[i].endTime); }
          call('onsubtitlechange', Math.round((end - v.currentTime) * 1000), text.join('\n'));
        };
      },
      setSubtitlePosition: function (ms) { shift = Number(ms) || 0; moveCues(); },
      // What a <video> exposes: the picture size and how far ahead it has loaded; no codec, no bitrate.
      getCurrentStreamInfo: function () {
        return v.videoWidth ? [{ type: 'VIDEO', index: 0, extra_info: JSON.stringify({ Width: v.videoWidth, Height: v.videoHeight }) }] : [];
      },
      getStreamingProperty: function () { return ''; },
      bufferedMs: function () {
        for (var i = 0; i < v.buffered.length; i++) {
          if (v.buffered.start(i) <= v.currentTime && v.currentTime <= v.buffered.end(i)) return Math.round((v.buffered.end(i) - v.currentTime) * 1000);
        }
        return 0;
      }
    };
  }

  function backend() {
    if (!av) av = (self.webapis && self.webapis.avplay) || videoBackend(self.document);
    return av;
  }

  function use(b) {
    stop();
    av = b;
  }

  function closeCurrent() {
    if (cancelResolve) cancelResolve();
    clearTimeout(openTimer);
    suspended = false;
    if (!av) return;
    try { if (av.getState() !== 'NONE') { av.stop(); av.close(); } } catch (e) { try { av.close(); } catch (e2) { /* nothing open */ } }
    if (av === clip) { clip.dispose(); av = clip = null; }
  }

  // avplay type 1 is a picture subtitle (DVB, PGS): its "text" is raw data, never shown. Control characters
  // in a text cue mean the same, except the ending the Tizen 9 firmware puts on every text cue (CR then NUL),
  // which once made every film's subtitles pass for pictures. A <br> in the cue is a line break (the app drops tags).
  function subtitleEvent(ms, text, type) {
    var t = String(text == null ? '' : text).replace(/[\u0000\s]+$/, '').replace(/\r\n?|<br\s*\/?>/gi, '\n'), image = Number(type) === 1 || /[\u0000-\u0008\u000e-\u001f]/.test(t);
    return { text: image ? '' : t, ms: Number(ms) || 0, image: image };
  }

  function stopWatch() { if (watch) { clearInterval(watch); watch = null; } }

  // Keep the worst short burst in memory. Write once at the end, away from playback.
  function reportRefills() {
    var burst = stats.burst;
    if (!burst || !KP.errlog) return;
    stats.burst = null;
    KP.errlog.record('Lecture VOD · rechargements rapprochés vers ' + Math.round(burst.pos / 1000) +
      ' s · retard estimé ' + burst.lag + ' ms sur ' + burst.span + ' ms · ' + stats.rebuffers + ' rechargements au total');
  }

  // Lost playback time in ms across a run of refills, or 0 if no repair is needed.
  function jerky(now) {
    if (!opts.soft || suspended || now - flapAt < FLAP_REST_MS) return 0;
    flaps.push({ at: now, pos: lastGood });
    while (now - flaps[0].at > FLAP_MS) flaps.shift();
    if (flaps.length < FLAP_N) return 0;
    var first = flaps[0], lag = now - first.at - Math.max(0, lastGood - first.pos);
    if (lag < FLAP_LAG_MS) {
      if (!opts.trailer && (!stats.burst || lag > stats.burst.lag)) {
        stats.burst = { pos: lastGood, lag: Math.max(0, Math.round(lag)), span: now - first.at };
      }
      // Keep the baseline and the most recent starts, with bounded memory even in a long burst.
      flaps.splice(1, 1);
      return 0;
    }
    flaps = [];
    flapAt = now;
    return lag;
  }

  // Also the default of a stream opened without retries (the Direct preview that goes full screen).
  function maxTries() { return typeof opts.retries === 'number' ? opts.retries : opts.seekable ? 3 : 6; }

  // A network failure or a frozen picture reopens the same URL after 2 s, 5 s, then every 10 s, VOD at the last
  // position seen. 'reconnect' is emitted while the broken stream is still open, so its tracks can be read.
  // With opts.persist it goes on every SLOW_MS once the tries are spent (slow), then waits for retry() (stopped);
  // off the network (offline) it waits for the link without spending a try.
  function reconnect(my) {
    stopWatch();
    gen++;
    var held = accountHeld(), offline = !held && !refusal && !!opts.persist && !netUp(), slow = !offline && (held || tries >= maxTries());
    if (!offline && !slow) tries++;
    stopped = slow && (held || ++slows > SLOW_MAX);
    stats.reconnects++;
    var status = { n: tries, max: maxTries(), slow: slow, offline: offline };
    if (opts.seekable) status.position = lastGood;
    if (stopped) status.stopped = true;
    emit('reconnect', status);
    closeCurrent();
    // Cut while paused: the reopened stream waits paused at the position instead of playing on its own.
    if (state === 'paused') holdPaused = true;
    setState('opening');
    if (opts.seekable && lastGood > 0) opts.start = lastGood;
    if (!repair || repair.soft) repair = { soft: false, at: Date.now() };
    if (asleep) parked = !stopped;
    else if (offline) waitNet(0);
    else if (stopped) note('essais arrêtés, OK pour réessayer');
    else retryTimer = setTimeout(startAlone, slow ? SLOW_MS : RETRY_MS[Math.min(tries, RETRY_MS.length) - 1]);
  }
  // Opens as soon as the link is back, and after SLOW_MS anyway: a TV that misreports its link must not hold
  // the stream back for ever. Those openings count as slow tries: past SLOW_MAX only the link is watched.
  function waitNet(waited) {
    retryTimer = setTimeout(function () {
      retryTimer = null;
      if (netUp()) { slows = 0; startAlone(); }
      else if (waited + NET_POLL_MS >= SLOW_MS && slows < SLOW_MAX) { slows++; startAlone(); }
      else waitNet(waited + NET_POLL_MS);
    }, NET_POLL_MS);
  }
  // The provider refused the account (app.js): nothing is reopened without the viewer.
  function accountHeld() { return !opts.trailer && !!(KP.app && KP.app.refused && KP.app.refused()); }
  // A try nobody asked for: the account may have been refused since it was armed.
  function startAlone() {
    retryTimer = null;
    if (accountHeld()) fail(gen, 'CONNECTION (compte refusé)'); else start();
  }
  function startByHand() {
    var ms = startedAt + MANUAL_GAP_MS - Date.now();
    if (!(ms > 0 && ms <= MANUAL_GAP_MS)) { start(); return; }
    setState('opening');
    retryTimer = setTimeout(function () { retryTimer = null; start(); }, ms);
  }
  // The viewer asks again now, instead of waiting for the next try or after the last one.
  function retry() {
    if (!retryTimer && !stopped) return;
    slows = 0;
    clearTimeout(retryTimer);
    retryTimer = null;
    startByHand();
  }

  // Asks avplay for the same place again: a new request on a new connection, the picture staying on screen.
  // The watchdog goes on counting, so a soft repair that changes nothing still ends in the reopen.
  function soften() {
    softDone = true;
    softAt = stillMs;
    flaps = [];
    repair = { soft: true, at: Date.now() };
    try { av.seekTo(lastGood, function () {}, function () {}); } catch (e) { /* the reopen follows */ }
  }

  // A generation answers once: the onerror and the failed prepare of one cut, both reported by avplay, make a
  // single retry (start() and reconnect() move gen on).
  function fail(my, err) {
    if (my !== gen) return;
    var code = String((err && (err.name || err.message)) || err || 'PLAYER_ERROR');
    // A WebAPIException may carry a generic name and the PLAYER_ERROR code in its message.
    var said = code + (err && err.message && err.message !== code ? ' ' + err.message : '');
    // Every quick try is written, numbered (they tell how long the provider holds a cut stream); the same answer
    // at every slow try is written once.
    if (said !== lastSaid || tries !== saidTry) note(said + (repair && tries ? ' · essai ' + tries : ''));
    lastSaid = said;
    saidTry = tries;
    // A stream that has shown pictures is one this TV can read: whatever avplay says afterwards is a cut.
    var cut = /CONNECTION|NETWORK|TIMEOUT|STALL/i.test(said) || played;
    // Refused after a picture: a one-connection provider often still counts the stream just cut. The quick tries, no more.
    var again = refusal ? played && tries < Math.min(maxTries(), RETRY_MS.length) : cut && maxTries() > 0 && (tries < maxTries() || opts.persist);
    if (again && (opts.persist || !accountHeld())) { reconnect(my); return; }
    if (refusal && !opts.trailer && KP.app && KP.app.streamRefused) KP.app.streamRefused(refusal);
    failedUrl = url;
    stopWatch();
    gen++;
    closeCurrent();
    setState('idle');
    emit('error', { code: code, message: messageFor(said), position: lastGood });
  }

  // Frozen picture: the playhead stands still for STALL_MS while playing, or BUFFERING_MS while avplay says it
  // refills (it rides out most gaps alone; the black screen of a reopen was ours). Reconnects, then gives up.
  function startWatch(my) {
    stopWatch();
    flaps = [];
    var lastReport = -1, shown = 0;
    lastPos = reportedPos = -1;
    stillMs = 0;
    goodMs = 0;
    bufMs = 0;
    rolling = softDone = false;
    watch = setInterval(function () {
      if (my !== gen) { stopWatch(); return; }
      if (state === 'paused' || suspended) { stillMs = 0; return; }
      var refill = state === 'buffering', limit = refill ? BUFFERING_MS : STALL_MS;
      var pos = -1;
      try { pos = av.getCurrentTime(); } catch (e) { /* treated as unchanged */ }
      // Compare each clock with its own previous sample. After a rewind a stale sample can be ahead.
      var advancing = opts.soft && reportedPos > lastReport;
      lastReport = reportedPos;
      if (pos !== lastPos || advancing) {
        if (lastPos >= 0) {
          goodMs += TICK_MS;
          shown += TICK_MS;
          // A seek sets the position once without playing: three seconds in a row are a picture that moves.
          if (goodMs >= 3000) played = rolling = true;
          if (repair && goodMs >= 3000) {
            note('réparé ' + (repair.soft ? 'sans réouverture' : 'par réouverture') + ' en ' + Math.max(0, Math.round((Date.now() - repair.at) / 1000) - 3) + ' s');
            repair = null;
          }
          if (goodMs >= GOOD_MS) softDone = false;
          // Refused in passing while the picture goes on: an ordinary cut later is not that refusal.
          if (refusal && (refusedMs += TICK_MS) >= STEADY_MS) refusal = 0;
          if (shown >= STEADY_MS) { tries = slows = 0; lastSaid = ''; saidTry = -1; }
        }
        if (pos > 0 && pos !== lastPos) lastGood = pos;
        lastPos = pos;
        stillMs = bufMs = 0;
        return;
      }
      goodMs = 0;
      stillMs += TICK_MS;
      if (refill) bufMs += TICK_MS;
      // The soft try of this very freeze, still unanswered.
      var asked = !!(repair && repair.soft), gone = asked ? ' (flux redemandé sans effet)' : '';
      if (stillMs >= limit || (asked && stillMs >= softAt + SOFT_WAIT_MS)) fail(my, (refill ? 'PLAYER_ERROR_STALL (tampon sans fin)' : 'PLAYER_ERROR_STALL (position figée)') + gone);
      else if (bufMs >= REFILL_MAX_MS) fail(my, 'PLAYER_ERROR_STALL (tampon trop lent)' + gone);
      else if (opts.soft && rolling && !softDone && stillMs >= SOFT_MS[refill ? 'buffering' : 'playing']) soften();
    }, TICK_MS);
  }

  // The address avplay opens: Xtream panels often answer a film with a 302 to another server, and avplay is
  // reported to freeze on a redirect while playing (on a seek it asks again). A 1-byte request lets the browser
  // follow it; its responseURL is read once the headers are in, then the request is dropped. A host that answered
  // without redirect, or that could not be asked (no answer, refused), is not asked again this session; a failure
  // opens the panel's own URL. A reconnection that cannot ask proves nothing about the host: the network is down.
  var RESOLVE_MS = 4000, direct = {};
  function hostOf(u) { var m = /^https?:\/\/[^\/?#]+/i.exec(u); return m ? m[0].toLowerCase() : ''; }
  function resolve(u, done) {
    var h = hostOf(u);
    if (!self.XMLHttpRequest || !h || direct[h]) { done(u); return; }
    var x = new self.XMLHttpRequest(), over = false, t = null;
    function end(v, status) {
      if (over) return;
      cancelResolve = null;
      over = true;
      clearTimeout(t);
      try { x.abort(); } catch (e) { /* already done */ }
      if (v) done(v, status);
    }
    cancelResolve = function () { end(null); };
    function deaf() { if (!repair && netUp()) direct[h] = true; end(u); }
    t = setTimeout(deaf, RESOLVE_MS);
    x.onreadystatechange = function () {
      if (over || x.readyState < 2) return;
      if (x.status === 429 || KP.xtream.refused(x.status)) { end(u, x.status); return; }
      var f = x.responseURL || u;
      if (f === u) { if (!(x.status >= 400)) direct[h] = true; }
      else note('redirigé ' + (hostOf(f) === h ? 'sur le même serveur' : 'vers un autre serveur'));
      end(f);
    };
    x.onerror = deaf;
    try {
      x.open('GET', u, true);
      x.setRequestHeader('Range', 'bytes=0-0');
      x.send();
    } catch (e) { end(u); }
  }

  function start() {
    var my = ++gen;
    refusal = 0;
    stopped = parked = false;
    // A try still waiting (restore() after a cut while the TV slept) must not reopen over this one.
    clearTimeout(retryTimer);
    retryTimer = null;
    stopWatch();
    closeCurrent();
    // Nothing opens behind another app, whatever asked for it (a zap, a wait, a late open): restore() does.
    if (asleep) { parked = true; setState('opening'); return; }
    startedAt = Date.now();
    failedUrl = '';
    // Close the previous surface before creating a temporary one. The next open uses AVPlay again.
    if (opts.trailer && url.indexOf('blob:') === 0) av = clip = videoBackend(self.document, opts.trailerHeight === 720 ? 720 : 1080, opts.videoHost);
    var p = backend();
    suspended = false;
    buffered = -1;
    setState('opening');
    // Asked again at each reconnection: a redirect target often carries a token that expires.
    if (opts.resolve) resolve(url, function (src, status) {
      if (my !== gen) return;
      if (status) { refusal = status; fail(my, 'HTTP ' + status); return; }
      begin(my, p, src);
    });
    else begin(my, p, url);
  }

  function begin(my, p, src) {
    function guard(fn) { return function (a) { if (my === gen) fn(a); }; }
    var buf = opts.buffer || { play: BUFFER_PLAY, resume: opts.seekable ? BUFFER_RESUME.vod : BUFFER_RESUME.live };
    try {
      if (self.webapis && p === self.webapis.avplay) ensureSurface();
      p.open(src);
      var r = opts.rect || { x: 0, y: 0, w: 1920, h: 1080 };
      p.setDisplayRect(r.x, r.y, r.w, r.h);
      applyFit(p);
      // Both only in IDLE, before prepare (avplay reference). A firmware that refuses one still plays the stream.
      if (opts.adaptive) { try { p.setStreamingProperty('ADAPTIVE_INFO', opts.adaptive); } catch (e) { /* no cap */ } }
      if (opts.subtitlePath) { try { p.setExternalSubtitlePath(opts.subtitlePath); } catch (e) { /* no external subtitles */ } }
      // Older firmware lacks them: the stream then plays on avplay's own buffer.
      try { p.setBufferingParam('PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', buf.play); } catch (e) { /* default */ }
      try { p.setBufferingParam('PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', buf.resume); } catch (e) { /* default */ }
      p.setListener({
        onbufferingstart: guard(function () {
          if (state !== 'playing') return;
          stats.rebuffers++;
          bufAt = Date.now();
          setState('buffering');
          var lag = jerky(bufAt);
          if (lag) fail(my, 'PLAYER_ERROR_STALL (saccades) · retard ' + Math.round(lag / 1000) + ' s');
        }),
        onbufferingcomplete: guard(function () {
          if (state !== 'buffering') return;
          // The refills avplay rode out alone, with their length: what the watchdog's patience is tuned on.
          if (Date.now() - bufAt >= LOG_REFILL_MS) note('rechargement de ' + Math.round((Date.now() - bufAt) / 1000) + ' s');
          setState('playing');
        }),
        oncurrentplaytime: guard(function (ms) {
          ms = Number(ms) || 0;
          if (ms > 0 && (!opts.soft || ms !== reportedPos)) lastGood = reportedPos = ms;
          emit('time', ms);
        }),
        // A film's percentage that moves is a connection that delivers: not a frozen picture, however slow. Live
        // keeps its 30 s: a reopen is also what brings it back to the live edge.
        onbufferingprogress: guard(function (pct) { pct = Number(pct); if (opts.soft && pct !== buffered && state === 'buffering') stillMs = 0; buffered = pct; }),
        // A live stream has no end: "completed" there is the server dropping it, a cut like any other.
        onstreamcompleted: guard(function () {
          if (!opts.seekable) { fail(my, 'PLAYER_ERROR_CONNECTION_FAILED (fin du flux direct)'); return; }
          stopWatch(); gen++; closeCurrent(); reportRefills(); setState('idle'); emit('ended');
        }),
        onerror: guard(function (e) { fail(my, e); }),
        // Do not interrupt a picture that still plays. A subsequent failure must not loop on a refusal.
        onevent: function (type, data) {
          if (my !== gen || !/HTTP_ERROR/i.test(String(type))) return;
          var match = /^\s*(?:HTTP(?:\/\d\.\d)?\s+)?(\d{3})\b/i.exec(String(data)), code = match ? Number(match[1]) : 0;
          if ((code === 429 || KP.xtream.refused(code)) && !opts.trailer) { refusal = code; refusedMs = 0; }
          note('HTTP ' + data);
        },
        onerrormsg: function (id, msg) { if (my === gen) note(String(id) + ' ' + String(msg || '')); },
        // avplay hands subtitle text to the app, which draws it: nothing shows on screen by itself.
        onsubtitlechange: function (ms, text, type) { if (my === gen) emit('subtitle', subtitleEvent(ms, text, type)); }
      });
      openTimer = setTimeout(function () { fail(my, 'PLAYER_ERROR_TIMEOUT (ouverture)'); }, OPEN_MS);
      p.prepareAsync(guard(function () {
        clearTimeout(openTimer);
        try {
          if (opts.start > 0) p.seekTo(opts.start, function () {}, function () {});
          if (holdPaused) {
            holdPaused = false;
            pausedAt = Date.now();
            setState('paused');
          } else {
            p.play();
            setState('playing');
          }
          startWatch(my);
        } catch (e) { fail(my, e); }
      }), guard(function (e) { clearTimeout(openTimer); fail(my, e); }));
    } catch (e) {
      fail(my, e);
    }
  }

  // opts: { start (ms), seekable (bool, VOD/replay), rect: {x,y,w,h} in 1920x1080 space, paused, adaptive, subtitlePath,
  // retries, buffer: { play, resume } in seconds, resolve (follow the panel's redirect first),
  // persist (hold on, see SLOW_MS), soft (repair by a seek in place first: a file served with ranges only) }
  function open(u, o) {
    reportRefills();
    unnamed = {};
    clearTimeout(zapTimer);
    zapTimer = null;
    clearTimeout(retryTimer);
    retryTimer = null;
    url = u;
    opts = o || {};
    tries = slows = 0;
    played = false;
    repair = null;
    lastSaid = '';
    saidTry = -1;
    stats = { rebuffers: 0, reconnects: 0 };
    flapAt = 0;
    openedAt = Date.now();
    // opts.paused: the stream is reopened under a paused picture (a subtitle file added) and waits paused too.
    holdPaused = !!opts.paused;
    lastGood = opts.start || 0;
    if (failedUrl === u) startByHand(); else start();
  }

  // Channel keys: only the last request inside ZAP_MS opens; the current stream plays until then.
  function zap(u, o) {
    clearTimeout(zapTimer);
    zapOpts = o || {};
    zapTimer = setTimeout(function () { open(u, zapOpts); }, ZAP_MS);
  }

  // Moves the picture without reopening the stream: the Direct preview going full screen and back.
  function setRect(r) {
    opts.rect = r;
    // A channel change still waiting out ZAP_MS opens where the picture is now, not where it was when asked:
    // Back pressed right after a zap in full screen would otherwise open the new channel full screen behind the preview.
    if (zapTimer && zapOpts) zapOpts.rect = r;
    if (!av || state === 'idle') return;
    try { av.setDisplayRect(r.x, r.y, r.w, r.h); } catch (e) { note('cadre refusé (' + r.w + '×' + r.h + ') : ' + (e && (e.name || e.message))); }
  }

  function stop() {
    suspended = parked = false;
    stopped = false;
    clearTimeout(zapTimer);
    zapTimer = null;
    clearTimeout(retryTimer);
    retryTimer = null;
    stopWatch();
    gen++;
    closeCurrent();
    reportRefills();
    setState('idle');
  }

  function pause() {
    if (state !== 'playing' && state !== 'buffering') return;
    try { av.pause(); flaps = []; pausedAt = Date.now(); setState('paused'); } catch (e) { /* live streams may refuse */ }
  }
  function resume() {
    if (state !== 'paused') return;
    // Back from a long pause the stream is reopened at the position, as after a cut but at once: avplay would
    // freeze a few seconds in, at the end of what it had kept, the connection gone. Asking it for the same place
    // again (a seek in place) was tried first: on the owner's TV the film then moved by jerks (2026-11-29).
    // 'reconnect' goes out while the old stream is still open, so its audio track can be read and kept.
    if (opts.soft && pausedAt > 0 && Date.now() - pausedAt >= PAUSE_STALE_MS) {
      note('reprise après ' + Math.round((Date.now() - pausedAt) / 60000) + ' min de pause : flux rouvert');
      emit('reconnect', { n: 0, max: maxTries(), resumed: true });
      opts.start = position() || lastGood;
      start();
      return;
    }
    try { av.play(); setState('playing'); } catch (e) { /* stays paused */ }
  }
  function seek(ms) {
    if (!av || state === 'idle' || state === 'opening') return;
    // The playhead stands still while the seek fills; a cut meanwhile reopens at the target, not before it.
    stillMs = 0;
    flaps = [];
    reportedPos = -1;
    lastGood = Math.max(0, ms);
    try { av.seekTo(Math.max(0, ms), function () {}, function () {}); } catch (e) { /* not seekable */ }
  }
  function position() {
    var pos = -1;
    try { if (av) pos = av.getCurrentTime(); } catch (e) { /* use the last time event if available */ }
    if (opts.soft && watch && (pos === lastPos || pos < 0) && reportedPos === lastGood) return reportedPos;
    return pos > 0 ? pos : 0;
  }
  function duration() { try { return av ? av.getDuration() : 0; } catch (e) { return 0; } }

  function suspend() {
    asleep = true;
    if (!av) return;
    // Before the stream is frozen: the TV going off is the last moment the position can still be read.
    emit('suspend');
    try {
      var s = av.getState();
      if (s === 'READY' || s === 'PLAYING' || s === 'PAUSED') { av.suspend(); flaps = []; suspended = true; return; }
    } catch (e) { /* nothing to suspend */ }
    // Opening, or waiting for its next try: nothing may open behind another app, restore() asks again.
    if (state !== 'opening' || stopped) return;
    clearTimeout(retryTimer);
    retryTimer = null;
    gen++;
    closeCurrent();
    parked = true;
  }
  function restore() {
    asleep = false;
    if (parked) { parked = false; if (opts.seekable) opts.start = lastGood; startAlone(); return; }
    if (!suspended) return;
    suspended = false;
    try {
      av.restore();
    } catch (e) {
      opts.start = opts.seekable ? lastGood : 0;
      start();
    }
  }

  // Returns the mode in effect: a firmware that refuses auto falls back to bars, which still keeps the shape.
  function applyFit(p) {
    try { p.setDisplayMethod(FIT[fit]); return fit; } catch (e) {
      try { p.setDisplayMethod(FIT.bars); return 'bars'; } catch (e2) { return ''; }
    }
  }
  // mode: 'auto' | 'bars' | 'fill'. Applies at once to the open stream (avplay allows it while playing) and to the next ones.
  function setFit(mode) {
    if (!FIT[mode]) return '';
    fit = mode;
    return av && state !== 'idle' ? applyFit(av) : fit;
  }

  function extra(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
  // The language of a track: any key naming it (track_lang, language, lang…), else read in the raw text when the
  // firmware sends something JSON.parse refuses.
  function trackLang(raw, x) {
    for (var k in x) if (/lang/i.test(k) && x[k] && String(x[k]).trim()) return String(x[k]).trim();
    var m = /lang[^:=,]*["']?\s*[:=]\s*["']?([A-Za-z]{2,3}(?:[-_][A-Za-z]{2})?)\b/i.exec(String(raw || ''));
    return m ? m[1] : '';
  }
  // Tracks already reported without a language, by type and index; emptied at each open().
  var unnamed = {};
  function getTracks() {
    var out = [], cur = {};
    try { (backend().getCurrentStreamInfo() || []).forEach(function (t) { cur[t.type] = Number(t.index); }); } catch (e) { /* no stream */ }
    try {
      (backend().getTotalTrackInfo() || []).forEach(function (t) {
        if (t.type !== 'AUDIO' && t.type !== 'TEXT') return;
        var x = extra(t.extra_info), lang = trackLang(t.extra_info, x);
        if (!lang && !unnamed[t.type + t.index] && KP.errlog) { unnamed[t.type + t.index] = true; KP.errlog.record('Piste ' + t.type + ' ' + t.index + ' sans langue : ' + t.extra_info); }
        out.push({ type: t.type, index: Number(t.index), lang: lang, channels: Number(x.channels) || 0, codec: String(x.fourCC || '').trim(), on: cur[t.type] === Number(t.index) });
      });
    } catch (e) { /* no stream */ }
    return out;
  }
  function selectTrack(type, index) {
    try { backend().setSelectTrack(type, index); return true; } catch (e) { return false; }
  }
  // on: false hides the text track (no more 'subtitle' events), true shows the selected one.
  function subtitles(on) {
    try { backend().setSilentSubtitle(!on); return true; } catch (e) { return false; }
  }
  // avplay setSubtitlePosition: ms, positive shows the text later; allowed while PLAYING or PAUSED only.
  function subtitleOffset(ms) {
    try { backend().setSubtitlePosition(ms); return true; } catch (e) { return false; }
  }

  // { w, h, codec, bitrate (bit/s), bandwidth, buffer: { ms } or { pct }, rebuffers, reconnects, net }; each field
  // 0/'' when the backend does not say.
  function streamInfo() {
    var p = backend(), out = { w: 0, h: 0, codec: '', bitrate: 0, audio: '', bandwidth: '', buffer: null, rebuffers: stats.rebuffers, reconnects: stats.reconnects, net: netLabel() };
    try {
      (p.getCurrentStreamInfo() || []).forEach(function (t) {
        var x = extra(t.extra_info);
        if (t.type === 'VIDEO') {
          out.w = Number(x.Width) || 0;
          out.h = Number(x.Height) || 0;
          out.codec = String(x.fourCC || '').trim();
          out.bitrate = Number(String(x.Bit_rate || '').trim()) || 0;
        } else if (t.type === 'AUDIO') out.audio = String(x.fourCC || '').trim();
      });
    } catch (e) { /* no stream */ }
    try { out.bandwidth = String(p.getStreamingProperty('CURRENT_BANDWIDTH') || ''); } catch (e) { /* not a streaming source */ }
    if (p.bufferedMs) out.buffer = { ms: p.bufferedMs() };
    else if (buffered >= 0) out.buffer = { pct: buffered };
    return out;
  }

  return {
    on: on,
    use: use,
    open: open,
    zap: zap,
    stop: stop,
    pause: pause,
    resume: resume,
    seek: seek,
    position: position,
    duration: duration,
    suspend: suspend,
    restore: restore,
    getTracks: getTracks,
    selectTrack: selectTrack,
    subtitles: subtitles,
    subtitleOffset: subtitleOffset,
    streamInfo: streamInfo,
    setFit: setFit,
    setRect: setRect,
    retry: retry,
    // The Direct preview going full screen and back: the stream stays, how hard it is held on to changes.
    persist: function (on) {
      opts.persist = !!on;
      if (zapTimer) { if (zapOpts) zapOpts.persist = !!on; }
      // The preview has no "OK: try again" for a stream nobody asks for any more: it goes back to idle.
      else if (!on && stopped) stop();
    },
    state: function () { return state; }
  };
})();
