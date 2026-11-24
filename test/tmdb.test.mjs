import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

function withAnswers(answers) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const hit = Object.keys(answers).find((k) => url.includes(k));
    return hit ? { ok: true, json: async () => answers[hit] } : { ok: false, status: 404 };
  };
  const KP = load(['tmdb.js'], { fetch });
  KP.app = { settings: () => ({ tmdbKey: 'k' }) };
  return { KP, asked };
}

test('cast: films read credits, series read aggregate_credits and their first role; 15 at most', async () => {
  const many = Array.from({ length: 20 }, (_, i) => ({ id: i, name: 'A' + i, character: 'R' + i, profile_path: i ? '/p' + i + '.jpg' : null }));
  const { KP, asked } = withAnswers({
    '/movie/7/credits': { cast: many },
    '/tv/9/aggregate_credits': { cast: [{ id: 1, name: 'Kim', roles: [{ character: 'Agent' }, { character: 'Other' }], profile_path: '/k.jpg' }] }
  });
  const film = plain(await KP.tmdb.cast('vod', 7));
  assert.equal(film.length, 15);
  assert.deepEqual(film[0], { id: 0, name: 'A0', role: 'R0', photo: '' });
  assert.equal(film[1].photo, 'https://image.tmdb.org/t/p/w185/p1.jpg');
  assert.deepEqual(plain(await KP.tmdb.cast('series', 9)), [{ id: 1, name: 'Kim', role: 'Agent', photo: 'https://image.tmdb.org/t/p/w185/k.jpg' }]);
  await KP.tmdb.cast('vod', 7);
  assert.equal(asked.length, 2, 'a second ask for the same title is served from memory');
});

test('person: films and series once each, newest first, crew and other media left out', async () => {
  const { KP } = withAnswers({
    '/person/3': {
      name: 'Kim', profile_path: '/kim.jpg',
      combined_credits: { cast: [
        { media_type: 'movie', id: 10, title: 'Old', release_date: '2001-05-01' },
        { media_type: 'tv', id: 20, name: 'Show', first_air_date: '2024-01-01' },
        { media_type: 'tv', id: 20, name: 'Show', first_air_date: '2024-01-01' },
        { media_type: 'movie', id: 11, title: 'Undated' },
        { media_type: 'person', id: 99 }
      ] }
    }
  });
  const p = plain(await KP.tmdb.person(3));
  assert.equal(p.photo, 'https://image.tmdb.org/t/p/w342/kim.jpg');
  assert.deepEqual(p.works.map((w) => w.kind + ':' + w.tmdb), ['series:20', 'vod:10', 'vod:11']);
});

test('sync keeps the TMDB id on items and in the search index, only when the panel gives one', () => {
  const KP = load(['xtream.js', 'search.js']);
  assert.equal(KP.xtream.slimVod({ stream_id: 1, name: 'F', tmdb: '1220564' }).tmdb, 1220564);
  assert.equal(KP.xtream.slimSeries({ series_id: 2, name: 'S', tmdb: '' }).tmdb, undefined);
  const ix = plain(KP.search.buildIndex([{ id: 1, name: 'F', c: 'x', tmdb: 5 }, { id: 2, name: 'G', c: 'x' }], 'c'));
  assert.deepEqual(ix, [['f', 1, 'x', 5], ['g', 2, 'x']]);
});
