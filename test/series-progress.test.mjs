import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const ep = (id, episode_num) => ({ id, episode_num });
const env = fetch => load(['xtream.js', 'app.js', 'series-progress.js'], {
  fetch, document: { addEventListener() {} }, setTimeout: fn => fn(),
  localStorage: { getItem: () => JSON.stringify({ server: 'http://localhost', user: 'demo', pass: 'demo' }) }
});
const { seriesProgress: progress, xtream } = env();

test('series progress: specials and alternate cuts count once, the first unseen numbered episode comes next', () => {
  const ss = xtream.seasons({ episodes: { 0: [ep(1, 1)], 1: [ep(2, 1), ep(3, 1), ep(4, 3), ep(5, 2)], 2: [ep(6, 1)] } });
  const result = progress.summary(ss, { 'episode:3': 1, 'episode:6': 1 });
  assert.deepEqual(plain(result), { total: 4, watched: 2, next: ss.byS[1][3], season: 2, number: 1 });
  assert.equal(progress.summary(ss, { 'episode:2': 1, 'episode:4': 1, 'episode:5': 1, 'episode:6': 1 }).next, null);
});

test('notifications: silent baseline, new episode or season, sticky until opened, no regression on incomplete data', () => {
  const s = (prev, season, number, read) => progress.status(prev, { season, number, total: number }, 'cat', read);
  const a = s(null, 1, 8);
  assert.equal(a.notice, '');
  const b = s(a, 1, 9);
  assert.equal(b.notice, 'S1 · É9');
  assert.equal(s(b, 1, 9).notice, b.notice);
  assert.equal(s(b, 1, 8), null);
  assert.equal(s(b, 2, 0), null);
  const c = s(b, 2, 1);
  assert.equal(c.notice, 'Saison 2');
  assert.equal(s(c, 2, 1, true).notice, '');
});

test('post-sync checks are sequential, capped, filtered, resilient to missing titles and cancellable', async () => {
  const calls = [], writes = [], controller = new AbortController();
  let active = 0, peak = 0, notices = 0;
  const K = env(async url => {
    const id = Number(new URL(url).searchParams.get('series_id'));
    calls.push(id);
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    if (id === 4) return { status: 404 };
    return { ok: true, json: async () => {
      if (id === 5) throw SyntaxError('bad json');
      return { episodes: { 2: [ep(10, 4)] } };
    } };
  });
  const favs = Array.from({ length: 19 }, (_, i) => ({ id: i + 1, status: { season: 1, number: 2, checked: i + 1 } }));
  K.catlib = { hiddenCats: () => ({ hidden: true }), ADULT: 'adult', index: async () =>
    favs.map(f => ['a', f.id, f.id === 1 ? 'hidden' : f.id === 2 ? 'adult' : 'shown']) };
  K.profiles = { keyFor: k => k, allowed: (type, f) => f.id !== 3 };
  K.db = { favs: { seriesStatus: async (id, s) => { writes.push(id); assert.equal(s.notice, 'Saison 2'); } } };
  await K.seriesProgress.check(favs, controller.signal, () => notices++);
  assert.deepEqual(calls, [4,5,6,7,8,9,10,11]);
  assert.deepEqual(writes, calls.slice(2));
  assert.equal(peak, 1);
  assert.equal(notices, 6);
  controller.abort();
  await K.seriesProgress.check(favs, controller.signal, () => assert.fail());
  assert.equal(calls.length, 8);
});
