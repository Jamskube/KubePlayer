var KP = self.KP || (self.KP = {});
KP.seriesProgress = (function () {
  'use strict';

  // Numbered episodes only. Specials and duplicate cuts do not change the season or progress.
  function summary(ss, seen) {
    var total = 0, watched = 0, season = 0, number = 0, next = null;
    ss.list.forEach(function (s) {
      if (!(Number(s) > 0)) return;
      var numbers = {};
      ss.byS[s].forEach(function (e) {
        var n = Number(e.episode_num);
        if (!(n > 0)) return;
        if (!numbers[n]) numbers[n] = { ep: e, seen: false };
        if (seen['episode:' + e.id]) numbers[n].seen = true;
      });
      Object.keys(numbers).forEach(function (key) {
        var n = Number(key);
        total++;
        if (numbers[n].seen) watched++;
        else if (!next) next = numbers[n].ep;
        if (+s > season || (+s === season && n > number)) { season = +s; number = n; }
      });
    });
    return { total: total, watched: watched, season: season, number: number, next: next };
  }

  // An empty response cannot reset the last good observation. Opening the sheet acknowledges its latest episode.
  function status(previous, stats, cat, opened) {
    if (!stats.total) return null;
    var notice = '';
    if (previous && !opened) {
      notice = previous.notice || '';
      if (stats.season > previous.season) notice = 'Saison ' + stats.season;
      else if (stats.season === previous.season && stats.number > previous.number) notice = 'S' + stats.season + ' · É' + stats.number;
      else if (stats.season < previous.season || stats.number < previous.number) return null;
    }
    return { season: stats.season, number: stats.number, notice: notice, cat: cat, checked: Date.now() };
  }

  // Only after an explicit series sync. One metadata request at a time, oldest checks first, never a stream.
  function check(favs, signal, changed) {
    if (!favs.length) return Promise.resolve();
    var A = KP.app, account = A.account(), hidden = KP.catlib.hiddenCats('series');
    if (!account) return Promise.resolve();
    return KP.catlib.index('series').then(function (index) {
      if (signal.aborted) return;
      var cats = Object.create(null);
      favs.forEach(function (f) { cats[f.id] = null; });
      index.forEach(function (r) { if (r[1] in cats) cats[r[1]] = r[2]; });
      function age(f) { return f.status && f.status.checked || 0; }
      var queue = favs.filter(function (f) {
        var c = cats[f.id];
        return c != null && !hidden[c] && c !== KP.catlib.ADULT && KP.profiles.allowed('series', f);
      }).sort(function (a, b) { return age(a) - age(b) || b.at - a.at; }).slice(0, 8);
      function next() {
        if (signal.aborted || !queue.length) return;
        var f = queue.shift(), url = KP.xtream.apiUrl(account, 'get_series_info', { series_id: f.id });
        return fetch(url, { signal: signal }).then(function (r) {
          if (r.status === 404 || r.status === 410) return null;
          if (!r.ok) throw new Error('Séries indisponibles');
          return r.json().catch(function () { return null; });
        }).then(function (r) {
          if (signal.aborted) return;
          var s;
          try { s = status(f.status, summary(KP.xtream.seasons(r), {}), cats[f.id], false); }
          catch (e) { return; }
          if (!s) return;
          return KP.db.favs.seriesStatus(f.id, s).then(function () {
            f.status = s;
            if (!signal.aborted && s.notice) changed();
          });
        }).then(next);
      }
      return next();
    });
  }

  return { summary: summary, status: status, check: check };
})();
