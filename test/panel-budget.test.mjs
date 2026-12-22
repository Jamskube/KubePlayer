import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const account = {server:'http://mock.invalid', user:'test-user', pass:'example-secret'};
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture() {
  let now = 1000000, status = 200, active = account;
  const disk = new Map(), values = new Map(), calls = [], workers = [];
  function boot() {
    const k = load(['xtream.js', 'app.js', 'profiles.js', 'sys-errors.js'], {
      Date: class extends Date { static now() { return now; } },
      document: { addEventListener() {} },
      localStorage: {
        getItem(key) { return key === 'kp.account' ? JSON.stringify(active) : values.get(key); },
        setItem(key, value) { values.set(key, value); }
      },
      setTimeout(cb, ms) { if (ms !== 15000) { now += ms; cb(); } },
      Worker: class {
        postMessage(data) { this.data = plain(data); workers.push(this); }
        terminate() {}
      },
      async fetch(url) {
        const q = new URL(url).searchParams;
        calls.push({at:now, action:q.get('action'), id:q.get('vod_id')});
        return Response.json({
          info:{ plot:'Résumé ' + calls.length, genre:'Comédie', cover_big:'http://mock.invalid/private', duration:'example-secret' },
          episodes:{1:[{id:12, direct_source:'http://mock.invalid/private'}]}
        },{status,headers:{'cf-ray':'0123456789abcdef-BRU'}});
      }
    });
    k.tmdb = {enabled:()=>false};
    k.db = {
      previewTTL: 3 * 86400000,
      async preview(type, key) {
        const row = disk.get(type+key);
        return row && now-row.at < this.previewTTL ? structuredClone(row) : null;
      },
      async savePreview(type, key, info) { disk.set(type+key,{at:now,info:structuredClone(info)}); }
    };
    return k;
  }
  return {boot, calls, workers, disk, change(a) { active=a; }, respond(s) { status=s; }, advance(ms) { now+=ms; }};
}

test('rolling minute reserves starts for OK and transfers the same budget to sync', async () => {
  const d=fixture(), {app}=d.boot();
  for(let i=0;i<36;i++) await app.info('vod',i,true,()=>true);
  assert.equal(d.calls.length,36);
  await app.info('vod',36,true,()=>true);
  assert.equal(d.calls.length,36);
  assert.equal(app.serverStats().skipped,1);
  for(let i=36;i<60;i++) await app.info('vod',i,true);
  assert.equal(d.calls.length,60);
  await assert.rejects(app.api('get_series_info'),/Limite locale/);
  assert.equal(d.calls.length,60);
  assert.equal(app.serverStats().status,0);
  const job=app.panelJob({account},()=>{});
  await tick();
  assert.deepEqual(d.workers[0].data.starts,d.calls.map(c=>c.at));
  job.terminate();
  d.advance(60000);
  await app.api('get_series_info');
  assert.equal(app.serverStats().recent,1);
  assert.equal(app.serverStats().queued,0);
});

test('guide lookups follow the focus: background budget, dropped once left; Replay, opened by hand, uses the reserve', async () => {
  const d=fixture(), k=d.boot();
  const src=load(['live-epg.js']);
  assert.ok(src.liveEpg);
  const E=Object.assign(src,{app:k.app,xtream:k.xtream}).liveEpg;
  await E.short({id:900},()=>false);
  await assert.rejects(E.full({id:901},()=>false));
  assert.equal(d.calls.length,0,'the channel was left before its turn');
  for(let i=0;i<50;i++) await E.short({id:i},()=>true);
  assert.equal(d.calls.length,36);
  await assert.rejects(E.full({id:60},()=>true));
  assert.equal(d.calls.length,36);
  await E.archive({id:61,arch:true});
  assert.ok(d.calls.length>36);
  assert.equal(k.app.serverStats().misses,0,'not a sheet');
});

test('one queue promotes OK ahead of a preview, with background checks last', async () => {
  const d=fixture(), k=d.boot();
  delete k.db;
  const a=k.app;
  await Promise.all([a.api('get_series_info',{},Infinity), a.info('vod',1,true,()=>true), a.info('vod',2,true)]);
  assert.deepEqual(d.calls.map(c=>c.id),['2','1',null]);
  assert.ok(d.calls.every((c,i)=>!i || c.at-d.calls[i-1].at>=250));
});

test('persistent summaries survive restarts, omit sensitive data and never replace episodes on OK', async () => {
  const d=fixture();
  await d.boot().app.info('series',1,true,()=>true);
  assert.equal(d.disk.size,1);
  assert.doesNotMatch(JSON.stringify([...d.disk]),/secret|test-user|mock.invalid|episodes|direct_source/);
  const {app}=d.boot();
  const cached=await app.info('series',1,true,()=>true);
  assert.equal(cached.info.plot,'Résumé 1');
  assert.equal(d.calls.length,1);
  assert.equal(app.serverStats().hits,1);
  assert.equal((await app.info('series',1)).episodes[1][0].id,12);
  assert.equal(d.calls.length,2);
  d.change({...account,user:'another'});
  assert.equal((await app.info('series',1,true,()=>true)).info.plot,'Résumé 3');
  d.advance(3*86400000);
  assert.equal((await d.boot().app.info('series',1,true,()=>true)).info.plot,'Résumé 4');
});

test('HTTP pause permits cached plots and the local diagnostics make no provider call', async () => {
  const d=fixture(), k=d.boot();
  await k.app.info('vod',1);
  d.respond(403);
  await k.app.info('vod',2);
  const a=d.boot().app;
  assert.equal((await a.info('vod',1)).info.plot,'Résumé 1');
  const stats=a.serverStats();
  assert.equal(stats.status,403);
  assert.match(stats.incident.msg,/Fiche film.*403.*1 en 60 s.*0123456789abcdef-BRU/);
  assert.doesNotMatch(JSON.stringify(stats),/secret|test-user|mock.invalid/);
  d.change({...account,user:'another'});
  assert.equal(a.serverStats().incident,null);
  assert.equal(d.calls.length,2);
});

test('slow storage cannot send a stale preview and quota errors do not block play', async () => {
  const d=fixture(),k=d.boot();
  const {promise,resolve}=Promise.withResolvers();
  k.db.preview=()=>promise;
  let visible=true;
  const old=k.app.info('vod',5,true,()=>visible);
  visible=false;
  resolve(null);
  await old;
  assert.equal(d.calls.length,0);
  k.db.preview=async()=>{throw Error('offline')};
  k.db.savePreview=async()=>{throw Error('quota')};
  assert.equal((await k.app.info('vod',5,true)).info.plot,'Résumé 1');
});

test('worker with a full window waits for capacity, then stops at the very first 403', async () => {
  let now=100000;
  const k=load(['xtream.js','sync-worker.js'],{Date:class extends Date {static now(){return now;}}});
  const starts=Array.from({length:60},(_,i)=>now-30000+250*i), times=[], messages=[];
  const result=await k.sync.languages(account,{
    starts,post:m=>messages.push(m),
    pace:async ms=>{now+=ms;},
    fetch:async()=>{times.push(now);return new Response('',{status:403});}
  });
  assert.equal(result.status,403);
  assert.deepEqual(times,[130000]);
  assert.ok(messages.some(m=>m.local && m.wait===30));
});
