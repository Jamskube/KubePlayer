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

test('people: actors only, 10 at most, photo when TMDB has one; the name goes in the query', async () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ id: 100 + i, name: 'Robert ' + i, known_for_department: 'Acting', profile_path: i ? '/r' + i + '.jpg' : null }));
  const { KP, asked } = withAnswers({
    '/search/person': { results: [{ id: 1, name: 'Robert Director', known_for_department: 'Directing', profile_path: '/d.jpg' }].concat(many) }
  });
  const list = plain(await KP.tmdb.people('Robert Pattinson'));
  assert.equal(list.length, 10);
  assert.deepEqual(list[0], { id: 100, name: 'Robert 0', photo: '' });
  assert.equal(list[1].photo, 'https://image.tmdb.org/t/p/w185/r1.jpg');
  assert.ok(asked[0].includes('query=Robert%20Pattinson'));
});

test('age rating: Belgium, then France, then the US; empty certifications skipped', () => {
  const { KP } = withAnswers({});
  const T = KP.tmdb;
  const movie = { release_dates: { results: [
    { iso_3166_1: 'US', release_dates: [{ certification: 'PG-13' }] },
    { iso_3166_1: 'BE', release_dates: [{ certification: '' }] },
    { iso_3166_1: 'FR', release_dates: [{ certification: '' }, { certification: '12' }] }
  ] } };
  assert.deepEqual(plain(T.certification(movie, false)), { country: 'FR', cert: '12' });
  assert.equal(T.certLabel(T.certification(movie, false)), '-12');
  const tv = { content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA' }, { iso_3166_1: 'BE', rating: 'AL' }] } };
  assert.equal(T.certLabel(T.certification(tv, true)), 'Tous publics');
  assert.equal(T.certLabel(T.certification({ content_ratings: { results: [{ iso_3166_1: 'US', rating: 'TV-MA' }] } }, true)), 'TV-MA (US)');
  assert.equal(T.certification({}, false), null);
  assert.equal(T.certLabel(null), '');
});

test('details: vote, rating, saga and recommendations in one request; /similar only when there are none', async () => {
  const { KP, asked } = withAnswers({
    '/movie/5/similar': { results: [{ id: 8, title: 'Sim', release_date: '2010-01-01' }] },
    '/movie/5?': { vote_average: 7.4, vote_count: 900, belongs_to_collection: { id: 3, name: 'Saga X' }, recommendations: { results: [] }, release_dates: { results: [] } },
    '/movie/6?': { vote_average: 6, recommendations: { results: [{ id: 9, title: 'Rec', poster_path: '/r.jpg', vote_average: 7.1 }] } },
    '/collection/3': { name: 'Saga X', parts: [{ id: 2, title: 'Deux', release_date: '2005-01-01' }, { id: 1, title: 'Un', release_date: '2001-01-01' }, { id: 4, title: 'À venir' }] }
  });
  const d = plain(await KP.tmdb.details('vod', 5));
  assert.equal(d.vote, 7.4);
  assert.deepEqual(d.collection, { id: 3, name: 'Saga X' });
  assert.deepEqual(d.similar.map((w) => w.tmdb), [8]);
  assert.ok(asked[0].includes('append_to_response=release_dates,recommendations'));
  const d6 = plain(await KP.tmdb.details('vod', 6));
  assert.deepEqual(d6.similar, [{ tmdb: 9, title: 'Rec', original: '', year: '', poster: 'https://image.tmdb.org/t/p/w185/r.jpg', vote: 7.1 }]);
  assert.equal(asked.filter((u) => u.includes('/movie/6/similar')).length, 0);
  assert.deepEqual(plain(await KP.tmdb.collection(3)).parts.map((p) => p.tmdb), [1, 2, 4], 'release order, undated last');
});

test('details: the IMDb id from the film itself or from external_ids, in the same request', async () => {
  const { KP, asked } = withAnswers({
    '/movie/5?': { imdb_id: 'tt0111161', external_ids: { imdb_id: 'tt9999999' } },
    '/tv/9?': { external_ids: { imdb_id: 'tt0903747' }, recommendations: { results: [{ id: 1, name: 'R' }] } },
    '/tv/8?': { recommendations: { results: [{ id: 1, name: 'R' }] } }
  });
  assert.equal((await KP.tmdb.details('vod', 5)).imdb, 'tt0111161');
  assert.equal((await KP.tmdb.details('series', 9)).imdb, 'tt0903747');
  assert.equal((await KP.tmdb.details('series', 8)).imdb, '');
  assert.ok(asked.some((u) => u.includes('/tv/9?') && u.includes('external_ids')));
  assert.equal(asked.filter((u) => u.includes('external_ids?')).length, 0, 'no separate external_ids request');
});

test('sync keeps the TMDB id on items and in the search index, only when the panel gives one', () => {
  const KP = load(['xtream.js', 'search.js']);
  assert.equal(KP.xtream.slimVod({ stream_id: 1, name: 'F', tmdb: '1220564' }).tmdb, 1220564);
  assert.equal(KP.xtream.slimSeries({ series_id: 2, name: 'S', tmdb: '' }).tmdb, undefined);
  const ix = plain(KP.search.buildIndex([{ id: 1, name: 'F', c: 'x', tmdb: 5 }, { id: 2, name: 'G', c: 'x' }], 'c'));
  assert.deepEqual(ix, [['f', 1, 'x', 5], ['g', 2, 'x']]);
});

test('anime enrichment keeps at most four TMDB requests in flight', async () => {
  let active=0, peak=0;
  const KP = load(['tmdb.js'], {fetch:async url=>{
    assert.ok(url.includes('with_genres=16&with_original_language=ja'));
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setImmediate(resolve));
    active--;
    return {ok:true,json:async()=>({results:[]})};
  }});
  KP.app={settings:()=>({tmdbKey:'test'})};
  await KP.tmdb.byGenre('tv','with_genres=16&with_original_language=ja',7,4);
  assert.equal(peak,4);
});

test('byGenre: the most voted and the most popular pages of a discover query, each id once; a failed page rejects', async () => {
  const { KP, asked } = withAnswers({
    'sort_by=vote_count.desc&page=1': { results: [{ id: 1 }, { id: 2 }] }, 'sort_by=vote_count.desc&page=2': { results: [{ id: 3 }] },
    'sort_by=popularity.desc&page=1': { results: [{ id: 2 }, { id: 9 }] }, 'sort_by=popularity.desc&page=2': {}
  });
  assert.deepEqual(Object.keys(plain(await KP.tmdb.byGenre('tv', 'with_genres=18', 2))), ['1', '2', '3', '9']);
  assert.equal(asked.length, 4);
  assert.ok(asked.every((u) => u.includes('/discover/tv?api_key=k&include_adult=false&with_genres=18&sort_by=')));
  await assert.rejects(KP.tmdb.byGenre('movie', 'with_genres=18', 3), /TMDB 404/);
});

test('logo: French first, never an SVG; the English one only under the same English title', async () => {
  const logo = (l, p, v) => ({ iso_639_1: l, file_path: p, vote_average: v });
  const { KP, asked } = withAnswers({
    '/movie/1/images': { logos: [logo('en', '/en.png', 9), logo('fr', '/fr.svg', 8), logo('fr', '/fr1.png', 1), logo('fr', '/fr2.png', 5)] },
    '/movie/2/images': { logos: [logo('en', '/dune.png', 5)] }, '/movie/2?': { title: 'Dune' },
    '/movie/3/images': { logos: [logo('en', '/godfather.png', 5)] }, '/movie/3?': { title: 'The Godfather' },
    '/tv/4/images': { logos: [logo('fr', '/x.svg', 5)] }
  });
  KP.search = { normalize: (s) => s.toLowerCase() };
  assert.equal(await KP.tmdb.logo('vod', 1, 'Un'), 'https://image.tmdb.org/t/p/w500/fr2.png');
  assert.equal(asked.length, 1, 'no second question when a French logo exists');
  assert.equal(await KP.tmdb.logo('vod', 2, 'DUNE'), 'https://image.tmdb.org/t/p/w500/dune.png');
  assert.equal(await KP.tmdb.logo('vod', 3, 'Le Parrain'), '');
  assert.equal(await KP.tmdb.logo('series', 4, 'Quatre'), '');
});

test('backdrop: the address of a title\'s backdrop at w1280, asked once; none gives an empty address; a failure is asked again', async () => {
  const { KP, asked } = withAnswers({ '/movie/7?': { backdrop_path: '/b.jpg' }, '/tv/9?': { backdrop_path: null } });
  assert.equal(await KP.tmdb.backdrop('vod', 7), 'https://image.tmdb.org/t/p/w1280/b.jpg');
  assert.equal(await KP.tmdb.backdrop('series', 9), '');
  await KP.tmdb.backdrop('vod', 7);
  assert.equal(asked.length, 2);
  await assert.rejects(KP.tmdb.backdrop('vod', 404), /TMDB 404/);
  await assert.rejects(KP.tmdb.backdrop('vod', 404), /TMDB 404/);
  assert.equal(asked.length, 4, 'a failure is not kept');
});

test('find: a title the panel gives no id for, searched within its year first, then without it', async () => {
  const { KP, asked } = withAnswers({
    'query=Silo&first_air_date_year=2023': { results: [{ id: 125988 }, { id: 1 }] },
    'query=Equilibrium&year=2002': { results: [] },
    'query=Equilibrium': { results: [{ id: 7299 }] },
    'query=Nowhere': { results: [] }
  });
  assert.equal(await KP.tmdb.find('series', 'Silo', '2023'), '125988');
  assert.match(asked[0], /\/search\/tv\?/);
  assert.equal(await KP.tmdb.find('vod', 'Equilibrium', '2002'), '7299', 'no answer within the year: asked again without it');
  assert.match(asked[1], /\/search\/movie\?.*&year=2002/);
  assert.equal(await KP.tmdb.find('vod', 'Nowhere', ''), '');
  assert.equal(await KP.tmdb.find('vod', '', '2002'), '');
  assert.equal(asked.length, 4, 'an empty title asks nothing');
});
