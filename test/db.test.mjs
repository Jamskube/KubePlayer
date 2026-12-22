// Node 22 has no IndexedDB: db.js's pure rules, and the catalogue write against a minimal one that enforces a quota.
// The other IndexedDB paths need a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { db } = load(['db.js']);
const MIN = 60000;

test('resume rule: under 2 min skipped, past 95 % removed, in between saved', () => {
  assert.equal(db.resumeDecision(119999, 90 * MIN), 'skip');
  assert.equal(db.resumeDecision(2 * MIN, 90 * MIN), 'save');
  assert.equal(db.resumeDecision(85 * MIN, 90 * MIN), 'save');
  assert.equal(db.resumeDecision(85.5 * MIN, 90 * MIN), 'remove');
  assert.equal(db.resumeDecision(10 * MIN, 0), 'save', 'unknown duration still saved');
});

// IndexedDB reduced to what writeCatalog uses, with the commit rule measured on the TV (2026-12-07): a transaction is
// refused when what it puts exceeds the room left BEFORE it, whatever it clears itself.
function quotaIndexedDB(quota) {
  const stores = {};
  const chars = (v) => JSON.stringify(v).length;
  const used = () => Object.values(stores).reduce((n, m) => n + [...m.values()].reduce((a, v) => a + chars(v), 0), 0);
  const idb = { stores, commits: 0, failWith: null };
  const db = {
    objectStoreNames: { contains: (n) => n in stores },
    createObjectStore: (n) => { stores[n] = new Map(); },
    transaction: () => {
      const ops = [], t = { error: null };
      t.objectStore = (n) => ({ clear: () => { ops.push(() => stores[n].clear()); }, delete: (r) => { ops.push(() => { for (const k of [...stores[n].keys()]) if (k >= r.lower && k <= r.upper) stores[n].delete(k); }); }, put: (v, k) => { ops.push(() => stores[n].set(k, v)); ops.size = (ops.size || 0) + chars(v); } });
      setTimeout(() => {
        t.error = idb.failWith || ((ops.size || 0) > quota - used() ? Object.assign(new Error(''), { name: 'QuotaExceededError' }) : null);
        if (t.error) { t.onabort(); return; }
        ops.forEach((op) => op());
        idb.commits++;
        t.oncomplete();
      });
      return t;
    }
  };
  idb.open = () => { const r = {}; setTimeout(() => { r.result = db; r.onupgradeneeded(); r.onsuccess(); }); return r; };
  return idb;
}
const catalog = (tag) => ({ meta: { at: tag }, cats: { vod: [{ id: 'g', name: tag }] }, index: { vod: [[tag, 1]] }, items: { ['vod:' + tag]: [{ id: 1, name: 'x'.repeat(300) }] } });
const SIZE = 380; // a little over one catalogue() in JSON characters
const stored = (idb) => ({ at: idb.stores.meta.get('sync') && idb.stores.meta.get('sync').at, items: [...idb.stores.items.keys()] });

test('catalogue write: one transaction while the old and the new one fit together', async () => {
  const idb = quotaIndexedDB(3 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await KP.db.writeCatalog(catalog('a'));
  await KP.db.writeCatalog(catalog('b'));
  assert.equal(idb.commits, 2);
  assert.deepEqual(stored(idb), { at: 'b', items: ['vod:b'] });
});

test('quota: only derived buckets go first, then the primary data is replaced atomically and the cache rebuilt', async () => {
  const idb = quotaIndexedDB(2.2 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  const a = catalog('a'), b = catalog('b');
  a.items['byid:vod:0'] = a.items['vod:a'];
  b.items['byid:vod:1'] = b.items['vod:b'];
  await KP.db.writeCatalog(a);
  await KP.db.writeCatalog(b);
  assert.equal(idb.commits, 4);
  assert.deepEqual(stored(idb), { at: 'b', items: ['vod:b', 'byid:vod:1'] });
});

test('quota: no room for the new primary data leaves the old catalogue and viewing history intact', async () => {
  const idb = quotaIndexedDB(1.5 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await KP.db.writeCatalog(catalog('a'));
  idb.stores.resume.set('vod:1', { pos: 123000 });
  await assert.rejects(KP.db.writeCatalog(catalog('b')), { name: 'QuotaExceededError' });
  assert.deepEqual(stored(idb), { at: 'a', items: ['vod:a'] });
  assert.equal(idb.stores.resume.get('vod:1').pos, 123000);
});

test('quota: a failed cache rebuild does not invalidate a committed catalogue', async () => {
  const idb = quotaIndexedDB(1.5 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  const a = catalog('a');
  a.items['byid:vod:0'] = a.items['vod:a'];
  await KP.db.writeCatalog(a);
  assert.deepEqual(stored(idb), { at: 'a', items: ['vod:a'] });
});

test('catalogue write: a failure that is not the quota keeps the old catalogue', async () => {
  const idb = quotaIndexedDB(1.5 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await KP.db.writeCatalog(catalog('a'));
  idb.failWith = Object.assign(new Error(''), { name: 'UnknownError' });
  await assert.rejects(KP.db.writeCatalog(catalog('b')), { name: 'UnknownError' });
  assert.deepEqual(stored(idb), { at: 'a', items: ['vod:a'] });
});

test('catalogue write: a catalogue past the quota on its own is refused as such', async () => {
  const idb = quotaIndexedDB(0.5 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await assert.rejects(KP.db.writeCatalog(catalog('a')), { name: 'QuotaExceededError' });
});

// A partial sync (the rail's « Films » or « Séries »): writeCatalog replaces the types named in c.types only.
const RANGE = { bound: (lower, upper) => ({ lower, upper }) };

test('XMLTV survives catalogue refresh and failed guide replacement, then swaps all rows atomically', async () => {
  const idb = quotaIndexedDB(4 * SIZE), { db } = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await db.writeGuide({ at: 1 }, ['old', 'second']);
  await db.writeCatalog(catalog('a'));
  await assert.rejects(db.writeGuide({ at: 2 }, ['x'.repeat(4 * SIZE)]), { name: 'QuotaExceededError' });
  assert.equal(idb.stores.meta.get('xml:head').at, 1);
  assert.equal(idb.stores.meta.get('xml:1:0'), 'old');
  await db.writeGuide({ at: 3 }, ['new']);
  assert.equal(idb.stores.meta.has('xml:1:1'), false);
  assert.equal(idb.stores.meta.get('xml:3:0'), 'new');
  assert.deepEqual(stored(idb), { at: 'a', items: ['vod:a'] });
});
const three = () => ({ meta: { at: 'a' }, cats: { live: ['L'], vod: ['V'], series: ['S'] }, index: { live: ['L'], vod: ['V'], series: ['S'] },
  items: { 'live:1': ['l'], 'vod:old': ['x'.repeat(300)], 'byid:vod:0': ['v'], 'series:1': ['s'], 'byid:series:0': ['s'] } });
const filmsOnly = () => ({ types: ['vod'], meta: { at: 'b' }, cats: { vod: ['V2'] }, index: { vod: ['V2'] }, items: { 'vod:new': ['y'.repeat(300)], 'byid:vod:1': ['w'] } });
const afterFilms = (idb) => {
  assert.deepEqual(stored(idb), { at: 'b', items: ['live:1', 'series:1', 'byid:series:0', 'vod:new', 'byid:vod:1'] });
  assert.deepEqual(['live', 'vod', 'series'].map((t) => idb.stores.cats.get(t)[0] + idb.stores.index.get(t)[0]), ['LL', 'V2V2', 'SS']);
};

test('partial catalogue write: the named type is replaced, id buckets included, the other types stay', async () => {
  const idb = quotaIndexedDB(10 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await KP.db.writeCatalog(three());
  await KP.db.writeCatalog(filmsOnly());
  assert.equal(idb.commits, 2);
  afterFilms(idb);
});

test('partial catalogue write: a failed retry preserves even the old films and the unrelated series cache', async () => {
  const idb = quotaIndexedDB(1.5 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  await KP.db.writeCatalog(three());
  await assert.rejects(KP.db.writeCatalog(filmsOnly()), { name: 'QuotaExceededError' });
  assert.deepEqual(stored(idb), { at: 'a', items: ['live:1', 'vod:old', 'series:1', 'byid:series:0'] });
  assert.deepEqual(idb.stores.index.get('vod'), ['V']);
});

test('partial quota retry rebuilds only the requested buckets', async () => {
  const idb = quotaIndexedDB(2.2 * SIZE), KP = load(['db.js'], { indexedDB: idb, IDBKeyRange: RANGE });
  const a = three(), b = filmsOnly();
  a.items['byid:vod:0'] = a.items['vod:old'];
  b.items['byid:vod:1'] = b.items['vod:new'];
  await KP.db.writeCatalog(a);
  await KP.db.writeCatalog(b);
  assert.equal(idb.commits, 4);
  afterFilms(idb);
});

test('loading db.js does not touch IndexedDB', () => {
  assert.equal(typeof db.open, 'function');
});

test('same film: one TMDB id is one film, whatever its name; without one, the very same name', () => {
  assert.equal(db.sameFilm({ name: 'EN - X (2026)', tmdb: 7 }, { name: 'FR - X (2026)', tmdb: 7 }), true);
  assert.equal(db.sameFilm({ name: 'X', tmdb: 7 }, { name: 'X', tmdb: 8 }), false);
  assert.equal(db.sameFilm({ name: 'X' }, { name: 'X', tmdb: 7 }), true);
  assert.equal(db.sameFilm({ name: 'X' }, { name: 'Y' }), false);
  assert.equal(db.sameFilm({ name: '' }, { name: '' }), false);
  assert.equal(db.sameFilm(null, { name: 'X' }), false);
});
