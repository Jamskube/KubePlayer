// Découvrir (screens/discover.js): what the profile is watching, watched, likes or saved for later turned into seeds,
// and the TMDB recommendations of those seeds merged into one ranking. Pure: the screen reads the data and asks TMDB.
var KP = self.KP || (self.KP = {});
KP.discover = (function () {
  'use strict';
  // Watching or having watched says more than a favourite, a favourite more than a title only saved for later.
  var W = { resume: 3, watched: 3, fav: 2, later: 1 };

  function idOf(s) { return s !== '' && isFinite(Number(s)) ? Number(s) : s; }

  // d: { resume: db.resume.recent() entries (newest first), watched: the `watched` map (marking order),
  //      favs: { vod, series } as db.favs.list gives them (oldest first), later: { vod, series } (newest first) }.
  // Returns [{ type: 'vod' | 'series', id, w, src }], one per title with its strongest signal: in progress first,
  // then watched (latest first), favourites (latest first), À voir. Episodes count through their series' resume
  // entry; a watched mark names an episode, not its series, so it is not read.
  function seeds(d) {
    var out = [], at = {};
    function add(type, id, src) {
      if (id == null || id === '') return;
      var k = type + ':' + id, s = out[at[k]];
      if (s) { if (W[src] > s.w) { s.w = W[src]; s.src = src; } return; }
      at[k] = out.length;
      out.push({ type: type, id: id, w: W[src], src: src });
    }
    (d.resume || []).forEach(function (r) {
      if (r.type === 'vod') add('vod', r.id, 'resume');
      else if (r.type === 'next') add('series', r.id, 'resume');
      else if (r.type === 'episode') add('series', r.seriesId, 'resume');
    });
    Object.keys(d.watched || {}).reverse().forEach(function (k) { if (k.indexOf('vod:') === 0) add('vod', idOf(k.slice(4)), 'watched'); });
    ['vod', 'series'].forEach(function (t) { ((d.favs || {})[t] || []).slice().reverse().forEach(function (f) { add(t, f.id, 'fav'); }); });
    ['vod', 'series'].forEach(function (t) { ((d.later || {})[t] || []).forEach(function (x) { add(t, x.id, 'later'); }); });
    return out;
  }

  // recs: [{ seed, works }], works being TMDB's recommendations for that seed, best first ([{ tmdb, … }]), all of one
  // kind (a film and a series may share a TMDB id). skip: { <tmdb id>: true } for what the profile already watched,
  // follows or saved. Returns [{ w, score, by }] best first: a work several seeds recommend adds up its scores, and
  // `by` is the seed that weighed most for it.
  function rank(recs, skip) {
    var acc = {}, list = [];
    recs.forEach(function (r) {
      var n = r.works.length;
      r.works.forEach(function (w, i) {
        if (!w || skip[w.tmdb]) return;
        var s = r.seed.w * (1 - i / (n + 1)), a = acc[w.tmdb];
        if (!a) { a = acc[w.tmdb] = { w: w, score: 0, by: r.seed, top: 0 }; list.push(a); }
        a.score += s;
        if (s > a.top) { a.top = s; a.by = r.seed; }
      });
    });
    return list.sort(function (x, y) { return y.score - x.score; });
  }

  // The categories the seeds come from, heaviest first (ties: the one met first). catOf(seed): a category key or null.
  function topCats(list, catOf) {
    var n = {}, order = [];
    list.forEach(function (s) {
      var c = catOf(s);
      if (c == null) return;
      if (!(c in n)) { n[c] = 0; order.push(c); }
      n[c] += s.w;
    });
    return order.sort(function (a, b) { return n[b] - n[a]; });
  }

  return { W: W, seeds: seeds, rank: rank, topCats: topCats };
})();
