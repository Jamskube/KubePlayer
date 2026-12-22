import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const { xmlImport: imp, xmlKey: key } = load(['xmltv-key.js','xmltv-worker.js']);
const now = Date.UTC(2026, 11, 14, 11, 30);
const live = [
  { id: 1, name: 'FR: TF1 HD', epgId: 'TF1.fr' }, { id: 2, name: 'FR: TF1 4K' },
  { id: 3, name: 'FR: TF1 HEVC', epgId: '01TV.fr' }, { id: 4, name: 'FR: TF1 +1 HEVC', epgId: 'TF1.fr' },
  { id: 5, name: 'FR: TFX HD' }, { id: 6, name: 'FR: TFX 4K' }
];
function guide() {
  const g = imp.collect(now);
  live.forEach(g.catalogue);
  return g;
}
function station(id, name) { return '<channel id="' + id + '"><display-name>' + name + '</display-name></channel>'; }
function show(id, title, start = '20261214120000 +0100', stop = '20261214130000 +0100') {
  return "<programme channel='" + id + "' start='" + start + "' stop='" + stop + "'><title>" + title +
    '</title><desc><![CDATA[Infos <TV> & sport]]></desc></programme>';
}
const feed = '<?xml version="1.0"?><!DOCTYPE tv SYSTEM "xmltv.dtd"><tv><!-- <? -->' +
  station('TF1.fr', 'FR: TF1 +1 HEVC') + station('tf1.fr','VIP: TF1 ᴿᴬᵂ') + station('01TV.fr','FR: TF1 HEVC') +
  station('series','FR: TF1 Séries Films') + station('de','DE: TF1') + station('tfx.fr','FR: TFX HEVC') +
  show('TF1.fr','Décalé') + show('series','Film') + show('de','Autre pays') +
  show('tf1.fr','Suite','202612141200','202612141300') + show('tf1.fr','Émission &amp; &#x31;') +
  show('tf1.fr','Doublon') + show('tfx.fr','TFX &#50;') + '</tv>';
function snapshot() {
  const g = guide();
  g.push(feed);
  return g.finish('owner');
}

test('XMLTV streams split UTF-8, CDATA, comments, DTD, entities and sorted unique listings', async () => {
  const bytes = new TextEncoder().encode(feed);
  const body = new ReadableStream({ start(c) { for (const b of bytes) c.enqueue(Uint8Array.of(b)); c.close(); } });
  const {head, rows} = await imp.read(body, guide(), 'owner');
  assert.equal(head.stations, 2);
  assert.equal(head.events, 3);
  assert.equal(head.names['TF1'], head.ids['tf1.fr']);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(rows[head.names.TF1]))[0],
    [now / 1000 - 1800, now / 1000 + 1800, 'Émission & 1', 'Infos <TV> & sport']);
  assert.equal(JSON.parse(new TextDecoder().decode(rows[head.names.TFX]))[0][2], 'TFX 2');
  assert.equal(key.name('FR: TF1 FHD HEVC'), 'TF1');
  assert.notEqual(key.name('FR: TF1 +1 4K'), 'TF1');
  assert.notEqual(key.name('FR: TF1 Séries Films HD'), 'TF1');
  assert.notEqual(key.name('UK: TF1 HD'), 'TF1');
  assert.equal(imp.time('20261214063000 -0500'), now / 1000);
  assert.equal(imp.time('202612141130Z'), now / 1000);
  assert.ok(Number.isNaN(imp.time('202612142630')));
});

test('bad / empty / obsolete guides cannot replace the last usable snapshot', async () => {
  for (const bad of [feed.slice(0,-5), feed + 'html', feed.replace('</title>', '</wrong>'), '<html>500</html>', '<tv/>',
    '<tv>' + station('tf1.fr','TF1') + show('tf1.fr','Old','202612010900','202612011000') + '</tv>',
    '<tv>' + station('tf1.fr','TF1') + show('tf1.fr','Invalid','202612141300','202612141200') + '</tv>',
    '<tv><title>' + 'x'.repeat(65537)]) {
    const g = guide();
    assert.throws(() => { g.push(bad); g.finish('owner'); }, /XMLTV/);
  }
  await assert.rejects(imp.read({},guide(),'owner'), /XMLTV/);
});

test('large feeds are bounded by station, event and encoded payload limits', () => {
  const g = imp.collect(now);
  g.push('<tv>');
  for (let i=0; i<1250; i++) {
    g.catalogue({name:'Canal '+i});
    g.push(station(i,'Canal '+i));
  }
  const stamp = ms => new Date(ms).toISOString().replace(/\D/g,'').slice(0,14);
  for (let i=0; i<350; i++) {
    for (let n=0; n<101; n++) g.push(show(i,'É'.repeat(180), stamp(now+n*60000), stamp(now+(n+1)*60000)));
  }
  g.push('</tv>');
  const {head, rows} = g.finish('owner');
  assert.ok(head.events > 1000 && head.events <= 30000);
  assert.equal(JSON.parse(new TextDecoder().decode(rows[0])).length,96);
  assert.ok(rows.reduce((a,b)=>a+b.byteLength,Buffer.byteLength(JSON.stringify(head))) <= 2 * 1024 * 1024);
});

function local(snap, at = now) {
  let reads = 0, owner = 'owner', starts = 0, remote = 0, off = 0;
  const store = {}, workers = [];
  const k = load(['xtream.js','xmltv-key.js','xmltv.js','live-epg.js'], {
    Date: class extends Date { static now() { return at; } },
    document: { hidden:false },
    Worker: class {
      constructor() { workers.push(this); }
      postMessage(m) { queueMicrotask(() => this.onmessage({data: m.account ? {status:500} : {ready:true}})); }
      terminate() { this.closed = true; }
    }
  });
  k.db = {
    guideHead: async () => snap && snap.head,
    guideRow: async (time,slot) => { reads++; return snap.rows[slot]; }
  };
  k.app = {
    guideKey: () => owner, load: name => store[name], save: (name,val) => store[name] = val,
    settings: () => ({epgOffsetMin:off}),
    scheduleGuide: async (name,current,send) => { if (!current()) return false; starts++; await send({}); return true; },
    api: async () => { remote++; return {epg_listings:[]}; }
  };
  return { k, workers, offset: n => off = n, advance: ms => at += ms, switchAccount: () => owner = 'other',
    stats: () => ({reads, starts, remote}) };
}

test('Direct, grid and player share one row for variants, apply offset once and never warm over HTTP', async () => {
  const f = local(snapshot()), e = f.k.liveEpg;
  const [a,b,c] = await Promise.all([e.short(live[0]),e.full(live[1]),e.short(live[2])]);
  assert.equal(a[0].title,'Émission & 1');
  assert.equal(b[0].start,now-1800000);
  assert.equal(c[1].title,'Suite');
  assert.deepEqual(f.stats(),{reads:1,starts:0,remote:0});
  await e.warm(live[4]);
  assert.equal(e.onAir(5,now).title,'TFX 2');
  await e.warm(live[3]);
  assert.equal(f.stats().remote,0);
  assert.deepEqual(plain(await e.short(live[3])),[]);
  assert.equal(f.stats().remote,1);
  f.offset(30);
  assert.equal((await e.short(live[0]))[0].start,now);
});

test('XMLTV deduplicates cold starts, backs off after failure and rejects foreign manifests', async () => {
  const f = local(snapshot());
  f.switchAccount();
  const x = f.k.xmltv;
  await Promise.all(live.map(ch => x.get(ch,0))).then(lists=>lists.forEach(l=>assert.equal(l.length,0)));
  assert.equal(f.stats().starts,1);
  assert.ok(f.workers[0].closed);
  x.reset();
  await x.get(live[0],0);
  assert.equal(f.stats().starts,1);
  f.advance(12*3600*1000);
  await x.get(live[0],0);
  assert.equal(f.stats().starts,2);
  assert.equal(f.stats().reads,0);
});

test('switching screens mid-import drops stale neighbour reads but preserves the selected station', async () => {
  const f = local(snapshot()), e = f.k.liveEpg;
  let visible = true;
  const old = e.short(live[0], () => visible);
  const near = e.warm(live[4], () => visible);
  visible = false;
  const player = e.short(live[0], () => true);
  await Promise.all([old,near]);
  assert.equal((await player)[0].title,'Émission & 1');
  assert.deepEqual(f.stats(),{reads:1,starts:0,remote:0});
});

test('two HTTP 500s pause only the failing JSON guide endpoint for one minute', async () => {
  const f = local(snapshot()), e = f.k.liveEpg;
  let calls = 0;
  f.k.app.api = async () => { calls++; throw Object.assign(new Error('HTTP 500'), {status:500}); };
  for (let i=0; i<10; i++) await e.short({id:i+10,name:'Unlisted'});
  assert.equal(calls,2);
  assert.equal((await e.short(live[1]))[0].title,'Émission & 1');
  await assert.rejects(e.full({id:15,name:'Unlisted'}), /500/);
  assert.equal(calls,3);
  f.advance(61000);
  await e.short({id:14,name:'Unlisted'});
  assert.equal(calls,4);
});

test('replay does not wait behind the background lookup of the same channel', async () => {
  const f = local(snapshot()), e = f.k.liveEpg, prio = [], wanted = [];
  f.k.app.api = (action, params, tries, signal, relevant, priority) => {
    prio.push(priority());
    wanted.push(relevant);
    return prio.length === 1 ? new Promise(() => {}) : Promise.resolve({ epg_listings: [{ start_timestamp: 123, stop_timestamp: 456, title: 'Archive' }] });
  };
  e.full({ id: 77, name: 'Unlisted' }, () => true);
  while (!prio.length) await new Promise(setImmediate);
  assert.equal((await e.archive({ id: 77, name: 'Unlisted', arch: true }))[0].title, 'Archive');
  assert.deepEqual(prio, [2, 0]);
  assert.equal(wanted[0](), false, 'the first one drops itself');
});

test('replay keeps the panel archive and falls back to local listings on failure', async () => {
  const f = local(snapshot()), e = f.k.liveEpg;
  const ch = { ...live[0], arch:true, archDays:7 };
  f.k.app.api = async () => ({epg_listings:[{start_timestamp:123,stop_timestamp:456,title:'Archive'}]});
  assert.equal((await e.archive(ch))[0].title,'Archive');
  f.k.app.api = async () => { throw Error('HTTP 500'); };
  assert.equal((await e.archive(ch))[0].title,'Émission & 1');
});
