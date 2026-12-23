// Integration: sync-worker's fetch + slim + group against tools/mock-xtream.mjs. Node has no IndexedDB, so db is a
// recording fake here; db.js itself is not exercised by this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';
import { createMockServer, buildCatalog } from '../tools/mock-xtream.mjs';

const SIZES = { live: 300, vod: 900, series: 120 };

async function withMock(opts, fn) {
  const server = createMockServer({ ...SIZES, ...opts });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { return await fn(server.address().port); } finally { await new Promise((r) => server.close(r)); }
}

const MODULES = ['xtream.js', 'search.js', 'db.js', 'lang.js', 'names.js', 'genres.js', 'sync-worker.js'];

// fetchHook(url) may return a Response to stand in for the panel's answer; wait(ms) stands in for the 429 pause.
function runSync(account, langs, fetchHook, wait, countries, types, meta) {
  const KP = load(MODULES);
  const posted = [], urls = [];
  const fetch = (u, o) => { urls.push(u); return (fetchHook && fetchHook(u)) || globalThis.fetch(u, o); };
  const db = { writes: [], prunes: 0, getMeta() { return Promise.resolve(meta); }, writeCatalog(c) { this.writes.push(c); return Promise.resolve(); }, pruneOrphans() { this.prunes++; return Promise.resolve(0); } };
  return KP.sync.run(account, { db, fetch, wait, pace: async () => {}, post: (m) => posted.push(plain(m)) }, langs, countries, types).then((result) => ({ KP, posted, db, urls, result: plain(result) }));
}

const KINDS = [['live', 'liveCats', 'stream_id', 'get_live_streams'], ['vod', 'vodCats', 'stream_id', 'get_vod_streams'], ['series', 'seriesCats', 'series_id', 'get_series']];

// What a language-filtered sync must keep: items of a category in a chosen language or in none, whose title
// (prefix first, category otherwise) is in a chosen language. Items of an unlisted category are never kept.
function expectedIds(KP, ref, kind, langs) {
  const [list, catsKey, idKey] = kind;
  const catLang = new Map(ref[catsKey].map((k) => [k.category_id, KP.lang.ofCategory(k.category_name)]));
  return ref[list].filter((it) => {
    const cl = catLang.get(it.category_id);
    const tl = KP.lang.ofTitle(it.name, cl);
    // A film or series stating no language at all is kept (a platform pick); a channel is not.
    return cl !== undefined && (cl === '' || langs.includes(cl)) && (langs.includes(tl) || (tl === '' && list !== 'live'));
  }).map((it) => KP.xtream.id(it[idKey])).sort((a, b) => a - b);
}

test('full sync against the mock panel', async () => {
  await withMock({}, async (port) => {
    const { KP, posted, db, result } = await runSync({ server: `http://127.0.0.1:${port}/`, user: 'demo', pass: 'demo' });
    assert.equal(result.type, 'done', JSON.stringify(result));
    assert.deepEqual(result.counts, SIZES);
    assert.deepEqual(posted.filter((m) => m.type === 'progress').map((m) => m.step), [1, 2, 3, 4, 5, 6]);
    assert.ok(posted.every((m) => m.type !== 'progress' || /\S/.test(m.label)));
    assert.equal(db.writes.length, 1);
    assert.equal(db.prunes, 1);

    const c = plain(db.writes[0]);
    const ref = buildCatalog(SIZES);
    assert.equal(c.meta.tzOff, 3600000, 'mock panel runs at UTC+1');
    assert.equal(c.meta.account.status, 'Active');
    for (const type of ['live', 'vod', 'series']) {
      const cats = c.cats[type];
      assert.equal(c.index[type].length, ref[type].length);
      assert.ok(cats.every((k) => k.count > 0), `${type}: empty categories dropped`);
      for (const k of cats) assert.equal(c.items[`${type}:${k.id}`].length, k.count);
    }
    // Live keeps the panel's categories, in server order; unlisted ones go to Autres.
    const live = c.cats.live, liveListed = live.filter((k) => k.id !== '__autres').map((k) => k.id);
    assert.equal(live.reduce((n, k) => n + k.count, 0), ref.live.length, 'live: every channel lands in one category');
    assert.deepEqual(liveListed, [...liveListed].sort((a, b) => a - b), 'live: server order kept');
    const liveKnown = new Set(ref.liveCats.map((k) => k.category_id));
    const liveOrphans = ref.live.filter((it) => !liveKnown.has(it.category_id)).length;
    assert.equal((live.find((k) => k.name === 'Autres') || { count: 0 }).count, liveOrphans, 'live: unlisted categories under Autres');
    // Films and series land in the app's categories (genres.js): every genre a panel category names, Nouveautés for
    // the newest, Autres for a title nothing places.
    for (const [type, catsKey, idKey] of KINDS.slice(1)) {
      const cats = c.cats[type], appOrder = plain(KP.genres.all().map((k) => k.id)).concat('__autres');
      assert.deepEqual(cats.map((k) => k.id), appOrder.filter((id) => cats.some((k) => k.id === id)), `${type}: the app's order`);
      const inCat = (id) => new Set((c.items[`${type}:${id}`] || []).map((it) => it.id));
      const placed = new Set(cats.flatMap((k) => [...inCat(k.id)]));
      assert.equal(placed.size, ref[type].length, `${type}: every title lands in some category`);
      const catName = new Map(ref[catsKey].map((k) => [k.category_id, k.category_name]));
      let tagged = 0;
      for (const it of ref[type]) {
        const tags = plain(KP.genres.tags(catName.get(it.category_id) || ''));
        tagged += tags.length > 0;
        for (const id of tags) assert.ok(inCat(id).has(KP.xtream.id(it[idKey])), `${type}: « ${it.name} » in ${id}`);
      }
      assert.ok(tagged > 0, `${type}: the mock's category names name genres`);
      assert.ok(inCat('new').size >= Math.min(300, ref[type].length), `${type}: the newest in Nouveautés`);
      const others = [...inCat('__autres')];
      assert.ok((type === 'series' || others.length > 0) && others.every((id) => cats.filter((k) => inCat(k.id).has(id)).length === 1), `${type}: Autres holds titles placed nowhere else`);
    }
    const anyLive = Object.keys(c.items).find((k) => k.startsWith('live:'));
    assert.deepEqual(Object.keys(c.items[anyLive][0]).sort(), ['arch', 'archDays', 'epgId', 'icon', 'id', 'name', 'num']);
    assert.ok(c.index.live.every((r) => typeof r[1] === 'number'), 'string ids canonicalised to numbers');
    assert.ok(KP.search.find(c.index.vod, 'ete').length > 0, '"ete" finds "Été"');
    const vodItems = Object.keys(c.items).filter((k) => k.startsWith('vod:')).flatMap((k) => c.items[k]);
    assert.deepEqual([...new Set(vodItems.map((v) => v.ext))].sort(), ['avi', 'mkv', 'mp4']);
  });
});

test('server without scheme: https fails, http is tried next', async () => {
  await withMock({ live: 5, vod: 5, series: 5 }, async (port) => {
    const { result } = await runSync({ server: `127.0.0.1:${port}`, user: 'demo', pass: 'demo' });
    assert.equal(result.type, 'done', JSON.stringify(result));
    assert.equal(result.server, `http://127.0.0.1:${port}`);
  });
});

test('bad credentials and expired account: French error, cache untouched', async () => {
  await withMock({}, async (port) => {
    const bad = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'p@ss/word#1' });
    assert.deepEqual(bad.result, { type: 'error', reason: 'auth', message: 'identifiants refusés' });
    assert.equal(bad.db.writes.length, 0);
  });
  await withMock({ expired: true }, async (port) => {
    const exp = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' });
    assert.equal(exp.result.reason, 'expired');
    assert.match(exp.result.message, /^abonnement expiré le \d\d\/\d\d\/\d{4}$/);
    assert.equal(exp.db.writes.length, 0);
  });
});

test('unreachable server: serveur injoignable, nothing written', async () => {
  const server = createMockServer({ live: 1, vod: 1, series: 1 });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  const { result, db } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' });
  assert.equal(result.reason, 'network');
  assert.equal(result.message, 'serveur injoignable');
  assert.equal(db.writes.length, 0);
});

test('language choice: broad selections use one list, filter titles and merge same-name categories', async () => {
  await withMock({}, async (port) => {
    const langs = ['fr', 'en'];
    const { KP, posted, db, urls, result } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, langs);
    assert.equal(result.type, 'done', JSON.stringify(result));
    const c = plain(db.writes[0]);
    const ref = buildCatalog(SIZES);
    assert.deepEqual(c.meta.langs, langs);
    for (const kind of KINDS) {
      const [type, catsKey, , action] = kind;
      const wanted = ref[catsKey].filter((k) => ['', ...langs].includes(KP.lang.ofCategory(k.category_name))).map((k) => k.category_id);
      const asked = urls.filter((u) => u.includes(`action=${action}&`)).map((u) => new URL(u).searchParams.get('category_id'));
      assert.deepEqual(asked, [], `${type}: no per-category calls for a broad selection`);
      assert.equal(urls.filter(u => new URL(u).searchParams.get('action') === action).length, 1);
      assert.ok(wanted.length < ref[catsKey].length, `${type}: some categories are left out`);

      const kept = c.index[type].map((row) => row[1]).sort((a, b) => a - b);
      const exp = expectedIds(KP, ref, kind, langs);
      assert.deepEqual(kept, exp, `${type}: kept titles`);
      assert.ok(exp.length > 0 && exp.length < ref[type].length, `${type}: the filter keeps some and drops some`);
      assert.equal(c.meta.counts[type], exp.length);

      const keys = c.cats[type].map((k) => k.country + '|' + k.name);
      assert.equal(new Set(keys).size, keys.length, `${type}: no two categories read the same`);
      assert.ok(c.cats[type].every((k) => !/\[|\|/.test(k.name)), `${type}: tags are gone from names`);
      if (type === 'live') assert.ok(c.cats[type].length < wanted.length, 'live: same-name categories were merged');
    }
    assert.deepEqual(posted.filter(m => ['Chaînes','Films','Séries'].includes(m.label)).map(m => m.label), ['Chaînes','Films','Séries']);
    assert.ok(c.cats.live.some((k) => k.country === 'Royaume-Uni'), 'live categories keep their country');
  });
});

test('panel that ignores category_id: its first whole answer is used, same result, no more requests', async () => {
  const langs = ['fr'];
  const runs = [];
  for (const ignoreCategory of [false, true]) {
    await withMock({ ignoreCategory, seed: 5 }, async (port) => {
      runs.push(await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, langs));
    });
  }
  const [normal, ignoring] = runs;
  assert.equal(ignoring.result.type, 'done', JSON.stringify(ignoring.result));
  const ids = (r) => Object.fromEntries(['live', 'vod', 'series'].map((t) => [t, plain(r.db.writes[0]).index[t].map((x) => x[1]).sort((a, b) => a - b)]));
  assert.deepEqual(ids(ignoring), ids(normal));
  for (const [, , , action] of KINDS) {
    assert.ok(ignoring.urls.filter((u) => u.includes(`action=${action}&`)).length <= 2, `${action}: at most the requests already in flight`);
  }
});

test('a failing category request stops the sync: error reported, nothing written, no runaway requests', async () => {
  await withMock({ seed: 5 }, async (port) => {
    let n = 0;
    const hook = (u) => (u.includes('category_id=') && ++n === 3 ? Promise.resolve(new Response('', { status: 500 })) : null);
    const { result, db, urls } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, ['fr'], hook);
    assert.deepEqual(result, { type: 'error', reason: 'http', phase: 'Films', status: 500, retryMs: 0, message: 'Films · le serveur a répondu une erreur (HTTP 500)' });
    assert.equal(db.writes.length, 0);
    assert.ok(urls.filter((u) => u.includes('category_id=')).length === 3, 'no parallel request after a refusal');
  });
});

test('a panel answering 429 or 503 is asked the same request again after a pause, Retry-After first', async () => {
  await withMock({ seed: 5 }, async (port) => {
    const account = { server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' };
    const normal = await runSync(account, ['fr']);
    let n = 0, limited = null;
    const answers = [new Response('', { status: 429 }), new Response('', { status: 503, headers: { 'Retry-After': '7' } })];
    const hook = (u) => {
      if (!u.includes('category_id=')) return null;
      if (++n === 3) limited = u;
      return u === limited && answers.length ? Promise.resolve(answers.shift()) : null;
    };
    const waits = [];
    const { result, posted, urls } = await runSync(account, ['fr'], hook, (ms) => { waits.push(ms); return Promise.resolve(); });
    assert.equal(result.type, 'done', JSON.stringify(result));
    assert.deepEqual(result.counts, normal.result.counts);
    assert.deepEqual(waits, [5000, 7000]);
    assert.equal(urls.filter((u) => u === limited).length, 3);
    assert.deepEqual(posted.filter((m) => m.wait).map((m) => m.wait), [5, 7]);
  });
});

test('a panel that keeps answering 429 fails the sync after five pauses, with its own message', async () => {
  await withMock({}, async (port) => {
    const hook = (u) => (u.includes('category_id=') ? Promise.resolve(new Response('', { status: 429 })) : null);
    const waits = [];
    const { result, db } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, ['fr'], hook, (ms) => { waits.push(ms); return Promise.resolve(); });
    assert.equal(result.reason, 'busy');
    assert.match(result.message, /HTTP 429/);
    assert.equal(db.writes.length, 0);
    assert.deepEqual(waits.slice(0, 5), [5000, 15000, 30000, 60000, 60000]);
  });
});

test('languages on offer: from the category lists only, French, English, VO and not stated first', async () => {
  await withMock({}, async (port) => {
    const KP = load(MODULES);
    const urls = [];
    const fetch = (u, o) => { urls.push(u); return globalThis.fetch(u, o); };
    const r = plain(await KP.sync.languages({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, { fetch, pace: async () => {}, post() {} }));
    assert.equal(r.type, 'langs', JSON.stringify(r));
    assert.deepEqual(r.langs.slice(0, 4).map((l) => l.code), ['fr', 'en', 'multi', '']);
    assert.equal(r.langs[3].label, 'Langue non indiquée');
    const ref = buildCatalog(SIZES);
    for (const [type, catsKey] of KINDS) {
      for (const row of r.langs) {
        const n = ref[catsKey].filter((k) => KP.lang.ofCategory(k.category_name) === row.code).length;
        assert.equal(row.cats[type], n, `${type} ${row.code}`);
      }
    }
    assert.ok(urls.every((u) => !/get_(live_streams|vod_streams|series)&/.test(u)), 'no item list is downloaded');
  });
});

test('a failed write is reported and not followed by a prune', async () => {
  await withMock({ live: 5, vod: 5, series: 5 }, async (port) => {
    const KP = load(MODULES);
    let pruned = false;
    const db = { writeCatalog: () => Promise.reject(new Error('QuotaExceededError')), pruneOrphans: () => { pruned = true; } };
    const r = plain(await KP.sync.run({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, { db, pace: async () => {}, post() {} }));
    assert.equal(r.reason, 'storage');
    assert.equal(pruned, false);
    db.writeCatalog = () => Promise.reject(Object.assign(new Error(''), { name: 'QuotaExceededError' }));
    const q = plain(await KP.sync.run({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, { db, pace: async () => {}, post() {} }));
    assert.match(q.message, /moins de langues/, 'the quota refusal says what to do');
    assert.doesNotMatch(r.message, /moins de langues/);
  });
});

// A fourth panel (2026-12-05) had 644 of its 701 live categories wanted, and 8K channels and films a 4K TV cannot play.
test('most categories wanted: the whole list in one request; 8K categories never kept, with or without languages', async () => {
  await withMock({}, async (port) => {
    const account = { server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' };
    const ref = buildCatalog(SIZES);
    const eightK = ref.vodCats[0];
    const hook = (u) => (u.includes('action=get_vod_categories')
      ? Promise.resolve(Response.json(ref.vodCats.map((k) => (k === eightK ? { ...k, category_name: 'VOD - 8K MOVIES ⁸ᴷ ⁸¹⁹²ᵖ' } : k))))
      : null);
    const KP = load(MODULES);
    const every = [...new Set(ref.vodCats.concat(ref.liveCats, ref.seriesCats).map((k) => KP.lang.ofCategory(k.category_name)))];
    for (const langs of [every, null]) {
      const { result, urls, db } = await runSync(account, langs, hook);
      assert.equal(result.type, 'done', JSON.stringify(result));
      const asked = urls.filter((u) => u.includes('action=get_vod_streams'));
      assert.equal(asked.length, 1, 'one request for the whole film list');
      assert.ok(!asked[0].includes('category_id='));
      const c = plain(db.writes[0]);
      const gone = new Set(ref.vod.filter((it) => it.category_id === eightK.category_id).map((it) => KP.xtream.id(it.stream_id)));
      assert.ok(gone.size > 0, 'the mock fills the renamed category');
      assert.ok(c.index.vod.every((r) => !gone.has(r[1])), `8K films left out (langs ${langs ? 'all' : 'none'})`);
      assert.ok(!c.cats.vod.some((k) => /8K/.test(k.name)));
    }
  });
});

// The same titles are listed under four selected categories. Empty categories vary the request plan.
function filteredPanel(wanted, refused) {
  const cats = Array.from({ length: 100 }, (_, i) => ({
    category_id: i + 1,
    category_name: ['FR - ACTION', 'NETFLIX', 'FR - FOR ADULTS', 'FR - DRAME'][i] ||
      (i === 99 ? 'FR - 8K' : i === 98 ? 'EN - Films' : i < wanted ? 'FR - Divers' : 'EN - Divers')
  }));
  const titles = [
    { name: 'FR - Action', category_id: 1 },
    { name: 'FR - Several', category_id: 99, category_ids: ['99', '4', 2] },
    { name: 'EN - Excluded title', category_id: 1, category_ids: [2] },
    { name: 'FR - Excluded category', category_id: 99 },
    { name: 'Untagged', category_id: 2 },
    { name: 'FR - Adult category', category_id: 1, category_ids: [3] },
    { name: 'FR - Unsupported', category_id: 100, category_ids: [1] },
    { name: 'FR - Also in 8K', category_id: 1, category_ids: [100] },
    { name: 'FR - Secondary only', category_ids: ['2'] },
    { name: 'XXX - Separate', category_id: 1 },
    { name: 'FR - Unknown', category_id: 500 }
  ].map((x, i) => ({ ...x, stream_id: i + 1, series_id: i + 1, added: 100 + i, last_modified: 100 + i }));
  return async (u) => {
    const q = new URL(u).searchParams, action = q.get('action'), id = q.get('category_id');
    if (!action) return Response.json({ user_info: { auth: 1, status: 'Active' } });
    if (action === refused) return new Response('', { status: 403 });
    if (action.endsWith('_categories')) return Response.json(cats);
    return Response.json(id ? titles.filter((t) => [t.category_id, ...(t.category_ids || [])].map(String).includes(id)) : titles);
  };
}

test('filtered sync caps requests per type and keeps the same titles, tags and adult isolation', async () => {
  const account = { server: 'http://mock', user: 'demo', pass: 'demo' };
  let reference;
  for (const wanted of [4, 5, 24, 25, 74]) {
    const { result, urls, db, posted } = await runSync(account, ['fr'], filteredPanel(wanted), undefined, ['France']);
    for (const label of ['Films', 'Séries']) {
      const progress = posted.filter(m => m.label === label && m.parts);
      assert.deepEqual(progress.map(m => m.part), wanted === 4 ? [1, 2, 3, 4] : []);
      assert.ok(progress.every(m => m.parts === wanted));
    }
    assert.equal(result.type, 'done', JSON.stringify(result));
    assert.equal(urls.length, wanted <= 4 ? 5 + 2 * wanted : 7);
    if (wanted > 4) assert.ok(urls.every((u) => !u.includes('category_id=')));
    const { cats, index, items } = plain(db.writes[0]);
    for (const type of ['vod', 'series']) {
      const ids = (category) => items[type + ':' + category].map((x) => x.id).sort((a, b) => a - b);
      assert.deepEqual(ids('g-action'), [1, 8]);
      assert.deepEqual(ids('p-netflix'), [2, 5, 9]);
      assert.deepEqual(ids('g-drame'), [2]);
      assert.deepEqual(ids('x-porno'), [6, 10]);
      assert.deepEqual(ids('new'), [1, 2, 5, 8, 9]);
      assert.equal(index[type].length, 7);
    }
    if (!reference) reference = { cats, index, items };
    else assert.deepEqual({ cats, index, items }, reference);
  }
});

test('live by language preserves multiple memberships after switching to a whole list', async () => {
  const account = { server: 'http://mock', user: 'demo', pass: 'demo' };
  const old = { counts: { live: 1, vod: 1, series: 1 }, langs: ['fr'] };
  const sync = (n) => runSync(account, ['fr'], filteredPanel(n), undefined, undefined, ['live'], old);
  const small = await sync(4), large = await sync(74);
  assert.equal(large.urls.length, 3);
  const { items, index } = plain(large.db.writes[0]);
  assert.deepEqual(items, plain(small.db.writes[0].items));
  assert.deepEqual(index, plain(small.db.writes[0].index));
  for (const id of [2, 4]) assert.ok(items['live:' + id].some((it) => it.id === 2));
  assert.equal(index.live.filter((row) => row[1] === 2).length, 1);
});

test('a refused whole list never falls back to one request per category or replaces the old catalogue', async () => {
  const account = { server: 'http://mock', user: 'demo', pass: 'demo' };
  const { result, urls, db } = await runSync(account, ['fr'], filteredPanel(74, 'get_series'), () => assert.fail(), ['France']);
  assert.equal(result.status, 403);
  assert.equal(urls.length, 7);
  assert.equal(db.writes.length, 0);
  assert.equal(db.prunes, 0);
});

test('live by country: one request for the list, channels kept by their category country, else their name', async () => {
  await withMock({}, async (port) => {
    const { KP, db, urls, result } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, ['en'], null, undefined, ['France']);
    assert.equal(result.type, 'done', JSON.stringify(result));
    assert.equal(urls.filter((u) => u.includes('action=get_live_streams')).length, 1);
    assert.ok(urls.some((u) => u.includes('action=get_live_streams') && !u.includes('category_id')));
    const c = plain(db.writes[0]), ref = buildCatalog(SIZES);
    const country = new Map(ref.liveCats.map((k) => [k.category_id, KP.names.category(k.category_name).country]));
    const want = ref.live.filter((it) => (country.get(it.category_id) || KP.names.countryOf(it.name)) === 'France').map((it) => KP.xtream.id(it.stream_id));
    assert.ok(want.length > 0 && want.length < ref.live.length);
    assert.deepEqual(c.index.live.map((r) => r[1]).sort((a, b) => a - b), [...new Set(want)].sort((a, b) => a - b), 'the languages (here EN only) play no part');
    assert.ok(want.some((id) => !country.get(ref.live.find((it) => KP.xtream.id(it.stream_id) === id).category_id)), 'some come by their name alone');
    assert.deepEqual(c.meta.countries, ['France']);
  });
});

test('partial sync: films or series alone are downloaded, the rest of the stored catalogue is kept as counted', async () => {
  await withMock({}, async (port) => {
    const account = { server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' };
    const old = { at: 1, counts: { live: 7, vod: 8, series: 9 }, langs: null, countries: ['France'] };
    for (const [type, mine, others] of [['vod', /get_vod_/, /get_(live|series)/], ['series', /get_series/, /get_(live|vod)_/]]) {
      const { posted, db, urls, result } = await runSync(account, ['en'], null, undefined, ['Belgique'], [type], old);
      assert.equal(result.type, 'done', JSON.stringify(result));
      assert.ok(urls.some((u) => mine.test(u)) && !urls.some((u) => others.test(u)), `${type}: no request for the other types`);
      assert.deepEqual(posted.filter((m) => m.type === 'progress').map((m) => m.step), [1, 2]);
      const c = plain(db.writes[0]);
      assert.deepEqual(c.types, [type]);
      assert.deepEqual(Object.keys(c.cats), [type]);
      assert.deepEqual(c.meta.counts, { ...old.counts, [type]: SIZES[type] });
      assert.equal(c.index[type].length, SIZES[type], 'the stored languages (all), not the ones passed');
      assert.equal(c.meta.langs, null);
      assert.deepEqual(c.meta.countries, ['France'], 'the channels were not synced: their countries stay the stored ones');
      assert.ok(Object.keys(c.items).every((k) => k.startsWith(type + ':') || k.startsWith('byid:' + type + ':')));
      assert.equal(db.prunes, 1);
    }
  });
});

test('partial sync asked with no catalogue stored, or for the three types: a full sync', async () => {
  await withMock({ live: 5, vod: 5, series: 5 }, async (port) => {
    const account = { server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' };
    for (const [types, meta] of [[['vod'], undefined], [['live', 'vod', 'series'], { counts: { live: 1, vod: 1, series: 1 }, langs: ['zz'] }]]) {
      const { db, result } = await runSync(account, null, null, undefined, undefined, types, meta);
      assert.deepEqual(result.counts, { live: 5, vod: 5, series: 5 });
      assert.equal(db.writes[0].types, undefined, 'the whole catalogue is replaced');
    }
  });
});

test('films and series are stored once more by id bucket, out of the category key range', async () => {
  await withMock({ live: 20, vod: 300, series: 60 }, async (port) => {
    const { KP, db, result } = await runSync({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' });
    assert.equal(result.type, 'done', JSON.stringify(result));
    const c = plain(db.writes[0]);
    for (const type of ['vod', 'series']) {
      const keys = Object.keys(c.items).filter((k) => k.startsWith('byid:' + type + ':'));
      const inBuckets = keys.flatMap((k) => c.items[k].map((it) => [k, it.id]));
      assert.equal(inBuckets.length, c.index[type].length, `${type}: every title once`);
      assert.ok(inBuckets.every(([k, id]) => k === 'byid:' + type + ':' + KP.xtream.bucket(id)), `${type}: in its own bucket`);
    }
    assert.ok(!Object.keys(c.items).some((k) => k.startsWith('byid:live:')), 'live keeps its categories only');
  });
});

test('login: an https error page moves on to http; a relay error is told in plain words', async () => {
  await withMock({ live: 5, vod: 5, series: 5 }, async (port) => {
    const html = (u) => (u.startsWith('https://') ? Promise.resolve(new Response('<html>nope</html>', { status: 200 })) : null);
    const ok = await runSync({ server: `127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, null, html);
    assert.equal(ok.result.type, 'done', JSON.stringify(ok.result));
    assert.equal(ok.result.server, `http://127.0.0.1:${port}`);
    const relay = () => Promise.resolve(new Response('', { status: 520 }));
    const ko = await runSync({ server: `127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, null, relay);
    assert.deepEqual(ko.result, { type: 'error', reason: 'http', phase: 'Connexion', status: 520, retryMs: 0, message: 'Connexion · le relais du serveur (Cloudflare) ne le joint pas, réessayez plus tard (HTTP 520)' });
  });
});

test('anime series use provider tags, animation + origin and shared TMDB IDs, without extra panel requests', async () => {
  const categories = ['FR - Netflix', 'FR - Manga', 'FR - Dessins animés', 'FR - Adultes', 'FR - Animation'].map((name,i)=>({category_id:String(i+1),category_name:name}));
  const rows = [
    { name:'FR - VF (2020)', category_ids:[1,2], tmdb:7 },
    { name:'FR - VO (2020)', tmdb:'7' },
    { name:'FR - Cartoon', category_id:3, country:'United States', language:'ja' },
    { name:'FR - Série en prises de vues réelles', country:'Japan', genre:'Drame' },
    { name:'FR - Mystère', genre:'Animation, Aventure', origin_country:['JP'] },
    { name:'FR - Polar', genre:'Animation', original_language:'ja' },
    { name:'FR - [Anime] Une étoile' },
    { name:'FR - Privé', category_ids:[2,4] },
    { name:'FR - Fantaisie', genre:'Anime, Drame' },
    { name:'FR - Comédie', country:'Japon', category_id:5 }
  ].map((it,i)=>({category_id:'1',series_id:i+1,...it}));
  const fetch = async u => {
    const action = new URL(u).searchParams.get('action');
    if (!action) return Response.json({user_info:{auth:1,status:'Active'},server_info:{}});
    if (action === 'get_series_categories') return Response.json(categories);
    if (action === 'get_series') return Response.json(rows.concat(rows[0]));
    assert.fail(action);
  };
  const {db,urls} = await runSync({server:'http://example.invalid',user:'demo',pass:'demo'},null,fetch,null,null,['series'],{counts:{series:1},langs:['fr']});
  const c = plain(db.writes[0]), ids = id=>c.items['series:'+id].map(x=>x.id).sort((a,b)=>a-b);
  assert.deepEqual(ids('g-manga'), [1,2,5,6,7,9,10]);
  assert.deepEqual(ids('g-animation'), [1,2,3,5,6,7,9,10]);
  assert.deepEqual(ids('x-porno'), [8]);
  assert.ok(ids('p-netflix').includes(1));
  assert.equal(c.cats.series.find(c=>c.id==='g-manga').count,7);
  assert.equal(c.meta.counts.series,10);
  assert.equal(c.index.series.length,10);
  assert.equal(urls.length,3);
});

test('adult films go to Porno only: not in a genre, Nouveautés or Autres, wherever the panel lists them', async () => {
  const KP = load(MODULES);
  const raw = [
    { category_id: '1', category_name: 'FR - HORREUR' }, { category_id: '2', category_name: 'FOR ADULTS' }
  ];
  const vod = [
    { stream_id: 1, name: 'FR - Hérédité (2018)', category_id: '1', added: '100' },
    { stream_id: 2, name: 'XXX - Title (2020)', category_id: '2', added: '999' },
    { stream_id: 3, name: 'XXX - Stray (2021)', category_id: '1', added: '998' }
  ];
  const fetch = async (u) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => (u.includes('get_vod_categories') ? raw : u.includes('get_vod_streams') ? vod : u.includes('action=') ? [] : { user_info: { auth: 1, status: 'Active' }, server_info: {} }) });
  let cat;
  await KP.sync.run({ server: 'http://x', user: 'u', pass: 'p' }, { db: { writeCatalog(c) { cat = plain(c); }, pruneOrphans() { return 0; } }, fetch, post() {}, pace: async () => {}, wait: async () => {} });
  const ids = (k) => (cat.items['vod:' + k] || []).map((x) => x.id).sort();
  assert.deepEqual(ids('x-porno'), [2, 3]);
  assert.deepEqual(ids('g-horreur'), [1], 'the XXX title in a horror category stays out of it');
  assert.deepEqual(ids('new'), [1], 'never in Nouveautés');
  assert.equal(cat.cats.vod[cat.cats.vod.length - 1].name, 'Porno', 'listed last');
});
