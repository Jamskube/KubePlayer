import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

test('section positions belong to a profile and catalogue, including writes from an old screen', () => {
  const kp = load(['app.js'], { document: { addEventListener() {} } });
  let id = 1;
  kp.profiles = { active: () => ({ id }) };
  kp.liveEpg = { clear() {} };
  const first = kp.app.position('vod');
  first.cat = 10;
  id = 2;
  assert.equal(kp.app.position('vod').cat, undefined);
  kp.app.position('vod').cat = 5;
  id = 1;
  assert.equal(kp.app.position('vod').cat, 10);
  assert.equal(kp.app.position('series').cat, undefined);
  kp.app.resetCatalog();
  first.cat = 20;
  assert.equal(kp.app.position('vod').cat, undefined);
  id = 2;
  assert.equal(kp.app.position('vod').cat, undefined);
});

function rowHarness() {
  const children = [], opened = [], formatted = [];
  const strip = {
    children, style: {},
    set innerHTML(s) { assert.equal(s, ''); children.length = 0; },
    get firstElementChild() { return children[0]; },
    get lastElementChild() { return children.at(-1); },
    insertAdjacentHTML(where, html) {
      const nodes = [...html.matchAll(/class="pt">([0-9]+)/g)].map(([, id]) => ({
        id: Number(id), style: {}, querySelector: () => null, classList: Object.assign(new Set(), { remove: Set.prototype.delete }),
        remove() { children.splice(children.indexOf(this), 1); }
      }));
      if (where === 'beforeend') children.push(...nodes);
      else children.unshift(...nodes);
    }
  };
  const root = { querySelector: s => s === '.strip' ? strip : {} };
  const kp = load(['catalog-rows.js'], { document: { createElement: () => root } });
  kp.app = { esc: String };
  kp.catlib = { rateChip: () => '' };
  const row = kp.posterRow('Favoris', ({ id }) => {
    formatted.push(id);
    return { id, title: String(id), run: () => opened.push(id) };
  });
  return { strip, children, row, formatted, opened };
}

test('a long favourites row formats only its window, retains overlapping nodes and follows the selected id', () => {
  const { strip, children, row, formatted, opened } = rowHarness();
  const list = Array.from({ length: 5000 }, (_, id) => ({ id, type: 'vod' }));
  row.set(list, null, { type: 'vod', id: '2500' });
  row.paint(true);
  assert.equal(formatted.length, 12);
  const middle = children.find(x => x.id === 2500);
  assert.ok(middle.classList.has('focus'));
  row.key('right');
  assert.ok(children.includes(middle));
  assert.equal(formatted.length, 13);
  assert.equal(children[0].style.marginLeft, (2501 - 6) * 208 + 'px');
  assert.equal(strip.style.transform, 'translateX(' + -(2501 - 4) * 208 + 'px)');
  row.key('left');
  assert.equal(children.find(x => x.classList.has('focus')), middle);
  for (let i = 0; i < 3000; i++) row.key('right', true);
  row.paint(true);
  row.key('enter');
  assert.deepEqual(opened, [4999]);
  assert.ok(children.length <= 12);
  assert.equal(children.at(-1).id, 4999);
  for (let i = 0; i < 5000; i++) row.key('left', true);
  row.paint(true);
  assert.equal(children[0].id, 0);
  assert.equal(row.key('left'), 'left');
  row.set([]);
  assert.equal(children.length, 0);
  assert.equal(row.focused(), undefined);
});
