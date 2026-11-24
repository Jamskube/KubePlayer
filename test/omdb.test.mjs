// OMDb ratings: parsing, French labels, IMDb id order, memory and stored caches, quota stop.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const FULL = {
  Response: 'True', imdbRating: '9.3', imdbVotes: '2,950,123', Metascore: '82',
  Ratings: [{ Source: 'Internet Movie Database', Value: '9.3/10' }, { Source: 'Rotten Tomatoes', Value: '91%' }, { Source: 'Metacritic', Value: '82/100' }]
};

// A KP with omdb.js, a settings object, a localStorage-like store and a scripted fetch.
function setup({ answer = () => FULL, key = 'k', store = {}, saveOk = true, extra = {} } = {}) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const a = answer(url);
    if (a instanceof Error) throw a;
    return { ok: a.Response === 'True', status: a.Response === 'True' ? 200 : 401, json: async () => a };
  };
  const KP = load(['omdb.js'], { fetch, ...extra });
  KP.app = {
    settings: () => ({ omdbKey: key }),
    load: (k, raw) => { assert.equal(raw, true, 'the cache is shared by every profile'); return store[k] ? JSON.parse(store[k]) : null; },
    save: (k, v) => { if (!saveOk) return false; store[k] = JSON.stringify(v); return true; }
  };
  return { KP, asked, store };
}

test('parse: IMDb, votes, Rotten Tomatoes and Metacritic; "N/A" left out', () => {
  const { KP } = setup();
  assert.deepEqual(plain(KP.omdb.parse(FULL)), { imdb: 9.3, votes: 2950123, rt: 91, mc: 82 });
  assert.deepEqual(plain(KP.omdb.parse({ Response: 'True', imdbRating: 'N/A', imdbVotes: 'N/A', Metascore: 'N/A', Ratings: [{ Source: 'Rotten Tomatoes', Value: '0%' }] })), { rt: 0 });
  assert.deepEqual(plain(KP.omdb.parse({ Response: 'True', imdbRating: '6.1', Metascore: '55', Ratings: [] })), { imdb: 6.1, mc: 55 }, 'Metascore when Ratings has no Metacritic');
  assert.equal(KP.omdb.parse({ Response: 'True', imdbRating: 'N/A', Ratings: [] }), null);
  assert.equal(KP.omdb.parse({ Response: 'False', Error: 'Movie not found!' }), null);
});

test('labels: French decimals, IMDb out of 10 like TMDB, and a no-break space before %', () => {
  const { KP } = setup();
  assert.deepEqual(plain(KP.omdb.labels({ imdb: 7.8, rt: 94, mc: 80 })), ['IMDb 7,8/10', 'Rotten Tomatoes 94 %', 'Metacritic 80']);
  assert.deepEqual(plain(KP.omdb.labels({ imdb: 8 })), ['IMDb 8,0/10']);
  assert.deepEqual(plain(KP.omdb.labels(null)), []);
});

test('idFrom: the panel\'s imdb_id, then imdb, then a tt id in the TMDB field; a TMDB number is not one', () => {
  const { KP } = setup();
  assert.equal(KP.omdb.idFrom({ imdb_id: 'tt0111161', tmdb_id: 'tt0000001' }), 'tt0111161');
  assert.equal(KP.omdb.idFrom({ imdb: ' tt0903747 ' }), 'tt0903747');
  assert.equal(KP.omdb.idFrom({ tmdb_id: 'tt0133093' }), 'tt0133093');
  assert.equal(KP.omdb.idFrom({ tmdb_id: '603', imdb_id: '' }), '');
  assert.equal(KP.omdb.idFrom(null), '');
});

test('ratings: one request per id, kept in memory and in the stored cache across a restart', async () => {
  const { KP, asked, store } = setup();
  const r = plain(await KP.omdb.ratings('tt0111161'));
  assert.deepEqual(r, { imdb: 9.3, votes: 2950123, rt: 91, mc: 82 });
  await KP.omdb.ratings('tt0111161');
  assert.equal(asked.length, 1);
  assert.ok(asked[0].startsWith('https://www.omdbapi.com/?i=tt0111161&apikey=k'));
  const again = setup({ store });
  assert.deepEqual(plain(await again.KP.omdb.ratings('tt0111161')), r);
  assert.equal(again.asked.length, 0, 'served from localStorage');
});

test('ratings: stored entries expire after 7 days, and only 300 stay', async () => {
  const now = Date.now();
  const e = {};
  for (let i = 0; i < 310; i++) e['tt' + (1000000 + i)] = { at: now - 1000 - i, r: { imdb: 5 } };
  e.tt0111161 = { at: now - 8 * 864e5, r: { imdb: 1 } };
  const { KP, asked, store } = setup({ store: { omdb: JSON.stringify({ stop: '', e }) } });
  assert.equal((await KP.omdb.ratings('tt0111161')).imdb, 9.3, 'an 8-day-old entry is asked again');
  assert.equal(asked.length, 1);
  const kept = JSON.parse(store.omdb).e;
  assert.equal(Object.keys(kept).length, KP.omdb.MAX);
  assert.ok(kept.tt0111161 && kept.tt1000000 && !kept.tt1000309, 'the newest are kept');
});

test('ratings: "not found" is cached; a bad key and a network error are not, and stay silent', async () => {
  let a = { Response: 'False', Error: 'Movie not found!' };
  const { KP, asked } = setup({ answer: () => a });
  assert.equal(await KP.omdb.ratings('tt1'), null);
  assert.equal(await KP.omdb.ratings('tt1'), null);
  assert.equal(asked.length, 1);
  a = { Response: 'False', Error: 'Invalid API key!' };
  assert.equal(await KP.omdb.ratings('tt2'), null);
  a = new Error('offline');
  assert.equal(await KP.omdb.ratings('tt2'), null);
  a = FULL;
  assert.equal((await KP.omdb.ratings('tt2')).imdb, 9.3);
  assert.equal(asked.length, 4);
  a = { Response: 'False', Error: 'Incorrect IMDb ID.' };
  assert.equal(await KP.omdb.ratings('tt3'), null);
  assert.equal(await KP.omdb.ratings('tt3'), null);
  a = { Response: 'False', Error: 'Error getting data.' };
  assert.equal(await KP.omdb.ratings('tt4'), null);
  assert.equal(await KP.omdb.ratings('tt4'), null);
  assert.equal(asked.length, 7, 'an incorrect id is cached, an unknown error is asked again');
});

test('ratings: corrupt stored entries are ignored and asked again, never thrown', async () => {
  const now = Date.now();
  for (const bad of [null, 'x', { at: 'soon', r: null }, { at: now }, { at: now, r: { imdb: 'nine' } }, { at: now, r: [1] }]) {
    const { KP, asked } = setup({ store: { omdb: JSON.stringify({ stop: 7, e: { tt1: bad, tt2: { at: now, r: { imdb: 6 } } } }) } });
    const r = await KP.omdb.ratings('tt1');
    assert.equal(r.imdb, 9.3, JSON.stringify(bad));
    assert.equal(asked.length, 1);
    assert.equal((await KP.omdb.ratings('tt2')).imdb, 6, 'a good entry beside it still serves');
    assert.deepEqual(plain(KP.omdb.labels(r)).length, 3);
  }
  const broken = setup({ store: { omdb: '[1,2]' } });
  assert.equal((await broken.KP.omdb.ratings('tt1')).imdb, 9.3);
});

test('ratings: after a quota error no call until the next UTC day, even when the storage is full', async () => {
  for (const saveOk of [true, false]) {
    let t = Date.UTC(2026, 10, 24, 10);
    class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }
    let a = { Response: 'False', Error: 'Request limit reached!' };
    const { KP, asked, store } = setup({ answer: () => a, saveOk, extra: { Date: FakeDate } });
    assert.equal(await KP.omdb.ratings('tt1'), null);
    assert.equal(await KP.omdb.ratings('tt2'), null);
    assert.equal(asked.length, 1, 'stopped after the first quota error');
    if (saveOk) assert.equal(JSON.parse(store.omdb).stop, '2026-11-24');
    a = FULL;
    t = Date.UTC(2026, 10, 25, 0, 1);
    assert.equal((await KP.omdb.ratings('tt2')).imdb, 9.3, 'a new day calls again');
  }
});

test('ratings: nothing without a key; testKey tells a refused key from the quota and the network', async () => {
  const off = setup({ key: '' });
  assert.equal(off.KP.omdb.enabled(), false);
  assert.equal(await off.KP.omdb.ratings('tt1'), null);
  assert.equal(off.asked.length, 0);
  const { KP, asked } = setup({ answer: (u) =>
    u.includes('apikey=good') ? FULL
      : u.includes('apikey=spent') ? { Response: 'False', Error: 'Request limit reached!' }
        : u.includes('apikey=down') ? new Error('offline')
          : u.includes('apikey=odd') ? { Response: 'False', Error: 'Something else' }
            : { Response: 'False', Error: 'Invalid API key!' } });
  assert.equal(await KP.omdb.testKey('good'), 'ok');
  assert.equal(await KP.omdb.testKey('bad'), 'key');
  assert.equal(await KP.omdb.testKey('down'), 'network');
  assert.equal(await KP.omdb.testKey('odd'), 'network');
  assert.ok(asked[0].includes('i=tt0111161'));
  assert.equal(await KP.omdb.testKey('spent'), 'quota');
  const n = asked.length;
  assert.equal(await KP.omdb.ratings('tt5'), null, 'a quota met while testing stops the day too');
  assert.equal(asked.length, n);
});

// sheetExtras with stubbed DOM, cast row and catalogue helpers.
function sheet({ omdbKey = 'k', tmdbKey = 'tk', tmdbImdb = 'tt0000002', omdb = () => FULL } = {}) {
  const asked = [];
  const node = () => ({ className: '', hidden: false, innerHTML: '', style: {}, children: [], appendChild() {}, querySelector: () => node() });
  const fetch = async (url) => {
    asked.push(url);
    if (url.includes('themoviedb')) return { ok: true, json: async () => ({ vote_average: 7, vote_count: 10, imdb_id: tmdbImdb, recommendations: { results: [{ id: 1 }] } }) };
    return { ok: true, json: async () => omdb(url) };
  };
  const KP = load(['tmdb.js', 'omdb.js', 'catalog-rows.js'], { fetch, document: { createElement: node } });
  KP.app = { esc: (s) => s, focus() {}, settings: () => ({ omdbKey, tmdbKey }), load: () => null, save: () => true };
  KP.catlib = { tmdbMap: async () => ({}), inCatalog: () => [], hiddenTitles: () => [], watched: () => ({}) };
  KP.cast = () => ({ el: node(), load() {}, has: () => false, paint() {}, key() {} });
  return { KP, asked, root: node() };
}
const settle = () => new Promise((r) => setTimeout(r, 20));

test('sheet: the panel\'s IMDb id goes first, TMDB\'s otherwise; one object carries TMDB and OMDb', async () => {
  let s = sheet(), got = null;
  s.KP.sheetExtras('vod', s.root).load(5, (d) => { got = d; }, { imdb_id: 'tt0000001' });
  await settle();
  assert.deepEqual(s.asked.filter((u) => u.includes('omdbapi')).map((u) => /i=(tt\d+)/.exec(u)[1]), ['tt0000001']);
  assert.equal(got.vote, 7);
  assert.equal(got.omdb.imdb, 9.3);

  s = sheet();
  s.KP.sheetExtras('vod', s.root).load(5, (d) => { got = d; }, { tmdb_id: '5' });
  await settle();
  assert.deepEqual(s.asked.filter((u) => u.includes('omdbapi')).map((u) => /i=(tt\d+)/.exec(u)[1]), ['tt0000002']);

  // The panel's id has no rating: TMDB's id is asked next; the same id is not asked twice.
  const NONE = { Response: 'False', Error: 'Incorrect IMDb ID.' };
  s = sheet({ omdb: (u) => (u.includes('tt0000001') ? NONE : FULL) });
  got = null;
  s.KP.sheetExtras('vod', s.root).load(5, (d) => { got = d; }, { imdb_id: 'tt0000001' });
  await settle();
  assert.deepEqual(s.asked.filter((u) => u.includes('omdbapi')).map((u) => /i=(tt\d+)/.exec(u)[1]), ['tt0000001', 'tt0000002']);
  assert.equal(got.omdb.imdb, 9.3);
  s = sheet({ omdb: () => NONE, tmdbImdb: 'tt0000001' });
  s.KP.sheetExtras('vod', s.root).load(5, () => {}, { imdb_id: 'tt0000001' });
  await settle();
  assert.equal(s.asked.filter((u) => u.includes('omdbapi')).length, 1);

  // No TMDB key: only the panel's id can serve.
  s = sheet({ tmdbKey: '' });
  got = null;
  s.KP.sheetExtras('series', s.root).load(5, (d) => { got = d; }, { imdb: 'tt0000003' });
  await settle();
  assert.deepEqual(plain(got), { omdb: { imdb: 9.3, votes: 2950123, rt: 91, mc: 82 } });

  // No OMDb key: no OMDb call at all.
  s = sheet({ omdbKey: '' });
  s.KP.sheetExtras('vod', s.root).load(5, () => {}, { imdb_id: 'tt0000001' });
  await settle();
  assert.equal(s.asked.filter((u) => u.includes('omdbapi')).length, 0);
});
