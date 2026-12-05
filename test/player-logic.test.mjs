import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const KP = load(['xtream.js', 'lang.js', 'player-logic.js']);
const L = KP.playerLogic;

test('cueText: tags dropped, no empty line nor stray spaces around a break', () => {
  assert.equal(L.cueText('Woher soll ich das wissen?\n\nIch bin in Bora Bora.'), 'Woher soll ich das wissen?\nIch bin in Bora Bora.');
  assert.equal(L.cueText('<i>Une ligne</i> \n <i></i>\n{\\an8}Deux'), 'Une ligne\nDeux');
  assert.equal(L.cueText('  seule  '), 'seule');
  assert.equal(L.cueText(null), '');
});

test('end time: now + what is left, nothing while the duration is unknown', () => {
  const now = new Date(2026, 10, 24, 21, 0, 0).getTime();
  assert.equal(L.endsAt(now, 30 * 60000, 30 * 60000 + 101 * 60000), '22:41');
  assert.equal(L.endsAt(now, 5000, 0), '');
  assert.equal(L.endsAt(now, 9e9, 1000), '21:00', 'past the end: ends now');
});

test('sleep timer: minutes left round up, zero once over', () => {
  assert.equal(L.sleepLeftMin(60000 * 30, 0), 30);
  assert.equal(L.sleepLeftMin(60000 * 30, 60000 * 29 + 1), 1);
  assert.equal(L.sleepLeftMin(1000, 2000), 0);
});

test('recentLive: newest first, one entry per channel, 12 max, tolerant of a missing key', () => {
  let list = L.addRecent(null, { id: 1, name: 'A' }, 10);
  for (let i = 2; i <= 14; i++) list = L.addRecent(list, { id: i, name: 'C' + i, icon: 'x', num: i }, 10 + i);
  assert.equal(list.length, 12);
  assert.equal(list[0].id, 14);
  assert.equal(list[11].id, 3);
  list = L.addRecent(list, { id: '10', name: 'C10' }, 99);
  assert.deepEqual(plain(list.slice(0, 2)), [{ id: '10', name: 'C10', icon: '', num: 0, at: 99 }, { id: 14, name: 'C14', icon: 'x', num: 14, at: 24 }]);
  assert.equal(list.filter((r) => String(r.id) === '10').length, 1, 'string and number ids are the same channel');
});

test('subtitle offset: steps add up, clamp to ±10 s, zero leaves the map, input not mutated', () => {
  const m0 = { 'vod:1': 500 };
  const m1 = L.stepOffset(m0, 'vod:1', 500);
  assert.deepEqual(plain(m1), { 'vod:1': 1000 });
  assert.deepEqual(m0, { 'vod:1': 500 });
  assert.deepEqual(plain(L.stepOffset(m1, 'vod:1', -1000)), {});
  assert.deepEqual(plain(L.stepOffset(null, 'episode:7', -500)), { 'episode:7': -500 });
  let m = {};
  for (let i = 0; i < 30; i++) m = L.stepOffset(m, 'vod:2', 500);
  assert.equal(m['vod:2'], 10000);
  assert.equal(L.offsetText(-1500), '−1,5 s');
  assert.equal(L.offsetText(500), '+0,5 s');
  assert.equal(L.offsetText(0), '0 s');
});

test('replay: timeshift URL of the programme, a seek reopens at the whole minute, never past the end', () => {
  const acc = { server: 'http://s', user: 'u', pass: 'p' };
  const startMs = Date.UTC(2026, 10, 24, 20, 0);
  const arg = { id: 42, startMs, durMin: 60 };
  assert.deepEqual(plain(L.replayAt(arg, acc, 0, 0)), { url: 'http://s/timeshift/u/p/60/2026-11-24:20-00/42.ts', base: 0 });
  assert.deepEqual(plain(L.replayAt(arg, acc, 3600000, 25 * 60000 + 59000)), { url: 'http://s/timeshift/u/p/35/2026-11-24:21-25/42.ts', base: 25 * 60000 });
  assert.equal(L.replayAt(arg, acc, 0, 999 * 60000).base, 59 * 60000);
});

test('episodes: previous and next across seasons', () => {
  const s = KP.xtream.seasons({ episodes: { 1: [{ id: 'a', episode_num: 1 }, { id: 'b', episode_num: 2 }], 2: [{ id: 'c', episode_num: 1 }] } });
  const n = L.neighbours(s, 'c');
  assert.equal(n.prev.id, 'b');
  assert.equal(n.next, null);
  assert.equal(L.neighbours(s, 'a').prev, null);
  assert.equal(L.neighbours(s, 'b').next.id, 'c');
  assert.equal(L.neighbours(s, 'zz').cur, null);
});

test('versions: same TMDB id, other entry; labelled VF/VO from the title prefix', () => {
  const index = [['fr - dune', 1, 'c1', 438631], ['en - dune', 2, 'c2', 438631], ['dune 4k', 3, 'c3', 438631], ['autre', 4, 'c1', 7], ['sans tmdb', 5, 'c1']];
  assert.deepEqual(plain(L.otherVersions(index, 1)).map((r) => r[1]), [2, 3]);
  assert.deepEqual(plain(L.otherVersions(index, '5')), []);
  assert.deepEqual(plain(L.otherVersions(index, 99)), []);
  const code = (r) => KP.lang.ofTitle(r[0].toUpperCase());
  assert.equal(L.versionLabel(code(index[1]), code(index[0])), 'VO');
  assert.equal(L.versionLabel(code(index[0]), code(index[1])), 'VF');
  assert.equal(L.versionLabel(code(index[2]), code(index[0])), '', 'no stated language');
  assert.equal(L.versionLabel('fr', 'fr'), '', 'same language');
});

test('skip intro: TheIntroDB segments, open ends dropped; manual +85 s only in the first 5 min without data', () => {
  const segs = L.segments({ intro: [{ start_ms: 228665, end_ms: 246498 }], recap: [{ start_ms: 0, end_ms: 30000 }], credits: [{ start_ms: 3e6, end_ms: null }] });
  assert.deepEqual(plain(segs), [{ kind: 'recap', start: 0, end: 30000 }, { kind: 'intro', start: 228665, end: 246498 }]);
  assert.equal(L.skipAt(segs, 10000).kind, 'recap');
  assert.equal(L.skipAt(segs, 100000), null);
  assert.equal(L.skipAt(segs, 230000).end, 246498);
  assert.equal(L.skipAt(segs, 246000), null, 'not offered in the last second');
  assert.equal(L.segments(null), null, 'no answer: manual button');
  assert.equal(L.segments({}), null, 'unexpected 200: manual button');
  assert.equal(L.segments({ intro: [], credits: [{ start_ms: 3e6, end_ms: null }] }), null, 'empty intro: manual button');
  assert.deepEqual(plain(L.skipAt(null, 60000)), { kind: 'manual', start: 0, end: 145000 });
  assert.equal(L.skipAt(null, 300000), null);
});

test('audio language: the track in the wanted language, -1 when absent or not wanted', () => {
  const tracks = [{ type: 'AUDIO', index: 1, lang: 'eng' }, { type: 'AUDIO', index: 2, lang: 'fre' }, { type: 'TEXT', index: 3, lang: 'fra' }];
  assert.equal(L.audioFor(tracks, 'fr'), 2);
  assert.equal(L.audioFor(tracks, 'en'), 1);
  assert.equal(L.audioFor(tracks, ''), -1);
  assert.equal(L.audioFor([{ type: 'TEXT', index: 3, lang: 'fra' }], 'fr'), -1);
});

test('pause of live: archive channels resume by timeshift from the minute of the pause, others live', () => {
  const at = Date.UTC(2026, 10, 24, 20, 4, 37), now = at + 5 * 60000;
  assert.deepEqual(plain(L.pausePlan({ arch: false }, at, now, null)), { live: true });
  assert.deepEqual(plain(L.pausePlan({ arch: true, archDays: 2 }, at, now, { end: at + 30 * 60000 })), { live: false, startMs: Date.UTC(2026, 10, 24, 20, 4), durMin: 60 });
  assert.deepEqual(plain(L.pausePlan({ arch: true, archDays: 2 }, at, now, { end: at + 100 * 60000 })), { live: false, startMs: Date.UTC(2026, 10, 24, 20, 4), durMin: 101 });
  assert.deepEqual(plain(L.pausePlan({ arch: true, archDays: 1 }, at, at + 86400001, null)), { live: true }, 'older than the archive');
});

test('quality cap: ADAPTIVE_INFO only for .m3u8 and a real cap', () => {
  assert.equal(L.adaptiveInfo('http://x/live/u/p/1.m3u8', '720'), 'BITRATES=0~4000|STARTBITRATE=HIGHEST');
  assert.equal(L.adaptiveInfo('http://x/movie/u/p/1.M3U8?t=1', '1080'), 'BITRATES=0~8000|STARTBITRATE=HIGHEST');
  assert.equal(L.adaptiveInfo('http://x/live/u/p/1.ts', '720'), '');
  assert.equal(L.adaptiveInfo('http://x/live/u/p/1.m3u8', 'auto'), '');
  assert.equal(L.adaptiveInfo('http://x/live/u/p/1.m3u8', undefined), '');
  assert.equal(L.adaptiveInfo('http://x/m3u8/u/p/1.mkv', '720'), '');
});

test('late live stream: 3 bufferings inside 2 min, older ones forgotten', () => {
  assert.equal(L.lateBuffering([0, 50000], 100000).late, false);
  assert.equal(L.lateBuffering([0, 50000, 100000], 110000).late, true);
  const r = L.lateBuffering([0, 50000, 130000], 130000);
  assert.equal(r.late, false);
  assert.deepEqual(plain(r.stamps), [50000, 130000]);
  assert.equal(L.lateBuffering(undefined, 1).late, false);
});

test('audio after a reopen: the track chosen by hand wins over audioLang, audioLang applies otherwise', () => {
  const tracks = [{ type: 'AUDIO', index: 1, lang: 'fra', on: false }, { type: 'AUDIO', index: 2, lang: 'eng', on: true }, { type: 'TEXT', index: 3, lang: 'fra' }];
  assert.equal(L.activeAudio(tracks), 2);
  assert.equal(L.audioPick(tracks, 'fr', 2), 2, 'English kept by hand, not French again');
  assert.equal(L.audioPick(tracks, 'fr', null), 1);
  assert.equal(L.audioPick(tracks, 'fr', 9), 1, 'a kept index the new stream lacks falls back to audioLang');
  assert.equal(L.audioPick(tracks, 'fr', 3), 1, 'a TEXT index is not an audio track');
  assert.equal(L.activeAudio([{ type: 'AUDIO', index: 1, on: false }]), null);
});

test('seekStep: a held ◀ ▶ crosses an hour of film in about 30 presses', () => {
  assert.deepEqual([1, 3, 4, 9, 10, 19, 20, 40].map(L.seekStep), [30000, 30000, 60000, 60000, 120000, 120000, 300000, 300000]);
  let ms = 0, n = 0;
  while (ms < 3600000) ms += L.seekStep(++n);
  assert.ok(n <= 30, n + ' presses for an hour');
});

test('audioPlan: a DTS or TrueHD track gives way to a playable one, same language first; all silent is told', () => {
  const a = (index, lang, codec, on) => ({ type: 'AUDIO', index, lang, codec, on: !!on });
  // The 4K French Interstellar of one panel (2026-12-05): DTS only.
  assert.deepEqual(plain(L.audioPlan([a(1, 'fre', 'dts', true), a(2, 'eng', 'dts')], 'fr', null)), { index: 1, swapped: false, mute: true });
  assert.deepEqual(plain(L.audioPlan([a(1, 'fre', 'A_DTS', true), a(2, 'eng', 'ac3'), a(3, 'fre', 'eac3')], 'fr', null)), { index: 3, swapped: true, mute: false });
  assert.deepEqual(plain(L.audioPlan([a(1, 'fre', 'truehd', true), a(2, 'eng', 'aac')], 'fr', null)), { index: 2, swapped: true, mute: false });
  assert.deepEqual(plain(L.audioPlan([a(1, 'fre', 'eac3', true), a(2, 'eng', 'dts')], 'fr', null)), { index: 1, swapped: false, mute: false });
  assert.deepEqual(plain(L.audioPlan([{ type: 'TEXT', index: 3, lang: 'fre' }], 'fr', null)), { index: -1, swapped: false, mute: false }, 'no audio listed: nothing said');
  assert.equal(L.mutedAudio(a(1, 'fre', 'mp4a')), false);
});
