import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { load, plain, SRC } from './load.mjs';

const saved = { server: 'Example.invalid:80/player_api.php/', resolved: 'http://example.invalid', user: 'user-name', pass: 'example-secret' };
const tick = () => new Promise(ok => setImmediate(ok));
const modules = ['xtream.js', 'search.js', 'db.js', 'lang.js', 'names.js', 'genres.js', 'sync-worker.js'];

test('XMLTV counts a single background GET, shares Retry-After and never starts after cancellation', async () => {
  const d = setup(), app = d.boot(), key = app.guideKey();
  let calls = 0;
  const send = async () => { calls++; return {status:403,delay:180000}; };
  assert.equal(await app.scheduleGuide(key,()=>false,send),false);
  assert.equal(await app.scheduleGuide(key,()=>true,send),true);
  assert.equal(app.serverStats().total,1);
  assert.equal(app.serverStats().wait,180);
  assert.equal(await app.scheduleGuide(key,()=>true,send),false);
  assert.equal(calls,1);
  await assert.rejects(d.boot().api('get_short_epg'),/403/);
  assert.equal(d.calls.length,0);
});

test('the queue does not wait for a guide the panel is slow to build', async () => {
  const d = setup(), app = d.boot();
  let answer;
  assert.equal(await app.scheduleGuide(app.guideKey(),()=>true,()=>new Promise(ok=>{answer=ok;})),true);
  await app.api('get_vod_info');
  assert.equal(d.calls.length,1,'OK went through meanwhile');
  answer({status:403,delay:0});
  await tick();
  await assert.rejects(app.api('get_vod_info'),/403/);
});

test('silence after the headers is a failure; a refusal of the guide outlives an answer still being read', async () => {
  const d = setup();
  const stalled = d.boot(async () => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => { throw new Error('aborted'); } }));
  assert.equal(await stalled.scheduleGuide(stalled.guideKey(), () => true, async () => ({ status: 200 })), true);
  for (let i = 0; i < 6; i++) await stalled.info('vod', i, true, () => true);
  assert.equal(d.calls.length, 3, 'then the previews rest');
  assert.equal(await stalled.scheduleGuide(stalled.guideKey(), () => true, () => assert.fail('the guide too')), false);

  let body, refuse;
  const app = d.boot(async () => ({ ok: true, status: 200, headers: { get: () => null }, text: () => new Promise(ok => { body = ok; }) }));
  assert.equal(await app.scheduleGuide(app.guideKey(), () => true, () => new Promise(ok => { refuse = ok; })), true);
  const sheet = app.api('get_vod_info');
  while (!body) await tick();
  refuse({ status: 403, delay: 0 });
  await tick();
  body('{}');
  await assert.rejects(sheet);
  assert.equal(app.refused(), true);
});

function setup() {
  const values = { 'kp.account': JSON.stringify(saved) }, workers = [], calls = [], writes = [];
  let now = 1000000, full = false;
  function boot(answer = async () => new Response('{}')) {
    const k = load(['xtream.js', 'app.js', 'profiles.js', 'sys-errors.js'], {
      document: { addEventListener() {} },
      Date: class extends Date { static now() { return now; } },
      setTimeout(cb, ms) { if (ms !== 15000) { now += ms; cb(); } },
      localStorage: {
        getItem(key) { return values[key] || null; },
        setItem(key, value) { if (full) throw Error('quota'); writes.push(key); values[key] = value; }
      },
      fetch(url) { calls.push(new URL(url).searchParams.get('action')); return answer(); },
      Worker: class {
        constructor() { workers.push(this); }
        postMessage() {}
        respond(data) { this.onmessage({ data }); }
        terminate() { this.closed = true; }
      }
    });
    k.tmdb = {enabled: () => false};
    return k.app;
  }
  return { boot, values, workers, calls, writes, advance(ms) { now += ms; }, time() { return now; },
    quota() { full = true; }, select(a) { values['kp.account'] = JSON.stringify(a); } };
}

for (const status of [401, 403, 511, 513]) {
  test('HTTP '+status+' persists across restarts and accounts until a successful manual recovery', async () => {
    const d = setup();
    let app = d.boot(async () => new Response('', { status, headers: { 'Retry-After': '180' } }));
    await assert.rejects(app.api('get_vod_info'), new RegExp(status));
    assert.deepEqual(d.calls, ['get_vod_info']);
    const pauses = Object.keys(d.values).filter(k => k.startsWith('kp.panelPause.'));
    assert.equal(pauses.length, 1);
    assert.deepEqual(JSON.parse(d.values[pauses[0]]), { status, until: d.time() + 180000 });
    assert.doesNotMatch(JSON.stringify(d.values).replace(JSON.stringify(d.values['kp.account']), '""'), /example|user-name|secret|password|http:/i);
    d.advance(90000);
    app = d.boot();
    await app.info('vod', 1);
    const messages = [];
    app.panelJob({account: {...saved, resolved: undefined}}, m => messages.push(m));
    await tick();
    assert.match(messages[0].message, /90 s/);
    assert.equal(d.workers.length, 0);
    d.select({...saved, user:'other'});
    await app.api('get_short_epg');
    app.panelJob({ account: {...saved, user:'other'} }, () => {});
    await tick();
    d.workers[0].respond({type:'done'});
    d.select(saved);
    d.advance(300000);
    app = d.boot();
    await assert.rejects(app.api('get_series_info'), new RegExp(status));
    assert.deepEqual(d.calls, ['get_vod_info','get_short_epg']);
    app.panelJob({account:saved}, () => {});
    await tick();
    d.workers[1].respond({type:'error', message:'Test'});
    await assert.rejects(d.boot().api('get_short_epg'), new RegExp(status));
    app.panelJob({account:saved}, () => {});
    await tick();
    d.workers[2].respond({type:'done'});
    await d.boot().api('get_series_info');
    assert.equal(d.calls.length, 3);
  });
}

test('expired 429 releases automatically including after a cancelled worker and restart', async () => {
  const d = setup();
  const app = d.boot();
  const job = app.panelJob({account:saved}, () => {});
  await tick();
  d.workers[0].respond({type:'progress', wait:123, status:429});
  job.terminate();
  app.panelJob({account:{...saved, user:'other'}}, () => {});
  await tick();
  assert.equal(d.workers.length, 2);
  d.workers[1].respond({type:'done'});
  d.advance(122999);
  await assert.rejects(d.boot().api('get_vod_info'), /429/);
  d.advance(1);
  await d.boot().api('get_vod_info');
  assert.equal(d.calls.length, 1);
});

test('API counts use actual starts only, including retries, expired window and worker traffic, without extra writes', async () => {
  const d = setup(), outcomes = [200, 200, 503, 200];
  const app = d.boot(async () => new Response('{"info":{}}', {status:outcomes.shift()}));
  await app.info('vod', 1);
  await app.info('vod', 1);
  await app.info('vod', 2, true, () => false);
  d.advance(60001);
  await app.api('get_short_epg');
  await app.api('get_series_info');
  assert.equal(d.calls.length, 4);
  assert.deepEqual(d.writes, []);
  const messages = [];
  app.panelJob({account:saved}, m=>messages.push(m.type));
  await tick();
  const w = d.workers[0];
  w.respond({type:'request', at:d.time()});
  w.respond({type:'progress', label:'Films'});
  d.advance(250);
  w.respond({type:'request', at:d.time()});
  w.respond({type:'error', phase:'Films', status:403});
  assert.deepEqual(messages, ['progress','error']);
  const logs = app.load('errors');
  assert.equal(logs.length, 1);
  assert.match(logs[0].msg, /Films · HTTP 403 .*4 en 60 s · 5 depuis le démarrage/);
  await assert.rejects(app.api('get_vod_info'), /403/);
  assert.deepEqual(plain(app.load('errors')), plain(logs));
});

test('the real sync worker forwards only one timestamp per API attempt, including the first 403', async () => {
  const messages = [], target = {}, result = Promise.withResolvers();
  let requests = 0;
  Object.assign(target, {KP:{}, URL, AbortController, clearTimeout,
    importScripts() {},
    postMessage(m) { messages.push(plain(m)); if (m.type==='error') result.resolve(m); },
    fetch: async () => ++requests === 1 ? new Response('{"user_info":{"auth":1,"status":"Active"}}') : new Response('', {status:403}),
    setTimeout(cb, ms) { if (ms < 1000) cb(); }
  });
  target.self=target;
  vm.createContext(target);
  for(const f of modules) vm.runInContext(fs.readFileSync(path.join(SRC, f),'utf8'),target);
  target.onmessage({data:{account:saved, ask:'langs'}});
  await result.promise;
  assert.equal(requests,2);
  const starts=messages.filter(m=>m.type==='request');
  assert.equal(starts.length,2);
  for(const m of starts) {
    assert.deepEqual(Object.keys(m), ['type','at']);
    assert.ok(Number.isFinite(m.at));
  }
  assert.doesNotMatch(JSON.stringify(messages), /user-name|example|secret|player_api/);
});

test('storage quota failures still leave in-memory protection', async () => {
  const d=setup();
  const app=d.boot(async()=>new Response('',{status:403}));
  d.quota();
  await assert.rejects(app.api('get_vod_info'),/403/);
  await assert.rejects(app.api('get_series_info'),/403/);
  assert.equal(d.calls.length,1);
});

test('a concurrent manual sync cannot create another worker or release the active guard', async () => {
  const d = setup(), app = d.boot(), messages = [];
  app.panelJob({account:saved}, () => {});
  app.panelJob({account:saved}, m => messages.push(m));
  await tick();
  assert.equal(d.workers.length, 1);
  assert.equal(messages[0].type, 'error');
  await assert.rejects(app.api('get_vod_info'), /annulée/);
  d.workers[0].respond({type:'done'});
  await app.api('get_vod_info');
  assert.equal(d.calls.length, 1);
});
