import test from 'node:test';
import assert from 'node:assert/strict';
import { createMockServer } from '../tools/mock-xtream.mjs';
import { createRelay, target } from '../tools/xtream-relay.mjs';

const listen = (s) => new Promise((r) => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const close = (s) => new Promise((r) => s.close(r));

test('relay target: panel paths only, http when no scheme is typed', () => {
  assert.equal(target('/http://h:8080/player_api.php?a=1'), 'http://h:8080/player_api.php?a=1');
  assert.equal(target('/https://h/movie/u/p/1.mkv'), 'https://h/movie/u/p/1.mkv');
  assert.equal(target('/h:8080/live/u/p/2.ts'), 'http://h:8080/live/u/p/2.ts');
  for (const bad of ['/http://h/etc/passwd', '/player_api.php?a=1', '/', '/http://h', '/http://h/livexyz']) assert.equal(target(bad), null, bad);
});

test('relay: forwards a panel answer with the CORS header, refuses anything else', async () => {
  const mock = createMockServer({ live: 10, vod: 10, series: 10, user: 'demo', pass: 'demo' });
  const relay = createRelay();
  const [mp, rp] = [await listen(mock), await listen(relay)];
  try {
    const r = await fetch(`http://127.0.0.1:${rp}/http://127.0.0.1:${mp}/player_api.php?username=demo&password=demo`);
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal((await r.json()).user_info.auth, 1);
    const no = await fetch(`http://127.0.0.1:${rp}/http://127.0.0.1:${mp}/img/x.svg`);
    assert.equal(no.status, 400);
  } finally { await close(relay); await close(mock); }
});
