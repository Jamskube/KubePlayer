// Candidate order from APL-TV. Session format from YouTube.js and HLS selection inspired by TizenSmartTube (MIT, NOTICE.md).
var KP = self.KP || (self.KP = {});
KP.trailer = (function () {
  'use strict';

  // A YouTube id as panels store it: a bare id or a full watch/youtu.be link.
  function id(v) {
    var s = String(v == null ? '' : v).trim();
    var m = /(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(s);
    if (m) return m[1];
    return /^[\w-]{11}$/.test(s) ? s : '';
  }

  // The owner's published copy of tools/trailer-relay/index.html.
  var relay = 'https://jamskube.github.io/kp-trailer/';

  function failedResponse(r) {
    return { retryable: KP.trailerHD.transient(r), http: r.status };
  }

  // Experimental, undocumented. Only a fixed pair is playable. A public clip without one
  // can be skipped, while a refusal stops the lookup.
  // No cookies, stored session, downloaded player code or retry on a sign-in challenge.
  async function direct(videoId, signal) {
    if (!/^[\w-]{11}$/.test(videoId) || signal.aborted) return '';
    var base = 'https://www.youtube.com/';
    var session = await fetch(base + 'sw.js_data', { credentials: 'omit', redirect: 'error', signal: signal });
    if (!session.ok) return failedResponse(session);
    var text = await session.text();
    if (!text && !signal.aborted) return { retryable: true };
    if (signal.aborted || text.slice(0, 4) !== ")]}'") return '';
    var visitor = JSON.parse(text.slice(4))[0][2][0][0][13];
    if (typeof visitor !== 'string' || !visitor || visitor.length > 1024) return { retryable: true };
    var client = { clientName: 'VISIONOS', clientVersion: '1.02', hl: 'fr', visitorData: visitor };
    var response = await fetch(base + 'youtubei/v1/player?prettyPrint=false', {
      method: 'POST', credentials: 'omit', redirect: 'error', signal: signal,
      headers: { 'Content-Type': 'application/json', 'X-Goog-Visitor-Id': visitor,
        'X-YouTube-Client-Name': '101', 'X-YouTube-Client-Version': client.clientVersion },
      body: JSON.stringify({ videoId: videoId, context: { client: client } })
    });
    if (!response.ok) return failedResponse(response);
    var data = await response.json(), status = data.playabilityStatus || {};
    // A removed clip is not a refusal of the service. Do not request that clip again.
    if (status.status === 'UNPLAYABLE' || status.status === 'ERROR') return { skip: true };
    if (!status.status && status.playableInEmbed !== false) return { retryable: true };
    if (signal.aborted || status.status !== 'OK' || status.playableInEmbed === false ||
        !data.videoDetails || data.videoDetails.videoId !== videoId || data.videoDetails.isLive) return '';
    var formats = data.streamingData && data.streamingData.adaptiveFormats;
    var media = { hd: KP.trailerHD.pick(formats) };
    if (!media.hd) media.reserve = KP.trailerHD.pick(formats, 720);
    return media;
  }

  // TMDB's videos for a title, best first: French trailer, French teaser, English trailer, any trailer, any teaser,
  // the official one first within each (order adapted from APL-TV, MIT: see NOTICE.md). Clips and featurettes are left out.
  function pick(results) {
    var yt = (results || []).filter(function (v) { return v && v.site === 'YouTube' && id(v.key); });
    var out = [];
    [['fr', 'Trailer'], ['fr', 'Teaser'], ['en', 'Trailer'], ['', 'Trailer'], ['', 'Teaser']].forEach(function (b) {
      yt.filter(function (v) { return v.type === b[1] && (!b[0] || v.iso_639_1 === b[0]); })
        .sort(function (x, y) { return (y.official ? 1 : 0) - (x.official ? 1 : 0); })
        .forEach(function (v) { if (out.indexOf(v.key) < 0) out.push(v.key); });
    });
    return out;
  }

  // Ids to try in order: TMDB's (when the owner gave a key and the title has a TMDB id), then the provider's,
  // which is often a press clip or a fan upload that YouTube refuses to embed (measured 2026-11-24).
  function candidates(kind, tmdbId, providerId) {
    var mine = id(providerId);
    var tmdb = KP.tmdb.enabled() && tmdbId ? KP.tmdb.videos(kind, tmdbId).then(pick, function () { return []; }) : Promise.resolve([]);
    return tmdb.then(function (ids) { return mine && ids.indexOf(mine) < 0 ? ids.concat(mine) : ids; });
  }
  // Whether a title gets a Bande-annonce button before anything is fetched.
  function available(tmdbId, providerId) { return !!(id(providerId) || (tmdbId && KP.tmdb.enabled())); }

  // Own the pending request on the screen so Back cancels it and a second OK cannot open another player.
  function show(kind, tmdbId, providerId, title) {
    KP.app.push('trailer', { kind: kind, tmdbId: tmdbId, providerId: providerId, title: title });
  }

  return { id: id, direct: direct, show: show, pick: pick, candidates: candidates, available: available, relay: relay };
})();
