var KP = self.KP || (self.KP = {});
KP.search = (function () {
  'use strict';

  function normalize(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/[\u2018\u2019\u02bc]/g, "'").replace(/\s+/g, ' ').trim();
  }

  function buildIndex(items, catKey) {
    // A fourth cell, the TMDB id, when known: the actor page finds the subscription's titles through it.
    return items.map(function (it) { var r = [normalize(it.name), it.id, it[catKey]]; if (it.tmdb) r.push(it.tmdb); return r; });
  }

  // "ga tr" or "g t" matches "Game of Thrones". No word arrays allocated for the catalogue.
  function prefixes(name, words) {
    var at = 0;
    for (var j = 0; j < words.length; j++) {
      var i = name.indexOf(words[j], at);
      while (i > 0 && name.charAt(i - 1) !== ' ') i = name.indexOf(words[j], i + 1);
      if (i < 0) return false;
      at = i + words[j].length;
    }
    return true;
  }

  // Ranking: name starts with the query, then a word starts with it, then anywhere. Server order within a tier.
  function find(index, query, limit) {
    var max = limit || 50, q = normalize(query);
    if (q.length < 2) return [];
    var tiers = [[], [], [], []], seen = Object.create(null);
    var words = q.indexOf(' ') >= 0 ? q.split(' ') : null;
    for (var i = 0; i < index.length && tiers[0].length < max; i++) {
      var row = index[i], pos = row[0].indexOf(q);
      if (pos < 0 && (!words || tiers[3].length >= max || !prefixes(row[0], words))) continue;
      if (seen[row[1]]) continue;
      seen[row[1]] = true;
      tiers[pos < 0 ? 3 : pos === 0 ? 0 : row[0].charAt(pos - 1) === ' ' ? 1 : 2].push(row[1]);
    }
    return tiers[0].concat(tiers[1], tiers[2], tiers[3]).slice(0, max);
  }

  return { normalize: normalize, buildIndex: buildIndex, find: find };
})();
