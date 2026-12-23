import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

// catalog.js with the real sort and language rules, on a page of fakes: one node per selector.
async function catalog(saved = {}) {
  function node() {
    const kids = {}, cls = new Set();
    let html = '';
    return {
      style: {}, textContent: '', offsetLeft: 0, children: [], isConnected: true, firstElementChild: null, cls,
      classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) },
      get innerHTML() { return html; },
      set innerHTML(v) { html = v; this.children = (v.match(/<button/g) || []).map(node); },
      querySelector(s) { return kids[s] || (kids[s] = node()); },
      querySelectorAll(s) { return kids[s] || (kids[s] = (html.match(/kp-seg-item/g) || []).map(node)); },
      setAttribute() {}, appendChild(c) { c.parentNode = this; }, remove() {}
    };
  }
  const KP = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js', 'screens/catalog.js'], { document: { createElement: node }, KP: { screens: {}, icons: {} } });
  const choice = {}, seen = { rail: false, reads: 0 };
  KP.ui = { seg: (el, i) => { el.at = i; } };
  KP.scroll = { create: () => ({ draw: (f) => f(), preview() {}, snap() {}, held: () => false, fast: () => false }) };
  KP.glassCat = { skel() {}, empty: (i, title) => title };
  KP.genres = { MANGA: { id: 'manga' }, withManga: (t, l) => l };
  KP.app = {
    esc: String, position: () => choice, settings: () => ({ langs: ['fr', 'en'] }), clock: () => () => {}, info: () => new Promise(() => {}),
    load: (k) => saved[k], save: (k, v) => { saved[k] = plain(v); },
    focus(list, i) { for (let k = 0; k < list.length; k++) list[k].classList.toggle('focus', k === i); },
    rail: () => ({ html: '', key: (act) => (act === 'right' ? 'leave' : true), paint(el, on) { seen.rail = on; } })
  };
  Object.assign(KP.catlib, { hiddenCats: () => ({}), without: (l) => l, orderCats: (t, l) => l, onePerWork: (l) => l, watched: () => ({}), genreItems: () => null, titleArt() {}, cancelArt() {}, thumb: String });
  KP.db = {
    getCats: async () => [{ id: '1', name: 'Action' }],
    getItems: async () => { seen.reads++; return [
      { id: 1, name: 'FR - Zorro (1998)', rating: 5, added: 3 }, { id: 2, name: 'EN - Alien (1979)', rating: 9, added: 2 }, { id: 3, name: 'FR - Brazil (1985)', rating: 7, added: 1 }]; }
  };
  const page = KP.screens.catalog({ type: 'vod' }), $ = (s) => page.el.querySelector(s);
  const bar = page.el.querySelectorAll('.sortbar .kp-seg-item');
  page.enter();
  await wait(5);
  return {
    page, saved, seen, press: (...keys) => keys.forEach((k) => page.key(k)),
    focus: () => bar.findIndex((b) => b.cls.has('focus')), chosen: () => [$('.langseg').at, $('.sortseg:not(.langseg)').at],
    first: () => $('.peek h2').textContent, bar
  };
}
// Bar order: 0 Toutes, 1 VF, 2 EN, 3 Récent, 4 A-Z, 5 Année, 6 Note.

test('the bar: ◀ ▶ cross from the sorts to the languages without choosing anything', async () => {
  const c = await catalog({ catSort: { vod: 'year' } });
  assert.equal(c.bar.length, 7);
  c.press('up', 'up');
  assert.equal(c.focus(), 5, 'first on the sort in use');
  c.press('left', 'left', 'left', 'left');
  assert.equal(c.focus(), 1);
  await wait(90);
  assert.deepEqual(c.chosen(), [0, 2]);
  assert.deepEqual(c.saved, { catSort: { vod: 'year' } });
  c.press('enter');
  await wait(90);
  assert.deepEqual(c.chosen(), [1, 2], 'VF, still by year');
  assert.deepEqual(c.saved, { catSort: { vod: 'year' }, catLang: { vod: 'VF' } });
  assert.equal(c.first(), 'Zorro', 'the newest film in VF');
  c.press('right', 'right', 'right', 'right', 'right', 'right', 'right');
  assert.equal(c.focus(), 6, 'stops on the last one');
  c.press('enter');
  await wait(90);
  assert.deepEqual(c.chosen(), [1, 3]);
  assert.equal(c.first(), 'Brazil', 'the best rated in VF, not Alien');
  c.press('left', 'left', 'left', 'enter');
  await wait(90);
  assert.deepEqual(c.chosen(), [1, 0], 'Récent, the first one after the languages');
  c.page.leave();
});

test('the bar: two quick choices both count, OK on the choice in use keeps the place, down and up come back', async () => {
  const c = await catalog();
  c.press('up', 'up', 'right', 'enter', 'left', 'left', 'enter');
  await wait(90);
  assert.deepEqual(c.saved, { catSort: { vod: 'az' }, catLang: { vod: 'EN' } });
  assert.equal(c.first(), 'Alien');
  c.press('left', 'left', 'enter');
  await wait(90);
  c.press('down', 'down', 'right');
  assert.equal(c.first(), 'Brazil');
  c.press('up', 'up');
  assert.equal(c.focus(), 0, 'where it was left');
  c.press('enter');
  await wait(90);
  assert.equal(c.first(), 'Brazil');
  c.press('left');
  assert.equal(c.seen.rail, true);
  assert.equal(c.focus(), -1);
  c.page.leave();
});

test('the bar: leaving right after a choice, the return shows it', async () => {
  const c = await catalog();
  c.press('up', 'up', 'right', 'right', 'right', 'enter');
  c.page.leave();
  await wait(90);
  assert.equal(c.seen.reads, 1);
  c.page.enter();
  await wait(5);
  assert.equal(c.seen.reads, 2);
  c.press('down', 'down', 'back');
  assert.equal(c.first(), 'Alien', 'sorted by rating');
  c.page.leave();
});
