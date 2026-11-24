// Liquid Glass catalog helpers: poster tint maths, resume bar markup, the sort list behind the segmented control.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const KP = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js']);
const C = KP.catlib;

// n pixels of one RGBA colour.
const fill = (rgba, n = 216) => { const a = []; for (let i = 0; i < n; i++) a.push(...rgba); return a; };
const hue = ([r, g, b]) => {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  const h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return h * 60;
};
const light = ([r, g, b]) => (Math.max(r, g, b) + Math.min(r, g, b)) / 510;

test('tintOf: a saturated poster gives its hue at a fixed lightness', () => {
  const red = plain(C.tintOf(fill([200, 30, 60, 255])));
  assert.ok(hue(red) > 340 || hue(red) < 5, 'crimson stays crimson: ' + red);
  assert.ok(Math.abs(light(red) - 0.5) < 0.01);
  const navy = plain(C.tintOf(fill([20, 30, 90, 255])));
  assert.ok(hue(navy) > 220 && hue(navy) < 240, 'navy stays blue: ' + navy);
  assert.ok(Math.abs(light(navy) - 0.5) < 0.01, 'a dark poster still gives a visible tint');
});

test('tintOf: saturation is capped, so a neon poster stays discreet', () => {
  const t = plain(C.tintOf(fill([0, 255, 0, 255])));
  const s = (Math.max(...t) - Math.min(...t)) / 255;
  assert.ok(s <= 0.71, 'capped at 0.7: ' + s);
});

test('tintOf: grey, black, blank or transparent posters give null (the fiche keeps its halos)', () => {
  assert.equal(C.tintOf(fill([128, 128, 128, 255])), null);
  assert.equal(C.tintOf(fill([5, 0, 10, 255])), null, 'near-black is ignored');
  assert.equal(C.tintOf(fill([200, 30, 60, 0])), null, 'transparent pixels are skipped');
  assert.equal(C.tintOf([]), null);
});

test('tintOf: colour wins over a large grey area', () => {
  const px = fill([120, 120, 120, 255], 200).concat(fill([30, 160, 60, 255], 16));
  const t = plain(C.tintOf(px));
  assert.ok(hue(t) > 120 && hue(t) < 150, 'green patch gives the tint: ' + t);
});

test('prog: the bar is pre-filled and clamped', () => {
  assert.match(C.prog(30, 120), /class="kp-prog"><i style="transform:scaleX\(0\.25\)"><\/i>/);
  assert.match(C.prog(500, 100), /scaleX\(1\)/);
  assert.match(C.prog(10, 0), /scaleX\(0\)/, 'no duration: empty bar');
  assert.match(C.prog(-5, 100), /scaleX\(0\)/);
});

test('sorts: four choices, one segmented control', () => {
  assert.deepEqual(plain(C.sorts).map((s) => s[0]), ['recent', 'az', 'year', 'rating']);
});

test('posterTint: no URL resolves null without touching the DOM', async () => {
  assert.equal(await C.posterTint(''), null);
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
function fakeDom({ fails = false, tainted = false } = {}) {
  const made = [];
  class Image { constructor() { made.push(this); } set src(u) { this.u = u; setTimeout(() => (fails ? this.onerror() : this.onload()), 5); } }
  const document = { createElement: () => ({ getContext: () => ({
    drawImage() {}, getImageData() { if (tainted) throw new Error('SecurityError'); return { data: fill([200, 30, 60, 255]) }; } }) }) };
  return { made, KP: load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js'], { Image, document }) };
}

test('posterTint: one sample per URL, the promise is shared while it flies', async () => {
  const { made, KP } = fakeDom();
  const a = KP.catlib.posterTint('http://h/p.jpg'), b = KP.catlib.posterTint('http://h/p.jpg');
  assert.equal(a, b);
  assert.equal(made.length, 1);
  assert.equal(made[0].crossOrigin, 'anonymous');
  assert.ok(plain(await a), 'a CORS poster gives a tint');
  await KP.catlib.posterTint('http://h/p.jpg');
  assert.equal(made.length, 1, 'no second load once resolved');
});

test('posterTint: a host without CORS or a tainted canvas resolves null, never rejects', async () => {
  assert.equal(await fakeDom({ fails: true }).KP.catlib.posterTint('http://nocors/p.jpg'), null);
  assert.equal(await fakeDom({ tainted: true }).KP.catlib.posterTint('http://h/p.jpg'), null);
});
