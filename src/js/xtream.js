// Timeshift stamp and server clock offset adapted from APL-TV (MIT), base64 guard from OpenIPTV (MIT): see NOTICE.md.
var KP = self.KP || (self.KP = {});
KP.xtream = (function () {
  'use strict';

  var QUARTER_MS = 900000;

  function str(v) { return v == null ? '' : String(v).trim(); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  // Panels send ids as numbers or as numeric strings; one canonical form keeps favs/resume keys stable.
  function id(v) { var s = str(v); return s !== '' && isFinite(Number(s)) ? Number(s) : s; }
  // The id bucket of a film or series: the sync stores every title once more under 'byid:<type>:<bucket>', so opening
  // one title reads about 1/BUCKETS of the catalogue, not one of its genres (« Autres » held 20 000 films, 2026-12-05).
  var BUCKETS = 512;
  function bucket(v) {
    var k = id(v), n = 0;
    if (typeof k === 'number') n = Math.abs(Math.floor(k));
    else for (var i = 0; i < k.length; i++) n = (n * 31 + k.charCodeAt(i)) % 1000003;
    return n % BUCKETS;
  }
  // A title's TMDB id from the panel's info and list item: the first positive number. Some panels put an IMDb id
  // ("tt0133093") in tmdb_id, which TMDB answers 404 and which would skip the search by title.
  function tmdbOf(info, item) {
    var i = info || {}, c = [i.tmdb_id, i.tmdb, (i.movie_data || {}).tmdb_id, item && item.tmdb];
    for (var k = 0; k < c.length; k++) { var s = str(c[k]); if (/^\d+$/.test(s) && Number(s) > 0) return s; }
    return '';
  }
  function enc(v) { return encodeURIComponent(str(v)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function normalizeServer(input) {
    var s = str(input).replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/player_api\.php$/i, '').replace(/\/+$/, '');
    if (!s) return [];
    if (/^http:\/\//i.test(s)) return ['http://' + s.slice(7)];
    // Typed https is tried first, but many panels only answer http (seen on the owner's account, 2026-11-23).
    return ['https://' + s.replace(/^https:\/\//i, ''), 'http://' + s.replace(/^https:\/\//i, '')];
  }

  // Xtream authenticates in the URL. Keep the worker and foreground JSON requests consistent.
  function apiOptions(signal) {
    return { signal: signal, headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store' };
  }

  function apiUrl(account, action, params) {
    var q = 'username=' + enc(account.user) + '&password=' + enc(account.pass);
    if (action) q += '&action=' + enc(action);
    if (params) {
      Object.keys(params).forEach(function (k) {
        if (params[k] != null) q += '&' + enc(k) + '=' + enc(params[k]);
      });
    }
    return account.server + '/player_api.php?' + q;
  }

  function streamUrl(account, kind, streamId, ext) {
    var e = str(ext).replace(/^\./, '') || (kind === 'live' ? 'ts' : 'mp4');
    return account.server + '/' + kind + '/' + enc(account.user) + '/' + enc(account.pass) + '/' + enc(streamId) + '.' + enc(e);
  }

  function tzOffset(serverInfo) {
    var si = serverInfo || {};
    var m = /^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/.exec(str(si.time_now));
    var ts = num(si.timestamp_now);
    if (!m || !ts) return null;
    var asUtc = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
    return Math.round((asUtc - ts * 1000) / QUARTER_MS) * QUARTER_MS;
  }

  function parseAccount(json, now) {
    var u = json && json.user_info;
    var out = { ok: false, reason: 'auth', status: '', exp: 0, maxConn: 0, tzOff: null };
    if (!u || num(u.auth) !== 1) return out;
    out.status = str(u.status);
    out.exp = num(u.exp_date) * 1000;
    out.maxConn = num(u.max_connections);
    out.tzOff = tzOffset(json.server_info);
    var s = out.status.toLowerCase();
    if (s === 'expired' || (out.exp && out.exp < (now || Date.now()))) out.reason = 'expired';
    else if (s === 'banned') out.reason = 'banned';
    else if (s && s !== 'active') out.reason = 'disabled';
    else out.reason = null;
    out.ok = out.reason === null;
    return out;
  }

  // Xtream wants the start in the server's own wall-clock time; without a known server offset, assume the TV's.
  function timeshiftUrl(account, streamId, startMs, durationMin, tzOff) {
    var off = typeof tzOff === 'number' ? tzOff : -new Date(startMs).getTimezoneOffset() * 60000;
    var d = new Date(startMs + off);
    var stamp = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate()) +
      ':' + pad2(d.getUTCHours()) + '-' + pad2(d.getUTCMinutes());
    var mins = Math.max(1, Math.round(num(durationMin)));
    return account.server + '/timeshift/' + enc(account.user) + '/' + enc(account.pass) + '/' + mins + '/' + stamp + '/' + enc(streamId) + '.ts';
  }

  function decodeEpgText(s) {
    var t = s == null ? '' : String(s);
    if (!t || t.length % 4 !== 0 || !/^[A-Za-z0-9+\/]*={0,2}$/.test(t)) return t;
    try {
      var bin = atob(t), bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch (e) {
      return t;
    }
  }

  function epgEntry(raw) {
    return {
      id: str(raw.id),
      title: decodeEpgText(raw.title),
      desc: decodeEpgText(raw.description),
      start: num(raw.start_timestamp) * 1000,
      end: num(raw.stop_timestamp) * 1000,
      arch: num(raw.has_archive) === 1
    };
  }

  function slimLive(raw) {
    return {
      id: id(raw.stream_id),
      num: num(raw.num),
      name: str(raw.name),
      icon: str(raw.stream_icon),
      epgId: str(raw.epg_channel_id),
      arch: num(raw.tv_archive) === 1,
      archDays: num(raw.tv_archive_duration)
    };
  }

  // The TMDB id rides along only when the panel gives one (97 % of films, 100 % of series on the owner's panel).
  function withTmdb(o, raw) {
    var t = num(raw.tmdb || raw.tmdb_id);
    if (t > 0) o.tmdb = t;
    return o;
  }

  function slimVod(raw) {
    return withTmdb({
      id: id(raw.stream_id),
      name: str(raw.name),
      icon: str(raw.stream_icon),
      rating: num(raw.rating),
      added: num(raw.added),
      ext: str(raw.container_extension).replace(/^\./, '')
    }, raw);
  }

  function slimSeries(raw) {
    return withTmdb({
      id: id(raw.series_id),
      name: str(raw.name),
      icon: str(raw.cover),
      rating: num(raw.rating),
      added: num(raw.last_modified)
    }, raw);
  }

  // get_series_info lists episodes by season number, as an object or (some panels) an array of arrays.
  // Returns the seasons that have episodes, in number order, each episode tagged with its season.
  function seasons(r) {
    var raw = (r && r.episodes) || {}, byS = {};
    if (Array.isArray(raw)) raw.forEach(function (list) { if (list && list[0]) byS[String(list[0].season)] = list; });
    else Object.keys(raw).forEach(function (k) { byS[k] = raw[k] || []; });
    var list = Object.keys(byS).filter(function (s) { return byS[s].length; }).sort(function (a, b) { return Number(a) - Number(b); });
    list.forEach(function (s) { byS[s].forEach(function (e) { e.season = e.season || s; }); });
    return { list: list, byS: byS };
  }

  // The episode after `epId`, crossing into the next season; null after the last one or for an unknown id.
  function nextEpisode(s, epId) {
    var flat = [];
    s.list.forEach(function (k) { flat = flat.concat(s.byS[k]); });
    for (var i = 0; i < flat.length; i++) if (String(flat[i].id) === String(epId)) return flat[i + 1] || null;
    return null;
  }

  // Panels insert fake channels like "##### GENERAL #####" as section headers; they never play.
  function isSeparator(name) { return /#{3,}|={3,}|-{4,}|\*{3,}/.test(str(name)); }

  // The provider refuses this account or this address: asking again cannot help. The one list for sheets, guide, sync
  // and streams. 511 and 513 are what the owner's provider answered on the home line, beside 403 (December 2026).
  function refused(status) { return status === 401 || status === 403 || status === 511 || status === 513; }

  // Keep the provider support reference only. The request URL contains the account.
  function refusalRef(response) {
    if (!refused(response.status) || !response.headers || !response.headers.get) return '';
    var id = response.headers.get('cf-ray') || '';
    return /^[a-f0-9]{16,24}-[A-Z]{3}$/.test(id) ? id : '';
  }

  // Session-wide rolling window for one account. The worker takes over the
  // same timestamps while the main queue is suspended.
  var REQUEST_LIMIT = 60, BACKGROUND_LIMIT = 36;
  function requestDelay(starts, now, background) {
    while (starts.length && starts[0] <= now - 60000) starts.shift();
    var limit = background ? BACKGROUND_LIMIT : REQUEST_LIMIT;
    return starts.length >= limit ? starts[starts.length - limit] + 60000 - now : 0;
  }

  function retryAfter(response) {
    var value = response.headers && response.headers.get('retry-after');
    if (!value) return 0;
    var ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    return ms > 0 ? ms : 0;
  }

  return {
    refused: refused,
    refusalRef: refusalRef,
    requestDelay: requestDelay,
    requestLimit: REQUEST_LIMIT,
    backgroundLimit: BACKGROUND_LIMIT,
    retryAfter: retryAfter,
    bucket: bucket,
    tmdbOf: tmdbOf,
    isSeparator: isSeparator,
    normalizeServer: normalizeServer,
    apiUrl: apiUrl,
    apiOptions: apiOptions,
    streamUrl: streamUrl,
    parseAccount: parseAccount,
    timeshiftUrl: timeshiftUrl,
    decodeEpgText: decodeEpgText,
    epgEntry: epgEntry,
    slimLive: slimLive,
    slimVod: slimVod,
    slimSeries: slimSeries,
    seasons: seasons,
    nextEpisode: nextEpisode,
    id: id
  };
})();
