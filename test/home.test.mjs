import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const tick = () => new Promise(resolve => setImmediate(resolve));
const settle = async () => { for (let i = 0; i < 20; i++) await tick(); };

// home.js on a page of fakes: one node per selector, one child per <button> or .slot written in it.
function home(state) {
  function node() {
    const kids = {}, cls = new Set();
    let html = '';
    return {
      hidden: false, style: {}, textContent: '', offsetHeight: 50, children: [], firstChild: { nodeValue: '' }, isConnected: true, cls,
      classList: { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) },
      get innerHTML() { return html; },
      set innerHTML(v) { html = v; this.children = (v.match(/<button|class="slot"/g) || []).map(node); },
      querySelector(s) { return kids[s] || (kids[s] = node()); },
      querySelectorAll(s) { return s === '.acts .btn' ? (kids[s] || (kids[s] = [node(), node(), node()])) : []; },
      appendChild() {}
    };
  }
  const seen = { zone: '', opened: [], infos: 0 };
  const KP = load(['fmt.js', 'screens/home.js'], { document: { createElement: node }, AbortController, KP: { screens: {}, icons: {} } });
  const row = () => { let l = []; return { el: node(), set(x) { l = x; }, has: () => l.length > 0, focused: () => l[0], paint() {}, key: act => (act === 'up' ? false : act) }; };
  let title = 0;
  KP.posterRow = row;
  KP.glassCat = { skel() {}, skelRow: () => '', empty: () => '' };
  KP.scroll = { create: () => ({ draw: f => f(), preview: f => f(), snap() {}, held: () => false }) };
  KP.ui = { rise() {} };
  KP.tmdb = { enabled: () => false };
  KP.liveEpg = { offsetMs: () => 0, onAir: () => null };
  KP.catmenu = (el, name, rows) => { rows[1].run(); return { key: () => false, close() {} }; };
  KP.app = {
    esc: String, settings: () => ({ rotate: false }), clock: () => () => {}, toast() {}, load: () => state.recent || [], push: (name) => seen.opened.push(name),
    focus(list, i) { if (i >= 0) seen.zone = list; },
    rail: () => ({ html: '', key: act => (act === 'right' ? 'leave' : true), paint(el, on) { if (on) seen.zone = 'rail'; } }),
    info: async () => { seen.infos++; return { info: { plot: 'Résumé' } }; }
  };
  KP.catlib = {
    hiddenCats: () => ({}), without: l => l, onePerWork: l => l, watched: () => ({}), isWatched: () => false, seenLast: l => l, year: () => '',
    thumb: String, langTag: () => '', langChip: () => '', rateChip: () => '', prog: () => '', TICK: '', ROW_KEEP: 20, titleArt() {}, cancelArt() {},
    titleLogo(h1, type, it, name) { h1.textContent = name; title++; }, homeRows: async () => ({ top: [], decades: [] }),
    holdOk: (tap, held) => ({ held: () => false, press: () => (state.held ? held() : tap()), release() {} })
  };
  KP.db = {
    resume: { recent: async () => state.resumes.slice(), remove: async () => { state.resumes = []; } },
    favs: { list: async () => [], has: async () => false }, getCats: async () => [{ id: '1', name: 'Nouveautés' }], getItems: async () => state.items
  };
  const page = KP.screens.home({});
  return { page, seen, titles: () => title, at: () => (typeof seen.zone === 'string' ? seen.zone : seen.zone === page.el.querySelectorAll('.acts .btn') ? 'acts' : seen.zone[0] ? 'cards' : 'nothing') };
}
const film = i => ({ id: i, name: 'Film ' + i, added: i }), seen = i => ({ type: 'vod', id: i, name: 'Film ' + i, pos: 1, dur: 9 });

test('an empty home category with Reprendre: the rail can be left, and the focus never stays on what is gone', async () => {
  for (const way of ['removed', 'finished']) {
    const state = { items: [], resumes: [seen(1)] }, { page, seen: s, at } = home(state);
    page.enter();
    await settle();
    assert.equal(at(), 'rail');
    page.key('right');
    assert.equal(at(), 'cards');
    page.key('up');
    assert.equal(at(), 'cards', 'no featured title to go up to');
    if (way === 'removed') { state.held = true; page.key('enter'); } else { page.leave(); state.resumes = []; page.enter(); }
    await settle();
    assert.equal(at(), 'rail', way);
    page.key('right');
    page.key('enter');
    assert.equal(at(), 'rail');
    assert.deepEqual(s.opened, []);
    page.leave();
  }
});

test('coming back paints the featured title again; the rail opened from the rows leaves the page where it is', async () => {
  const { page, seen: s, titles } = home({ items: [film(1), film(2)], resumes: [], recent: [{ id: 9, name: 'Chaîne' }] });
  page.enter();
  await settle();
  page.leave();
  const before = titles();
  page.enter();
  await settle();
  await new Promise(ok => setTimeout(ok, 5));
  assert.ok(titles() > before);
  page.key('down');
  page.key('down');
  assert.equal(page.el.cls.has('scrolled'), true);
  page.key('left');
  assert.equal(s.zone, 'rail');
  assert.equal(page.el.cls.has('scrolled'), true);
  page.leave();
});
