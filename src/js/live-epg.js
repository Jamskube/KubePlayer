// Guide data shared by Direct, the guide grid and Recherche: one memoised request per channel, times shifted by
// the epgOffsetMin setting, and the pure helpers (programme search, grid slicing, what OK does on a programme).
var KP = self.KP || (self.KP = {});
KP.liveEpg = (function () {
  'use strict';

  var TTL = 30 * 60000, DAY = 86400000, HALF = 1800000, FULL_MAX = 40, SHORT_MAX = 240;
  var DAYS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  var MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
  var shortC = {}, fullC = {};

  function offsetMs() { return (Number(KP.app.settings().epgOffsetMin) || 0) * 60000; }

  // Entries sorted by start, duplicates and empty slots dropped, every time moved by offMs.
  function entries(r, offMs) {
    var seen = {}, out = [];
    ((r && r.epg_listings) || []).forEach(function (raw) {
      var e = KP.xtream.epgEntry(raw);
      if (!(e.end > e.start) || seen[e.start]) return;
      seen[e.start] = true;
      e.start += offMs;
      e.end += offMs;
      out.push(e);
    });
    return out.sort(function (a, b) { return a.start - b.start; });
  }

  // A failed request rejects and leaves the cache, so the next look asks again instead of keeping [] for 30 min.
  // `max` bounds the cache: past it, the least recently used channel goes. `used` is a counter, not a time: looks
  // in the same millisecond tied, and the tie fell to the lowest id.
  var useTick = 0;
  function memo(cache, ch, load, max, current, byHand) {
    var off = offsetMs(), c = cache[ch.id];
    // Opened by hand: not behind a background lookup still waiting its turn, which then drops itself.
    if (byHand && c && !c.list) c = null;
    if (c && Date.now() - c.at < TTL && c.off === off) {
      // The user can reopen this channel in the player during the first import.
      if (!c.list && c.current && !c.current()) c.current = current;
      c.used = ++useTick;
      return c.p;
    }
    c = cache[ch.id] = { at: Date.now(), used: ++useTick, off: off, ch: ch, list: null, current: current };
    function wanted() { return cache[ch.id] === c && (!c.current || c.current()); }
    c.p = load(off, wanted).then(function (list) { c.current = null; c.list = list; return list; }, function (err) {
      if (cache[ch.id] === c) delete cache[ch.id];
      throw err;
    });
    var ids = Object.keys(cache);
    if (max && ids.length > max) {
      ids.sort(function (a, b) { return cache[a].used - cache[b].used; });
      ids.slice(0, ids.length - max).forEach(function (id) { delete cache[id]; });
    }
    return c.p;
  }

  // Some panels return just the current programme. It can finish long before the cache TTL.
  function exhausted(c, now) {
    return c && c.list && c.list.length && c.list[c.list.length - 1].end <= now;
  }
  function upcoming(list) {
    var now = Date.now();
    return list.filter(function (e) { return e.end > now; }).slice(0, 6);
  }
  // Some panels return HTTP 500 for every stream on one of the two guide
  // endpoints. Stop a missing XMLTV match from causing a request per row.
  var failures = {};
  // byHand: a guide the viewer opened (Replay). Every other lookup follows the focus, so it counts as background.
  function request(action, params, tries, wanted, byHand) {
    var scope = failures, f = scope[action];
    if (f && f.until > Date.now()) return Promise.reject(new Error('Guide temporairement indisponible'));
    return KP.app.api(action, params, tries, null, wanted, function () { return byHand ? 0 : 2; }).then(function (r) {
      delete scope[action];
      return r;
    }, function (e) {
      if (e && e.status === 500) {
        var now = Date.now(), last = scope[action];
        scope[action] = { at: now, until: last && now - last.at < 60000 ? now + 60000 : 0 };
      }
      throw e;
    });
  }
  // Neighbours in Direct may only read local data. An unmatched row must
  // remain a miss so selecting it can still ask the panel.
  function warm(ch, current) {
    if (!KP.xmltv) return Promise.resolve();
    var off = offsetMs(), cache = shortC, c = cache[ch.id];
    if (c && c.off === off && Date.now() - c.at < TTL && !exhausted(c, Date.now()) && (!c.current || c.current())) return Promise.resolve();
    return KP.xmltv.get(ch, off, current).then(function (list) {
      if (!list.length || cache !== shortC || (current && !current()) || off !== offsetMs()) return;
      if (exhausted(cache[ch.id], Date.now())) delete cache[ch.id];
      return memo(cache, ch, function () { return Promise.resolve(upcoming(list)); }, SHORT_MAX);
    }).catch(function () {});
  }
  function shortP(ch, once, current, byHand) {
    if (exhausted(shortC[ch.id], Date.now())) delete shortC[ch.id];
    return memo(shortC, ch, function (off, wanted) {
      var cache = shortC;
      function remote() {
        // Speculative loads must not start delayed retries after the picker is closed.
        return request('get_short_epg', { stream_id: ch.id, limit: 6 }, once ? Infinity : 0, wanted, byHand).then(function (r) {
          return upcoming(entries(r, off));
        });
      }
      if (!KP.xmltv) return remote();
      return KP.xmltv.get(ch, off, wanted).then(function (list) {
        if (list.length) return upcoming(list);
        if (cache !== shortC || !wanted()) throw new Error('Demande annulée');
        return remote();
      });
    }, SHORT_MAX, current, byHand);
  }

  // On air and next (get_short_epg), from now on; [] when the request fails.
  function short(ch, current) {
    return shortP(ch, false, current).then(function (list) {
      var now = Date.now();
      return list.length && list[0].end <= now ? list.filter(function (e) { return e.end > now; }) : list;
    }).catch(function () { return []; });
  }

  // Every programme the panel has for the channel: the archive days back and as far ahead as it goes; the short
  // guide when the table is empty. Rejects on a failed request (the guide grid shows it and asks again later).
  function table(ch, off, wanted, byHand) {
    return request('get_simple_data_table', { stream_id: ch.id }, 0, wanted, byHand).then(function (r) { return entries(r, off); });
  }
  function full(ch, current, byHand) {
    return memo(fullC, ch, function (off, wanted) {
      var cache = fullC;
      function remote() {
        return table(ch, off, wanted, byHand).then(function (list) { return list.length ? list : shortP(ch, false, wanted, byHand); });
      }
      if (!KP.xmltv) return remote();
      return KP.xmltv.get(ch, off, wanted).then(function (list) {
        if (list.length) return list;
        if (cache !== fullC || !wanted()) throw new Error('Demande annulée');
        return remote();
      });
    }, FULL_MAX, current, byHand);
  }

  // The explicit replay view can have more days than the compact TV guide.
  function archive(ch) {
    if (!KP.xmltv || !ch.arch) return full(ch, null, true);
    var off = offsetMs();
    return KP.xmltv.get(ch, off).then(function (local) {
      if (!local.length) return full(ch, null, true);
      return table(ch, off, null, true).then(function (list) { return list.length ? list : local; }, function () { return local; });
    });
  }

  // The resolved short guide of a channel, or null while it is unknown: rows on screen read it without a request.
  function peek(id) { var c = shortC[id]; return c && c.list; }

  // A channel already seen in the guide or the banner. Gaps and expired entries have no "now".
  function nowNext(id, now, off) {
    if (off == null) off = offsetMs();
    var caches = [shortC, fullC], current = null, next = null, known = false;
    for (var i = 0; i < caches.length; i++) {
      var c = caches[i][id];
      if (!c || !c.list || c.off !== off || now - c.at >= TTL) continue;
      known = true;
      var index = at(c.list, now), e = c.list[index];
      if (e && e.start <= now && now < e.end) {
        current = current || e;
        do { e = c.list[++index]; } while (e && e.start <= now);
      }
      if (e && e.start > now && !next) next = e;
      if (current && next) break;
    }
    return { current: current, next: next, known: known };
  }
  function onAir(id, now, off) { return nowNext(id, now, off).current; }

  // Only the settled window of the full-screen channel picker reads the guide. A move drops the
  // queue. The one outstanding request can still fill the shared cache, never a recycled button.
  function miniGuide(channels, allowed) {
    var pending = false, active = null, timer = null, tick = null;
    function pause() {
      clearTimeout(timer);
      clearTimeout(tick);
      active = null;
    }
    function pump() {
      if (!active || pending || !active.queue.length) return;
      var i = active.queue.shift();
      pending = true;
      shortP(channels[i], true, function () { return active && i >= active.first && i < active.end; })
        .then(function () { done(false); }, function () { done(true); });
      function done(failed) {
        pending = false;
        if (!active) return;
        if (i >= active.first && i < active.end && allowed(channels[i])) {
          // A move may have kept this channel on screen and queued it again while it was loading.
          var queued = active.queue.indexOf(i);
          if (queued >= 0) active.queue.splice(queued, 1);
          active.refresh(i);
        }
        // Back off on a busy panel. A new selection always takes priority over old neighbours.
        clearTimeout(timer);
        if (active.queue.length) timer = setTimeout(pump, failed ? 2000 : 120);
      }
    }
    function show(index, first, end, refresh) {
      pause();
      var queue = [], now = Date.now(), off = offsetMs(), until = Infinity;
      function wake(time) {
        if (time >= until) return;
        until = time;
        clearTimeout(tick);
        tick = setTimeout(function () { show(index, first, end, refresh); }, Math.max(1000, time - Date.now()));
      }
      function update(i) {
        var pair = nowNext(channels[i].id, Date.now(), off);
        if (pair.current) wake(pair.current.end);
        else if (pair.next) wake(pair.next.start);
        refresh(i, pair);
        return pair;
      }
      function add(i) {
        if (i < first || i >= end) return;
        var ch = channels[i];
        if (!allowed(ch)) return;
        var pair = update(i), c = shortC[ch.id];
        if (c && c.list && c.off === off && now - c.at < TTL && !exhausted(c, now)) { c.used = ++useTick; return; }
        if (!pair.current || (i === index && !pair.next)) queue.push(i);
      }
      add(index);
      for (var d = 1; d < end - first; d++) { add(index + d); add(index - d); }
      active = { first: first, end: end, queue: queue, refresh: update };
      if (queue.length) timer = setTimeout(pump, 160);
      wake(now + 60000);
    }
    return { show: show, pause: pause };
  }

  function clear() { shortC = {}; fullC = {}; failures = {}; }
  // Channels whose guide this session already loaded, for the programme search.
  function pool() {
    var out = [], seen = {};
    [fullC, shortC].forEach(function (cache) {
      Object.keys(cache).forEach(function (id) {
        var c = cache[id];
        if (c.list && !seen[id]) { seen[id] = true; out.push({ ch: c.ch, list: c.list }); }
      });
    });
    return out;
  }

  // What OK does on a programme: watch it live, replay it from the archive, be reminded of it, or nothing.
  function kind(ch, e, now) {
    if (e.start <= now && now < e.end) return 'live';
    if (e.start > now) return 'remind';
    if (ch.arch && (e.arch || e.start >= now - (ch.archDays || 0) * DAY)) return 'replay';
    return 'none';
  }

  function replayArg(ch, e) {
    return { kind: 'replay', id: ch.id, name: ch.name, icon: ch.icon, startMs: e.start, durMin: Math.max(1, Math.round((e.end - e.start) / 60000)), title: e.title };
  }

  // Programmes whose title holds the query: title start, then word start, then anywhere; within a tier on air
  // first, then the soonest to come, then the most recent replays. Past programmes without archive are left out.
  function find(pl, query, now, limit) {
    var S = KP.search, q = S.normalize(query), hits = [];
    if (q.length < 2) return [];
    pl.forEach(function (p) {
      p.list.forEach(function (e) {
        var k = kind(p.ch, e, now);
        if (k === 'none') return;
        var t = S.normalize(e.title), pos = t.indexOf(q);
        if (pos < 0) return;
        var tier = pos === 0 ? 0 : t.charAt(pos - 1) === ' ' ? 1 : 2;
        var when = k === 'live' ? 0 : k === 'remind' ? 1 : 2;
        hits.push({ ch: p.ch, e: e, k: k, rank: tier * 3 + when, t: when === 2 ? -e.start : e.start });
      });
    });
    hits.sort(function (a, b) { return a.rank - b.rank || a.t - b.t; });
    return hits.slice(0, limit || 20).map(function (h) { return { ch: h.ch, e: h.e, kind: h.k }; });
  }

  // The programmes of a sorted list that overlap [w0, w1), as x offsets and widths in px, clipped to the window.
  function cells(list, w0, w1, pxPerHour) {
    var out = [], px = function (ms) { return Math.round((ms - w0) / 3600000 * pxPerHour); };
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e.end <= w0 || e.start >= w1) continue;
      var l = px(Math.max(e.start, w0)), r = px(Math.min(e.end, w1));
      out.push({ i: i, e: e, x: l, w: r - l });
    }
    return out;
  }

  // Index of the programme on at t, else of the first one after t, else of the last one; -1 for an empty list.
  function at(list, t) {
    for (var i = 0; i < list.length; i++) if (list[i].end > t) return i;
    return list.length - 1;
  }

  // The guide grid's focus is a time: left lands on the end of the programme before, right on the start of the
  // one after; a row without programmes moves by half an hour.
  function step(list, ft, dir) {
    var i = at(list, ft);
    if (i < 0) return ft + dir * HALF;
    if (dir > 0) return list[i + 1] ? list[i + 1].start : ft;
    var p = list[i].end <= ft ? list[i] : list[i - 1];
    return p ? Math.max(p.start, p.end - HALF) : ft;
  }

  // Window start that keeps ft on screen: unchanged while ft fits, else moved by half-hour steps.
  function frame(ft, w0, span) {
    if (ft >= w0 && ft < w0 + span - HALF) return w0;
    var f = Math.floor(ft / HALF) * HALF;
    return ft < w0 ? f : f - span + 2 * HALF;
  }

  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  function dayLabel(ms, now) {
    var a = new Date(ms), b = new Date(now);
    a.setHours(0, 0, 0, 0);
    b.setHours(0, 0, 0, 0);
    var d = Math.round((a - b) / DAY);
    if (d === 0) return 'Aujourd’hui';
    if (d === -1) return 'Hier';
    if (d === 1) return 'Demain';
    return DAYS[a.getDay()] + ' ' + a.getDate() + ' ' + MONTHS[a.getMonth()];
  }

  // Midnight `d` days after the day of t (local time; a DST day is 23 or 25 h long, so no fixed 24 h step).
  function midnight(t, d) { var a = new Date(t); a.setHours(0, 0, 0, 0); a.setDate(a.getDate() + (d || 0)); return a.getTime(); }

  // Replay days of a channel, oldest first and today last: as many days back as the archive keeps (7 when the
  // panel does not say), never before the first programme the guide has. A channel without archive has today only.
  function days(list, ch, now) {
    var back = ch.arch ? (ch.archDays || 7) : 0, first = list.length ? list[0].start : now, out = [];
    for (var d = 0; d <= back; d++) {
      var s = midnight(now, -d);
      if (d > 0 && midnight(now, -d + 1) <= first) break;
      out.unshift(s);
    }
    return out;
  }

  // The programmes that start on the day beginning at dayStart.
  function ofDay(list, dayStart) {
    var end = midnight(dayStart, 1);
    return list.filter(function (e) { return e.start >= dayStart && e.start < end; });
  }

  return { clear: clear, warm: warm, archive: archive, offsetMs: offsetMs, onAir: onAir, nowNext: nowNext, miniGuide: miniGuide, short: short, full: full, peek: peek, pool: pool, entries: entries, kind: kind, replayArg: replayArg, find: find, cells: cells, at: at, step: step, frame: frame, hhmm: hhmm, dayLabel: dayLabel, days: days, ofDay: ofDay, DAY: DAY };
})();
