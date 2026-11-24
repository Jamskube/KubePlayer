import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const { liveCustom: C } = load(['live-custom.js']);
const chans = [{ id: 1, name: 'Un' }, { id: 2, name: 'Deux' }, { id: 3, name: 'Trois' }, { id: 4, name: 'Quatre' }];
const ids = (l) => plain(l.map((c) => c.id));

test('norm: any stored value gives the full shape', () => {
  const empty = { groups: [], pinned: [], hidden: [], names: {} };
  for (const raw of [null, undefined, 'x', 3, [], {}]) assert.deepEqual(plain(C.norm(raw)), empty);
  assert.deepEqual(plain(C.norm({ groups: [{ name: 'Sport' }, null, { ids: [1] }], pinned: 'x' })),
    { groups: [{ name: 'Sport', ids: [] }], pinned: [], hidden: [], names: {} });
});

test('view: hidden dropped, pinned first only with pinTop, names applied on copies', () => {
  const c = C.norm({ pinned: [3, '4'], hidden: ['2'], names: { 1: 'Mon Un' } });
  assert.deepEqual(ids(C.view(chans, c, { pinTop: true })), [3, 4, 1]);
  assert.deepEqual(ids(C.view(chans, c, {})), [1, 3, 4]);
  const all = C.view(chans, c, { showHidden: true, pinTop: true });
  assert.deepEqual(ids(all), [3, 4, 1, 2]);
  assert.equal(all[3].hidden, true);
  assert.equal(all[0].pinned, true);
  assert.equal(all[2].name, 'Mon Un');
  assert.equal(chans[0].name, 'Un', 'the cached channel is untouched');
});

test('toggle, rename and groups', () => {
  const c = C.norm(null);
  c.pinned = C.toggle(c.pinned, 7);
  assert.deepEqual(plain(c.pinned), [7]);
  c.pinned = C.toggle(c.pinned, '7');
  assert.deepEqual(plain(c.pinned), []);
  C.rename(c, 2, '  TF Deux ');
  assert.equal(c.names[2], 'TF Deux');
  C.rename(c, 2, '   ');
  assert.equal(c.names[2], undefined);
  const g = C.group(c, 'Sport');
  assert.equal(C.group(c, 'sport'), g, 'same name, any case: same group');
  assert.equal(C.group(c, '  '), -1);
  C.addTo(c, g, 3); C.addTo(c, g, 1); C.addTo(c, g, 3);
  assert.deepEqual(plain(c.groups[g].ids), [3, 1]);
  C.removeFrom(c, g, '3');
  assert.deepEqual(plain(c.groups[g].ids), [1]);
  C.group(c, 'Info');
  C.dropGroup(c, 0);
  assert.deepEqual(plain(c.groups.map((x) => x.name)), ['Info']);
});
