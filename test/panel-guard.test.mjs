import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const server = 'http://example.invalid';
const account = { server, user: 'demo', pass: 'example-secret' };
const reply = (status, data, headers) => new Response(JSON.stringify(data || {}), {status, headers});
const tick = () => new Promise(resolve => setImmediate(resolve));

function client(fn) {
  const calls = [], logs = [], workers = [], clock = { now: 10000 };
  let saved = account;
  const K = load(['xtream.js', 'app.js'], {
    Date: class extends Date { static now() { return clock.now; } },
    localStorage: { getItem: k => k === 'kp.account' ? JSON.stringify(saved) : null },
    document: { addEventListener() {} },
    setTimeout(cb, ms) { if (ms !== 15000) { clock.now += ms; cb(); } },
    fetch(url, opts) { calls.push({ time: clock.now, action: new URL(url).searchParams.get('action') }); return fn(calls.length, opts); },
    Worker: class {
      constructor() { workers.push(this); }
      postMessage() {}
      terminate() { this.closed = true; }
      respond(data) { this.onmessage({data}); }
    }
  });
  K.tmdb = {enabled:()=>false};
  K.errlog = { record: msg => logs.push(msg) };
  return { app: K.app, calls, workers, clock, logs, switchTo: a => { saved = a; } };
}

test('one 403 suppresses the rest of the carousel, guide and duplicate requests until a manual recovery', async () => {
  const { app, calls, workers, clock, logs } = client(async n => n === 1 ? reply(403) : reply(200,{info:{plot:'ok'}}));
  const jobs = Array.from({length:12}, (_, id) => app.info('vod', id, true));
  await Promise.all(jobs);
  for (let i=0;i<75;i++) {
    clock.now += 8000;
    await app.info('vod', i%12, true);
    await app.info('vod', i%12);
  }
  await assert.rejects(app.api('get_short_epg', {}), /HTTP 403/);
  assert.equal(calls.length, 1);
  assert.equal(logs.length, 1);
  assert.doesNotMatch(logs[0], /example|demo|username|password|http:/i);
  app.panelJob({account}, () => {});
  await tick();
  workers[0].respond({type:'done'});
  assert.equal((await app.info('vod', 5)).info.plot, 'ok');
  assert.equal(calls.length, 2);
});

test('manual 403 suspends previews and double OK, switching to another server stays possible', async () => {
  const { app, calls, workers, switchTo } = client(async () => reply(200));
  const messages = [];
  app.panelJob({account}, m => messages.push(m));
  await tick();
  workers[0].respond({type:'error',status:403,phase:'Connexion'});
  app.panelJob({account}, m => messages.push(m));
  await tick();
  assert.match(messages[1].message, /60 s/);
  assert.equal(workers.length, 1);
  await app.info('vod', 3);
  assert.equal(calls.length, 0);
  switchTo({...account,server:'http://second.invalid'});
  await app.info('vod', 3);
  assert.equal(calls.length, 1);
});

test('only relevant previews leave the queue, serialised with the guide and the latest 48 films cached', async () => {
  const { app, calls } = client(async n => reply(200,{info:{plot:'sheet '+n}}));
  await Promise.all([app.info('vod', 1, true), app.info('vod', 1), app.info('vod', 2, true, () => false), app.api('get_short_epg', {})]);
  assert.equal(calls.length,2);
  assert.equal(calls[1].time-calls[0].time,250);
  for(let i=0;i<50;i++) await app.info('vod',i%25+1);
  assert.equal(calls.length,26);
});

test('a late response cannot retry with the next account or serve the old synopsis', async () => {
  let finish;
  const {app, calls, switchTo} = client(n => n===1 ? new Promise(ok=>{finish=ok;}) : Promise.resolve(reply(200,{info:{plot:'second'}})));
  const old=app.info('vod',1);
  await tick();
  switchTo({...account,user:'changed'});
  finish(reply(403));
  await old;
  assert.equal((await app.info('vod',1)).info.plot,'second');
  assert.equal(calls.length,2);
});

test('slow 429 honours Retry-After across actions and a 404 only cools down that sheet', async () => {
  const {app, calls, clock} = client(async n=> n===1 ? reply(404) : n===2 ? reply(429,{}, {'Retry-After':'180'}) : reply(200));
  await app.info('vod', 1);
  await app.info('vod', 1);
  assert.equal(calls.length,1);
  await assert.rejects(app.api('get_simple_data_table',{}),/429/);
  clock.now+=179000;
  await app.info('vod', 2);
  assert.equal(calls.length,2);
  clock.now+=1000;
  await app.info('vod', 2);
  assert.equal(calls.length,3);
});

const modules = ['xtream.js','search.js','db.js','lang.js','names.js','genres.js','sync-worker.js'];
test('auth, categories, guide and details request JSON without shared cookies or cached responses', async () => {
  const K = load(modules), calls = [];
  function check(options) {
    assert.equal(options.headers?.Accept, 'application/json');
    assert.equal(options.cache, 'no-store');
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal && !options.signal.aborted);
  }
  const result = await K.sync.languages(account, {
    post() {}, pace: async () => {},
    fetch: async (url, opts) => {
      calls.push(opts);
      return reply(200, calls.length === 1 ? {user_info:{auth:1,status:'Active'}} : []);
    }
  });
  assert.equal(result.type, 'langs');
  assert.equal(calls.length, 4);
  const {app} = client(async (_, opts) => { calls.push(opts); return reply(200); });
  await app.api('get_short_epg', {stream_id:1});
  await app.api('get_vod_info', {vod_id:2});
  assert.equal(calls.length, 6);
  calls.forEach(check);
});

test('repeated failures rest what failed, longer each time; the guide, OK on a title and a recovery are not held back', async () => {
  let status = 500;
  const {app, calls, clock, logs} = client(async () => {
    if (!status) throw new TypeError('Failed to fetch');
    return reply(status, {info:{plot:'ok'}});
  });
  let id = 0;
  // A preview every 8 s, as the home screen asks for while nobody touches the remote.
  const idle = async ms => { for (const end = clock.now + ms; clock.now < end; clock.now += 8000) await app.info('vod', ++id, true, () => true, true); };
  await idle(3600000);
  // 3 failures, then one try after 1 min, 5 min and every 15 min.
  assert.equal(calls.length, 8);
  assert.equal(logs.length, 1);
  assert.ok(app.serverStats().rest > 0);
  assert.equal(app.serverStats().status, 0, 'no refusal: nothing to release by hand');
  await assert.rejects(app.api('get_short_epg', {}), /HTTP 500/);
  assert.equal(calls.length, 9, 'the guide is counted apart');
  status = 200;
  assert.equal((await app.info('vod', ++id)).info.plot, 'ok');
  assert.equal(calls.length, 10, 'OK goes through the rest');
  assert.equal(app.serverStats().rest, 0);
  await app.info('vod', ++id, true, () => true);
  assert.equal(calls.length, 11, 'previews are back');
  // An unknown title is no failure of the server.
  status = 404;
  for (let i = 0; i < 5; i++) { clock.now += 8000; await app.info('vod', ++id, true, () => true); }
  assert.equal(calls.length, 16);
  // No answer at all rests everything, the guide included.
  status = 0;
  for (let i = 0; i < 5; i++) { clock.now += 8000; await app.info('vod', ++id, true, () => true); }
  assert.equal(calls.length, 19);
  await assert.rejects(app.api('get_short_epg', {}), /plusieurs échecs/);
  assert.equal(calls.length, 19);
});

test('OK asks again for a title whose preview failed, once; a page of HTML is a failure, an empty body is not', async () => {
  let answer = () => reply(500);
  const {app, calls} = client(async () => answer());
  await app.info('series', 1, true, () => true);
  await app.info('series', 1, true, () => true);
  assert.equal(calls.length, 1, 'the preview is not asked again');
  await Promise.all([app.info('series', 1), app.info('series', 1, true, () => true)]);
  assert.equal(calls.length, 2, 'OK is');
  await app.info('series', 1);
  assert.equal(calls.length, 2, 'once per opening');
  answer = () => reply(200, {info:{plot:'ok'}});
  await app.info('series', 2);
  for (const [body, rests] of [['', false], ['<html>', true]]) {
    answer = () => new Response(body);
    for (let i = 0; i < 3; i++) await assert.rejects(app.api('get_short_epg', {}));
    assert.equal(app.serverStats().rest > 0, rests, JSON.stringify(body));
  }
});

test('a busy answer: one title is one failure, a preview does not hold the queue, OK waits and asks again', async () => {
  const {app, calls, clock} = client(async () => reply(503));
  const t0 = clock.now;
  await app.info('vod', 1, true, () => true);
  assert.equal(calls.length, 1);
  assert.equal(clock.now, t0);
  await app.info('vod', 2);
  assert.equal(calls.length, 4, 'asked, then twice more');
  assert.equal(app.serverStats().rest, 0, 'two titles, two failures');
  await app.info('vod', 3);
  assert.ok(app.serverStats().rest > 0);
});

test('a dead link rests everything until the network is back; a refused stream rests the previews for a minute, not OK', async () => {
  let dead = true;
  const {app, calls, clock} = client(async () => { if (dead) throw new TypeError('Failed to fetch'); return reply(200, {info:{plot:'ok'}}); });
  for (let i = 0; i < 4; i++) await app.info('vod', i, true, () => true);
  assert.equal(calls.length, 3);
  dead = false;
  app.linkBack();
  await app.info('vod', 10, true, () => true);
  assert.equal(calls.length, 4);
  app.streamRefused(403);
  app.linkBack();
  assert.equal(app.refused(), false, 'the account itself is not blocked');
  await app.info('vod', 11, true, () => true);
  assert.equal(calls.length, 4);
  await app.info('vod', 11);
  assert.equal(calls.length, 5);
  app.streamRefused(403);
  clock.now += 60000;
  await app.info('vod', 12, true, () => true);
  assert.equal(calls.length, 6);
});

test('a refusal ends authentication without an HTTP fallback, preserves the failing step and never writes', async () => {
  for (const [at,phase,status] of [[1,'Connexion',403],[1,'Connexion',511],[1,'Connexion',513],[2,'Catégories des chaînes',403],[3,'Chaînes',513]]) {
    const K=load(modules);
    let count=0;
    const result=await K.sync.run({...account,server:'example.invalid'}, {
      post(){}, pace:async()=>{}, db:{writeCatalog:()=>assert.fail()},
      fetch:async()=> ++count===at ? reply(status) : reply(200,count===1 ? {user_info:{auth:1,status:'Active'}} : [])
    });
    assert.equal(result.status,status);
    assert.equal(result.phase,phase);
    assert.equal(count,at);
    assert.doesNotMatch(JSON.stringify(plain(result)), /example|demo|password/i);
  }
});

test('language discovery stops on the first category refusal and paces starts', async () => {
  const K = load(modules);
  const waits=[];
  let count=0;
  const result=await K.sync.languages(account, {
    post(){},pace:async ms=>waits.push(ms),
    fetch:async()=> ++count===1 ? reply(200,{user_info:{auth:1,status:'Active'}}) : reply(403)
  });
  assert.equal(result.phase,'Catégories des chaînes');
  assert.equal(count,2);
  assert.equal(waits.length,1);
  assert.ok(waits[0]>0 && waits[0]<=250);
});

test('Back cancels a pending worker and keeps a server pause in effect', async () => {
  const {app,workers,clock} = client(async () => reply(200));
  const messages=[];
  const job=app.panelJob({account},m=>messages.push(m));
  job.terminate();
  await tick();
  assert.equal(workers.length,0);
  const started=app.panelJob({account},m=>messages.push(m));
  await tick();
  workers[0].respond({type:'progress',wait:30});
  started.terminate();
  assert.equal(workers[0].closed,true);
  workers[0].respond({type:'done'});
  app.panelJob({account},m=>messages.push(m));
  await tick();
  assert.equal(workers.length,1);
  assert.match(messages.at(-1).message,/30 s/);
  clock.now+=30000;
  app.panelJob({account},()=>{});
  await tick();
  assert.equal(workers.length,2);
});

test('a long Retry-After stops sync instead of retrying before the advertised time', async () => {
  const K=load(modules);
  let count=0;
  const r=await K.sync.run(account, {
    post(){},wait:()=>assert.fail(),fetch:async()=>{ count++;return reply(429,{}, {'Retry-After':'600'}); }
  });
  assert.equal(r.retryMs,600000);
  assert.equal(r.status,429);
  assert.equal(count,1);
});

test('403 diagnostics retain only a valid request reference, without retrying or exposing the request URL', async () => {
  const ref = '0123456789abcdef-BRU';
  for (const value of [ref, 'not-a-ray?password=example-secret', ref + '/demo']) {
    const reject = () => reply(403, {}, {'cf-ray':value});
    const {app, logs, calls} = client(async () => reject());
    await assert.rejects(app.api('get_short_epg', {}), /403/);
    assert.equal(calls.length, 1);
    const K=load(modules);
    let count=0;
    const result = await K.sync.languages(account, {
      post() {}, fetch:async () => { count++; return reject(); }
    });
    assert.equal(count,1);
    assert.equal(result.phase,'Connexion');
    assert.equal(result.status,403);
    for (const message of [result.message, logs[0]]) {
      assert.equal(message.includes(ref), value===ref);
      assert.doesNotMatch(message,/secret|password|demo|http:|example/i);
    }
  }
});
