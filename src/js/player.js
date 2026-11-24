// Generation-token guard adapted from chouette-tv (MIT), suspend-state rule and avplay surface from OpenIPTV (MIT): see NOTICE.md.
var KP = self.KP || (self.KP = {});
KP.player = (function () {
  'use strict';

  var ZAP_MS = 300, TICK_MS = 1000, STALL_MS = 10000;
  var SURFACE_ID = 'kp-avplay';
  // The only three modes avplay offers a TV app (no zoom or crop). Its own default is full screen, which
  // stretches films that are not 16:9: that is the "squashed film" seen in other apps, hence auto here.
  var FIT = { auto: 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO', bars: 'PLAYER_DISPLAY_MODE_LETTER_BOX', fill: 'PLAYER_DISPLAY_MODE_FULL_SCREEN' };
  var fit = 'auto';

  var av = null, gen = 0, url = null, opts = {}, state = 'idle';
  // tries: reconnections spent since the stream last played GOOD_MS in a row; lastGood: the last position reported.
  var GOOD_MS = 10000;
  var listeners = {}, zapTimer = null, watch = null, lastPos = -1, stillMs = 0, goodMs = 0, tries = 0, suspended = false;
  var retryTimer = null, lastGood = 0, buffered = -1, holdPaused = false;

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
  function messageFor(code) {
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

  // Off-TV stand-in exposing the subset of the avplay API this module uses, over an HTML5 <video>.
  function videoBackend(doc) {
    var v = doc.createElement('video'), L = {}, st = 'NONE', tr = null, shift = 0, shifted = 0;
    v.setAttribute('style', 'position:fixed;top:0;left:0;width:100%;height:100%;background:#000;z-index:-1;');
    doc.body.insertBefore(v, doc.body.firstChild);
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
    return {
      open: function (u) { v.src = u; st = 'IDLE'; },
      setDisplayRect: function (x, y, w, h) { v.style.left = x + 'px'; v.style.top = y + 'px'; v.style.width = w + 'px'; v.style.height = h + 'px'; },
      setDisplayMethod: function (m) { v.style.objectFit = m === FIT.fill ? 'fill' : 'contain'; },
      setListener: function (l) { L = l || {}; },
      prepareAsync: function (ok, ko) {
        v.oncanplay = function () { v.oncanplay = null; st = 'READY'; ok(); };
        v.onerror = function () {
          var code = v.error && v.error.code === 4 ? 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' : 'PLAYER_ERROR_CONNECTION_FAILED';
          if (st === 'IDLE') ko({ name: code }); else call('onerror', code);
        };
        v.load();
      },
      play: function () { st = 'PLAYING'; var p = v.play(); if (p && p.catch) p.catch(function () {}); },
      pause: function () { st = 'PAUSED'; v.pause(); },
      stop: function () { v.oncanplay = v.onerror = null; dropTrack(); v.pause(); v.removeAttribute('src'); v.load(); st = 'IDLE'; },
      close: function () { st = 'NONE'; },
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
    if (!av) return;
    try { if (av.getState() !== 'NONE') { av.stop(); av.close(); } } catch (e) { try { av.close(); } catch (e2) { /* nothing open */ } }
  }

  // avplay type 1 is a picture subtitle (DVB, PGS): its "text" is raw data, never shown. Control characters
  // in a text cue mean the same, except the ending the Tizen 9 firmware puts on every text cue (CR then NUL),
  // which once made every film's subtitles pass for pictures. A <br> in the cue is a line break (the app drops tags).
  function subtitleEvent(ms, text, type) {
    var t = String(text == null ? '' : text).replace(/[\u0000\s]+$/, '').replace(/\r\n?|<br\s*\/?>/gi, '\n'), image = Number(type) === 1 || /[\u0000-\u0008\u000e-\u001f]/.test(t);
    return { text: image ? '' : t, ms: Number(ms) || 0, image: image };
  }

  function stopWatch() { if (watch) { clearInterval(watch); watch = null; } }

  function maxTries() { return typeof opts.retries === 'number' ? opts.retries : 1; }

  // A network failure or a frozen picture reopens the same URL at once, then after 1 s, 2 s…, VOD at the last position seen.
  function reconnect(my) {
    stopWatch();
    gen++;
    closeCurrent();
    tries++;
    // Cut while paused: the reopened stream waits paused at the position instead of playing on its own.
    if (state === 'paused') holdPaused = true;
    setState('opening');
    emit('reconnect', { n: tries, max: maxTries() });
    if (opts.seekable && lastGood > 0) opts.start = lastGood;
    retryTimer = setTimeout(function () { retryTimer = null; start(); }, 1000 * (tries - 1));
  }

  function fail(my, err) {
    if (my !== gen) return;
    var code = String((err && (err.name || err.message)) || err || 'PLAYER_ERROR');
    if (/CONNECTION|NETWORK|TIMEOUT|STALL/i.test(code) && tries < maxTries()) { reconnect(my); return; }
    stopWatch();
    gen++;
    closeCurrent();
    setState('idle');
    emit('error', { code: code, message: messageFor(code) });
  }

  // Frozen picture: the playhead stands still for STALL_MS while nobody paused. Reconnects (opts.retries), then gives up.
  function startWatch(my) {
    stopWatch();
    lastPos = -1;
    stillMs = 0;
    goodMs = 0;
    watch = setInterval(function () {
      if (my !== gen) { stopWatch(); return; }
      if (state === 'paused' || suspended) { stillMs = 0; return; }
      var pos = -1;
      try { pos = av.getCurrentTime(); } catch (e) { /* treated as unchanged */ }
      if (pos !== lastPos) {
        if (lastPos >= 0 && (goodMs += TICK_MS) >= GOOD_MS) tries = 0;
        lastPos = pos;
        if (pos > 0) lastGood = pos;
        stillMs = 0;
        return;
      }
      goodMs = 0;
      stillMs += TICK_MS;
      if (stillMs >= STALL_MS) fail(my, 'PLAYER_ERROR_STALL');
    }, TICK_MS);
  }

  function start() {
    var my = ++gen, p = backend();
    function guard(fn) { return function (a) { if (my === gen) fn(a); }; }
    stopWatch();
    closeCurrent();
    suspended = false;
    buffered = -1;
    setState('opening');
    try {
      if (self.webapis && p === self.webapis.avplay) ensureSurface();
      p.open(url);
      var r = opts.rect || { x: 0, y: 0, w: 1920, h: 1080 };
      p.setDisplayRect(r.x, r.y, r.w, r.h);
      applyFit(p);
      // Both only in IDLE, before prepare (avplay reference). A firmware that refuses one still plays the stream.
      if (opts.adaptive) { try { p.setStreamingProperty('ADAPTIVE_INFO', opts.adaptive); } catch (e) { /* no cap */ } }
      if (opts.subtitlePath) { try { p.setExternalSubtitlePath(opts.subtitlePath); } catch (e) { /* no external subtitles */ } }
      p.setListener({
        onbufferingstart: guard(function () { if (state === 'playing') setState('buffering'); }),
        onbufferingcomplete: guard(function () { if (state === 'buffering') setState('playing'); }),
        oncurrentplaytime: guard(function (ms) { ms = Number(ms) || 0; if (ms > 0) lastGood = ms; emit('time', ms); }),
        onbufferingprogress: guard(function (pct) { buffered = Number(pct); }),
        onstreamcompleted: guard(function () { stopWatch(); gen++; closeCurrent(); setState('idle'); emit('ended'); }),
        onerror: guard(function (e) { fail(my, e); }),
        // avplay hands subtitle text to the app, which draws it: nothing shows on screen by itself.
        onsubtitlechange: function (ms, text, type) { if (my === gen) emit('subtitle', subtitleEvent(ms, text, type)); }
      });
      p.prepareAsync(guard(function () {
        try {
          if (opts.start > 0) p.seekTo(opts.start, function () {}, function () {});
          if (holdPaused) {
            holdPaused = false;
            setState('paused');
          } else {
            p.play();
            setState('playing');
          }
          startWatch(my);
        } catch (e) { fail(my, e); }
      }), guard(function (e) { fail(my, e); }));
    } catch (e) {
      fail(my, e);
    }
  }

  // opts: { start (ms), seekable (bool, VOD/replay), rect: {x,y,w,h} in 1920x1080 space, paused, adaptive, subtitlePath }
  function open(u, o) {
    unnamed = {};
    clearTimeout(zapTimer);
    zapTimer = null;
    clearTimeout(retryTimer);
    url = u;
    opts = o || {};
    tries = 0;
    // opts.paused: the stream is reopened under a paused picture (a subtitle file added) and waits paused too.
    holdPaused = !!opts.paused;
    lastGood = opts.start || 0;
    start();
  }

  // Channel keys: only the last request inside ZAP_MS opens; the current stream plays until then.
  function zap(u, o) {
    clearTimeout(zapTimer);
    zapTimer = setTimeout(function () { open(u, o); }, ZAP_MS);
  }

  // Moves the picture without reopening the stream: the Direct preview going full screen and back.
  function setRect(r) {
    opts.rect = r;
    try { if (av) av.setDisplayRect(r.x, r.y, r.w, r.h); } catch (e) { /* not open yet: start() applies opts.rect */ }
  }

  function stop() {
    clearTimeout(zapTimer);
    zapTimer = null;
    clearTimeout(retryTimer);
    retryTimer = null;
    stopWatch();
    gen++;
    closeCurrent();
    setState('idle');
  }

  function pause() {
    if (state !== 'playing' && state !== 'buffering') return;
    try { av.pause(); setState('paused'); } catch (e) { /* live streams may refuse */ }
  }
  function resume() {
    if (state !== 'paused') return;
    try { av.play(); setState('playing'); } catch (e) { /* ignore */ }
  }
  function seek(ms) {
    if (!av || state === 'idle' || state === 'opening') return;
    try { av.seekTo(Math.max(0, ms), function () {}, function () {}); } catch (e) { /* not seekable */ }
  }
  function position() { try { return av ? av.getCurrentTime() : 0; } catch (e) { return 0; } }
  function duration() { try { return av ? av.getDuration() : 0; } catch (e) { return 0; } }

  function suspend() {
    if (!av) return;
    try {
      var s = av.getState();
      if (s === 'READY' || s === 'PLAYING' || s === 'PAUSED') { av.suspend(); suspended = true; }
    } catch (e) { /* nothing to suspend */ }
  }
  function restore() {
    if (!suspended) return;
    suspended = false;
    try {
      av.restore();
    } catch (e) {
      opts.start = opts.seekable ? lastPos : 0;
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
        out.push({ type: t.type, index: Number(t.index), lang: lang, channels: Number(x.channels) || 0, on: cur[t.type] === Number(t.index) });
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

  // { w, h, codec, bitrate (bit/s), bandwidth, buffer: { ms } or { pct } }; each field 0/'' when the backend does not say.
  function streamInfo() {
    var p = backend(), out = { w: 0, h: 0, codec: '', bitrate: 0, audio: '', bandwidth: '', buffer: null };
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
    state: function () { return state; }
  };
})();
