import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

function lib(store = {}, settings = {}) {
  const KP = load(['fmt.js', 'search.js', 'lang.js', 'genres.js', 'catalog-lib.js']);
  KP.app = {
    load: (k) => (k in store ? JSON.parse(JSON.stringify(store[k])) : null),
    save: (k, v) => { store[k] = v; return true; },
    settings: () => settings
  };
  return { C: KP.catlib, store, KP };
}
const names = (l) => l.map((x) => x.name);

test('sort: récents by added, A-Z ignoring prefix and accents with digits first, année and note descending', () => {
  const { C } = lib();
  const items = [
    { id: 1, name: 'FR - Zorro (1998)', added: 10, rating: 6 },
    { id: 2, name: 'Été meurtrier (1983)', added: 30, rating: 0 },
    { id: 3, name: '2001 Odyssée (1968)', added: 20, rating: 9.1 },
    { id: 4, name: 'avatar', added: 0, rating: 7 }
  ];
  assert.deepEqual(C.sortItems(items, 'recent').map((x) => x.id), [2, 3, 1, 4]);
  assert.deepEqual(C.sortItems(items, 'az').map((x) => x.id), [3, 4, 2, 1]);
  assert.deepEqual(C.sortItems(items, 'year').map((x) => x.id), [1, 2, 3, 4], 'undated last');
  assert.deepEqual(C.sortItems(items, 'rating').map((x) => x.id), [3, 4, 1, 2]);
  assert.deepEqual(items.map((x) => x.id), [1, 2, 3, 4], 'input untouched');
});

test('letter jump: next letter, start of the letter, previous letter, ends stay put', () => {
  const { C } = lib();
  const l = ['1917', 'Alien', 'Avatar', 'Brazil', 'Bambi', 'Casino'].map((name) => ({ name }));
  assert.equal(C.initial('1917'), '#');
  assert.equal(C.letterJump(l, 0, 1), 1);
  assert.equal(C.letterJump(l, 1, 1), 3);
  assert.equal(C.letterJump(l, 5, 1), 5, 'no letter after C');
  assert.equal(C.letterJump(l, 4, -1), 3, 'inside B: to the first B');
  assert.equal(C.letterJump(l, 3, -1), 1, 'first B: to the first A');
  assert.equal(C.letterJump(l, 0, -1), 0);
  assert.equal(C.letterJump([], 0, 1), 0);
});

test('watched: mark, up to here across seasons, unmark; missing key reads as nothing watched', () => {
  const { C, store } = lib();
  assert.equal(C.isWatched('vod', 5), false);
  const byS = { 1: [{ id: 11 }, { id: 12 }], 2: [{ id: 21 }, { id: 22 }] };
  assert.deepEqual(plain(C.upToKeys(['1', '2'], byS, byS[2][0])), ['episode:11', 'episode:12', 'episode:21']);
  C.setWatched(C.upToKeys(['1', '2'], byS, byS[2][0]), true);
  C.setWatched(['episode:12'], false);
  assert.deepEqual(Object.keys(store.watched).sort(), ['episode:11', 'episode:21']);
  assert.equal(C.isWatched('episode', 21), true);
});

test('vu jusqu’ici skips the specials (season 0) unless the episode is one', () => {
  const { C } = lib();
  const byS = { 0: [{ id: 1 }], 1: [{ id: 11 }, { id: 12 }] };
  assert.deepEqual(plain(C.upToKeys(['0', '1'], byS, byS[1][0])), ['episode:11']);
  assert.deepEqual(plain(C.upToKeys(['0', '1'], byS, byS[0][0])), ['episode:1']);
});

test('home rows skip hidden categories before deduplicating, and rescan when they change', async () => {
  const settings = { hiddenCats: { vod: ['h'] } };
  const { C, KP } = lib({}, settings);
  let scans = 0;
  const cats = { h: [{ id: 1, name: 'Both (1990)', rating: 9 }], v: [{ id: 1, name: 'Both (1990)', rating: 9 }, { id: 2, name: 'Other', rating: 5 }] };
  KP.db = { getMeta: async () => ({ at: 1 }), eachCategory: async (type, fn) => { scans++; for (const c of ['h', 'v']) fn(cats[c], c); } };
  const r = plain(await C.homeRows('vod'));
  assert.deepEqual(r.top.map((x) => x.id + '@' + x.cat), ['1@v', '2@v'], 'kept through its visible category');
  await C.homeRows('vod');
  assert.equal(scans, 1, 'memoised');
  settings.hiddenCats = {};
  assert.equal(plain(await C.homeRows('vod')).top[0].cat, 'h');
  assert.equal(scans, 2);
});

test('seenLast: watched ones after the others, each part in its own order', () => {
  const { C } = lib();
  const l = [{ id: 1 }, { id: 2, s: 1 }, { id: 3 }, { id: 4, s: 1 }];
  assert.deepEqual(plain(C.seenLast(l, (x) => x.s).map((x) => x.id)), [1, 3, 2, 4]);
  assert.deepEqual(plain(C.seenLast([], (x) => x.s)), []);
});

test('hidden categories filter by id, whatever the id type', () => {
  const { C } = lib({}, { hiddenCats: { vod: ['7'] } });
  assert.deepEqual(C.without([{ id: '7' }, { id: '8' }], C.hiddenCats('vod')).map((x) => x.id), ['8']);
  assert.deepEqual(C.without([{ id: 1, cat: '7' }], C.hiddenCats('vod'), 'cat'), []);
  assert.deepEqual(C.without([{ id: 1 }], C.hiddenCats('series')).length, 1, 'no setting: nothing hidden');
});

test('À voir: added newest first with what a fiche needs, removed whatever the id type; a refused write changes nothing', () => {
  const { C, store, KP } = lib();
  assert.equal(C.toggleWatchlist('vod', { id: 42, name: 'FR - Heat (1995)', icon: 'h.jpg', rating: 8, ext: 'mkv', tmdb: 949 }), true);
  assert.equal(C.toggleWatchlist('vod', { id: 43, name: 'Ran (1985)' }), true);
  assert.deepEqual(plain(C.watchlist('vod').map((x) => x.id)), [43, 42]);
  assert.equal(C.watchlist('vod')[1].tmdb, 949);
  assert.equal(C.inWatchlist('vod', '42'), true);
  assert.equal(C.toggleWatchlist('vod', { id: '42' }), false);
  assert.deepEqual(plain(store.watchlist.vod.map((x) => x.id)), [43]);
  assert.deepEqual(plain(C.watchlist('series')), []);
  KP.app.save = () => false;
  assert.equal(C.toggleWatchlist('vod', { id: 44, name: 'X' }), false, 'not saved: not in the list');
});

test('home rows: best rated first, unrated and duplicates left out, decades only with enough titles', () => {
  const { C } = lib();
  const acc = C.rowsAcc();
  for (let i = 0; i < 30; i++) acc.add({ id: i, name: `Film ${i} (19${80 + (i % 10)})`, rating: i / 4 }, 'c1');
  acc.add({ id: 29, name: 'Film 29 (1989)', rating: 99 }, 'c2');
  acc.add({ id: 100, name: 'Unrated (2001)', rating: 0 }, 'c1');
  for (let i = 0; i < 3; i++) acc.add({ id: 200 + i, name: `Neuf ${i} (2021)`, rating: 5 }, 'c1');
  const r = acc.result();
  assert.equal(r.top.length, 32, 'every rated title (29 films, 3 new ones), up to ROW_KEEP');
  assert.equal(r.top[0].id, 29);
  assert.equal(r.top[0].rating, 29 / 4, 'the first copy counts');
  assert.equal(r.top[0].cat, 'c1');
  assert.ok(r.top.every((x, i) => i === 0 || r.top[i - 1].rating >= x.rating));
  assert.deepEqual(plain(r.decades.map((d) => d.label)), ['Années 80'], '3 titles in the 2020s is not a row');
  assert.equal(C.decadeLabel(2010), 'Années 2010');
});

test('home rows: a 10/10 nobody voted for stays out, a real 9.7 stays in', () => {
  const { C } = lib();
  const acc = C.rowsAcc();
  acc.add({ id: 1, name: 'Nouveau (2026)', rating: 10 }, 'c');
  acc.add({ id: 2, name: 'Classique (1994)', rating: 9.7 }, 'c');
  assert.deepEqual(plain(acc.result().top.map((x) => x.id)), [2]);
});

test('home rows with TMDB: many votes beat a high note from a few, titles TMDB lacks stay out of the top only', () => {
  const { C } = lib();
  const f = C.weighted({ 1: { vote: 9, votes: 1200 }, 2: { vote: 8.7, votes: 28000 }, 3: { vote: 8, votes: 5000 } }, 5000);
  const acc = C.rowsAcc(f);
  acc.add({ id: 10, name: 'Peu vu (2024)', rating: 9.9, tmdb: 1 }, 'c');
  acc.add({ id: 20, name: 'Classique (1994)', rating: 8.7, tmdb: 2 }, 'c');
  acc.add({ id: 30, name: 'Bon (1995)', rating: 7.9, tmdb: 3 }, 'c');
  acc.add({ id: 40, name: 'Inconnu de TMDB (1996)', rating: 9.6 }, 'c');
  const r = acc.result();
  assert.deepEqual(plain(r.top.map((x) => x.id)), [20, 30, 10]);
  assert.equal(r.top[0].rating, 8.7, 'the card shows the TMDB note');
  assert.ok(f({ tmdb: 1 }).score < 7.5 && f({ tmdb: 1 }).score > 7, 'few votes pull toward an ordinary note');
  assert.equal(f({ tmdb: 99 }), null);
  assert.equal(C.weighted({}, 1000), null);
});

test('home rows: one card per work, by TMDB id or by title and year', () => {
  const { C } = lib();
  const acc = C.rowsAcc();
  acc.add({ id: 1, name: 'FR - Holes (2003)', rating: 7, tmdb: 77 }, 'a');
  acc.add({ id: 2, name: 'EN - Holes (2003)', rating: 7, tmdb: 77 }, 'b');
  acc.add({ id: 3, name: 'EN - Damo (2018)', rating: 8 }, 'b');
  acc.add({ id: 4, name: 'Damo (2018)', rating: 8 }, 'c');
  acc.add({ id: 5, name: 'Damo (2019)', rating: 6 }, 'c');
  assert.deepEqual(plain(acc.result().top.map((x) => x.id)), [3, 1, 5]);
});

test('TMDB id map: versions grouped, a row without id filed by title; the first synced language wins', () => {
  const { C } = lib();
  const map = C.buildMap([['fr - holes', 1, 'a', 77], ['en - holes', 2, 'b', 77], ['no id', 3, 'a']]);
  assert.equal(map[77].length, 2);
  assert.deepEqual(Object.keys(map).sort(), ['77', 't:no id|']);
  assert.equal(C.versionLang(map[77][1]), 'en');
  assert.equal(C.pickVersion(map[77], ['en', 'fr']).id, 2);
  assert.equal(C.pickVersion(map[77], ['de']).id, 1, 'no match: the first version');
  assert.equal(C.pickVersion(map[77], null).id, 1);
});

test('versions as rows of a choice: language and what tells the copies apart, the title, the one shown marked', async () => {
  const { C, KP } = lib();
  const items = { g: [{ id: 1, name: 'FR - Heat (1995)' }, { id: 2, name: '4K-FR-HDR - Heat (1995)' }, { id: 3, name: 'EN - Heat (1995) [VOSTFR]' }, { id: 4, name: 'Heat (1995)' }] };
  KP.db = { getMeta: async () => ({ at: 1 }), getItems: async (type, cat) => items[cat] };
  assert.deepEqual(plain(C.versionTags('4K-FR-HDR - Heat ᴴᴰᴿ (1995) DOLBY VISION')), ['4K', 'HDR', 'DOLBY VISION']);
  const list = [1, 2, 3, 4].map((id) => ({ v: { id, cat: 'g', n: 'heat' }, label: KP.lang.label(KP.lang.ofTitle(items.g[id - 1].name)) }));
  const rows = plain(await C.versionRows('vod', list, 2)).map((r) => [r.label, r.sub, r.current]);
  assert.deepEqual(rows, [
    ['Français', 'Heat (1995)', false], ['Français · 4K · HDR', 'Heat (1995)', true],
    ['Anglais · VOSTFR', 'Heat (1995)', false], ['Langue non indiquée', 'Heat (1995)', false]
  ]);
});

// The second and third panels (2026-12-05) give no TMDB id in their lists: works are found by title and year.
test('a catalogue without TMDB ids: works found by French or original title, year within one, versions grouped', () => {
  const { C, KP } = lib();
  const index = [
    'FR - Avengers : Endgame - 2019 [4K]', 'EN ★ Avengers: Endgame - 2019 [FHD]', 'FR - Le Territoire des loups - 2012',
    'FR ★ Naruto', 'FR - Spider-Man (2002)'
  ].map((name, i) => [KP.search.normalize(name), i + 1, 'c']);
  const map = C.buildMap(index);
  const ids = (w) => plain((C.versionsOf(map, w) || []).map((v) => v.id));
  assert.deepEqual(ids({ tmdb: 299534, title: 'Avengers : Endgame', original: 'Avengers: Endgame', year: '2019' }), [1, 2]);
  assert.deepEqual(ids({ tmdb: 75174, title: 'Le Territoire des loups', original: 'The Grey', year: '2011' }), [3], 'year one off');
  assert.deepEqual(ids({ tmdb: 1, title: 'Wolf Land', original: 'The Grey', year: '2012' }), [], 'neither title matches');
  assert.deepEqual(ids({ tmdb: 46260, title: 'Naruto', original: 'ナルト', year: '2002' }), [4], 'a series name without year');
  assert.deepEqual(ids({ tmdb: 557, title: 'Spider-Man', original: 'Spider-Man', year: '2004' }), [], 'two years off: another film');
  assert.deepEqual(plain(C.inCatalog([{ tmdb: 299534, title: 'Avengers : Endgame', year: '2019' }], map, 0)).map((x) => x.versions.length), [2]);
});

test('similar and saga titles kept to the catalogue, once each, without the title itself', () => {
  const { C } = lib();
  const map = { 10: [{ id: 1 }], 11: [{ id: 2 }, { id: 3 }], 12: [{ id: 4 }] };
  const works = [{ tmdb: 12 }, { tmdb: 99 }, { tmdb: 11 }, { tmdb: 11 }, { tmdb: 10 }];
  const kept = C.inCatalog(works, map, 12);
  assert.deepEqual(kept.map((x) => x.w.tmdb), [11, 10]);
  assert.equal(kept[0].versions.length, 2);
});

test('orderCats: the saved order first, unknown categories after in panel order; saveOrder round-trips', () => {
  const { C, store } = lib({ catOrder: { vod: [3, '1'] } });
  const cats = [{ id: 1 }, { id: 2 }, { id: 3 }, { id: 4 }];
  assert.deepEqual(C.orderCats('vod', cats).map((c) => c.id), [3, 1, 2, 4]);
  assert.deepEqual(C.orderCats('series', cats).map((c) => c.id), [1, 2, 3, 4], 'no order saved: panel order');
  C.saveOrder('series', [{ id: 4 }, { id: 2 }]);
  assert.deepEqual(store.catOrder.series, [4, 2]);
  assert.deepEqual(store.catOrder.vod, [3, '1'], 'other types kept');
});

test('a new anime chip follows Animation in older custom orders and can then be moved', () => {
  const {C} = lib({catOrder:{series:['g-drame','g-animation','new']}});
  const cats = ['new','g-animation','g-manga','g-drame'].map(id=>({id}));
  assert.deepEqual(C.orderCats('series',cats).map(c=>c.id),['g-drame','g-animation','g-manga','new']);
  C.saveOrder('series',[cats[2],cats[3],cats[0],cats[1]]);
  assert.equal(C.orderCats('series',cats)[0].id,'g-manga');
});

test('thumb: a TMDB picture at the asked size, other hosts untouched', () => {
  const { C } = lib();
  assert.equal(C.thumb('https://image.tmdb.org/t/p/w600_and_h900_bestv2/a.jpg', 'w342'), 'https://image.tmdb.org/t/p/w342/a.jpg');
  assert.equal(C.thumb('http://image.tmdb.org/t/p/original/b.png', 'w185'), 'http://image.tmdb.org/t/p/w185/b.png');
  assert.equal(C.thumb('http://panel.example/t/p/x/c.jpg', 'w185'), 'http://panel.example/t/p/x/c.jpg');
  assert.equal(C.thumb('', 'w185'), '');
});

test('thumb: a denser screen (devicePixelRatio 2) gets the next width up, other sizes untouched', () => {
  const KP2 = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js'], { devicePixelRatio: 2 });
  assert.equal(KP2.catlib.thumb('https://image.tmdb.org/t/p/w600_and_h900_bestv2/a.jpg', 'w185'), 'https://image.tmdb.org/t/p/w342/a.jpg');
  assert.equal(KP2.catlib.thumb('https://image.tmdb.org/t/p/w600_and_h900_bestv2/a.jpg', 'w780'), 'https://image.tmdb.org/t/p/w780/a.jpg');
  assert.equal(KP2.catlib.thumb('https://image.tmdb.org/t/p/w1280/b.jpg', 'w1920_and_h1080_bestv2'), 'https://image.tmdb.org/t/p/w1920_and_h1080_bestv2/b.jpg');
});

test('genre chips: a genre category also lists the titles TMDB files under it, from every shown category, once per sync', async () => {
  const settings = { tmdbKey: 'k', hiddenCats: { vod: ['h'] } };
  const { C, KP } = lib({}, settings);
  assert.equal(C.genreQuery('vod', 'g-horreur'), 'with_genres=27');
  assert.equal(C.genreQuery('series', 'g-policier'), 'with_genres=80%7C9648');
  assert.equal(C.genreQuery('vod', 'new'), '');
  assert.equal(C.genreQuery('vod', 'p-netflix'), '');
  assert.equal(C.genreQuery('series', 'g-horreur'), '', 'TMDB has no horror genre for series');
  const cats = {
    a: [{ id: 1, name: 'EN - Scream (1996)', tmdb: 4232 }, { id: 2, name: 'EN - Heat (1995)', tmdb: 949 }],
    b: [{ id: 1, name: 'EN - Scream (1996)', tmdb: 4232 }, { id: 3, name: 'FR - Alien (1979)', tmdb: 348 }, { id: 4, name: 'Sans id' }],
    h: [{ id: 5, name: 'EN - Saw (2004)', tmdb: 176 }]
  };
  let asks = 0, scans = 0, at = 1;
  KP.db = { getMeta: async () => ({ at }), eachCategory: async (type, fn) => { scans++; for (const c of Object.keys(cats)) fn(cats[c], c); } };
  assert.equal(C.genreItems('vod', { id: 'g-horreur', name: 'Horreur' }), null, 'no TMDB module: the category stays as the panel gives it');
  KP.tmdb = { enabled: () => !!settings.tmdbKey, byGenre: async (kind, q, pages) => { asks++; assert.deepEqual([kind, q, pages], ['movie', 'with_genres=27', 30]); return { 4232: true, 348: true, 176: true }; } };
  assert.equal(C.genreItems('vod', { id: 'new', name: 'Nouveautés' }), null);
  assert.deepEqual(plain(await C.genreItems('vod', { id: 'g-horreur', name: 'Horreur' })).map((x) => x.id), [1, 3], 'each title once, the hidden category left out');
  await C.genreItems('vod', { id: 'g-horreur', name: 'Horreur' });
  assert.deepEqual([asks, scans], [1, 1], 'kept until the next sync');
  at = 2;
  await C.genreItems('vod', { id: 'g-horreur', name: 'Horreur' });
  assert.deepEqual([asks, scans], [2, 2]);
  settings.tmdbKey = '';
  assert.equal(C.genreItems('vod', { id: 'g-horreur', name: 'Horreur' }), null, 'no key');
});

test('old catalogues can find Japanese animation by id or name and year, without exposing hidden or adult rows', async () => {
  const { C, KP } = lib({}, {hiddenCats:{series:['private']},showAdult:true});
  let requests=0;
  KP.tmdb = { enabled:()=>true, byGenre:async (kind,query,pages,parallel)=>{
    requests++;
    assert.deepEqual([kind,query,parallel],['tv','with_genres=16&with_original_language=ja',4]);
    return {12:{title:'Les étoiles',year:'2018'},13:{title:'La forêt',year:'2024'}};
  }};
  KP.db = {getMeta:async()=>({at:1}),eachCategory:async(type,fn)=>{
    fn([{id:1,tmdb:12},{id:2,name:'FR - La forêt (2024)'},{id:3,name:'La forêt (2012)'}],'p-netflix');
    fn([{id:4,tmdb:12}], 'private');
    fn([{id:5,tmdb:12}], 'x-porno');
  }};
  const cat = KP.genres.MANGA;
  assert.deepEqual(plain(await C.genreItems('series',cat)).map(x=>x.id), [1,2]);
  await C.genreItems('series',cat);
  assert.equal(requests,1);
});

test('one card per work: copies of a title show once, the first synced language first, order kept', () => {
  const { C } = lib();
  const list = [
    { id: 1, name: 'EN - Holes (2003)', tmdb: 77 }, { id: 2, name: 'Heat (1995)' }, { id: 3, name: 'FR - La Morsure (2003)', tmdb: 77 },
    { id: 4, name: '4K-FR - Heat (1995)' }, { id: 5, name: 'Seul (2020)' }
  ];
  assert.deepEqual(plain(C.onePerWork(list, ['fr', 'en']).map((x) => x.id)), [3, 4, 5], 'the French copy replaces the other one in place');
  assert.deepEqual(plain(C.onePerWork(list, ['en']).map((x) => x.id)), [1, 2, 5]);
  assert.deepEqual(plain(C.onePerWork(list, null).map((x) => x.id)), [1, 2, 5]);
});

test('a title found by its id for a Reprendre entry; null once a sync dropped it', async () => {
  const { C, KP } = lib();
  KP.db = { getMeta: async () => ({ at: 1 }), getIndex: async () => [['heat', 7, 'g-action', 949], ['alien', 8, 'g-sf', 348]], getItems: async (type, cat) => (cat === 'g-sf' ? [{ id: 8, name: 'Alien (1979)' }] : []) };
  assert.equal(plain(await C.itemById('vod', '8')).name, 'Alien (1979)');
  assert.equal(await C.itemById('vod', 9), null);
});

test('a title is read from its id bucket; a catalogue synced before the buckets falls back to its category', async () => {
  const { C, KP } = lib();
  const reads = [];
  KP.db = {
    getMeta: async () => ({ at: 1 }),
    getBucket: async (type, id) => { reads.push('b' + id); return id === 9 ? null : [{ id: 7, name: 'Heat (1995)' }]; },
    getItems: async (type, cat) => { reads.push('c' + cat); return [{ id: 9, name: 'Alien (1979)' }]; }
  };
  assert.equal(plain(await C.item('vod', { id: 7, cat: '__autres' })).name, 'Heat (1995)');
  assert.equal(await C.item('vod', { id: 8, cat: '__autres' }), null, 'a bucket answers alone: not there is not there');
  assert.equal(plain(await C.item('vod', { id: 9, cat: 'g-sf' })).name, 'Alien (1979)');
  assert.deepEqual(reads, ['b7', 'b8', 'b9', 'cg-sf']);
});

test('without TMDB ids in the list: the top score and the genre widening find a title by its name and year (±1)', async () => {
  const { C, KP } = lib({}, { tmdbKey: 'k' });
  const f = C.weighted({ 603: { vote: 8.2, votes: 20000, title: 'Matrix', original: 'The Matrix', year: '1999' } }, 5000);
  assert.ok(f({ id: 1, name: 'FR - Matrix (1999)' }), 'French title, same year');
  assert.ok(f({ id: 2, name: 'EN - The Matrix (2000)' }), 'original title, year within one');
  assert.equal(f({ id: 3, name: 'Matrix' }), null, 'no year: no match');
  assert.equal(f({ id: 4, name: 'Matrix (2021)' }), null, 'another work of the same name');
  KP.db = { getMeta: async () => ({ at: 1 }), eachCategory: async (type, fn) => fn([{ id: 5, name: 'FR ★ Hérédité - 2018 [HD]' }, { id: 6, name: 'Heat (1995)' }], 'g-drame') };
  KP.tmdb = { enabled: () => true, byGenre: async () => ({ 493922: { title: 'Hérédité', original: 'Hereditary', year: '2018' } }) };
  assert.deepEqual(plain(await C.genreItems('vod', { id: 'g-horreur' })).map((x) => x.id), [5]);
});

test('Porno is hidden unless Réglages shows it, and always for a child profile; Réglages’ own list still counts', () => {
  const settings = { hiddenCats: { vod: ['g-drame'] } };
  const { C, KP } = lib({}, settings);
  assert.deepEqual(Object.keys(plain(C.hiddenCats('vod'))).sort(), ['g-drame', 'x-porno']);
  assert.deepEqual(Object.keys(plain(C.hiddenCats('live'))), [], 'live has no Porno category');
  settings.showAdult = true;
  assert.deepEqual(Object.keys(plain(C.hiddenCats('vod'))), ['g-drame']);
  KP.profiles = { restricted: () => true };
  assert.ok(C.hiddenCats('series')['x-porno'], 'a child profile never sees it');
});
