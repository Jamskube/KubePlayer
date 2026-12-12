import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

function harness() {
  let seq = 0, now = 0, settled = 0;
  const frames = new Map(), classes = new Set(), meter = { remove() { this.removed = true; } };
  const KP = load(['scroll.js'], {
    requestAnimationFrame(fn) { frames.set(++seq, fn); return seq; },
    cancelAnimationFrame(id) { frames.delete(id); },
    performance: { now: () => now },
    document: { createElement: () => meter, body: { appendChild() {} } }
  });
  const el = { classList: {
    add(...names) { names.forEach(n => classes.add(n)); },
    remove(...names) { names.forEach(n => classes.delete(n)); }
  } };
  const scroll = KP.scroll.create(el, () => settled++);
  function frame(dt = 16) {
    now += dt;
    for (const [k, fn] of [...frames]) if (frames.delete(k)) fn(now);
  }
  return { KP, el, frames, classes, scroll, frame, meter, settled: () => settled };
}

test('held arrows keep every step but draw once per frame and flush the last step on release', () => {
  const { scroll, frames, frame, classes, settled } = harness();
  const drawn = [];
  function key(i) { scroll.press('down', {}); scroll.draw(() => drawn.push(i)); }
  key(1);
  assert.deepEqual(drawn, [1]);
  for (let i = 2; i < 10; i++) key(i);
  assert.ok(classes.has('kp-rush') && scroll.fast());
  assert.equal(frames.size, 1);
  frame();
  assert.deepEqual(drawn, [1, 9]);
  key(10);
  scroll.release('left');
  assert.ok(scroll.held());
  scroll.release('down');
  assert.deepEqual(drawn, [1, 9, 10]);
  assert.equal(settled(), 1);
  assert.ok(classes.has('kp-settle') && !classes.has('kp-glide'));
  frame(); frame();
  assert.equal(classes.size, 0);
  assert.deepEqual(drawn, [1, 9, 10]);
});

test('direction changes and OK flush first, repeated taps keep their animation, leaving drops a pending draw', () => {
  const { scroll, frame, classes } = harness();
  const log = [];
  for (const key of ['right', 'right']) {
    scroll.press(key, {});
    assert.ok(!scroll.held());
    scroll.release(key);
  }
  scroll.press('down', { repeat: true });
  scroll.draw(() => log.push('down'));
  scroll.press('up', {});
  scroll.draw(() => log.push('up'));
  scroll.press('up', {});
  scroll.draw(() => log.push('up2'));
  scroll.press('enter', {});
  assert.deepEqual(log, ['down', 'up', 'up2']);
  scroll.press('left', { repeat: true });
  scroll.draw(() => log.push('left'));
  scroll.cancel();
  frame();
  assert.deepEqual(log, ['down', 'up', 'up2']);
  assert.equal(classes.size, 0);
});

test('a missing keyup settles once and a later tap is immediate', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { scroll, frame, settled } = harness();
  let selected = 0;
  scroll.press('down', { repeat: true });
  scroll.draw(() => selected++);
  t.mock.timers.tick(250);
  frame();
  assert.equal(selected, 1);
  assert.equal(settled(), 1);
  scroll.press('down', {});
  assert.ok(!scroll.held());
  scroll.release('down');
});

test('the local meter sleeps when idle and works without performance.memory', () => {
  const { KP, frames, frame, meter } = harness();
  assert.ok(!KP.scroll.enabled());
  KP.scroll.enable(true);
  KP.scroll.sample(0);
  frame(); frame(30); frame(55);
  for (let i = 0; i < 20; i++) frame();
  assert.equal(frames.size, 0);
  assert.match(meter.textContent, /2 intervalles > 25 ms · 1 > 50 ms/);
  KP.scroll.enable(false);
  assert.ok(meter.removed);
});
