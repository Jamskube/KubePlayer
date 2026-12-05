import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const { xtream: X } = load(['xtream.js']);
const acc = { server: 'http://tv.example:8080', user: 'us er', pass: 'p@ss/word#1' };

test('normalizeServer: candidates, trailing slash and player_api.php stripped', () => {
  assert.deepEqual(plain(X.normalizeServer('tv.example:8080')), ['https://tv.example:8080', 'http://tv.example:8080']);
  assert.deepEqual(plain(X.normalizeServer('  http://tv.example:8080/player_api.php?username=a  ')), ['http://tv.example:8080']);
  assert.deepEqual(plain(X.normalizeServer('HTTPS://tv.example/')), ['https://tv.example', 'http://tv.example']);
  assert.deepEqual(plain(X.normalizeServer('HTTP://tv.example')), ['http://tv.example']);
  assert.deepEqual(plain(X.normalizeServer('tv.example/sub/player_api.php/')), ['https://tv.example/sub', 'http://tv.example/sub']);
  assert.deepEqual(plain(X.normalizeServer('')), []);
});

test('apiUrl and streamUrl encode user and password', () => {
  assert.equal(X.apiUrl(acc, 'get_short_epg', { stream_id: 5, limit: 2, skip: null }),
    'http://tv.example:8080/player_api.php?username=us%20er&password=p%40ss%2Fword%231&action=get_short_epg&stream_id=5&limit=2');
  assert.equal(X.apiUrl(acc, null), 'http://tv.example:8080/player_api.php?username=us%20er&password=p%40ss%2Fword%231');
  assert.equal(X.streamUrl(acc, 'live', 42), 'http://tv.example:8080/live/us%20er/p%40ss%2Fword%231/42.ts');
  assert.equal(X.streamUrl(acc, 'live', 42, 'm3u8'), 'http://tv.example:8080/live/us%20er/p%40ss%2Fword%231/42.m3u8');
});

test('VOD extension comes from the API', () => {
  const v = X.slimVod({ stream_id: '77', name: 'Film', container_extension: 'mkv' });
  assert.equal(X.streamUrl(acc, 'movie', v.id, v.ext), 'http://tv.example:8080/movie/us%20er/p%40ss%2Fword%231/77.mkv');
  assert.equal(X.streamUrl(acc, 'series', 9, '.avi'), 'http://tv.example:8080/series/us%20er/p%40ss%2Fword%231/9.avi');
});

const NOW = Date.UTC(2026, 10, 23, 12, 0, 0);
const auth = (user, server) => ({ user_info: { auth: 1, status: 'Active', exp_date: String(NOW / 1000 + 86400), max_connections: '2', ...user }, server_info: server });

test('parseAccount: ok, auth, expired, disabled, banned', () => {
  const ok = X.parseAccount(auth({}, {}), NOW);
  assert.deepEqual(plain(ok), { ok: true, reason: null, status: 'Active', exp: NOW + 86400000, maxConn: 2, tzOff: null });
  assert.equal(X.parseAccount({ user_info: { auth: 0 } }, NOW).reason, 'auth');
  assert.equal(X.parseAccount(null, NOW).reason, 'auth');
  assert.equal(X.parseAccount([], NOW).reason, 'auth');
  assert.equal(X.parseAccount(auth({ status: 'Expired' }), NOW).reason, 'expired');
  assert.equal(X.parseAccount(auth({ exp_date: String(NOW / 1000 - 60) }), NOW).reason, 'expired');
  assert.equal(X.parseAccount(auth({ exp_date: null }), NOW).ok, true, 'no exp_date = unlimited');
  assert.equal(X.parseAccount(auth({ status: 'Disabled' }), NOW).reason, 'disabled');
  assert.equal(X.parseAccount(auth({ status: 'Banned' }), NOW).reason, 'banned');
  assert.equal(X.parseAccount(auth({ auth: '1' }), NOW).ok, true, 'auth as string');
});

test('parseAccount: tzOff from time_now read as UTC, rounded to 15 min', () => {
  const ts = NOW / 1000 + 37; // server clock a few seconds off
  assert.equal(X.parseAccount(auth({}, { time_now: '2026-11-23 13:00:41', timestamp_now: ts }), NOW).tzOff, 3600000);
  assert.equal(X.parseAccount(auth({}, { time_now: '2026-11-23 06:30:00', timestamp_now: String(NOW / 1000) }), NOW).tzOff, -5.5 * 3600000);
  assert.equal(X.parseAccount(auth({}, { time_now: '2026-11-23 12:00:00', timestamp_now: NOW / 1000 }), NOW).tzOff, 0);
  assert.equal(X.parseAccount(auth({}, { timestamp_now: NOW / 1000 }), NOW).tzOff, null);
});

test('timeshiftUrl: start in server time, across a day boundary', () => {
  const start = Date.UTC(2026, 10, 23, 23, 30); // 23:30 UTC = 00:30 the next day at UTC+1
  assert.equal(X.timeshiftUrl(acc, 42, start, 90, 3600000),
    'http://tv.example:8080/timeshift/us%20er/p%40ss%2Fword%231/90/2026-11-24:00-30/42.ts');
  assert.equal(X.timeshiftUrl(acc, 42, Date.UTC(2026, 0, 1, 0, 10), 30, -3600000).split('/')[7], '2025-12-31:23-10');
  const local = new Date(start);
  const pad = (n) => String(n).padStart(2, '0');
  const expect = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}:${pad(local.getHours())}-${pad(local.getMinutes())}`;
  assert.equal(X.timeshiftUrl(acc, 42, start, 90, null).split('/')[7], expect, 'no tzOff: TV local time');
});

test('decodeEpgText: base64 UTF-8, and plain text left alone', () => {
  const b = (s) => Buffer.from(s, 'utf8').toString('base64');
  assert.equal(X.decodeEpgText(b('Été à Ça — Cœur')), 'Été à Ça — Cœur');
  assert.equal(X.decodeEpgText('Journal de 20h'), 'Journal de 20h');
  assert.equal(X.decodeEpgText('Test'), 'Test', 'valid base64 alphabet but not UTF-8');
  assert.equal(X.decodeEpgText('Été'), 'Été');
  assert.equal(X.decodeEpgText(null), '');
});

test('epgEntry uses the timestamps, never the wall-clock strings', () => {
  const e = X.epgEntry({ id: 9, title: Buffer.from('Météo').toString('base64'), description: '', start: '2026-11-23 13:00:00', end: '2026-11-23 13:30:00', start_timestamp: '1795435200', stop_timestamp: 1795437000, has_archive: '1' });
  assert.deepEqual(plain(e), { id: '9', title: 'Météo', desc: '', start: 1795435200000, end: 1795437000000, arch: true });
});

test('slim shapes tolerate strings and missing fields', () => {
  assert.deepEqual(plain(X.slimLive({ stream_id: '12', num: '3', name: ' TF1 ', stream_icon: null, tv_archive: '1', tv_archive_duration: '7' })),
    { id: 12, num: 3, name: 'TF1', icon: '', epgId: '', arch: true, archDays: 7 });
  assert.deepEqual(plain(X.slimLive({})), { id: '', num: 0, name: '', icon: '', epgId: '', arch: false, archDays: 0 });
  assert.deepEqual(plain(X.slimVod({ stream_id: 5, name: 'F', rating: '', container_extension: null })), { id: 5, name: 'F', icon: '', rating: 0, added: 0, ext: '' });
  assert.deepEqual(plain(X.slimSeries({ series_id: '8', name: 'S', cover: 'http://i/c.jpg', rating: '7.5' })), { id: 8, name: 'S', icon: 'http://i/c.jpg', rating: 7.5, added: 0 });
});

test('isSeparator: panel section headers, not real channel names', () => {
  for (const n of ['##### GENERAL #####', '===== SPORT =====', '---- FR ----', '*** INFO ***']) assert.ok(X.isSeparator(n), n);
  for (const n of ['FR - TF1 HEVC', 'C8 - HD', '#1 Hits', 'Canal+ Sport 360']) assert.ok(!X.isSeparator(n), n);
});

test('seasons and nextEpisode: both panel shapes, season order, season boundary, last and unknown episode', () => {
  const obj = X.seasons({ episodes: { 2: [{ id: 21 }], 1: [{ id: 11 }, { id: 12 }], 3: [] } });
  assert.deepEqual(plain(obj.list), ['1', '2'], 'empty season dropped, numeric order');
  assert.equal(obj.byS['2'][0].season, '2', 'episode tagged with its season');
  const arr = X.seasons({ episodes: [[{ id: 11, season: 1 }], [{ id: 21, season: 2 }]] });
  assert.deepEqual(plain(arr.list), ['1', '2']);
  assert.equal(X.nextEpisode(obj, 11).id, 12);
  assert.equal(X.nextEpisode(obj, '12').id, 21, 'crosses into the next season, id compared as text');
  assert.equal(X.nextEpisode(obj, 21), null, 'after the last episode');
  assert.equal(X.nextEpisode(obj, 99), null, 'unknown episode');
  assert.deepEqual(plain(X.seasons({}).list), []);
});

test('tmdbOf: the first positive number among the info fields and the list item; an IMDb id is no TMDB id', () => {
  const X = load(['xtream.js']).xtream;
  assert.equal(X.tmdbOf({ tmdb_id: 'tt0133093', tmdb: '603' }), '603');
  assert.equal(X.tmdbOf({ tmdb_id: '0', movie_data: { tmdb_id: 77 } }), '77');
  assert.equal(X.tmdbOf({ tmdb: '' }, { tmdb: 949 }), '949');
  assert.equal(X.tmdbOf({ tmdb_id: 'tt0133093' }), '');
  assert.equal(X.tmdbOf(null), '');
});
