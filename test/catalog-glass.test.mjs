// Liquid Glass catalog helpers: title logos, resume bar markup, the sort list behind the segmented control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const KP = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js']);
const C = KP.catlib;

// n pixels of one RGBA colour.
const fill = (rgba, n = 216) => { const a = []; for (let i = 0; i < n; i++) a.push(...rgba); return a; };
test('prog: the bar is pre-filled and clamped', () => {
  assert.match(C.prog(30, 120), /class="kp-prog"><i style="transform:scaleX\(0\.25\)"><\/i>/);
  assert.match(C.prog(500, 100), /scaleX\(1\)/);
  assert.match(C.prog(10, 0), /scaleX\(0\)/, 'no duration: empty bar');
  assert.match(C.prog(-5, 100), /scaleX\(0\)/);
});

test('sorts: four choices, one segmented control', () => {
  assert.deepEqual(plain(C.sorts).map((s) => s[0]), ['recent', 'az', 'year', 'rating']);
});

test('rating chips: source dimmed, whole score bright, for every label omdb.js and the fiches emit', () => {
  const R = load(['fmt.js', 'omdb.js', 'catalog-rows.js']);
  R.app = { esc: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;') };
  const labels = R.omdb.labels({ imdb: 7.8, rt: 93, mc: 80 }).concat(['TMDB ' + R.fmt.rating(7.4)]);
  assert.deepEqual(plain(labels.map(R.glassCat.rating)), [
    '<span class="rchip"><span>IMDb</span>7,8/10</span>',
    '<span class="rchip"><span>Rotten Tomatoes</span>93 %</span>', // omdb.js: no-break space before %
    '<span class="rchip"><span>Metacritic</span>80</span>',
    '<span class="rchip"><span>TMDB</span>' + R.fmt.rating(7.4) + '</span>'
  ]);
  assert.equal(R.glassCat.rating('Sans note'), '<span class="rchip">Sans note</span>');
});

// A fake Image that loads (or fails) on a later macrotask, and a canvas whose read may throw like a tainted one.
function logoDom({ fails = false, tainted = false, rgba = [240, 240, 240, 255], url = 'http://h/l.png' } = {}) {
  const timers = [];
  class Image { constructor() { this.width = 900; this.height = 300; } set src(u) { queueMicrotask(() => (fails ? this.onerror() : this.onload())); } }
  const document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData() { if (tainted) throw new Error('SecurityError'); return { data: fill(rgba) }; } }) }) };
  const K = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js'], { Image, document, setTimeout: (f) => timers.push(f), clearTimeout() {} });
  let calls = 0;
  K.app = { esc: String };
  const rises = [], img = {};
  K.ui = { rise: (el) => rises.push(el) };
  K.tmdb = { enabled: () => true, logo: async () => { calls++; return url; } };
  const h1 = { style: {}, textContent: '', innerHTML: '', querySelector: () => img };
  return { h1, img, rises, K, timers, calls: () => calls, show: async (id = 1, live = () => true) => { h1.innerHTML = ''; K.catlib.titleLogo(h1, 'vod', { tmdb: id }, 'Dune', live); await new Promise((r) => setImmediate(r)); return h1.innerHTML; } };
}

test('title logo: a light one replaces the name, sized by its proportions and asked once', async () => {
  const d = logoDom();
  assert.match(await d.show(), /alt="Dune" style="width:465px;height:155px"/);
  assert.equal(d.h1.style.opacity, '');
  await d.show();
  assert.equal(d.calls(), 1);
});

test('title logo: gone wrong once in place, the name comes back; two titles under one id each ask', async () => {
  const d = logoDom();
  await d.show();
  assert.equal(d.rises.length, 1, 'the held heading comes up when it shows');
  d.h1.textContent = '';
  d.img.onerror();
  assert.equal(d.h1.textContent, 'Dune');
  const stale = d.img.onerror;
  await d.show(2);
  d.h1.textContent = 'Autre';
  stale();
  assert.equal(d.h1.textContent, 'Autre', 'never on a newer title');
  assert.equal(d.calls(), 2);
  d.K.catlib.titleLogo(d.h1, 'vod', { tmdb: 1 }, 'Dune : première partie', () => true);
  assert.equal(d.calls(), 3);
});

test('title logo: dark, broken, tainted or absent, the name stays and shows', async () => {
  for (const o of [{ rgba: [10, 10, 10, 255] }, { rgba: [0, 0, 0, 0] }, { fails: true }, { tainted: true }, { url: '' }]) {
    const d = logoDom(o);
    assert.equal(await d.show(), '', JSON.stringify(o));
    assert.equal(d.h1.textContent, 'Dune');
    assert.equal(d.h1.style.opacity, '', 'never left invisible');
  }
});

test('title logo: past the wait the name is there to stay, and a title left behind changes nothing', async () => {
  const d = logoDom();
  const p = d.show();
  d.timers[0]();
  assert.equal(await p, '', 'too late: no swap under the eyes');
  assert.match(await d.show(), /title-logo/, 'ready for the next visit');
  assert.equal(await d.show(2, () => false), '');
});
