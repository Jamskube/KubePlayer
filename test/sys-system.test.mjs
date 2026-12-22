// System builder: backup packing, error log redaction, expiry window, key mapping, colour shortcuts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const DAY = 86400000;

test('backup without secrets drops the password and the TMDB key; restore keeps the ones on the TV', () => {
  const { backup } = load(['sys-backup.js']);
  const state = {
    settings: { autoNext: false, tmdbKey: 'tmdb-secret', hiddenCats: { live: [3] } },
    account: { server: 'http://srv', user: 'bob', pass: 'hunter2' },
    data: { recentLive: [{ id: 1, name: 'A' }], watched: { 'vod:9': 1 }, errors: [{ at: 1, msg: 'x' }], account: 'no' },
    favs: { 'live:1': { type: 'live', id: 1 } },
    resume: { 'vod:9': { pos: 200000, dur: 900000 } }
  };
  const b = plain(backup.pack(state, false, 1000));
  const text = JSON.stringify(b);
  assert.ok(!text.includes('hunter2') && !text.includes('tmdb-secret'));
  assert.equal(b.account.user, 'bob');
  assert.deepEqual(Object.keys(b.data).sort(), ['recentLive', 'watched'], 'only the contract data keys travel');
  assert.equal(state.account.pass, 'hunter2', 'pack leaves its input untouched');

  const u = plain(backup.unpack(JSON.parse(text), { settings: { tmdbKey: 'on-tv' } }));
  assert.equal(u.settings.tmdbKey, 'on-tv');
  assert.equal(u.account, null, 'an account without its password is not restored');
  assert.deepEqual(u.favs, state.favs);
  assert.deepEqual(u.resume, state.resume);
  assert.deepEqual(u.data.watched, { 'vod:9': 1 });
  assert.equal(u.settings.autoNext, false);
});

test('backup with secrets confirmed carries them and restores the account', () => {
  const { backup } = load(['sys-backup.js']);
  const b = plain(backup.pack({ settings: { tmdbKey: 'k' }, account: { server: 'http://s', user: 'bob', pass: 'p' } }, true, 5));
  assert.equal(b.secrets, true);
  const u = plain(backup.unpack(b, { settings: { tmdbKey: 'other' } }));
  assert.equal(u.settings.tmdbKey, 'k');
  assert.deepEqual(u.account, { server: 'http://s', user: 'bob', pass: 'p' });
  assert.equal(backup.accountChanges(u, { server: 'http://s', user: 'bob' }), false);
  assert.equal(backup.accountChanges(u, { server: 'http://s', user: 'eve' }), true);
  assert.equal(backup.accountChanges(u, { server: 'http://other', user: 'bob' }), true);
  assert.equal(backup.accountChanges({ account: null }, { user: 'eve' }), false, 'no account restored, no sync');
});

test('a hostile backup restores only well-typed values', () => {
  const { backup } = load(['sys-backup.js']);
  const u = plain(backup.unpack({
    app: 'KubePlayer', v: 1, at: 'yesterday',
    settings: { autoNext: 'yes', epgOffsetMin: 5, subStyle: 'big', hiddenCats: [1], tmdbKey: 42, evil: { x: 1 }, langs: ['fr'], lastLive: 7 },
    account: { user: 'bob', pass: { $ne: 1 }, server: 'http://s' },
    data: { recentLive: { id: 1 }, watched: { 'vod:1': 1 }, prevLive: [3], errors: [], __proto__: { polluted: 1 } },
    favs: { 'vod:1': 5, 'live:2': { id: 2 }, 'admin:1': { id: 1 }, 'vod:': { id: 0 } },
    resume: { 'vod:1': 5, 'episode:4': { pos: 1 }, 'next:9': null }
  }, { settings: {} }));
  assert.deepEqual(u.settings, { epgOffsetMin: 5, langs: ['fr'], lastLive: 7 });
  assert.equal(u.account, null);
  assert.deepEqual(u.data, { watched: { 'vod:1': 1 } });
  assert.deepEqual(u.favs, { 'live:2': { id: 2 } });
  assert.deepEqual(u.resume, { 'episode:4': { pos: 1 } });
  assert.equal(u.at, 0);
  assert.deepEqual(plain(backup.unpack({ app: 'KubePlayer', v: 1, settings: 'x', data: 3, favs: [], resume: 'y' })),
    { at: 0, settings: {}, account: null, profiles: null, data: {}, favs: {}, resume: {} });
});

test('restore refuses what is not a KubePlayer backup', () => {
  const { backup } = load(['sys-backup.js']);
  assert.throws(() => backup.unpack({ foo: 1 }), /pas une sauvegarde/);
  assert.throws(() => backup.unpack(null), /pas une sauvegarde/);
  assert.throws(() => backup.unpack({ app: 'KubePlayer', v: 99 }), /plus récente/);
});

test('error log: URLs keep their host, credentials and query strings go', () => {
  const { errlog } = load(['sys-errors.js']);
  const r = (m) => errlog.redact(m, ['bob', 'hunter2']);
  assert.equal(r('GET http://srv.tv:8080/live/bob/hunter2/12.ts failed'), 'GET http://srv.tv:8080/… failed');
  assert.equal(r('fetch https://u:p@srv.tv/player_api.php?username=bob&password=hunter2'), 'fetch https://srv.tv/…');
  assert.equal(r('bad password=hunter2 for user=bob'), 'bad password=*** for user=***');
  assert.equal(r('login bob refused with hunter2'), 'login *** refused with ***');
  assert.equal(r('TypeError: x is undefined'), 'TypeError: x is undefined');
  // No account saved and a 2-character password: the Xtream path shape alone is enough.
  assert.equal(errlog.redact('open /live/al/pw/12.ts and /timeshift/al/pw/60/2026-11-24:10-00/5.ts'),
    'open /live/***/***/12.ts and /timeshift/***/***/60/2026-11-24:10-00/5.ts');
  assert.equal(errlog.redact('MOVIE /movie/x/y/9.mkv'), 'MOVIE /movie/***/***/9.mkv');
  assert.ok(r('x'.repeat(1000)).length <= 301);
  // Service keys and tokens (OpenSubtitles, Simkl), as headers or query, and as the saved values themselves.
  assert.equal(errlog.redact('401 Authorization: Bearer abc.def-123 sent'), '401 Authorization: Bearer *** sent');
  assert.equal(errlog.redact('Api-Key: K9x8 refused'), 'Api-Key: *** refused');
  assert.equal(errlog.redact('pin?client_id=c1d2e3'), 'pin?client_id=***');
  assert.equal(errlog.redact('key os-secret-77 bad', ['os-secret-77']), 'key *** bad');
  // OMDb's key travels as `apikey=`, and the saved omdbKey is one of the secrets.
  assert.equal(errlog.redact('omdb ?i=tt1&apikey=ab12cd34 401'), 'omdb ?i=tt1&apikey=*** 401');
});

test('error log secrets and backup secrets include the OMDb key', () => {
  const settings = { omdbKey: 'omdb-secret-9' };
  const KP = load(['sys-errors.js', 'sys-backup.js'], {});
  const saved = [];
  KP.app = { load: (k) => (k === 'settings' ? settings : k === 'errors' ? [] : null), settings: () => settings, save: (k, v) => { saved.push(v); return true; } };
  KP.errlog.record('key omdb-secret-9 refused');
  assert.equal(saved[0][0].msg, 'key *** refused');
  const text = JSON.stringify(KP.backup.pack({ settings }, false, 1));
  assert.ok(!text.includes('omdb-secret-9'));
  assert.equal(KP.backup.pack({ settings }, true, 1).settings.omdbKey, 'omdb-secret-9');
});

test('error log keeps the 30 newest, newest first', () => {
  const { errlog } = load(['sys-errors.js']);
  let list = null;
  for (let i = 0; i < 40; i++) list = errlog.add(list, 'e' + i, i);
  assert.equal(list.length, 30);
  assert.equal(list[0].msg, 'e39');
  assert.equal(list[29].msg, 'e10');
});

test('expiry alert: within 7 days (or already expired), once per day', () => {
  const { sys } = load(['sys-boot.js']);
  const now = new Date(2026, 10, 24, 20, 0).getTime();
  const today = sys.dayKey(now);
  assert.equal(sys.expiryDue(now + 8 * DAY, now, null), false);
  assert.equal(sys.expiryDue(now + 7 * DAY, now, null), true);
  assert.equal(sys.expiryDue(now + DAY, now, today), false, 'already shown today');
  assert.equal(sys.expiryDue(now + DAY, now, sys.dayKey(now - DAY)), true, 'shown yesterday');
  assert.equal(sys.expiryDue(now - DAY, now, null), true);
  assert.equal(sys.expiryDue(0, now, null), false, 'no expiry date');
  assert.equal(sys.expiryDue(undefined, now, null), false);
  assert.match(sys.expiryText(new Date(2026, 10, 28).getTime(), now), /expire le 28 novembre 2026/);
  assert.match(sys.expiryText(now - DAY, now), /a expiré le 23 novembre 2026/);
});

test('last-channel offer: recentLive first, bounded scan, dropped once a key was pressed or the stack moved', async () => {
  const reads = [];
  const cats = Array.from({ length: 20 }, (_, i) => ({ id: 'c' + i }));
  const asked = [];
  let names = ['home'];
  const ctx = (settings, recent) => {
    const K = load(['sys-boot.js']);
    K.db = {
      getCats: async () => cats,
      getItems: async (t, id) => { reads.push(id); return id === 'c19' ? [{ id: 99, name: 'Loin' }] : id === 'c3' ? [{ id: 5, name: 'Cinq' }] : []; }
    };
    K.app = {
      settings: () => settings, load: (k) => (k === 'recentLive' ? recent : null),
      stackNames: () => names, ask: (t, s, l, done) => asked.push(t), push() {}
    };
    return K;
  };
  const flush = () => new Promise((r) => setTimeout(r, 10));

  let K = ctx({ lastLive: 1 }, [{ id: 1, name: 'Une' }]);
  K.sys.offerLast(); await flush();
  assert.deepEqual(reads, [], 'recentLive answers without reading the database');
  assert.equal(asked.pop(), 'Reprendre Une ?');

  K = ctx({ lastLive: 5, liveCat: 'c3' }, null);
  K.sys.offerLast(); await flush();
  assert.deepEqual(reads.splice(0), ['c3'], 'the last opened category first');
  assert.equal(asked.pop(), 'Reprendre Cinq ?');

  K = ctx({ lastLive: 99 }, null);
  K.sys.offerLast(); await flush();
  assert.equal(reads.splice(0).length, 8, 'scan bounded to 8 categories');
  assert.equal(asked.length, 0, 'not found within the bound: nothing offered');

  K = ctx({ lastLive: 1 }, [{ id: 1, name: 'Une' }]);
  K.sys.offerLast(); K.sys.touch(); await flush();
  assert.equal(asked.length, 0, 'a key pressed meanwhile drops the offer');

  names = ['home', 'film'];
  K = ctx({ lastLive: 1 }, [{ id: 1, name: 'Une' }]);
  K.sys.offerLast(); await flush();
  assert.equal(asked.length, 0, 'another screen opened meanwhile drops the offer');

  K = ctx({ lastLive: 1, startLast: 'never' }, [{ id: 1, name: 'Une' }]);
  names = ['home'];
  K.sys.offerLast(); await flush();
  assert.equal(asked.length, 0, 'startLast never');
});

test('keys: PreviousChannel and p map to prevCh, and PreviousChannel is registered', () => {
  const registered = [];
  const { keys } = load(['keys.js'], { tizen: { tvinputdevice: { registerKey: (n) => registered.push(n) } } });
  assert.equal(keys.action({ keyCode: 10190 }), 'prevCh');
  assert.equal(keys.action({ keyCode: 80 }), 'prevCh');
  assert.equal(keys.action({ keyCode: 404 }), 'green');
  keys.register();
  assert.ok(registered.includes('PreviousChannel'));
});

test('colour shortcuts open a section unless the screen uses that colour', () => {
  const store = {};
  const { app } = load(['xtream.js', 'app.js'], {
    document: { addEventListener() {} },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }
  });
  assert.equal(app.colorShortcut({ name: 'live' }, 'green'), false, 'live keeps green (favourite)');
  assert.equal(app.colorShortcut({ name: 'watch' }, 'blue'), false);
  assert.equal(app.colorShortcut({ name: 'home', colors: ['yellow'] }, 'yellow'), false, 'a screen can claim a colour');
  assert.equal(app.colorShortcut({ name: 'settings' }, 'blue'), true, 'already there: consumed, nothing opens');
  assert.equal(app.colorShortcut({ name: 'home' }, 'red'), false, 'red is never global');
  assert.equal(app.colorShortcut({ name: 'home' }, 'enter'), false);
  assert.equal(app.setSetting('epgOffsetMin', 5), true);
  assert.deepEqual(plain(app.settings()), { epgOffsetMin: 5 });
});

test('app.api asks a busy panel again after a short pause, twice at most', async () => {
  const store = { 'kp.account': JSON.stringify({ server: 'http://s', user: 'u', pass: 'p' }) }, statuses = [503, 429, 200], waits = [];
  const fetch = async () => { const s = statuses.shift(); return { ok: s === 200, status: s, headers: { get: () => null }, json: async () => ({ ok: 1 }) }; };
  let now = 10000;
  const setTimeout = (fn, ms) => { if (ms !== 15000) { waits.push(ms); now += ms; fn(); } };
  const { app } = load(['xtream.js', 'app.js'], {
    Date: class extends Date { static now() { return now; } },
    fetch, setTimeout, document: { addEventListener() {} },
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } }
  });
  assert.deepEqual(plain(await app.api('get_vod_info', { vod_id: 1 })), { ok: 1 });
  assert.deepEqual(waits, [2000, 5000]);
  statuses.push(503, 503, 503);
  await assert.rejects(app.api('get_vod_info', { vod_id: 1 }), /HTTP 503/);
});

test('saved accounts (with their passwords) never travel in a backup, with or without secrets', () => {
  const { backup } = load(['sys-backup.js']);
  const state = { settings: {}, account: { server: 'http://a', user: 'u', pass: 'p1' }, favs: {}, resume: {},
    data: { accounts: [{ server: 'http://b', user: 'v', pass: 'hunter2' }], watched: { 'vod:1': 1 } } };
  for (const secrets of [false, true]) {
    const b = plain(backup.pack(state, secrets, 1));
    assert.ok(!JSON.stringify(b).includes('hunter2'), 'secrets=' + secrets);
    assert.equal(b.data.accounts, undefined);
    assert.deepEqual(b.data.watched, { 'vod:1': 1 });
  }
});
