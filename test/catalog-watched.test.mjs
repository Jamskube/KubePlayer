// db.resume.save marks a title watched once it is finished (>= 95 %), through a minimal in-memory IndexedDB.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

function fakeIndexedDB() {
  const stores = {};
  const req = (fn) => { const r = {}; setTimeout(() => { r.result = fn(); if (r.onsuccess) r.onsuccess(); }); return r; };
  const db = {
    objectStoreNames: { contains: (n) => n in stores },
    createObjectStore: (n) => { stores[n] = new Map(); },
    transaction: () => {
      const t = {};
      t.objectStore = (n) => ({
        put: (v, k) => { stores[n].set(k, v); },
        delete: (k) => { stores[n].delete(k); },
        get: (k) => req(() => stores[n].get(k))
      });
      setTimeout(() => setTimeout(() => t.oncomplete && t.oncomplete()));
      return t;
    }
  };
  return {
    stores,
    open: () => { const r = {}; setTimeout(() => { r.result = db; r.onupgradeneeded(); r.onsuccess(); }); return r; }
  };
}

test('a resume saved at 95 % or more marks the title watched; below, nothing is marked', async () => {
  const idb = fakeIndexedDB(), store = {};
  const KP = load(['fmt.js', 'search.js', 'lang.js', 'db.js', 'catalog-lib.js'], { indexedDB: idb });
  KP.app = { load: (k) => (k in store ? store[k] : null), save: (k, v) => { store[k] = v; return true; }, settings: () => ({}) };
  const MIN = 60000;
  assert.equal(await KP.db.resume.save('vod', 7, { pos: 30 * MIN, dur: 90 * MIN, name: 'F' }), 'save');
  assert.equal(store.watched, undefined);
  assert.equal(await KP.db.resume.save('vod', 7, { pos: 86 * MIN, dur: 90 * MIN, name: 'F' }), 'remove');
  assert.equal(await KP.db.resume.save('episode', 21, { pos: 40 * MIN, dur: 42 * MIN, name: 'S', seriesId: 3 }), 'remove');
  assert.deepEqual(plain(store.watched), { 'vod:7': 1, 'episode:21': 1 });
  assert.equal(idb.stores.resume.has('vod:7'), false);
});
