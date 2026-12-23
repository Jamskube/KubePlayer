// TMDB (themoviedb.org) with the owner's personal key, typed in Réglages > Lecture and kept on the TV only.
// Used for trailers (trailer.js), the cast row and the actor page (FR-16), the age rating, vote, similar titles
// and saga of a fiche, and the IMDb id that omdb.js needs. Nothing here works without a key.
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
  // Not kept in `cache`: for lists read many pages at a time, whose caller keeps the few numbers it wants.
  function fresh(path, query) { return getJSON(API + path + '?api_key=' + encodeURIComponent(key()) + '&' + query); }
  function img(p, size) { return p ? IMG + (size || 'w185') + p : ''; }
  function kindPath(kind) { return kind === 'series' || kind === 'tv' ? 'tv' : 'movie'; }

  // TMDB id of a title the panel gives none for (the second panel's series, 2026-12-05): the first answer of a search by
  // title, within the year when one is known and else without it; '' when TMDB finds nothing.
  // ponytail: trusts TMDB's first match; two works of one title and year can swap. Compare original titles if it bites.
  function find(kind, title, year) {
    var tv = kindPath(kind) === 'tv';
    function ask(y) {
      return get('/search/' + (tv ? 'tv' : 'movie'), 'language=fr-FR&include_adult=false&query=' + encodeURIComponent(title) +
        (y ? (tv ? '&first_air_date_year=' : '&year=') + y : '')).then(function (j) {
        var r = j && j.results && j.results[0];
        return r ? String(r.id) : '';
      });
    }
    if (!title) return Promise.resolve('');
    return ask(year).then(function (id) { return id || !year ? id : ask(''); });
  }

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
        works.push({ kind: kind, tmdb: c.id, title: c.title || c.name || '', original: c.original_title || c.original_name || '', year: String(c.release_date || c.first_air_date || '').slice(0, 4) });
      });
      works.sort(function (a, b) { return (b.year || '0') < (a.year || '0') ? -1 : (b.year || '0') > (a.year || '0') ? 1 : 0; });
      return { name: (j && j.name) || '', photo: img(j && j.profile_path, 'w342'), works: works };
    });
  }

  // Actors whose name matches (Recherche), TMDB's popularity order, 10 at most: { id, name, photo }.
  // ponytail: actors only, since person() lists the roles played; directors need its crew side first.
  function people(q) {
    return get('/search/person', 'language=fr-FR&include_adult=false&query=' + encodeURIComponent(q)).then(function (j) {
      return ((j && j.results) || []).filter(function (p) { return p.known_for_department === 'Acting'; }).slice(0, 10)
        .map(function (p) { return { id: p.id, name: p.name || '', photo: img(p.profile_path) }; });
    });
  }

  // Age rating, Belgium first, then France, then the United States: { country, cert } or null.
  var CERT_COUNTRIES = ['BE', 'FR', 'US'];
  function certification(j, tv) {
    var res = ((tv ? j && j.content_ratings : j && j.release_dates) || {}).results || [];
    for (var i = 0; i < CERT_COUNTRIES.length; i++) {
      var row = res.filter(function (r) { return r.iso_3166_1 === CERT_COUNTRIES[i]; })[0], cert = '';
      if (row && tv) cert = row.rating || '';
      else if (row) (row.release_dates || []).some(function (d) { return (cert = String(d.certification || '').trim()); });
      if (cert) return { country: CERT_COUNTRIES[i], cert: cert };
    }
    return null;
  }
  // "12" → "-12" (French usage), "U"/"TP"/"AL" → "Tous publics"; other countries' labels keep their country.
  function certLabel(c) {
    if (!c) return '';
    if (/^(U|TP|AL|ALL|KT|KT\/EA)$/i.test(c.cert)) return 'Tous publics';
    if (/^\d+$/.test(c.cert)) return '-' + c.cert;
    return c.cert + (c.country === 'US' ? ' (US)' : '');
  }

  function works(list) {
    return (list || []).map(function (r) {
      return { tmdb: r.id, title: r.title || r.name || '', original: r.original_title || r.original_name || '', year: String(r.release_date || r.first_air_date || '').slice(0, 4), poster: img(r.poster_path), vote: Number(r.vote_average) || 0 };
    });
  }

  // One request for the fiche: { vote (0-10), cert, imdb ('tt…' or ''), collection: { id, name } | null, similar: works }.
  // Recommendations first; TMDB's /similar only when it has none.
  function details(kind, id) {
    var tv = kindPath(kind) === 'tv', base = '/' + kindPath(kind) + '/' + encodeURIComponent(id);
    return get(base, 'language=fr-FR&append_to_response=' + (tv ? 'content_ratings' : 'release_dates') + ',recommendations,external_ids').then(function (j) {
      j = j || {};
      var out = { vote: Number(j.vote_average) || 0, votes: Number(j.vote_count) || 0, cert: certification(j, tv),
        imdb: String(j.imdb_id || (j.external_ids || {}).imdb_id || ''),
        collection: !tv && j.belongs_to_collection ? { id: j.belongs_to_collection.id, name: j.belongs_to_collection.name || '' } : null,
        similar: works((j.recommendations || {}).results) };
      if (out.similar.length) return out;
      return get(base + '/similar', 'language=fr-FR').then(function (s) { out.similar = works(s && s.results); return out; }, function () { return out; });
    });
  }

  // A title's backdrop at TMDB's own address ('' when it has none), from its lightest answer: 130 ms where the
  // panel's info takes 440 ms for a film and 1250 ms for a series (measured 2026-11-29). Only the address is kept.
  var backdrops = {};
  function backdrop(kind, id) {
    var k = kindPath(kind) + '/' + encodeURIComponent(id);
    if (!backdrops[k]) {
      backdrops[k] = fresh('/' + k, '').then(function (j) { return img(j && j.backdrop_path, 'w1280'); });
      backdrops[k].catch(function () { delete backdrops[k]; });
    }
    return backdrops[k];
  }

  // A title's lettering as a picture with no background: the French one, else the English one when `title` is also the
  // English name (« Dune », not « Le Parrain »); '' without either.
  function logo(kind, id, title) {
    var path = '/' + kindPath(kind) + '/' + encodeURIComponent(id);
    return fresh(path + '/images', 'include_image_language=fr,en').then(function (j) {
      function best(lang) {
        return ((j && j.logos) || []).filter(function (l) { return l.iso_639_1 === lang && !/\.svg$/i.test(l.file_path); })
          .sort(function (a, b) { return (b.vote_average || 0) - (a.vote_average || 0); })[0];
      }
      var fr = best('fr'), en = !fr && best('en');
      if (!en) return img(fr && fr.file_path, 'w500');
      return fresh(path, 'language=en-US').then(function (t) {
        var same = KP.search.normalize((t && (t.title || t.name)) || '') === KP.search.normalize(title || '');
        return same ? img(en.file_path, 'w500') : '';
      });
    });
  }

  // The titles at least minVotes people rated, best average first, over `pages` pages of TMDB's discover:
  // { tmdbId: { vote, votes } }. Rejects when a page fails, so a half list never ranks.
  // A discover result's names: catalogues without TMDB ids in their lists are matched on them (catalog-lib tmdbFor).
  function named(r) { return { title: r.title || r.name || '', original: r.original_title || r.original_name || '', year: String(r.release_date || r.first_air_date || '').slice(0, 4) }; }
  function wellRated(kind, minVotes, pages) {
    var out = {}, reqs = [];
    for (var p = 1; p <= pages; p++) {
      reqs.push(fresh('/discover/' + kindPath(kind), 'include_adult=false&sort_by=vote_average.desc&vote_count.gte=' + minVotes + '&page=' + p + '&language=fr-FR').then(function (j) {
        ((j && j.results) || []).forEach(function (r) { var w = named(r); w.vote = Number(r.vote_average) || 0; w.votes = Number(r.vote_count) || 0; out[r.id] = w; });
      }));
    }
    return Promise.all(reqs).then(function () { return out; });
  }

  // The titles TMDB files under a discover query ("with_genres=27"): its `pages` most voted pages and its `pages`
  // most popular ones, so both the classics and this year's releases are in. { tmdbId: { title, original, year } }; rejects when a
  // page fails. GENRE_BATCH pages at a time: TMDB refuses bursts above about 50 requests a second.
  var GENRE_BATCH = 20;
  function byGenre(kind, query, pages, parallel) {
    var out = {}, qs = [], size = parallel || GENRE_BATCH;
    ['vote_count.desc', 'popularity.desc'].forEach(function (sort) {
      for (var p = 1; p <= pages; p++) qs.push('include_adult=false&' + query + '&sort_by=' + sort + '&page=' + p + '&language=fr-FR');
    });
    function batch(i) {
      if (i >= qs.length) return Promise.resolve(out);
      return Promise.all(qs.slice(i, i + size).map(function (q) {
        return fresh('/discover/' + kindPath(kind), q).then(function (j) { ((j && j.results) || []).forEach(function (r) { out[r.id] = named(r); }); });
      })).then(function () { return batch(i + size); });
    }
    return batch(0);
  }

  // A saga's films in release order: { name, parts: works }.
  function collection(id) {
    return get('/collection/' + encodeURIComponent(id), 'language=fr-FR').then(function (j) {
      var parts = works(j && j.parts).sort(function (a, b) { return (a.year || '9999') < (b.year || '9999') ? -1 : (a.year || '9999') > (b.year || '9999') ? 1 : 0; });
      return { name: (j && j.name) || '', parts: parts };
    });
  }

  return { enabled: enabled, testKey: testKey, find: find, videos: videos, cast: cast, person: person, people: people, img: img,
    details: details, backdrop: backdrop, logo: logo, wellRated: wellRated, byGenre: byGenre, collection: collection, certification: certification, certLabel: certLabel };
})();
