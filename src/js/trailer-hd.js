// Public, fragmented MP4 tracks for short trailers. AVPlay on the QN86D stays at 144p on
// some multi-audio HLS masters. A single MediaSource keeps the same 1080p pair throughout.
var KP = self.KP || (self.KP = {});
KP.trailerHD = (function () {
  'use strict';
  var MIB = 1024 * 1024, RANGE_MS = 4000, RETRY_MS = [250, 750];
  var TRANSIENT = { 408: true, 500: true, 502: true, 503: true, 504: true };
  function languageRank(f) {
    var track = f.audioTrack;
    if (!track) return 1;
    if (/^fr([.-]|$)/i.test(track.id)) return track.audioIsDefault ? 4 : 3;
    return track.audioIsDefault ? 2 : 0;
  }
  function pick(formats) {
    if (!self.MediaSource || !MediaSource.isTypeSupported || !Array.isArray(formats)) return null;
    var video = null, audio = null;
    formats.forEach(function (f) {
      if (!f || !/^https:\/\/[a-z0-9-]+\.googlevideo\.com\/videoplayback\?/i.test(f.url) ||
          !Number.isSafeInteger(Number(f.contentLength)) || !(f.contentLength > 0) || !f.mimeType) return;
      if (/^video\/mp4; *codecs="avc1\.[a-f0-9]+"/i.test(f.mimeType) && f.height === 1080 &&
          (f.width === undefined || f.width === 1920) && f.contentLength <= 48 * MIB && MediaSource.isTypeSupported(f.mimeType)) {
        if (!video || (!video.width && f.width)) video = f;
      }
      if (/^audio\/mp4; *codecs="mp4a\.40\.2"/i.test(f.mimeType) && f.contentLength <= 8 * MIB &&
          languageRank(f) && MediaSource.isTypeSupported(f.mimeType)) {
        if (!audio || languageRank(f) > languageRank(audio)) audio = f;
      }
    });
    return video && audio ? [video, audio] : null;
  }

  // At most one range in flight per track. Wait for updateend before requesting the next
  // block. The size limits above leave the whole short clip seekable without disk storage.
  function create(pair, onError) {
    var source = new MediaSource(), url = URL.createObjectURL(source), controller = new AbortController();
    var signal = controller.signal, finished = 0;
    function close() {
      if (signal.aborted) return;
      controller.abort();
      URL.revokeObjectURL(url);
    }
    function fail() {
      if (signal.aborted) return;
      close();
      onError();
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
        if (retries >= RETRY_MS.length) { fail(); return; }
        timer = setTimeout(more, RETRY_MS[retries++]);
      }
      // Keep offset unchanged until the entire range arrives. A timeout also covers
      // the body; a late response from an aborted attempt cannot reach appendBuffer.
      async function more() {
        if (signal.aborted) return;
        var end = Math.min(offset + MIB, size) - 1, bytes;
        request = new AbortController();
        var attempt = request.signal;
        timer = setTimeout(retry, RANGE_MS);
        try {
          var response = await fetch(track.url, {
            signal: attempt, credentials: 'omit', redirect: 'error',
            headers: { Range: 'bytes=' + offset + '-' + end }
          });
          if (attempt.aborted) return;
          if (response.status !== 206) {
            if (TRANSIENT[response.status]) retry(); else fail();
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
        try { buffer.appendBuffer(bytes); } catch (e) { fail(); }
      }
      signal.addEventListener('abort', cancel);
      buffer.addEventListener('error', fail);
      buffer.addEventListener('updateend', function () {
        if (signal.aborted) return;
        if (offset < size) { more(); return; }
        if (++finished === pair.length) {
          try { source.endOfStream(); } catch (e) { fail(); }
        }
      });
      more();
    }
    source.addEventListener('sourceopen', function () {
      if (signal.aborted) return;
      try { pair.forEach(feed); } catch (e) { fail(); }
    }, { once: true });
    return { url: url, close: close };
  }
  return { pick: pick, create: create };
})();
