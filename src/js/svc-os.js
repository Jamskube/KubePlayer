// OpenSubtitles REST API (api.opensubtitles.com/api/v1): search by TMDB id, download as SRT, keep it where the
// player can read it. The key (setting osKey) is the owner's consumer key; it never goes into a message.
var KP = self.KP || (self.KP = {});
KP.opensubs = (function () {
  'use strict';
  var api = { base: 'https://api.opensubtitles.com/api/v1' };
  var UA = 'KubePlayer v0.0.1';

  function headers(key) {
    // Browsers refuse to set User-Agent: the API takes X-User-Agent from them.
    return { 'Api-Key': key, 'X-User-Agent': UA, 'Content-Type': 'application/json', Accept: 'application/json' };
  }

  // t: { tmdb, imdb, title, year } for a film, the same for the series plus { season, episode } for an episode. The
  // title is found by its TMDB id, else its IMDb id (digits only), else its name and year: panels without TMDB ids
  // left the search empty (2026-12-05). The API wants its parameters sorted and in lower case (it redirects
  // otherwise, which costs a request).
  function query(t, lang) {
    var ep = t.season != null, p = { languages: lang }, imdb = String(t.imdb || '').replace(/^tt0*/, '');
    if (t.tmdb) p[ep ? 'parent_tmdb_id' : 'tmdb_id'] = t.tmdb;
    else if (imdb) p[ep ? 'parent_imdb_id' : 'imdb_id'] = imdb;
    else { p.query = t.title; if (t.year && !ep) p.year = t.year; }
    if (ep) { p.season_number = t.season; p.episode_number = t.episode; }
    return '/subtitles?' + Object.keys(p).sort().map(function (k) { return k + '=' + encodeURIComponent(String(p[k]).toLowerCase()); }).join('&');
  }

  function why(status) {
    if (status === 401 || status === 403) return 'OpenSubtitles refuse la clé enregistrée.';
    if (status === 406) return 'Quota de téléchargements du jour atteint.';
    if (status === 429) return 'Trop de demandes à OpenSubtitles : réessayez dans un instant.';
    return 'OpenSubtitles ne répond pas (' + status + ').';
  }
  // Our own errors carry fr, a French sentence for the viewer. Anything else (network down, CORS, a body that is
  // not JSON) becomes one sentence too: raw English never reaches a toast.
  function fail(msg) { var e = new Error(msg); e.fr = true; return e; }
  function french(e) { throw e && e.fr ? e : fail('Connexion impossible à OpenSubtitles.'); }
  function json(r) {
    if (!r.ok) throw fail(why(r.status));
    return r.json();
  }

  // -> [{ id: file id, name, lang, count, hi }], most downloaded first as the API sends them.
  function search(key, t, lang) {
    return fetch(api.base + query(t, lang || 'fr'), { headers: headers(key) }).then(json).then(function (b) {
      return ((b && b.data) || []).map(function (d) {
        var a = (d && d.attributes) || {}, f = (a.files || [])[0];
        return f && f.file_id ? { id: f.file_id, name: String(a.release || f.file_name || 'Sous-titres'), lang: String(a.language || ''), count: Number(a.download_count) || 0, hi: !!a.hearing_impaired } : null;
      }).filter(Boolean);
    }).then(null, french);
  }

  // -> { text (SRT), remaining (downloads left today, or null when not said) }.
  function download(key, fileId) {
    var left = null;
    return fetch(api.base + '/download', { method: 'POST', headers: headers(key), body: JSON.stringify({ file_id: fileId, sub_format: 'srt' }) })
      .then(json).then(function (b) {
        if (typeof b.remaining === 'number') left = b.remaining;
        if (!b.link) throw fail(left === 0 ? why(406) : 'OpenSubtitles ne donne pas le fichier.');
        return fetch(b.link);
      }).then(function (r) {
        if (!r.ok) throw fail('Téléchargement du sous-titre impossible (' + r.status + ').');
        return r.text();
      }).then(function (text) { return { text: text, remaining: left }; }, french);
  }

  function srtToVtt(srt) {
    var body = String(srt || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
      .replace(/(\d+:\d\d:\d\d),(\d{1,3})/g, function (m, hms, frac) { return hms + '.' + (frac + '00').slice(0, 3); });
    return 'WEBVTT\n\n' + body.trim() + '\n';
  }

  // Tizen: the SRT in the app's private tmp folder, as the absolute path setExternalSubtitlePath takes.
  // Chrome: a WebVTT blob URL for the <track> of the stand-in player.
  function keep(text, fileId) {
    var fs = self.tizen && self.tizen.filesystem;
    if (fs && fs.openFile && fs.toURI) {
      try {
        var where = 'wgt-private-tmp/kp-sub-' + String(fileId).replace(/\W/g, '') + '.srt', h = fs.openFile(where, 'w');
        h.writeString(text);
        h.close();
        return Promise.resolve(decodeURI(fs.toURI(where).replace(/^file:\/\//, '')));
      } catch (e) { return Promise.reject(new Error('Le sous-titre ne peut pas être enregistré sur le téléviseur.')); }
    }
    if (self.Blob && self.URL && URL.createObjectURL) return Promise.resolve(URL.createObjectURL(new Blob([srtToVtt(text)], { type: 'text/vtt' })));
    return Promise.reject(new Error('Sous-titres externes indisponibles ici.'));
  }

  api.query = query;
  api.search = search;
  api.download = download;
  api.srtToVtt = srtToVtt;
  api.keep = keep;
  return api;
})();
