var KP = self.KP || (self.KP = {});
// Pure display helpers shared by the screens.
KP.fmt = (function () {
  'use strict';
  // Codes may chain: "4K-FR-HDR - Retour à Zombieland (2019)" (a fourth panel, 2026-12-05).
  var PREFIX = /^\s*(\|[^|]{1,8}\||\[[^\]]{1,8}\]|[A-Z0-9+]{2,5}(?:-[A-Z0-9+]{2,5})*(?:\s*[-:|]|\s+[★☆✪◉❖●•]))\s*/;

  // "EN - The Secret Agent (2025)" -> { title: "The Secret Agent", year: "2025" }; a country tag after the year
  // ("The Witch Farm (2026) (GB)") goes with it. The second panel writes "FR ★ Equilibrium - 2002 [HD]": its
  // trailing tags (quality, "[Multi Sub]") go and the year follows a dash.
  function title(name) {
    // A language word after the year goes too: "Big Brother (2018)  VOSTFR".
    var s = String(name == null ? '' : name).replace(PREFIX, '').replace(/(?:\s*\[(?!\d{4}\])[^\]]*\])+\s*$/, '')
      .replace(/\s+(?:VOSTFR|VOST|VFF|VFQ|VF|MULTI(?:-?SUBS?)?)\s*$/i, '');
    var m = /\s*(?:[([](\d{4})[)\]](?:\s*[([][A-Z]{2,3}[)\]])?|\s-\s(\d{4}))\s*$/.exec(s);
    return { title: (m ? s.slice(0, m.index) : s).trim(), year: m ? m[1] || m[2] : '' };
  }

  // Age of a Unix time in seconds, short ("Hier", "3 j") or as a phrase ("arrivé hier", the home hero's kicker).
  function ago(sec, now) {
    if (!sec) return '';
    var days = Math.floor(((now || Date.now()) / 1000 - sec) / 86400);
    if (days < 1) return 'Nouveau';
    if (days < 2) return 'Hier';
    if (days < 7) return days + ' j';
    if (days < 30) return Math.floor(days / 7) + ' sem.';
    return Math.floor(days / 30) + ' mois';
  }
  function arrived(sec, now) {
    var a = ago(sec, now);
    if (!a) return '';
    if (a === 'Nouveau') return 'arrivé aujourd’hui';
    if (a === 'Hier') return 'arrivé hier';
    return 'arrivé il y a ' + a.replace(' j', ' jours').replace(' sem.', ' semaines');
  }

  // 6720 -> "1 h 52", 840 -> "14 min"
  function duration(sec) {
    sec = Math.round(Number(sec) || 0);
    var h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60);
    return h ? h + ' h ' + ('0' + m).slice(-2) : m + ' min';
  }
  // ms -> "1:02:05" or "34:05"
  function clock(ms) {
    var s = Math.max(0, Math.floor(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), r = s % 60;
    return (h ? h + ':' + ('0' + m).slice(-2) : m) + ':' + ('0' + r).slice(-2);
  }
  // "01:52:00" or a number of seconds -> seconds
  function seconds(v) {
    if (typeof v === 'number') return v;
    var p = String(v || '').split(':').map(Number);
    if (p.some(isNaN)) return 0;
    return p.reduce(function (a, b) { return a * 60 + b; }, 0);
  }
  // Length of a title from its info, in seconds: the "01:20:00" duration first. duration_secs comes next, but some
  // panels fill it with minutes ("102", seen on the owner's account): under 600 it is read as minutes.
  function infoSeconds(inf) {
    inf = inf || {};
    var s = seconds(inf.duration);
    if (s > 0) return s;
    var n = Number(inf.duration_secs) || 0;
    return n > 0 && n < 600 ? n * 60 : n;
  }
  // Xtream ratings are out of 10; the scale is written so "0,9" and "9,6" read alike.
  function rating(r) { return r ? String(Math.round(r * 10) / 10).replace('.', ',') + '/10' : ''; }

  // Panels often repeat the series name and code in the episode title: "Brume - S01E02 - La Nuit" -> "La Nuit".
  // '' when nothing is left.
  function episodeTitle(e, series) {
    var t = title(e.title).title;
    if (series && t.toLowerCase().indexOf(series.toLowerCase()) === 0) t = t.slice(series.length);
    // The panel's series name often differs from the fiche's ("Grey's Anatomy - S01E02 - …" under a longer title):
    // whatever comes before the episode code is that name.
    t = t.replace(/^.*?(?=\bS\d+\s*E\d+\b)/i, '');
    return t.replace(/^[\s\-:|]*(S\d+\s*E\d+)?[\s\-:|]*/i, '');
  }

  return { title: title, ago: ago, arrived: arrived, duration: duration, clock: clock, seconds: seconds, infoSeconds: infoSeconds, rating: rating, episodeTitle: episodeTitle };
})();
