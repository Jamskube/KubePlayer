// Profiles: storage scoping and migration, the parental code (hash, lockout), the allowed() guard, backups.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { load, plain } from './load.mjs';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); }
  };
}

// An in-memory IndexedDB with key ranges, cursors and getAll; a transaction completes once its requests settle.
function fakeIndexedDB() {
  const stores = {};
  const inRange = (r, k) => !r || (k >= r.lower && k <= r.upper);
  const db = {
    objectStoreNames: { contains: (n) => n in stores },
    createObjectStore: (n) => { stores[n] = new Map(); },
    transaction: () => {
      const t = {};
      let pending = 0;
      const settle = () => setTimeout(() => { if (!pending && !t.done) { t.done = true; if (t.oncomplete) t.oncomplete(); } });
      const req = (fn) => { pending++; const r = {}; setTimeout(() => { r.result = fn(); pending--; if (r.onsuccess) r.onsuccess(); settle(); }); return r; };
      t.objectStore = (n) => {
        const m = stores[n];
        const keys = (r) => [...m.keys()].filter((k) => inRange(r, k)).sort();
        return {
          put: (v, k) => { m.set(k, v); },
          delete: (k) => { if (k && typeof k === 'object') keys(k).forEach((x) => m.delete(x)); else m.delete(k); },
          clear: () => m.clear(),
          get: (k) => req(() => m.get(k)),
          getAll: (r) => req(() => keys(r).map((k) => m.get(k))),
          openCursor: (r) => {
            const ks = keys(r), c = {};
            let i = 0;
            const step = () => {
              pending++;
              setTimeout(() => {
                pending--;
                const k = ks[i];
                c.result = i < ks.length ? { key: k, value: m.get(k), continue: () => { i++; step(); }, delete: () => m.delete(k) } : null;
                if (c.onsuccess) c.onsuccess();
                settle();
              });
            };
            step();
            return c;
          }
        };
      };
      settle();
      return t;
    }
  };
  return { stores, open: () => { const r = {}; setTimeout(() => { r.result = db; r.onupgradeneeded(); r.onsuccess(); }); return r; } };
}
const IDBKeyRange = { bound: (lower, upper) => ({ lower, upper }) };

function ctx(init, extra = {}) {
  const ls = fakeStorage(init), idb = fakeIndexedDB();
  const KP = load(['xtream.js', 'app.js', 'profiles.js', 'db.js', 'sys-backup.js'], {
    document: { addEventListener() {} }, localStorage: ls, indexedDB: idb, IDBKeyRange, ...extra
  });
  return { KP, ls, idb };
}
const J = JSON.stringify;

test('sha256 matches node:crypto, block boundaries and non-ASCII included', () => {
  const { KP } = ctx({});
  for (const s of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'x'.repeat(1000), 'Été ça 🎬', '0f1e:1234']) {
    assert.equal(KP.profiles.sha256(s), crypto.createHash('sha256').update(s, 'utf8').digest('hex'), JSON.stringify(s.slice(0, 12)));
  }
});

test('migration: the data saved before profiles is profile 1’s, and a second profile starts empty without touching it', () => {
  const { KP, ls } = ctx({
    'kp.watched': J({ 'vod:9': 1 }), 'kp.recentLive': J([{ id: 3 }]), 'kp.settings': J({ lastLive: 3, liveCat: 'c1', fit: 'bars' }), 'kp.reminders': J([{ chId: 1 }])
  });
  const A = KP.app, P = KP.profiles;
  assert.equal(P.list().length, 1, 'no stored profiles: one implicit profile');
  assert.equal(P.active().id, 1);
  assert.deepEqual(plain(A.load('watched')), { 'vod:9': 1 });
  assert.equal(A.settings().lastLive, 3);

  const p2 = P.create('Léa');
  assert.equal(p2.id, 2);
  assert.equal(p2.avatar, '', 'a new profile shows its initial');
  assert.equal(P.update(2, { avatar: 'panda' }), true);
  assert.equal(P.list()[1].avatar, 'panda');
  assert.equal(P.avatarUrl('panda'), 'img/avatars/panda.jpg');
  P.update(2, { avatar: '../x' });
  assert.equal(P.list()[1].avatar, '', 'an unknown picture name is dropped when read back');
  assert.equal(P.activate(2), true);
  assert.equal(A.load('watched'), null, 'profile 2 starts with nothing watched');
  assert.equal(A.load('recentLive'), null);
  assert.equal(A.load('reminders'), null, 'reminders are per profile');
  assert.equal(A.settings().lastLive, undefined, 'lastLive is per profile');
  assert.equal(A.settings().fit, 'bars', 'other settings stay shared');
  assert.equal(A.save('watched', { 'vod:1': 1 }), true);
  assert.equal(A.setSetting('lastLive', 8), true);
  assert.equal(A.setSetting('fit', 'fill'), true);
  assert.equal(ls.getItem('kp.p2.watched'), J({ 'vod:1': 1 }));
  assert.equal(ls.getItem('kp.watched'), J({ 'vod:9': 1 }), 'profile 1’s copy untouched');
  assert.deepEqual(JSON.parse(ls.getItem('kp.p2.settings')), { lastLive: 8 });

  P.activate(1);
  assert.deepEqual(plain(A.load('watched')), { 'vod:9': 1 });
  assert.equal(A.settings().lastLive, 3);
  assert.equal(A.settings().fit, 'fill');
  assert.equal(A.load('watched', true) !== null && A.load('p2.watched', true)['vod:1'], 1, 'raw names reach any profile');
});

test('favourites and resume are per profile in IndexedDB; profile 1 keeps its old keys', async () => {
  const { KP, idb } = ctx({});
  const P = KP.profiles, db = KP.db;
  await db.favs.toggle({ type: 'vod', id: 5, name: 'Un' });
  await db.resume.save('vod', 7, { pos: 300000, dur: 6000000, name: 'Sept' });
  assert.ok(idb.stores.favs.has('vod:5') && idb.stores.resume.has('vod:7'));

  P.create('Léa');
  P.activate(2);
  assert.deepEqual(plain(await db.favs.list('vod')), []);
  assert.equal(await db.favs.has('vod', 5), false);
  assert.deepEqual(plain(await db.resume.recent()), []);
  await db.favs.toggle({ type: 'vod', id: 6, name: 'Six' });
  await db.resume.save('episode', 21, { pos: 300000, dur: 2400000, name: 'S · S1 · É1', seriesId: 4 });
  assert.ok(idb.stores.favs.has('p2.vod:6') && idb.stores.resume.has('p2.episode:21'));
  const r = plain(await db.resume.recent());
  assert.equal(r.length, 1);
  assert.equal(r[0].type, 'episode');
  assert.equal(r[0].id, 21);

  P.activate(1);
  assert.deepEqual(plain((await db.favs.list('vod')).map((f) => f.id)), [5]);
  assert.deepEqual(plain((await db.resume.recent()).map((x) => x.id)), [7]);

  assert.equal(P.remove(1), false, 'profile 1 is never deleted');
  assert.equal(P.remove(2), true);
  await new Promise((res) => setTimeout(res, 30));
  assert.ok(!idb.stores.favs.has('p2.vod:6') && !idb.stores.resume.has('p2.episode:21'), 'its entries go');
  assert.ok(idb.stores.favs.has('vod:5'), 'profile 1’s stay');
});

test('parental code: salted hash, 3 wrong codes then a 30 s wait', () => {
  const { KP, ls } = ctx({});
  const P = KP.profiles;
  assert.equal(P.setPin('123'), false);
  assert.equal(P.setPin('12a4'), false);
  assert.equal(P.setPin('4821'), true);
  const st = JSON.parse(ls.getItem('kp.profiles'));
  assert.ok(!ls.getItem('kp.profiles').includes('4821'), 'the code itself is not stored');
  assert.equal(st.pin.hash, P.hashPin(st.pin.salt, '4821'));
  assert.equal(st.pin.salt.length, 32);
  P.setPin('4821');
  assert.notEqual(JSON.parse(ls.getItem('kp.profiles')).pin.salt, st.pin.salt, 'a new salt each time');

  const t = 1000000;
  assert.deepEqual(plain(P.check('4821', t)), { ok: true });
  assert.deepEqual(plain(P.check('0000', t)), { ok: false, left: 2 });
  assert.deepEqual(plain(P.check('0000', t)), { ok: false, left: 1 });
  assert.deepEqual(plain(P.check('0000', t)), { ok: false, wait: 30 });
  assert.deepEqual(plain(P.check('4821', t + 29000)), { ok: false, wait: 1 }, 'even the right code waits');
  assert.deepEqual(plain(P.check('4821', t + 30000)), { ok: true });
  assert.deepEqual(plain(P.check('0000', t + 30000)), { ok: false, left: 2 }, 'a success resets the count');

  P.toggleLock('vod', 'c1');
  P.update(1, { lock: true });
  assert.equal(P.clearPin(), true);
  assert.equal(P.hasPin(), false);
  assert.deepEqual(plain(P.locked('vod')), [], 'no code, no lock');
  assert.equal(P.active().lock, false);
});

test('allowed(): a child profile loses the locked categories and their titles; an adult loses nothing', async () => {
  const { KP } = ctx({});
  const A = KP.app, P = KP.profiles;
  KP.db.getItems = async (type, cat) => (type === 'vod' && cat === 'c1' ? [{ id: 5 }] : type === 'series' && cat === 's1' ? [{ id: 40 }] : type === 'live' && cat === 'l1' ? [{ id: 300 }] : []);
  A.setSetting('hiddenCats', { vod: ['c9'] });
  P.setPin('1111');
  P.toggleLock('vod', 'c1');
  P.toggleLock('series', 's1');
  P.toggleLock('live', 'l1');
  const kid = P.create('Léo');
  P.update(kid.id, { child: true });

  assert.equal(P.allowed('vod', { id: 5 }), true, 'adult: locked title shown');
  assert.deepEqual(plain(A.settings().hiddenCats), { vod: ['c9'] }, 'adult: locks not added to hidden categories');

  P.activate(kid.id);
  assert.equal(P.allowed('vod', { id: 6 }), false, 'child before the locked ids are read: fails closed');
  await P.prepare();
  assert.equal(P.allowed('vod', { id: 5 }), false);
  assert.equal(P.allowed('vod', { id: 6 }), true);
  assert.equal(P.allowed('vod', { id: 6, cat: 'c1' }), false, 'a row that names a locked category');
  assert.equal(P.allowed('series', { id: 40 }), false);
  assert.equal(P.allowed('episode', { id: 900, seriesId: 40 }), false, 'an episode follows its series');
  assert.equal(P.allowed('episode', { id: 901, seriesId: 41 }), true);
  assert.equal(P.allowed('series', { id: 40, seriesId: 40, episodeId: 900, name: 'x' }), false, 'watch.js episode arg: no category, resolved by id');
  assert.equal(P.allowed('series', { id: 41, seriesId: 41, episodeId: 901 }), true);
  assert.equal(P.allowed('vod', { id: 5, name: 'x', ext: 'mp4' }), false, 'watch.js vod arg');
  assert.equal(P.allowed('live', { list: [{ id: 1 }, { id: 300 }], index: 1 }), false, 'a watch argument');
  assert.equal(P.allowed('live', { list: [{ id: 1 }, { id: 300 }], index: 0 }), true);
  assert.equal(P.allowed('replay', { id: 300 }), false);
  assert.deepEqual(plain(P.filter('vod', [{ id: 5 }, { id: 6 }])), [{ id: 6 }]);
  assert.deepEqual(plain(A.settings().hiddenCats), { vod: ['c9', 'c1'], live: ['l1'], series: ['s1'] }, 'child: locks hidden everywhere hiddenCats is obeyed');
  A.setSetting('fit', 'auto');
  assert.deepEqual(plain(A.load('settings').hiddenCats), { vod: ['c9'] }, 'a settings write never stores the child’s view');

  P.toggleLock('vod', 'c1');
  await P.prepare();
  assert.equal(P.allowed('vod', { id: 5 }), true, 'unlocked again: shown again');
  P.activate(1);
  assert.equal(P.allowed('series', { id: 40 }), true);
});

test('stored profiles are checked when read: at most 5, profile 1 always there, unknown active falls back', () => {
  const list = Array.from({ length: 8 }, (_, i) => ({ id: i + 2, name: 'P' + i }));
  const { KP } = ctx({ 'kp.profiles': J({ list: [{ id: 'x' }, ...list], active: 99, pin: { salt: 1 } }) });
  const P = KP.profiles;
  assert.equal(P.list().length, 5);
  assert.equal(P.list()[0].id, 1);
  assert.equal(P.active().id, 1);
  assert.equal(P.hasPin(), false);
  assert.equal(P.create(), null, 'no sixth profile');
  const { KP: K2 } = ctx({ 'kp.profiles': 'not json' });
  assert.equal(K2.profiles.list().length, 1);
});

test('backup: profiles travel, the code hash and the service tokens only with the secrets', () => {
  const { KP } = ctx({});
  const B = KP.backup;
  const state = {
    settings: { tmdbKey: 't', simklToken: 'sk-secret', osKey: 'os-secret', simklClient: 'cid', fit: 'bars' },
    account: { server: 'http://s', user: 'bob', pass: 'p' },
    profiles: { list: [{ id: 1, name: 'A' }, { id: 2, name: 'B', child: true }], active: 2, pin: { salt: 'aa', hash: 'hh' }, locks: { vod: ['c1'] } },
    data: { watched: { 'vod:1': 1 }, 'p2.watched': { 'vod:2': 1 }, 'p2.settings': { lastLive: 4 }, 'p1.watched': {}, errors: [] },
    favs: { 'vod:1': { id: 1 }, 'p2.vod:2': { id: 2 } }, resume: {}
  };
  const off = plain(B.pack(state, false, 1));
  const text = JSON.stringify(off);
  assert.ok(!text.includes('sk-secret') && !text.includes('os-secret') && !text.includes('"hh"'));
  assert.equal(off.settings.simklClient, undefined, 'the Simkl client id is a secret too');
  assert.equal(off.settings.fit, 'bars');
  assert.deepEqual(off.profiles.locks, { vod: ['c1'] });
  assert.deepEqual(Object.keys(off.data).sort(), ['p2.settings', 'p2.watched', 'watched']);
  const on = plain(B.pack(state, true, 1));
  assert.equal(on.settings.simklToken, 'sk-secret');
  assert.deepEqual(on.profiles.pin, { salt: 'aa', hash: 'hh' });

  const u = plain(B.unpack(off, { settings: { simklToken: 'tv-token' }, profiles: { pin: { salt: 'tv', hash: 'tvh' }, active: 1 } }));
  assert.deepEqual(u.profiles.pin, { salt: 'tv', hash: 'tvh' }, 'no hash in the file: the TV keeps its code');
  assert.equal(u.profiles.active, 1, 'the profile in use stays');
  assert.equal(u.settings.simklToken, 'tv-token');
  assert.deepEqual(u.favs, { 'vod:1': { id: 1 }, 'p2.vod:2': { id: 2 } });
  const h = plain(B.unpack({ app: 'KubePlayer', v: 1, data: { 'p2.watched': { a: 1 }, 'p2.reminders': [], 'p0.watched': {}, psettings: {}, 'p3.settings': { lastLive: 1, tmdbKey: 'x' }, 'p2.prevLive': [1] } }, {}));
  assert.deepEqual(h.data, { 'p2.watched': { a: 1 }, 'p2.reminders': [], 'p3.settings': { lastLive: 1 } });
});

test('backup collect reads every profile’s data under its stored names, whichever profile is in use', async () => {
  const { KP } = ctx({ 'kp.watched': J({ 'vod:9': 1 }), 'kp.settings': J({ lastLive: 3 }) });
  const P = KP.profiles;
  P.create('Léa');
  P.activate(2);
  KP.app.save('watched', { 'vod:2': 1 });
  KP.app.setSetting('lastLive', 8);
  await KP.db.favs.toggle({ type: 'live', id: 1 });
  const st = plain(await KP.backup.collect());
  assert.deepEqual(st.data.watched, { 'vod:9': 1 });
  assert.deepEqual(st.data['p2.watched'], { 'vod:2': 1 });
  assert.deepEqual(st.data['p2.settings'], { lastLive: 8 });
  assert.equal(st.settings.lastLive, 3, 'the stored settings, not profile 2’s view');
  assert.ok(st.favs['p2.live:1']);
  assert.equal(st.profiles.active, 2);
});

test('a child cannot leave its profile without the code; at start every adult profile asks once a child exists', () => {
  const { KP } = ctx({});
  const P = KP.profiles;
  const adult2 = P.create('Bob'), kid = P.create('Léo');
  assert.equal(P.needsPin(adult2.id, true), false, 'no code: nothing asks');
  P.setPin('2580');
  assert.equal(P.needsPin(adult2.id, false), false, 'adult to adult, no child involved');
  assert.equal(P.needsPin(adult2.id, true), false, 'no child profile yet: start is free');
  P.update(kid.id, { child: true });
  assert.equal(P.needsPin(1, true), true, 'at start, the profile used last asks too');
  assert.equal(P.needsPin(adult2.id, true), true);
  assert.equal(P.needsPin(kid.id, true), false, 'the child profile itself never asks');
  assert.equal(P.needsPin(adult2.id, false), false, 'switch between adults');
  P.activate(kid.id);
  assert.equal(P.isChild(), true);
  assert.equal(P.needsPin(1, false), true, 'switch from the child profile');
  assert.equal(P.needsPin(adult2.id, false), true);
  P.activate(1);
  assert.equal(P.isChild(), false);
  P.update(adult2.id, { lock: true });
  assert.equal(P.needsPin(adult2.id, false), true, 'a protected profile always asks');
});

test('locked ids are read again after a sync; an episode with no series is refused to a child only', async () => {
  let at = 1, inCat = [{ id: 5 }];
  const { KP } = ctx({});
  const P = KP.profiles;
  KP.db.getMeta = async () => ({ at });
  KP.db.getItems = async (type, cat) => (type === 'vod' && cat === 'c1' ? inCat : []);
  P.setPin('1111');
  P.toggleLock('vod', 'c1');
  assert.equal(P.allowed('episode', { id: 900, seriesId: null }), true, 'adult: nothing to check');
  const kid = P.create('Léo');
  P.update(kid.id, { child: true });
  P.activate(kid.id);
  await P.prepare();
  assert.equal(P.allowed('vod', { id: 6 }), true);
  inCat = [{ id: 5 }, { id: 6 }];
  await P.prepare();
  assert.equal(P.allowed('vod', { id: 6 }), true, 'same sync: the cached ids stand');
  at = 2;
  await P.prepare();
  assert.equal(P.allowed('vod', { id: 6 }), false, 'a new sync reads the locked category again');
  assert.equal(P.allowed('episode', { id: 900, seriesId: null }), false);
  assert.equal(P.allowed('series', { id: null, seriesId: null, episodeId: 900 }), false);
});

test('restoring a backup made before profiles replaces profile 1 only', async () => {
  const { KP, idb } = ctx({ 'kp.watched': J({ 'vod:1': 1 }) });
  const P = KP.profiles;
  await KP.db.favs.toggle({ type: 'vod', id: 1 });
  P.create('Léa');
  P.activate(2);
  KP.app.save('watched', { 'vod:2': 1 });
  await KP.db.favs.toggle({ type: 'vod', id: 2 });
  P.activate(1);
  const u = KP.backup.unpack({ app: 'KubePlayer', v: 1, settings: {}, data: { watched: { 'vod:3': 1 } }, favs: { 'vod:3': { id: 3 } }, resume: {} }, {});
  assert.equal(u.profiles, null);
  await KP.backup.apply(u);
  assert.deepEqual([...idb.stores.favs.keys()].sort(), ['p2.vod:2', 'vod:3']);
  assert.deepEqual(plain(KP.app.load('watched')), { 'vod:3': 1 });
  assert.deepEqual(plain(KP.app.load('p2.watched', true)), { 'vod:2': 1 });
  assert.equal(P.list().length, 2, 'the profiles stay');
});

test('latest episode notifications are isolated per profile and cannot recreate a removed favourite', async () => {
  const { KP } = ctx({});
  const f = { id: 44, type: 'series', name: 'Exemple' };
  const status = { season: 2, number: 7, notice: 'S2 · É7' };
  await KP.db.favs.toggle(f);
  await KP.db.favs.seriesStatus(44, status);
  KP.profiles.create('Second');
  KP.profiles.activate(2);
  await KP.db.favs.toggle(f);
  assert.equal((await KP.db.favs.list('series'))[0].status, undefined);
  KP.profiles.activate(1);
  assert.deepEqual(plain((await KP.db.favs.list('series'))[0].status), status);
  await KP.db.favs.toggle(f);
  await KP.db.favs.seriesStatus(44, status);
  assert.equal(await KP.db.favs.has('series', 44), false);
});
