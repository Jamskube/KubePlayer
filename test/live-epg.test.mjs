import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const KP = load(['xtream.js', 'search.js', 'live-epg.js']);
const E = KP.liveEpg;
const H = 3600000, M = 60000, DAY = 86400000;
const NOW = Date.UTC(2026, 10, 24, 20, 10);
const e = (title, startMin, durMin, extra = {}) => ({ title, start: NOW + startMin * M, end: NOW + (startMin + durMin) * M, desc: '', arch: false, ...extra });

test('kind: live, remind, replay only within the archive, none otherwise', () => {
  const arch = { id: 1, arch: true, archDays: 2 }, flat = { id: 2, arch: false, archDays: 0 };
  assert.equal(E.kind(flat, e('a', -10, 30), NOW), 'live');
  assert.equal(E.kind(flat, e('a', 5, 30), NOW), 'remind');
  assert.equal(E.kind(flat, e('a', -60, 30), NOW), 'none');
  assert.equal(E.kind(arch, e('a', -60, 30), NOW), 'replay');
  assert.equal(E.kind(arch, e('a', -3 * 24 * 60, 30), NOW), 'none');
  // The panel's own has_archive flag wins over the day count.
  assert.equal(E.kind(arch, e('a', -3 * 24 * 60, 30, { arch: true }), NOW), 'replay');
});

test('replayArg: the contract shape, duration in whole minutes', () => {
  const ch = { id: 42, name: 'Une', icon: 'i.png' };
  assert.deepEqual(plain(E.replayArg(ch, e('Journal', -90, 45))),
    { kind: 'replay', id: 42, name: 'Une', icon: 'i.png', startMs: NOW - 90 * M, durMin: 45, title: 'Journal' });
});

test('entries: sorted, deduplicated, shifted by the guide offset', () => {
  const raw = (t, s, d) => ({ title: t, start_timestamp: String(s), stop_timestamp: String(s + d) });
  const s0 = NOW / 1000;
  const list = E.entries({ epg_listings: [raw('B', s0 + 3600, 3600), raw('A', s0, 3600), raw('A2', s0, 3600), raw('vide', s0 + 9000, 0)] }, 15 * M);
  assert.deepEqual(plain(list.map((x) => x.title)), ['A', 'B']);
  assert.equal(list[0].start, NOW + 15 * M);
  assert.equal(list[0].end, NOW + H + 15 * M);
  assert.deepEqual(plain(E.entries(null, 0)), []);
});

test('find: title start before word start before anywhere; on air, then soonest, then latest replay', () => {
  const a = { id: 1, name: 'Une', arch: true, archDays: 1 }, b = { id: 2, name: 'Deux', arch: false };
  const pool = [
    { ch: a, list: [e('Le journal de 13h', -400, 30), e('Journal', -100, 30), e('Journal', -40, 60), e('Journal', 60, 30), e('Journal', 30, 30), e('Lejournalx', 0, 10)] },
    { ch: b, list: [e('Grand Journal', 5, 30), e('Journal', -200, 30), e('Météo', 30, 5)] }
  ];
  const hits = E.find(pool, 'journal', NOW, 20).map((h) => [h.ch.id, h.e.start - NOW, h.kind]);
  assert.deepEqual(plain(hits), [
    [1, -40 * M, 'live'], [1, 30 * M, 'remind'], [1, 60 * M, 'remind'], [1, -100 * M, 'replay'],
    [2, 5 * M, 'remind'], [1, -400 * M, 'replay'], [1, 0, 'live']
  ]);
  assert.deepEqual(plain(E.find(pool, 'j', NOW)), []);
  assert.equal(E.find(pool, 'journal', NOW, 2).length, 2);
});

test('cells: overlap with the window, clipped, in px', () => {
  const w0 = NOW, list = [e('avant', -120, 60), e('coupé', -30, 60), e('dedans', 30, 90), e('après', 200, 30)];
  assert.deepEqual(plain(E.cells(list, w0, w0 + 3 * H, 432)), [
    { i: 1, e: plain(list[1]), x: 0, w: 216 },
    { i: 2, e: plain(list[2]), x: 216, w: 648 }
  ]);
});

test('at, step and frame drive the grid focus', () => {
  const list = [e('a', 0, 30), e('b', 30, 120), e('c', 150, 30)];
  assert.equal(E.at(list, NOW + 10 * M), 0);
  assert.equal(E.at(list, NOW - 60 * M), 0);
  assert.equal(E.at(list, NOW + 500 * M), 2);
  assert.equal(E.at([], NOW), -1);
  assert.equal(E.step(list, NOW + 10 * M, 1), NOW + 30 * M);
  assert.equal(E.step(list, NOW + 160 * M, -1), NOW + 120 * M, 'end of the long one, not its start');
  assert.equal(E.step(list, NOW + 40 * M, -1), NOW);
  assert.equal(E.step(list, NOW + 10 * M, -1), NOW + 10 * M, 'nothing before the first');
  assert.equal(E.step(list, NOW + 160 * M, 1), NOW + 160 * M, 'nothing after the last');
  assert.equal(E.step([], NOW, -1), NOW - 30 * M);
  const w0 = NOW - 10 * M, span = 3 * H;
  assert.equal(E.frame(NOW, w0, span), w0);
  assert.equal(E.frame(NOW - H, w0, span), Math.floor((NOW - H) / (30 * M)) * 30 * M);
  const later = E.frame(NOW + 3 * H, w0, span);
  assert.ok(NOW + 3 * H >= later && NOW + 3 * H < later + span - 30 * M);
});

test('dayLabel: relative names near today', () => {
  assert.equal(E.dayLabel(NOW, NOW), 'Aujourd’hui');
  assert.equal(E.dayLabel(NOW - DAY, NOW), 'Hier');
  assert.equal(E.dayLabel(NOW + DAY, NOW), 'Demain');
  assert.match(E.dayLabel(NOW - 3 * DAY, NOW), /^(dim|lun|mar|mer|jeu|ven|sam)\. \d+ \S+$/);
});

test('short and full: one request per channel, offset applied, full falls back to short', async () => {
  const calls = [];
  const s0 = Math.floor(Date.now() / 1000);
  KP.app = {
    settings: () => ({ epgOffsetMin: -30 }),
    api: (action, p) => {
      calls.push(action + ':' + p.stream_id);
      if (action === 'get_simple_data_table') return Promise.resolve(p.stream_id === 9 ? { epg_listings: [] } : { epg_listings: [{ title: 'X', start_timestamp: s0 - 7200, stop_timestamp: s0 - 3600 }] });
      return Promise.resolve({ epg_listings: [{ title: 'Y', start_timestamp: s0, stop_timestamp: s0 + 7200 }] });
    }
  };
  const ch = { id: 5, name: 'C' };
  const [a, b] = await Promise.all([E.short(ch), E.short(ch)]);
  assert.equal(a, b);
  assert.equal(a[0].start, s0 * 1000 - 30 * M);
  assert.equal(E.peek(5)[0].title, 'Y');
  assert.equal((await E.full(ch))[0].title, 'X');
  assert.equal((await E.full({ id: 9, name: 'N' }))[0].title, 'Y', 'empty table: short guide instead');
  assert.deepEqual(calls, ['get_short_epg:5', 'get_simple_data_table:5', 'get_simple_data_table:9', 'get_short_epg:9']);
  assert.deepEqual(plain(E.pool().map((p) => p.ch.id).sort()), [5, 9]);
});
