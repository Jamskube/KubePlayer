// Public, fragmented MP4 tracks for short trailers. AVPlay on the QN86D stays at 144p on
// some multi-audio HLS masters. A single MediaSource keeps the selected 1080p or 720p pair throughout.
var KP = self.KP || (self.KP = {});
KP.trailerHD = (function () {
  'use strict';
  var MIB = 1024 * 1024, FIRST_RANGE_MS = 6000, RANGE_MS = 4000, RETRY_MS = [250, 750];
  var AHEAD_S = 15, CHECK_MS = 500;
  var TRANSIENT = { 408: true, 500: true, 502: true, 503: true, 504: true };
  function transient(response) {
    return !!TRANSIENT[response.status] && !(response.headers && response.headers.get('Retry-After'));
  }
  function languageRank(f) {
    var track = f.audioTrack;
    if (!track) return 1;
    if (/^fr([.-]|$)/i.test(track.id)) return track.audioIsDefault ? 4 : 3;
    return track.audioIsDefault ? 2 : 0;
  }
  function pick(formats, height) {
    height = height === 720 ? 720 : 1080;
    var width = height === 720 ? 1280 : 1920;
    if (!self.MediaSource || !MediaSource.isTypeSupported || !Array.isArray(formats)) return null;
    var video = null, audio = null;
    formats.forEach(function (f) {
      if (!f || !/^https:\/\/[a-z0-9-]+\.googlevideo\.com\/videoplayback\?/i.test(f.url) ||
          !Number.isSafeInteger(Number(f.contentLength)) || !(f.contentLength > 0) || !f.mimeType) return;
      if (/^video\/mp4; *codecs="avc1\.[a-f0-9]+"/i.test(f.mimeType) && f.height === height &&
          (f.width === undefined || f.width === width) && f.contentLength <= 48 * MIB && MediaSource.isTypeSupported(f.mimeType)) {
        if (!video || (!video.width && f.width)) video = f;
      }
      if (/^audio\/mp4; *codecs="mp4a\.40\.2"/i.test(f.mimeType) && f.contentLength <= 8 * MIB &&
          languageRank(f) && MediaSource.isTypeSupported(f.mimeType)) {
        if (!audio || languageRank(f) > languageRank(audio)) audio = f;
      }
    });
    return video && audio ? [video, audio] : null;
  }

  // On the QN77F large clips could fill the video buffer in seconds. Pace each track
  // separately after updateend, keeping the next byte offset even when playback pauses.
  function create(pair, onError, position) {
    var source = new MediaSource(), url = URL.createObjectURL(source), controller = new AbortController();
    var signal = controller.signal, finished = 0;
    function close() {
      if (signal.aborted) return;
      controller.abort();
      URL.revokeObjectURL(url);
    }
    function fail(retryable, http) {
      if (signal.aborted) return;
      close();
      onError({ retryable: retryable === true, http: http || 0 });
    }
    function feed(track) {
      var buffer = source.addSourceBuffer(track.mimeType), offset = 0, size = Number(track.contentLength);
      var timer, request, retries = 0;
      function cancel() {
        clearTimeout(timer);
        if (request) request.abort();
      }
      function retry() {
        cancel();
        if (retries >= RETRY_MS.length) { fail(true); return; }
        timer = setTimeout(more, RETRY_MS[retries++]);
      }
      // Keep offset unchanged until the entire range arrives. A timeout also covers
      // the body; a late response from an aborted attempt cannot reach appendBuffer.
      async function more() {
        if (signal.aborted) return;
        var ranges = offset && position && buffer.buffered;
        if (ranges && ranges.length && ranges.end(ranges.length - 1) > position() / 1000 + AHEAD_S) {
          timer = setTimeout(more, CHECK_MS);
          return;
        }
        var end = Math.min(offset + MIB, size) - 1, bytes;
        request = new AbortController();
        var attempt = request.signal;
        timer = setTimeout(retry, offset === 0 && !retries ? FIRST_RANGE_MS : RANGE_MS);
        try {
          var response = await fetch(track.url, {
            signal: attempt, credentials: 'omit', redirect: 'error',
            headers: { Range: 'bytes=' + offset + '-' + end }
          });
          if (attempt.aborted) return;
          if (response.status !== 206) {
            if (transient(response)) retry(); else fail(false, response.status);
            return;
          }
          bytes = await response.arrayBuffer();
        } catch (e) { if (!attempt.aborted) retry(); return; }
        if (attempt.aborted) return;
        if (bytes.byteLength !== end - offset + 1) { retry(); return; }
        clearTimeout(timer);
        request = null;
        retries = 0;
        offset = end + 1;
        try { buffer.appendBuffer(bytes); } catch (e) { fail(true); }
      }
      signal.addEventListener('abort', cancel);
      buffer.addEventListener('error', function () { fail(true); });
      buffer.addEventListener('updateend', function () {
        if (signal.aborted) return;
        if (offset < size) { more(); return; }
        if (++finished === pair.length) {
          try { source.endOfStream(); } catch (e) { fail(true); }
        }
      });
      more();
    }
    source.addEventListener('sourceopen', function () {
      if (signal.aborted) return;
      try { pair.forEach(feed); } catch (e) { fail(true); }
    }, { once: true });
    return { url: url, close: close };
  }
  return { pick: pick, create: create, transient: transient };
})();
