// Timeshift stamp and server clock offset adapted from APL-TV (MIT), base64 guard from OpenIPTV (MIT): see NOTICE.md.
var KP = self.KP || (self.KP = {});
KP.xtream = (function () {
  'use strict';

  var QUARTER_MS = 900000;

  function str(v) { return v == null ? '' : String(v).trim(); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  // Panels send ids as numbers or as numeric strings; one canonical form keeps favs/resume keys stable.
  function id(v) { var s = str(v); return s !== '' && isFinite(Number(s)) ? Number(s) : s; }
  function enc(v) { return encodeURIComponent(str(v)); }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function normalizeServer(input) {
    var s = str(input).replace(/[?#].*$/, '').replace(/\/+$/, '').replace(/\/player_api\.php$/i, '').replace(/\/+$/, '');
    if (!s) return [];
    if (/^http:\/\//i.test(s)) return ['http://' + s.slice(7)];
    // Typed https is tried first, but many panels only answer http (seen on the owner's account, 2026-11-23).
    return ['https://' + s.replace(/^https:\/\//i, ''), 'http://' + s.replace(/^https:\/\//i, '')];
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

  function slimVod(raw) {
    return {
      id: id(raw.stream_id),
      name: str(raw.name),
      icon: str(raw.stream_icon),
      rating: num(raw.rating),
      ext: str(raw.container_extension).replace(/^\./, '')
    };
  }

  function slimSeries(raw) {
    return {
      id: id(raw.series_id),
      name: str(raw.name),
      icon: str(raw.cover),
      rating: num(raw.rating)
    };
  }

  return {
    normalizeServer: normalizeServer,
    apiUrl: apiUrl,
    streamUrl: streamUrl,
    parseAccount: parseAccount,
    timeshiftUrl: timeshiftUrl,
    decodeEpgText: decodeEpgText,
    epgEntry: epgEntry,
    slimLive: slimLive,
    slimVod: slimVod,
    slimSeries: slimSeries,
    id: id
  };
})();
