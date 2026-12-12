// Public, fragmented MP4 tracks for short trailers. AVPlay on the QN86D stays at 144p on
// some multi-audio HLS masters. One MediaSource lets the TV decode a chosen HD pair instead.
var KP = self.KP || (self.KP = {});
KP.trailerHD = (function () {
  'use strict';
  var MIB = 1024 * 1024;
  function languageRank(f) {
    var track = f.audioTrack;
    if (!track) return 1;
    if (/^fr([.-]|$)/i.test(track.id)) return track.audioIsDefault ? 4 : 3;
    return track.audioIsDefault ? 2 : 0;
  }
  function pick(formats, cap) {
    if (!self.MediaSource || !MediaSource.isTypeSupported || !Array.isArray(formats)) return null;
    var video = null, audio = null, max = String(cap) === '720' ? 720 : 1080;
    formats.forEach(function (f) {
      if (!f || !/^https:\/\/[a-z0-9-]+\.googlevideo\.com\/videoplayback\?/i.test(f.url) ||
          !Number.isSafeInteger(Number(f.contentLength)) || !(f.contentLength > 0) || !f.mimeType) return;
      if (/^video\/mp4; *codecs="avc1\.[a-f0-9]+"/i.test(f.mimeType) && f.height >= 720 &&
          f.height <= max && f.contentLength <= 48 * MIB && MediaSource.isTypeSupported(f.mimeType)) {
        if (!video || f.height > video.height) video = f;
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
      buffer.addEventListener('error', fail);
      async function more() {
        if (signal.aborted) return;
        try {
          if (offset >= size) {
            if (++finished === pair.length) source.endOfStream();
            return;
          }
          var end = Math.min(offset + MIB, size) - 1;
          var response = await fetch(track.url, {
            signal: signal, credentials: 'omit', redirect: 'error',
            headers: { Range: 'bytes=' + offset + '-' + end }
          });
          if (response.status !== 206) { fail(); return; }
          var bytes = await response.arrayBuffer();
          if (signal.aborted) return;
          if (bytes.byteLength !== end - offset + 1) { fail(); return; }
          offset = end + 1;
          buffer.appendBuffer(bytes);
        } catch (e) { fail(); }
      }
      buffer.addEventListener('updateend', more);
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
