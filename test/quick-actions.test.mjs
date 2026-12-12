import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
const film = { id: 21, name: 'Sport', ext: 'mkv', tmdb: '123' };
const resume = { pos: 1440000, dur: 3600000 };

// Use the actual screens and keyboard. Only the screen's DOM, app navigation and data sources are stubs.
function setup() {
  const nodes = {}, pushed = [], store = {}, marker = {}, info = Promise.withResolvers();
  const node = selector => nodes[selector] ||= {
    children: [], style: {}, isConnected: true, classList: { toggle() {}, contains() { return false; } },
    querySelector: node, querySelectorAll: () => [], addEventListener() {}
  };
  const K = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js', 'catalog-rows.js', 'live-custom.js',
    'xtream.js', 'screens/film.js', 'screens/search.js'], { KP: { screens: {} }, document: { createElement: node } });
  K.app = {
    esc: String, load: k => store[k], save: (k, v) => { store[k] = v; }, position: () => marker,
    push: (s, arg) => pushed.push([s, arg]), info: () => info.promise, settings: () => ({}),
    clock() {}, focus() {}, toast() {}, rail: () => ({ html: '', paint() {} })
  };
  K.db = { getIndex: async () => [], getBucket: async () => [film], resume: { find: async () => resume },
    favs: { has: async () => true, toggle: async () => false } };
  K.icons = {};
  K.ui = { prog() {} };
  K.sheetExtras = () => ({ rows: () => null, load() {} });
  K.trailer = { available: (id, trailer) => !!trailer };
  K.synopsis = { cut: () => false };
  K.tmdb = { enabled: () => false };
  K.liveEpg = { find: () => [], pool: () => [] };
  Object.assign(K.catlib, {
    titleArt() {}, cancelArt() {}, versions: async () => [],
    index: async type => type === 'vod' ? [['sport', 21, 1]] : []
  });
  return { K, node, pushed, info, store };
}

test('film: immediate OK from a favourite waits for its local resume and uses the synced format, independently of the panel', async () => {
  const { K, pushed } = setup();
  const state = Promise.withResolvers();
  K.db.resume.find = (id, it) => { assert.equal(it.tmdb, '123'); return state.promise; };
  const sheet = K.screens.film({ id: 21, name: 'Sport' });
  sheet.enter();
  sheet.key('enter');
  sheet.key('enter');
  await settle();
  assert.equal(pushed.length, 0);
  state.resolve(resume);
  await settle();
  assert.deepEqual(plain(pushed), [['watch', { kind: 'vod', id: 21, name: 'Sport', tmdb: '123', ext: 'mkv', start: 1440000 }]]);
});

test('film: focus stays on the heart while resume, trailer and versions appear', async () => {
  const { K, node, pushed, info } = setup();
  K.catlib.versions = async () => [{}, {}];
  const sheet = K.screens.film(film);
  sheet.enter();
  sheet.key('enter');
  sheet.key('right');
  await settle();
  assert.match(node('.acts').innerHTML, /Reprendre.*24:00/);
  assert.equal(node('.ahint').textContent, 'Retirer des favoris');
  info.resolve({ info: { youtube_trailer: 'demo' } });
  await settle();
  assert.match(node('.acts').innerHTML, /Bande-annonce.*Versions/);
  assert.equal(node('.ahint').textContent, 'Retirer des favoris');
  sheet.key('enter');
  await settle();
  assert.equal(node('.ahint').textContent, 'Ajouter aux favoris');
  assert.equal(pushed.length, 0);
  sheet.key('left'); sheet.key('left'); sheet.key('left'); sheet.key('enter');
  assert.equal(pushed[0][1].start, 0, 'only a deliberate restart plays from zero');
});

test('film: Back cancels the queued play even when the same sheet is mounted again', async () => {
  const { K, node, pushed } = setup();
  const first = Promise.withResolvers();
  K.db.resume.find = () => first.promise;
  const sheet = K.screens.film(film);
  sheet.enter();
  sheet.key('enter');
  await settle();
  sheet.leave();
  K.db.resume.find = async () => null;
  sheet.enter();
  await settle();
  first.resolve(resume);
  await settle();
  assert.match(node('.acts').innerHTML, /Regarder/);
  assert.equal(pushed.length, 0);
});

const keys = (screen, seq) => seq.split(' ').forEach(k => screen.key(k));
const typeSP = 'down down down enter up right right right enter';

test('search: sp → spr, right and OK before refresh cannot open the sp hit or repeat the r', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { K, node, pushed, store } = setup();
  const search = K.screens.search();
  search.enter();
  keys(search, typeSP);
  t.mock.timers.tick(300);
  await settle();
  assert.match(node('.results').innerHTML, /Sport/);
  keys(search, 'right right enter right');
  await settle();
  search.key('enter');
  assert.equal(node('.q').textContent, 'spr');
  assert.doesNotMatch(node('.results').innerHTML, /Sport/);
  t.mock.timers.tick(300);
  await settle();
  assert.match(node('.results').innerHTML, /Aucun résultat/);
  assert.deepEqual(pushed, []);
  assert.equal(store.recentSearches, undefined);
  search.leave();
  search.enter();
  assert.match(node('.results').innerHTML, /Aucun résultat/);
});

test('search: an old lookup cannot replace a newer result, pending work restarts on Back, history controls restoration', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { K, node, pushed, store } = setup();
  const old = Promise.withResolvers();
  let first = true;
  K.catlib.item = () => {
    if (first) { first = false; return old.promise; }
    return Promise.resolve(film);
  };
  const search = K.screens.search();
  search.enter();
  keys(search, typeSP);
  t.mock.timers.tick(300);
  await settle();
  keys(search, 'right right enter');
  search.leave();
  search.enter();
  await settle();
  old.resolve(film);
  await settle();
  assert.match(node('.results').innerHTML, /Aucun résultat/);
  keys(search, 'back right');
  t.mock.timers.tick(300);
  await settle();
  search.key('enter');
  assert.deepEqual(pushed, [['film', film]]);
  search.leave();
  const restored = K.screens.search();
  restored.enter();
  await settle();
  assert.equal(node('.q').textContent, 'sp');
  restored.key('enter');
  assert.equal(node('.q').textContent, 'spr', 'the keyboard cursor was on r');
  restored.key('back');
  restored.leave();
  store.recentSearches = [];
  K.screens.search().enter();
  assert.equal(node('.q').textContent.trim(), '');
});
