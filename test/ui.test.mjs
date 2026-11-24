// Glass foundation: pure parts of KP.ui (segment geometry, slider maths, marquee decision, hold timing and cancel).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

test('seg: every item takes the widest width, the thumb moves by whole items and stays in range', () => {
  const { ui } = load(['ui.js']);
  assert.deepEqual(plain(ui.segGeom([90, 140, 110], 0)), { w: 140, x: 0 });
  assert.deepEqual(plain(ui.segGeom([90, 140, 110], 2)), { w: 140, x: 280 });
  assert.equal(ui.segGeom([90, 140, 110], 7).x, 280, 'past the end: last item');
  assert.equal(ui.segGeom([90, 140, 110], -1).x, 0);
  assert.equal(ui.segGeom([], 0).w, 0, 'no items: nothing to size');
});

test('slider: knob position, fill from zero on a centred range, fill from the start otherwise', () => {
  const { ui } = load(['ui.js']);
  assert.deepEqual(plain(ui.sliderGeom(0, -5, 5)), { pos: 50, from: 50, width: 0 });
  assert.deepEqual(plain(ui.sliderGeom(2.5, -5, 5)), { pos: 75, from: 50, width: 25 });
  assert.deepEqual(plain(ui.sliderGeom(-5, -5, 5)), { pos: 0, from: 0, width: 50 });
  assert.equal(ui.sliderGeom(9, -5, 5).pos, 100, 'clamped');
  assert.deepEqual(plain(ui.sliderGeom(30, 0, 100)), { pos: 30, from: 0, width: 30 }, 'zero at the left end');
  assert.deepEqual(plain(ui.sliderGeom(30, 10, 50)), { pos: 50, from: 0, width: 50 }, 'zero below the range: fill from the start');
  assert.equal(ui.sliderGeom(3, 3, 3).pos, 0, 'empty range does not divide by zero');
});

test('marquee: runs only when the text overflows, longer text takes longer', () => {
  const { ui } = load(['ui.js']);
  assert.equal(ui.marqueeTime(300, 320), 0);
  assert.equal(ui.marqueeTime(321, 320), 0, 'one pixel of rounding is not an overflow');
  assert.ok(ui.marqueeTime(400, 320) >= 3);
  assert.ok(ui.marqueeTime(1400, 320) > ui.marqueeTime(700, 320));
});

function fakeHold() {
  const cls = new Set();
  return { classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), has: (c) => cls.has(c) }, firstElementChild: { style: {} } };
}

test('hold: done once after the full time; repeated keydowns and a finished hold do not restart it', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui } = load(['ui.js']);
  const el = fakeHold();
  let done = 0;
  ui.hold(el, 1200, () => done++);
  assert.ok(el.classList.has('holding'));
  assert.equal(el.firstElementChild.style.transitionDuration, '1200ms');
  t.mock.timers.tick(600);
  ui.hold(el, 1200, () => done++);                 // OK repeat on Tizen
  t.mock.timers.tick(599);
  assert.equal(done, 0);
  t.mock.timers.tick(1);
  assert.equal(done, 1);
  assert.ok(!el.classList.has('holding'), 'the fill rolls back after done');
  ui.hold(el, 1200, () => done++);                 // still held after done
  t.mock.timers.tick(5000);
  assert.equal(done, 1, 'a finished hold waits for the release');
  ui.release('enter');
  ui.hold(el, 1200, () => done++);
  t.mock.timers.tick(1200);
  assert.equal(done, 2, 'a new press after release starts again');
});

test('hold: release before the end cancels; other keys do not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui } = load(['ui.js']);
  const el = fakeHold();
  let done = 0;
  ui.hold(el, 1200, () => done++);
  t.mock.timers.tick(500);
  ui.release('down');
  assert.ok(el.classList.has('holding'), 'only OK released cancels');
  ui.release('enter');
  assert.ok(!el.classList.has('holding'));
  assert.equal(el.firstElementChild.style.transitionDuration, '', 'roll back with the CSS duration');
  t.mock.timers.tick(5000);
  assert.equal(done, 0);
  ui.release('enter');                             // a stray keyup is harmless
  const other = fakeHold();
  ui.hold(el, 1200, () => done++);
  ui.hold(other, 1200, () => done += 10);          // a second element takes over
  assert.ok(!el.classList.has('holding') && other.classList.has('holding'));
  t.mock.timers.tick(1200);
  assert.equal(done, 10);
});
