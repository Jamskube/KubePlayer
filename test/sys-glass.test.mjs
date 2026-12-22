// System builder, glass pass: the row controls of Réglages and services (sys-controls.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const KP = load(['ui.js', 'sys-controls.js']);
const C = KP.sysControls;
const esc = (s) => String(s).replace(/</g, '&lt;');
const items = (...on) => on.map((o, i) => ({ text: 'i' + i, on: o }));

test('a segmented control only where the row asks for it', () => {
  const seg = C.controlHtml({ label: 'Fond', seg: true, items: [{ text: 'Aucun', on: false }, { text: '<b>', on: true }] }, esc);
  assert.equal((seg.match(/kp-seg-item/g) || []).length, 2);
  assert.match(seg, /kp-seg-thumb/);
  assert.match(seg, /&lt;b>/);
  // Same item shape without the flag (the six colours of a profile): plain buttons.
  const btns = C.controlHtml({ label: 'Couleur', items: items(true, false, false) }, esc);
  assert.doesNotMatch(btns, /kp-seg/);
  assert.equal((btns.match(/<button class="seg/g) || []).length, 3);
  assert.match(C.controlHtml({ sw: true, items: items(true) }, esc), /^<button class="kp-switch"/);
  assert.match(C.controlHtml({ label: 'Supprimer ce profil', items: [{ text: 'Supprimer', hold: true }] }, esc),
    /<button class="seg kp-hold"><i><\/i><span>Supprimer<\/span><\/button>/);
  // The action alone on its row (« effacer le journal ») takes the same fill: without it OK threw, then every key.
  assert.equal(C.button('btn', { text: '<b>', hold: true }, esc), '<button class="btn kp-hold"><i></i><span>&lt;b></span></button>');
  assert.equal(C.button('btn', { text: 'Ouvrir' }, esc), '<button class="btn">Ouvrir</button>');
  assert.ok(C.FOCUSABLE.includes('.kp-seg-item'), '◀ ▶ move through the items, not the whole control');
});

// Just enough DOM for settle(): classList, style, attributes, querySelector by class.
function node(cls, kids = []) {
  const set = new Set(cls.split(' '));
  return {
    kids, style: {}, attrs: {},
    classList: { toggle: (c, on) => (on ? set.add(c) : set.delete(c)), remove: (c) => set.delete(c), contains: (c) => set.has(c) },
    setAttribute(k, v) { this.attrs[k] = v; },
    querySelectorAll(sel) { const c = sel.slice(1); const out = []; (function walk(n) { for (const k of n.kids) { if (k.classList.contains(c)) out.push(k); walk(k); } })(this); return out; },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    get offsetWidth() { return 100; }
  };
}
const segBox = (n) => node('set', [node('kp-seg', [node('kp-seg-thumb'), ...Array.from({ length: n }, () => node('kp-seg-item'))])]);
const onItems = (box) => box.querySelectorAll('.kp-seg-item').map((it) => it.classList.contains('on'));

test('the thumb sits on the saved value, and is hidden when the value matches no item', () => {
  const a = segBox(3), b = segBox(2);
  C.settle([a, b], [{ label: 'A', seg: true, items: items(false, true, false) }, { label: 'B', seg: true, items: items(false, false) }], {});
  assert.deepEqual(onItems(a), [false, true, false]);
  assert.equal(a.querySelector('.kp-seg-thumb').style.transform, 'translateX(100%)');
  assert.equal(a.querySelector('.kp-seg-thumb').style.opacity, '');
  assert.deepEqual(onItems(b), [false, false], 'no item marked when the stored value is none of them');
  assert.equal(b.querySelector('.kp-seg-thumb').style.opacity, '0');
});

test('after OK the control ends on the new value (drawn from the old one first)', () => {
  const box = segBox(2), sw = node('set', [node('kp-switch')]);
  C.settle([box, sw], [{ label: 'Type', seg: true, items: items(false, true) }, { label: 'Auto', sw: true, items: [{ on: false }] }], { Type: 0, Auto: true });
  assert.deepEqual(onItems(box), [false, true]);
  assert.equal(box.querySelector('.kp-seg-thumb').style.transform, 'translateX(100%)');
  assert.equal(sw.querySelector('.kp-switch').classList.contains('on'), false);
  assert.equal(sw.querySelector('.kp-switch').attrs['aria-checked'], 'false');
});
