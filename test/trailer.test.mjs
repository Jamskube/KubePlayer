import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const v = (key, type, lang, official = false, site = 'YouTube') => ({ key, type, iso_639_1: lang, official, site });

test('pick: French trailer, French teaser, English trailer, then any; official first; clips and other sites out', () => {
  const KP = load(['tmdb.js', 'trailer.js']);
  const ids = KP.trailer.pick([
    v('clipFR00001', 'Clip', 'fr'),
    v('teaserEN001', 'Teaser', 'en'),
    v('trailerEN01', 'Trailer', 'en', true),
    v('teaserFR001', 'Teaser', 'fr'),
    v('trailerFR02', 'Trailer', 'fr'),
    v('trailerFR01', 'Trailer', 'fr', true),
    v('trailerDE01', 'Trailer', 'de'),
    v('vimeo000001', 'Trailer', 'fr', true, 'Vimeo')
  ]);
  assert.deepEqual(plain(ids), ['trailerFR01', 'trailerFR02', 'teaserFR001', 'trailerEN01', 'trailerDE01', 'teaserEN001']);
  assert.deepEqual(plain(KP.trailer.pick(null)), []);
});

test('candidates: TMDB ids first, the provider id last and once; no key means the provider id alone', async () => {
  let asked = '';
  const fetch = async (url) => { asked = url; return { ok: true, json: async () => ({ results: [v('trailerFR01', 'Trailer', 'fr'), v('pprqFcZJheU', 'Teaser', 'fr')] }) }; };
  const KP = load(['tmdb.js', 'trailer.js'], { fetch });
  let settings = { tmdbKey: 'k1' };
  KP.app = { settings: () => settings };

  assert.deepEqual(plain(await KP.trailer.candidates('series', '296206', 'https://youtu.be/pprqFcZJheU')), ['trailerFR01', 'pprqFcZJheU']);
  assert.match(asked, /\/tv\/296206\/videos\?api_key=k1&/);
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1220564', 'M7lc1UVf-VE')), ['trailerFR01', 'pprqFcZJheU', 'M7lc1UVf-VE']);
  assert.match(asked, /\/movie\/1220564\//);

  settings = {};
  asked = '';
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1220564', 'M7lc1UVf-VE')), ['M7lc1UVf-VE']);
  assert.equal(asked, '');
  assert.equal(KP.trailer.available('1220564', ''), false);
  assert.equal(KP.trailer.available('', 'M7lc1UVf-VE'), true);
});

test('candidates: a TMDB failure falls back to the provider id', async () => {
  const KP = load(['tmdb.js', 'trailer.js'], { fetch: async () => ({ ok: false, status: 401 }) });
  KP.app = { settings: () => ({ tmdbKey: 'bad' }) };
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1', 'M7lc1UVf-VE')), ['M7lc1UVf-VE']);
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1', '')), []);
});
