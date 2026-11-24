// TMDB (themoviedb.org) with the owner's personal key, typed in Réglages > Lecture and kept on the TV only.
// Used for trailers (trailer.js), the cast row and the actor page (FR-16). Nothing here works without a key.
var KP = self.KP || (self.KP = {});
KP.tmdb = (function () {
  'use strict';
  var API = 'https://api.themoviedb.org/3', IMG = 'https://image.tmdb.org/t/p/';
  // ponytail: answers cached for the app's lifetime; a TV session is short and titles do not change cast.
  var cache = {};

  function key() { return String((KP.app.settings() || {}).tmdbKey || ''); }
  function enabled() { return !!key(); }

  function getJSON(url) {
    return fetch(url).then(function (r) { if (!r.ok) throw new Error('TMDB ' + r.status); return r.json(); });
  }
  function get(path, query) {
    var url = API + path + '?api_key=' + encodeURIComponent(key()) + (query ? '&' + query : '');
    if (!cache[url]) cache[url] = getJSON(url).catch(function (e) { delete cache[url]; throw e; });
    return cache[url];
  }
  function img(p, size) { return p ? IMG + (size || 'w185') + p : ''; }
  function kindPath(kind) { return kind === 'series' || kind === 'tv' ? 'tv' : 'movie'; }

  // True when TMDB accepts the key.
  function testKey(k) {
    return getJSON(API + '/configuration?api_key=' + encodeURIComponent(k)).then(function (j) { return !!(j && j.images); }, function () { return false; });
  }

  function videos(kind, id) {
    return get('/' + kindPath(kind) + '/' + encodeURIComponent(id) + '/videos', 'language=fr-FR&include_video_language=fr,en,null')
      .then(function (j) { return (j && j.results) || []; });
  }

  // Up to 15 actors, billing order: { id, name, role, photo }. Series use aggregate_credits (every season's cast).
  function cast(kind, id) {
    var tv = kindPath(kind) === 'tv';
    return get('/' + kindPath(kind) + '/' + encodeURIComponent(id) + (tv ? '/aggregate_credits' : '/credits'), 'language=fr-FR')
      .then(function (j) {
        return ((j && j.cast) || []).slice(0, 15).map(function (c) {
          var role = tv ? ((c.roles || [])[0] || {}).character : c.character;
          return { id: c.id, name: c.name || '', role: role || '', photo: img(c.profile_path) };
        });
      });
  }

  // An actor and the titles they played in: { name, photo, works: [{ kind: 'vod'|'series', tmdb, title, year }] }, newest first.
  function person(id) {
    return get('/person/' + encodeURIComponent(id), 'language=fr-FR&append_to_response=combined_credits').then(function (j) {
      var seen = {}, works = [];
      (((j && j.combined_credits) || {}).cast || []).forEach(function (c) {
        if (c.media_type !== 'movie' && c.media_type !== 'tv') return;
        var kind = c.media_type === 'tv' ? 'series' : 'vod', k = kind + c.id;
        if (seen[k]) return;
        seen[k] = true;
        works.push({ kind: kind, tmdb: c.id, title: c.title || c.name || '', year: String(c.release_date || c.first_air_date || '').slice(0, 4) });
      });
      works.sort(function (a, b) { return (b.year || '0') < (a.year || '0') ? -1 : (b.year || '0') > (a.year || '0') ? 1 : 0; });
      return { name: (j && j.name) || '', photo: img(j && j.profile_path, 'w342'), works: works };
    });
  }

  return { enabled: enabled, testKey: testKey, videos: videos, cast: cast, person: person, img: img };
})();
