var KP = self.KP || (self.KP = {});
KP.search = (function () {
  'use strict';

  function normalize(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
      .replace(/œ/g, 'oe').replace(/æ/g, 'ae').replace(/\s+/g, ' ').trim();
  }

  function buildIndex(items, catKey) {
    return items.map(function (it) { return [normalize(it.name), it.id, it[catKey]]; });
  }

  // Ranking: name starts with the query, then a word starts with it, then anywhere. Server order within a tier.
  function find(index, query, limit) {
    var max = limit || 50, q = normalize(query);
    if (q.length < 2) return [];
    var tiers = [[], [], []], seen = {};
    for (var i = 0; i < index.length && tiers[0].length < max; i++) {
      var row = index[i], pos = row[0].indexOf(q);
      if (pos < 0 || seen[row[1]]) continue;
      seen[row[1]] = true;
      tiers[pos === 0 ? 0 : row[0].charAt(pos - 1) === ' ' ? 1 : 2].push(row[1]);
    }
    return tiers[0].concat(tiers[1], tiers[2]).slice(0, max);
  }

  return { normalize: normalize, buildIndex: buildIndex, find: find };
})();
