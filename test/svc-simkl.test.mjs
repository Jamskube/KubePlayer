import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const flush = () => new Promise((r) => setImmediate(r));
function fakeFetch(answer) {
  const calls = [];
  const fetch = (u, o = {}) => {
    calls.push({ u, o, at: Date.now() });
    const a = answer(u, o, calls.length);
    return Promise.resolve({ ok: a.status < 400, status: a.status, json: () => Promise.resolve(a.body) });
  };
  return { fetch, calls };
}

test('PIN pairing: code shown, polls at the interval Simkl gives, resolves with the token', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  let polls = 0;
  const { fetch, calls } = fakeFetch((u) => {
    if (/\/oauth\/pin\?/.test(u)) return { status: 200, body: { result: 'OK', user_code: 'AB12C', verification_url: 'https://simkl.com/pin', expires_in: 900, interval: 5 } };
    polls++;
    return { status: 200, body: polls < 3 ? { result: 'KO', message: 'Authorization pending' } : { result: 'OK', access_token: 'TOKEN' } };
  });
  const S = load(['svc-simkl.js'], { fetch, Date }).simkl;
  let shown = null;
  const p = S.pair('CID', (c) => { shown = c; });
  await flush();
  assert.equal(shown.code, 'AB12C');
  assert.match(calls[0].u, /^https:\/\/api\.simkl\.com\/oauth\/pin\?client_id=CID&/);
  t.mock.timers.tick(4999); await flush();
  assert.equal(polls, 0, 'no poll before the interval');
  for (let i = 0; i < 3; i++) { t.mock.timers.tick(5000); await flush(); }
  assert.equal(polls, 3);
  assert.match(calls[1].u, /\/oauth\/pin\/AB12C\?client_id=CID/);
  assert.equal(await p.done, 'TOKEN');
});

test('PIN pairing: cancel stops the polling', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const { fetch, calls } = fakeFetch((u) => (/\/oauth\/pin\?/.test(u)
    ? { status: 200, body: { user_code: 'X', interval: 1, expires_in: 60 } } : { status: 200, body: { result: 'KO' } }));
  const S = load(['svc-simkl.js'], { fetch, Date }).simkl;
  const p = S.pair('CID', () => {});
  await flush();
  t.mock.timers.tick(1000); await flush();
  assert.equal(calls.length, 2);
  p.cancel();
  t.mock.timers.tick(10000); await flush();
  assert.equal(calls.length, 2);
});

test('scrobble: one POST a second, 20 s between two of the same title, repeats dropped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000000 });
  const { fetch, calls } = fakeFetch(() => ({ status: 201, body: {} }));
  const S = load(['svc-simkl.js'], { fetch, Date }).simkl;
  const cred = { client: 'CID', token: 'TOK' }, film = { tmdb: 603 }, ep = { tmdb: 1399, season: 1, episode: 3 };
  S.scrobble(cred, 'start', film, 1);
  S.scrobble(cred, 'start', ep, 2);
  assert.equal(calls.length, 1, 'the second title waits a second');
  t.mock.timers.tick(1000); await flush();
  assert.equal(calls.length, 2);
  assert.match(calls[0].u, /\/scrobble\/start\?client_id=CID/);
  assert.equal(calls[0].o.headers.Authorization, 'Bearer TOK');
  assert.deepEqual(JSON.parse(calls[0].o.body), { progress: 1, movie: { ids: { tmdb: 603 } } });
  assert.deepEqual(JSON.parse(calls[1].o.body), { progress: 2, show: { ids: { tmdb: 1399 } }, episode: { season: 1, number: 3 } });
  // Pause then play again inside 20 s: nothing more to say.
  S.scrobble(cred, 'pause', film, 10);
  S.scrobble(cred, 'start', film, 11);
  t.mock.timers.tick(25000); await flush();
  assert.equal(calls.length, 2);
  // A stop long after goes at once; a start right behind it waits for the 20 s mark.
  S.scrobble(cred, 'stop', film, 50);
  await flush();
  assert.equal(calls.length, 3, 'more than 20 s since the last one: sent at once');
  S.scrobble(cred, 'start', film, 0);
  t.mock.timers.tick(19000); await flush();
  assert.equal(calls.length, 3);
  t.mock.timers.tick(1000); await flush();
  assert.equal(calls.length, 4);
  assert.ok(calls[3].at - calls[2].at >= 20000);
});

test('scrobble: a refused stop past 80 % falls back to the history; nothing without a token or tmdb id', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 5000000 });
  const { fetch, calls } = fakeFetch((u) => ({ status: /stop/.test(u) ? 409 : 201, body: {} }));
  const S = load(['svc-simkl.js'], { fetch, Date }).simkl;
  S.scrobble({ client: 'CID', token: '' }, 'start', { tmdb: 1 }, 0);
  S.scrobble({ client: 'CID', token: 'T' }, 'start', { tmdb: null }, 0);
  assert.equal(calls.length, 0);
  S.scrobble({ client: 'CID', token: 'T' }, 'stop', { tmdb: 7, season: 2, episode: 5 }, 100);
  await flush();
  t.mock.timers.tick(20000); await flush();
  assert.equal(calls.length, 2);
  assert.match(calls[1].u, /\/sync\/history\?/);
  assert.deepEqual(JSON.parse(calls[1].o.body), { shows: [{ ids: { tmdb: 7 }, seasons: [{ number: 2, episodes: [{ number: 5 }] }] }] });
});

test('pairing over a dead network: a French sentence', async () => {
  const S = load(['svc-simkl.js'], { fetch: () => Promise.reject(new TypeError('Failed to fetch')) }).simkl;
  await assert.rejects(S.pair('CID', () => {}).done, { message: 'Connexion impossible à Simkl.' });
});

test('child profile: nothing is scrobbled nor sent to the history, queued items included', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 9000000 });
  const { fetch, calls } = fakeFetch(() => ({ status: 201, body: {} }));
  const KP = load(['svc-simkl.js'], { fetch, Date });
  let isChild = true;
  KP.profiles = { isChild: () => isChild };
  const cred = { client: 'CID', token: 'T' };
  KP.simkl.scrobble(cred, 'start', { tmdb: 1 }, 0);
  KP.simkl.scrobble(cred, 'history', { tmdb: 2 }, 100);
  await flush();
  assert.equal(calls.length, 0);
  isChild = false;
  KP.simkl.scrobble(cred, 'start', { tmdb: 1 }, 0);
  KP.simkl.scrobble(cred, 'start', { tmdb: 2 }, 0);
  assert.equal(calls.length, 1, 'an adult profile scrobbles; the second waits its second');
  isChild = true;
  t.mock.timers.tick(5000); await flush();
  assert.equal(calls.length, 1, 'the queued one is dropped once a child profile is on');
});
