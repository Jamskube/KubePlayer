// Subtitle look: older settings still read, unknown values fall back, classes and box colour of the layer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const { subStyle: T } = load(['sub-style.js']);

test('norm: every field filled; the older three-field style and junk both read', () => {
  assert.deepEqual(plain(T.norm(null)), plain(T.DEF));
  const old = plain(T.norm({ size: 'L', bg: 'none', pos: 'raised' }));
  assert.equal(old.size, 'L');
  assert.equal(old.bg, 'none');
  assert.equal(old.pos, '8', 'the older Relevés is level 8');
  assert.equal(T.norm({ pos: 'bottom' }).pos, '4', 'the older En bas is level 4');
  assert.equal(T.norm({ pos: '9' }).pos, '4', 'past the last level: the default');
  assert.equal(old.color, 'white');
  const junk = plain(T.norm({ size: 'XXL', color: 'red', bgA: 75, font: 'serif' }));
  assert.equal(junk.size, 'M', 'unknown size');
  assert.equal(junk.color, 'white', 'unknown colour');
  assert.equal(junk.bgA, '75', 'a number where a string is stored is refused, the default is the same here');
  assert.equal(junk.font, 'serif');
});

test('step: next and previous choice, held at both ends; label', () => {
  assert.equal(T.step('size', 'M', 1), 'L');
  assert.equal(T.step('size', 'XL', 1), 'XL');
  assert.equal(T.step('size', 'XS', -1), 'XS');
  assert.equal(T.step('font', 'sans', 1, [['sans', 'Standard'], ['mono', 'Machine à écrire']]), 'mono', 'within the fonts the TV has');
  assert.equal(T.label('color', 'yellow'), 'Jaune');
});

test('classes and box colour follow the style', () => {
  assert.equal(T.classes({}), 'subs sz-M f-sans w-normal c-white e-shadow boxed');
  assert.equal(T.classes({ size: 'XL', font: 'mono', weight: 'bold', color: 'cyan', edge: 'outline', bg: 'none', pos: '8' }),
    'subs sz-XL f-mono w-bold c-cyan e-outline');
  assert.equal(T.bottom({}), 120, 'level 4, the former En bas');
  assert.equal(T.bottom({ pos: '0' }), 24);
  assert.equal(T.bottom({ pos: 'raised' }), 260);
  assert.equal(T.boxColor({ bgA: '40' }), 'rgba(0,0,0,0.4)');
  assert.equal(T.boxColor({ bgA: '100' }), 'rgba(0,0,0,1)');
});
