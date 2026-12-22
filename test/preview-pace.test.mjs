import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function setup(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10000 });
  const calls = [], account = { server: 'https://example.invalid', user: 'demo' };
  const K = load(['xtream.js', 'app.js'], {
    Date,
    document: { addEventListener() {} },
    localStorage: { getItem: key => key === 'kp.account' ? JSON.stringify(account) : null },
    fetch: async url => {
      const q = new URL(url).searchParams;
      const id = q.get('vod_id') || q.get('series_id') || q.get('action');
      calls.push(id);
      return { ok: true, json: async () => ({ info: { plot: id } }) };
    }
  });
  K.tmdb = { enabled: () => false };
  async function advance(ms) {
    t.mock.timers.tick(ms);
    await new Promise(resolve => setImmediate(resolve));
  }
  return { app: K.app, calls, advance, account };
}

for (const step of [460, 600]) {
  test('passing posters every ' + step + ' ms fetches the first and settled titles only', async t => {
    const { app, calls, advance } = setup(t);
    let selection, last;
    for (let id = 1; id <= 20; id++) {
      selection = id;
      const current = () => selection === id;
      // The panel fallback for art and the plot share a sheet. TMDB can supply the art itself.
      await advance(270);
      if (id % 2) app.info('vod', id, true, current);
      await advance(130);
      last = app.info('vod', id, false, current);
      await advance(step - 400);
      assert.deepEqual(calls, ['1']);
    }
    await advance(800 - step);
    assert.deepEqual(calls, ['1', '20']);
    assert.equal((await last).info.plot, '20');
    await advance(1200);
    assert.equal((await app.info('vod', 2, false, () => true)).info.plot, '2');
    assert.equal((await app.info('vod', 1)).info.plot, '1');
    assert.deepEqual(calls, ['1', '20', '2']);
  });
}

test('sustained 900 ms browsing reduces starts but still shows the last plot', async t => {
  const {app, calls, advance} = setup(t);
  let current, last;
  for (let id=1; id<=20; id++) {
    current=id;
    const visible=()=>current===id;
    await advance(270);
    if (id%2) app.info('vod',id,true,visible);
    await advance(130);
    last=app.info('vod',id,false,visible);
    await advance(500);
  }
  await advance(300);
  assert.deepEqual(calls,['1','2','3','4','5','6','7','8','20']);
  assert.equal((await last).info.plot,'20');
  await advance(2000);
  assert.equal((await app.info('vod',21,false,()=>true)).info.plot,'21');
});

test('OK promotes a waiting preview immediately, even after its original screen left', async t => {
  const { app, calls, advance } = setup(t);
  await app.info('series', 1, true, () => true);
  await advance(600);
  let visible = true;
  const art = app.info('series', 2, true, () => visible);
  await advance(100);
  assert.deepEqual(calls, ['1']);
  visible = false;
  const sheet = app.info('series', 2);
  await advance(0);
  assert.deepEqual(calls, ['1', '2']);
  assert.equal(await sheet, await art);
  await advance(500);
  assert.deepEqual(calls, ['1', '2']);
});

test('waiting previews leave the API queue free and never follow a change of account', async t => {
  const { app, account, calls, advance } = setup(t);
  await app.info('vod', 1, true, () => true);
  await advance(600);
  const old = app.info('vod', 2, false, () => true);
  await app.api('get_short_epg', { stream_id: 1 });
  assert.deepEqual(calls, ['1', 'get_short_epg']);
  account.user = 'second';
  await advance(400);
  assert.equal((await old).info, undefined);
  assert.deepEqual(calls, ['1', 'get_short_epg']);
  await app.info('vod', 2, false, () => true);
  assert.deepEqual(calls, ['1', 'get_short_epg', '2']);
});
