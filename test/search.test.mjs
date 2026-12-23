import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const { search: S } = load(['search.js']);

test('normalize: case, accents, ligatures, spaces', () => {
  assert.equal(S.normalize('  Été   À  ÇA  '), 'ete a ca');
  assert.equal(S.normalize('Cœur Ænéide'), 'coeur aeneide');
  assert.equal(S.normalize(null), '');
  assert.equal(S.normalize('L’Arme fatale'), "l'arme fatale", 'the apostrophe of the keyboard finds the typographic one');
});

const items = [
  { id: 1, name: 'Ça Commence Aujourdhui', c: 'a' },
  { id: 2, name: 'Bel Été', c: 'a' },
  { id: 3, name: 'Été Indien', c: 'b' },
  { id: 4, name: 'Comète', c: 'b' },
  { id: 5, name: 'Façade', c: 'b' }
];
const index = S.buildIndex(items, 'c');

test('buildIndex rows are [norm, id, catId]', () => {
  assert.deepEqual(plain(index[0]), ['ca commence aujourdhui', 1, 'a']);
});

test('find: accent-free queries match, prefix before word start before inner', () => {
  assert.deepEqual(plain(S.find(index, 'ete')), [3, 2, 4]);
  assert.deepEqual(plain(S.find(index, 'ÇA')), [1, 5]);
  assert.deepEqual(plain(S.find(index, 'ca')), [1, 5]);
  assert.deepEqual(plain(S.find(index, 'xyz')), []);
});

test('find: under 2 chars returns nothing, limit applies, duplicates collapse', () => {
  assert.deepEqual(plain(S.find(index, 'e')), []);
  assert.deepEqual(plain(S.find(index, ' e ')), []);
  const big = S.buildIndex(Array.from({ length: 200 }, (_, i) => ({ id: i % 150, name: 'Chaîne ' + i, c: 'x' })), 'c');
  assert.equal(S.find(big, 'chaine').length, 50);
  assert.equal(S.find(big, 'chaine', 500).length, 150);
});

test('abbreviated words and spaced initials stay in order after full matches', () => {
  const idx = S.buildIndex([{ id: 1, name: 'Le Seigneur des anneaux' }, { id: 2, name: 'Se An' },
    { id: 3, name: 'Anneaux secrets' }, { id: 4, name: 'Secret ange' }], 'c');
  assert.deepEqual(plain(S.find(idx, 'sé an')), [2, 1, 4]);
  assert.deepEqual(plain(S.find(idx, 'l s a')), [1]);
  assert.deepEqual(plain(S.find(idx, 'se an', 2)), [2, 1]);
  assert.deepEqual(plain(S.find(idx, 'se se')), []);
});
