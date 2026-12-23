import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// Only the elements used by the fiche, the episode window and the real remote picker.
class Element {
  style = {};
  children = [];
  nodes = {};
  isConnected = true;
  classList = {
    add() {}, remove() {},
    toggle: (cls, value) => { if (cls === 'focus') this.focused = value; }
  };
  appendChild(child) { this.children.push(child); child.parentNode = this; }
  removeChild(child) { this.children.splice(this.children.indexOf(child), 1); }
  insertBefore(child) { this.children.unshift(child); }
  querySelector(sel) {
    if (sel === 'img') return null;
    return this.nodes[sel] ||= new Element();
  }
  querySelectorAll(sel) { return sel === '.btn' ? this.children : []; }
  set innerHTML(html) {
    this.html = html;
    this.children = [];
    if (html.includes('spick-l"')) this.children = [new Element(), new Element()];
    if (html.startsWith('<span class="thumb')) {
      this.firstElementChild = new Element();
      this.nodes['.epp'] = { textContent: html.match(/class="c2 epp">([^<]*)/)[1], clientHeight: 10, scrollHeight: 20 };
    }
    for (const _ of html.matchAll(/<button /g)) this.appendChild(new Element());
  }
}

const settle = () => new Promise(resolve => setImmediate(resolve));
function setup({ resume = [], hideSpoilers = false } = {}) {
  let resolve;
  const info = new Promise(done => { resolve = done; });
  const plays = [], changes = [], reads = [];
  const K = load(['fmt.js', 'icons.js', 'lang.js', 'series-progress.js', 'xtream.js', 'catalog-lib.js',
    'catalog-rows.js', 'synopsis.js', 'scroll.js', 'screens/serie.js'], {
    KP: { screens: {} }, document: { createElement: () => new Element() },
    requestAnimationFrame: () => 1, cancelAnimationFrame() {}
  });
  K.app = {
    settings: () => ({ hideSpoilers }), clock() {}, esc: String, load() {}, toast() {}, back() {},
    info: () => info, push: (screen, item) => plays.push(item),
    focus: (nodes, index) => nodes.forEach((node, i) => { node.focused = index === i; })
  };
  K.db = { favs: { has: async () => false, toggle: async x => changes.push(x) }, resume: { recent: async () => resume } };
  K.trailer = { available: () => false };
  Object.assign(K.catlib, { titleArt() {}, titleLogo() {}, cancelArt() {}, versions: async () => [] });
  Object.assign(K.glassCat, { skel() {} });
  K.sheetExtras = () => ({ load() {}, has: () => false });
  K.synopsis.open = (root, label, title, text) => { reads.push(text); return { key: () => false }; };
  const view = K.screens.serie({ id: 7, name: 'Série' }), node = sel => view.el.querySelector(sel);
  view.enter();
  function key(...acts) { for (const act of acts) { view.key(act); view.release(act); } }
  return {
    view, node, key, plays, changes, reads, db: K.db,
    load: async episodes => { resolve({ episodes }); await settle(); },
    picker: () => view.el.children[0].querySelector('.spick-list').children.find(b => b.focused).children
  };
}
const episodes = (n, start = 1) => Array.from({ length: n }, (_, j) => ({
  episode_num: start + j, id: 4000 + start + j, container_extension: 'mkv', title: 'Secret ' + (start + j),
  info: { movie_image: 'preview.jpg', plot: 'Résumé ' + (start + j) }
}));

test('rapid OK on loading series plays once with the saved position and never toggles a favourite', async () => {
  const q = setup({ resume: [{ seriesId: '7', type: 'episode', id: '4273', pos: 1440000, dur: 3000000 }] });
  q.key('enter', 'enter');
  assert.deepEqual(q.plays, []);
  await q.load({ 1: episodes(300) });
  assert.deepEqual(q.changes, []);
  assert.deepEqual(q.plays.map(p => [p.id, p.start, p.ext]), [[4273, 1440000, 'mkv']]);
  assert.equal(q.node('.ep-position').textContent, '273 / 300');
});

test('moving, leaving or getting an empty series cancels early OK without falling through to a favourite', async () => {
  for (const mode of ['move', 'leave', 'empty']) {
    const q = setup();
    q.key('enter');
    if (mode === 'move') q.key('right');
    if (mode === 'leave') q.view.leave();
    await q.load({ 1: episodes(mode === 'empty' ? 0 : 20) });
    if (mode === 'empty') q.key('enter');
    assert.deepEqual(q.plays, []);
    assert.deepEqual(q.changes, []);
  }
});

test('return from playback waits for the current position and cancels pending play on a read error', async () => {
  const q = setup();
  await q.load({ 1: episodes(30) });
  q.view.leave();
  const next = Promise.withResolvers();
  q.db.resume.recent = () => next.promise;
  q.view.enter();
  q.key('enter');
  assert.deepEqual(q.plays, []);
  next.resolve([{ type: 'episode', seriesId: 7, id: 4018, pos: 300000, dur: 3000000 }]);
  await settle();
  assert.deepEqual(q.plays.map(p => [p.id, p.start]), [[4018, 300000]]);
  q.view.leave();
  q.db.resume.recent = async () => { throw new Error('read failed'); };
  q.view.enter();
  q.key('enter');
  await settle();
  assert.equal(q.plays.length, 1);
});

test('jump through ranges and back, keep spoilers hidden, then play the chosen episode', async () => {
  const q = setup({ hideSpoilers: true });
  await q.load({ 1: episodes(300) });
  q.key('right', 'enter', 'down', 'enter', 'back');
  assert.equal(q.picker()[0].textContent, 'Épisodes 101 à 200');
  q.key('down', 'enter', 'down', 'enter', 'down', 'down');
  assert.equal(q.picker()[0].textContent, 'Épisode 213');
  assert.equal(q.picker()[1].textContent, '');
  q.key('enter');
  assert.equal(q.node('.ep-position').textContent, '213 / 300');
  assert.deepEqual(q.plays, []);
  const cards = q.node('.eprow').children;
  assert.equal(cards.length, 8);
  for (const card of cards) {
    assert.doesNotMatch(card.html, /Secret|Résumé/);
    assert.equal(card.firstElementChild.children.length, 0);
  }
  q.key('enter');
  assert.equal(q.plays[0].id, 4213);
});

test('rapid movement keeps eight cards and the correct synopsis, including a change of season before the timer', async () => {
  const q = setup();
  await q.load({ 1: episodes(300), 2: [], 3: episodes(5, 401) });
  q.key('down', 'down');
  const cards = q.node('.eprow').children.slice();
  q.key(...Array(310).fill('right'), 'left', 'down', 'enter');
  assert.equal(q.node('.ep-position').textContent, '299 / 300');
  assert.equal(q.node('.eprow').children.length, 8);
  assert.ok(cards.every((card, i) => card === q.node('.eprow').children[i]));
  assert.deepEqual(q.reads, ['Résumé 299']);
  q.key('back', 'up', 'up', 'right', 'down', 'right', 'enter');
  assert.equal(q.node('.eprow').children.length, 5);
  assert.equal(q.node('.ep-position').hidden, true);
  assert.equal(q.plays[0].id, 4402);
});

test('held OK on a season offers the jump with actual, non-contiguous episode numbers', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const q = setup();
  await q.load({ 1: episodes(2), 3: [...episodes(10), ...episodes(3, 35)] });
  q.key('down', 'right');
  q.view.key('enter');
  t.mock.timers.tick(650);
  q.view.release('enter');
  q.key('down', 'enter', 'down', 'enter');
  assert.equal(q.picker()[0].textContent, 'Épisode 35');
  q.key('down', 'enter', 'enter');
  assert.equal(q.plays[0].id, 4036);
  assert.equal(q.node('.ep-position').textContent, '12 / 13');
});

test('held arrows with no intermediate frames still land on the exact episode at release', async () => {
  const q = setup();
  await q.load({ 1: episodes(500) });
  q.key('down', 'down');
  for (let i = 0; i < 245; i++) {
    q.view.scroll.press('right', { repeat: i > 0 });
    q.view.key('right');
  }
  q.view.scroll.release('right');
  assert.equal(q.node('.ep-position').textContent, '246 / 500');
  q.key('enter');
  assert.equal(q.plays[0].id, 4246);
});
