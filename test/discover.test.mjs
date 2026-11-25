import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const D = load(['discover.js']).discover;

test('seeds: in progress, watched (latest first), favourites, À voir; one per title, strongest signal kept', () => {
  const s = plain(D.seeds({
    resume: [{ type: 'episode', id: 900, seriesId: 7 }, { type: 'vod', id: 1 }, { type: 'next', id: 8 }],
    watched: { 'vod:2': 1, 'episode:901': 1, 'vod:3': 1, 'vod:1': 1 },
    favs: { vod: [{ id: 4 }, { id: 3 }], series: [{ id: 7 }] },
    later: { vod: [{ id: 5 }, { id: 4 }], series: [{ id: 9 }] }
  }));
  assert.deepEqual(s.map((x) => x.type + ':' + x.id + ':' + x.src), [
    'series:7:resume', 'vod:1:resume', 'series:8:resume', 'vod:3:watched', 'vod:2:watched', 'vod:4:fav', 'vod:5:later', 'series:9:later'
  ]);
  assert.equal(s.find((x) => x.id === 4).w, D.W.fav, 'a favourite also saved for later keeps the favourite weight');
  assert.equal(typeof s.find((x) => x.id === 3).id, 'number', 'watched keys give numeric ids');
  assert.deepEqual(plain(D.seeds({})), []);
});

test('rank: shared recommendations add up, earlier ones weigh more, skipped ones never come; `by` is the heaviest seed', () => {
  const a = { type: 'vod', id: 1, w: 3 }, b = { type: 'vod', id: 2, w: 1 };
  const r = D.rank([
    { seed: a, works: [{ tmdb: 10 }, { tmdb: 11 }, { tmdb: 12 }] },
    { seed: b, works: [{ tmdb: 12 }, { tmdb: 13 }, { tmdb: 99 }] }
  ], { 99: true });
  assert.deepEqual(plain(r.map((x) => x.w.tmdb)), [10, 12, 11, 13]);
  assert.equal(r.find((x) => x.w.tmdb === 12).by, a, '1.5 from a beats 1 from b');
  assert.equal(r.find((x) => x.w.tmdb === 13).by, b);
  assert.deepEqual(plain(D.rank([], {})), []);
});

test('topCats: categories by summed seed weight, ties in meeting order, unknown left out', () => {
  const seeds = [{ id: 1, w: 1 }, { id: 2, w: 3 }, { id: 3, w: 1 }, { id: 4, w: 3 }, { id: 5, w: 3 }];
  const cat = { 1: 'vod:a', 2: 'vod:b', 3: 'vod:a', 4: 'series:c', 5: null };
  assert.deepEqual(plain(D.topCats(seeds, (s) => cat[s.id])), ['vod:b', 'series:c', 'vod:a']);
});
