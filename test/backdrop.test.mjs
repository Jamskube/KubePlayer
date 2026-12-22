import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function harness() {
  const requests = [];
  class Picture {
    set src(u) { this.url = u; requests.push(this); }
    get src() { return this.url; }
    removeAttribute(k) { if (k === 'src') this.aborted = true; }
  }
  function layer() {
    const node = { style: {}, className: '', cloneNode: layer, getContext: () => ({ clearRect() {}, drawImage() {}, fillRect() {} }) };
    node.classList = {
      contains: key => node.className.split(' ').includes(key),
      add: key => { node.className += ' ' + key; },
      remove: key => { node.className = node.className.split(' ').filter(k => k !== key).join(' '); }
    };
    return node;
  }
  const kp = load(['catalog-lib.js'], { Image: Picture, document: { createElement: layer } });
  const art = layer(), box = art.parentNode = { insertBefore() {} };
  return { kp, C: kp.catlib, art, requests, shown: () => box.kpSlots[box.kpLive].url };
}

test('backdrop preview loads first and a failed HD upgrade leaves it on screen', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { C, art, requests, shown } = harness();
  C.setArt(art, 'https://image.tmdb.org/t/p/original/a.jpg', true);
  assert.equal(requests.length, 1);
  assert.match(requests[0].url, /w1280/);
  requests[0].onload();
  t.mock.timers.tick(220);
  assert.match(requests[1].url, /w1920/);
  requests[1].onerror();
  assert.equal(shown(), requests[0].url);
});

test('changing a title aborts obsolete work even if an old decode finishes later', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { C, art, requests, shown } = harness();
  C.setArt(art, 'https://image.tmdb.org/t/p/original/a.jpg', true);
  let finish;
  requests[0].decode = () => new Promise(ok => { finish = ok; });
  requests[0].onload();
  C.setArt(art, 'b.jpg', true);
  requests[1].onload();
  finish();
  await Promise.resolve();
  t.mock.timers.tick(300);
  assert.equal(shown(), 'b.jpg');
  assert.equal(requests.length, 2, 'no late HD fetch');
  C.setArt(art, 'c.jpg', false);
  C.cancelArt(art);
  assert.ok(requests[2].aborted);
  assert.equal(shown(), 'b.jpg');
});

test('a failed small backdrop starts HD immediately and a late small image cannot replace HD', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { C, art, requests, shown } = harness();
  C.setArt(art, 'https://image.tmdb.org/t/p/original/a.jpg', true);
  requests[0].onerror();
  requests[1].onload();
  assert.match(shown(), /w1920/);
  C.setArt(art, 'https://image.tmdb.org/t/p/original/b.jpg', true);
  t.mock.timers.tick(230);
  requests[3].onload();
  requests[2].onload();
  assert.equal(shown(), requests[3].url);
});

test('a title without a picture, or whose picture fails, never keeps the one of the title before it', async () => {
  const { kp, C, art, requests, shown } = harness();
  kp.app = { info: async (_, id) => ({ info: id === 1 ? { backdrop_path: '1.jpg' } : {} }) };
  const open = async (id, poster) => { C.titleArt(art, 'vod', { id }, poster, () => true); await Promise.resolve(); };
  await open(1, '');
  requests[0].onload();
  assert.equal(shown(), '1.jpg');
  await open(2, '');
  assert.equal(shown(), '', 'no picture at all');
  await open(1, '');
  requests[1].onload();
  await open(3, 'broken.jpg');
  assert.equal(shown(), '1.jpg', 'until the next one is in or has failed');
  requests[2].onerror();
  assert.equal(shown(), '');
  await open(1, '');
  requests[3].onload();
  kp.app.info = async () => ({});
  await open(1, '');
  assert.equal(shown(), '1.jpg', 'its own picture stays when the panel does not answer');
});

test('opening a sheet carries the matching layer and projection before paint, then only sharpens it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { kp, C, art, requests } = harness();
  kp.app = { info: async () => ({ info: { backdrop_path: 'https://image.tmdb.org/t/p/original/x.jpg' } }) };
  const from = { querySelector: () => art.parentNode }, it = { id: 21 };
  const target = harness().art, to = { querySelector: s => s === '.backdrop' ? target.parentNode : target };
  C.titleArt(art, 'vod', it, '', () => true);
  await Promise.resolve();
  requests[0].onload();
  C.cancelArt(art);
  C.carryArt(from, to, 'series', it);
  C.carryArt(from, to, 'vod', { id: 22 });
  assert.equal(target.parentNode.kpSlots, undefined, 'no neighbour or cross-type flash');
  C.carryArt(from, to, 'vod', { id: '21' });
  assert.match(target.style.backgroundImage, /w1280/);
  assert.match(target.parentNode.kpSlots[0].amb.className, /proj shown/);
  C.titleArt(target, 'vod', it, '', () => true);
  await Promise.resolve();
  assert.equal(requests.length, 1, 'no new preview');
  t.mock.timers.tick(220);
  assert.equal(requests.length, 2);
  requests[1].onload();
  assert.match(target.parentNode.kpSlots[1].url, /w1920/);
  const next = harness().art;
  C.carryArt(to, { querySelector: () => next }, 'vod', it);
  C.titleArt(next, 'vod', it, '', () => true);
  await Promise.resolve();
  t.mock.timers.tick(300);
  assert.match(next.style.backgroundImage, /w1920/);
  assert.equal(requests.length, 2, 'no extra Image for a fully resolved background');
});

test('ongoing preview never transfers the previous title to a newly opened sheet', async () => {
  const { kp, C, art, requests } = harness();
  kp.app = { info: async (_, id) => ({ info: { backdrop_path: id + '.jpg' } }) };
  C.titleArt(art, 'series', { id: 1 }, '', () => true);
  await Promise.resolve();
  requests[0].onload();
  C.titleArt(art, 'series', { id: 2 }, '', () => true);
  await Promise.resolve();
  C.cancelArt(art);
  const to = harness().art;
  C.carryArt({ querySelector: () => art.parentNode }, { querySelector: () => to }, 'series', { id: 2 });
  assert.equal(to.parentNode.kpSlots, undefined);
});

test('the panel backdrop is available before a slow TMDB match, sharing the same request', async () => {
  let calls = 0, match;
  const kp = load(['xtream.js', 'app.js'], {
    localStorage: { getItem: () => JSON.stringify({ user: true, resolved: true }) },
    document: { addEventListener() {} },
    fetch: async () => { calls++; return { ok: true, json: async () => ({ info: { name: 'Film', backdrop_path: 'test.jpg' } }) }; }
  });
  kp.fmt = { title: title => ({ title }) };
  kp.tmdb = { enabled: () => true, find: () => new Promise(ok => { match = ok; }) };
  const full = kp.app.info('vod', 1);
  const raw = await kp.app.info('vod', 1, true);
  assert.equal(raw.info.backdrop_path, 'test.jpg');
  assert.equal(raw.info.tmdb, undefined);
  match(56);
  assert.equal((await full).info.tmdb, 56);
  assert.equal(calls, 1);
});
