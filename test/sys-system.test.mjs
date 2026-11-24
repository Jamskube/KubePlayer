// System builder: backup packing, error log redaction, expiry window, screensaver timing, key mapping, colour shortcuts.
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
  const b = plain(backup.pack({ settings: { tmdbKey: 'k' }, account: { user: 'bob', pass: 'p' } }, true, 5));
  assert.equal(b.secrets, true);
  const u = plain(backup.unpack(b, { settings: { tmdbKey: 'other' } }));
  assert.equal(u.settings.tmdbKey, 'k');
  assert.deepEqual(u.account, { user: 'bob', pass: 'p' });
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
  assert.ok(r('x'.repeat(1000)).length <= 301);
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

test('screensaver: after N idle minutes on a still screen only', () => {
  const { sys } = load(['sys-boot.js']);
  const min = 60000;
  assert.equal(sys.saverMin({}), 10, 'default 10 min');
  assert.equal(sys.saverMin({ screensaverMin: 0 }), 0);
  assert.equal(sys.saverMin(null), 10);
  assert.equal(sys.saverDue(0, 10 * min - 1, 10, 'idle'), false);
  assert.equal(sys.saverDue(0, 10 * min, 10, 'idle'), true);
  assert.equal(sys.saverDue(0, 10 * min, 10, 'paused'), true);
  assert.equal(sys.saverDue(0, 99 * min, 10, 'playing'), false);
  assert.equal(sys.saverDue(0, 99 * min, 10, 'buffering'), false);
  assert.equal(sys.saverDue(0, 99 * min, 0, 'idle'), false, '0 = never');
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
  assert.equal(app.setSetting('screensaverMin', 5), true);
  assert.deepEqual(plain(app.settings()), { screensaverMin: 5 });
});
