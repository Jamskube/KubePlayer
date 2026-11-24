// System builder, glass pass: which Réglages rows become a segmented control, and what ◀ ▶ OK select in one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const S = load(['screens/settings.js'], { KP: { screens: {} } }).screens.settings;
const items = (...on) => on.map((o, i) => ({ text: 'i' + i, on: o }));

test('a choice of 2 to 4 items, each saying whether it is current, is a segmented row', () => {
  assert.equal(S.isSeg({ label: 'Taille', items: items(false, true, false) }), true);
  assert.equal(S.isSeg({ label: 'Type', items: items(true, false) }), true);
  assert.equal(S.isSeg({ label: 'Veille', items: items(false, false, true, false) }), true);
  assert.equal(S.isSeg({ label: 'Couleur', items: items(true, false, false, false, false, false) }), false, 'six colours stay buttons');
  assert.equal(S.isSeg({ label: 'Supprimer', items: [{ text: 'Supprimer', hold: true }] }), false, 'one action');
  assert.equal(S.isSeg({ label: 'Sauvegarde', items: [{ text: 'Exporter' }, { text: 'Restaurer', hold: true }] }), false, 'actions');
  assert.equal(S.isSeg({ label: 'Décalage', items: [{ text: '−30' }, { text: '0', on: true }, { text: '+30' }] }), false, 'steps around a value');
  assert.equal(S.isSeg({ label: 'Épisode suivant', sw: true, items: items(true) }), false, 'a switch');
  assert.equal(S.isSeg({ cats: true, items: items(true, false) }), false, 'a chip grid');
});

test('◀ ▶ pick the neighbour, ◀ on the first leaves the row, OK goes round', () => {
  const three = items(false, true, false);
  assert.equal(S.segPick(three, 'left'), 0);
  assert.equal(S.segPick(three, 'right'), 2);
  assert.equal(S.segPick(three, 'enter'), 2);
  assert.equal(S.segPick(three, 'up'), null);
  assert.equal(S.segPick(items(true, false), 'left'), -1);
  assert.equal(S.segPick(items(false, true), 'right'), null, 'nothing past the last');
  assert.equal(S.segPick(items(false, true), 'enter'), 0, 'round to the first');
  assert.equal(S.segPick(items(false, false), 'right'), 0, 'no current value: the first');
});

test('controls: a switch, a segmented control, or buttons with the hold markup', () => {
  const esc = (s) => String(s).replace(/</g, '&lt;');
  assert.match(S.controlHtml({ sw: true, items: items(true) }, esc), /^<button class="kp-switch"/);
  const seg = S.controlHtml({ label: 'Fond', items: [{ text: 'Aucun', on: false }, { text: '<b>', on: true }] }, esc);
  assert.equal((seg.match(/kp-seg-item/g) || []).length, 2);
  assert.match(seg, /kp-seg-thumb/);
  assert.match(seg, /&lt;b>/);
  const hold = S.controlHtml({ label: 'Supprimer ce profil', items: [{ text: 'Supprimer', hold: true }] }, esc);
  assert.match(hold, /<button class="seg kp-hold"><i><\/i><span>Supprimer<\/span><\/button>/);
});
