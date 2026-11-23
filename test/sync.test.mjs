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

function runSync(account) {
  const KP = load(['xtream.js', 'search.js', 'db.js', 'sync-worker.js']);
  const posted = [];
  const db = { writes: [], prunes: 0, writeCatalog(c) { this.writes.push(c); return Promise.resolve(); }, pruneOrphans() { this.prunes++; return Promise.resolve(0); } };
  return KP.sync.run(account, { db, post: (m) => posted.push(plain(m)) }).then((result) => ({ KP, posted, db, result: plain(result) }));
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
    for (const [type, list] of [['live', 'live'], ['vod', 'vod'], ['series', 'series']]) {
      const cats = c.cats[type];
      const sum = cats.reduce((n, k) => n + k.count, 0);
      assert.equal(sum, ref[list].length, `${type}: every item lands in a category`);
      assert.equal(c.index[type].length, ref[list].length);
      const listed = cats.filter((k) => k.id !== '__autres').map((k) => k.id);
      assert.deepEqual(listed, [...listed].sort((a, b) => a - b), `${type}: server order kept`);
      assert.ok(cats.every((k) => k.count > 0), `${type}: empty categories dropped`);
      for (const k of cats) assert.equal(c.items[`${type}:${k.id}`].length, k.count);
    }
    assert.ok(c.cats.live.some((k) => k.name === 'Autres'), 'unknown categories grouped under Autres');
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

test('a failed write is reported and not followed by a prune', async () => {
  await withMock({ live: 5, vod: 5, series: 5 }, async (port) => {
    const KP = load(['xtream.js', 'search.js', 'db.js', 'sync-worker.js']);
    let pruned = false;
    const db = { writeCatalog: () => Promise.reject(new Error('QuotaExceededError')), pruneOrphans: () => { pruned = true; } };
    const r = plain(await KP.sync.run({ server: `http://127.0.0.1:${port}`, user: 'demo', pass: 'demo' }, { db, post() {} }));
    assert.equal(r.reason, 'storage');
    assert.equal(pruned, false);
  });
});
