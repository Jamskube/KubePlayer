// YouTube hand-over adapted from APL-TV (MIT): see NOTICE.md.
var KP = self.KP || (self.KP = {});
KP.trailer = (function () {
  'use strict';
  var YOUTUBE_APP = '111299001912';

  // A YouTube id as panels store it: a bare id or a full watch/youtu.be link.
  function id(v) {
    var s = String(v == null ? '' : v).trim();
    var m = /(?:v=|youtu\.be\/|embed\/)([\w-]{11})/.exec(s);
    if (m) return m[1];
    return /^[\w-]{11}$/.test(s) ? s : '';
  }

  // Opens the trailer in TizenTube when the owner installed it, else in the TV's YouTube app. onFail(message).
  function open(videoId, onFail) {
    var Z = self.tizen;
    if (!Z || !Z.application) { self.open('https://www.youtube.com/watch?v=' + videoId, '_blank'); return; }
    function launch(appId, payload, next) {
      try {
        Z.application.launchAppControl(
          new Z.ApplicationControl('http://tizen.org/appcontrol/operation/view', null, null, null, [new Z.ApplicationControlData('PAYLOAD', [payload])]),
          appId, function () {}, function () { if (next) next(); else onFail('YouTube ne peut pas s’ouvrir sur ce téléviseur.'); });
      } catch (e) { if (next) next(); else onFail('YouTube ne peut pas s’ouvrir sur ce téléviseur.'); }
    }
    function youtube() { launch(YOUTUBE_APP, JSON.stringify({ values: 'v=' + videoId })); }
    try {
      Z.application.getAppsInfo(function (apps) {
        var tt = apps.filter(function (a) { return /tizentube/i.test(a.id + ' ' + a.name); })[0];
        if (tt) launch(tt.id, JSON.stringify({ args: 'v=' + videoId }), youtube); else youtube();
      }, youtube);
    } catch (e) { youtube(); }
  }

  // The owner's published copy of tools/trailer-relay/index.html (https). Empty: the YouTube app plays trailers.
  var relay = 'https://jamskube.github.io/kp-trailer/';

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

  // The Bande-annonce button: in the app through the relay, else in the YouTube app.
  function show(kind, tmdbId, providerId, title) {
    var A = KP.app;
    candidates(kind, tmdbId, providerId).then(function (ids) {
      if (!ids.length) A.toast('Aucune bande-annonce trouvée pour ce titre.');
      else if (relay) A.push('trailer', { ids: ids, title: title });
      else open(ids[0], A.toast);
    });
  }

  return { id: id, open: open, show: show, pick: pick, candidates: candidates, available: available, relay: relay };
})();
