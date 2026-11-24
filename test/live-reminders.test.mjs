import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const M = 60000, NOW = Date.UTC(2026, 10, 24, 20, 0);

function boot() {
  const store = {}, pushed = [], listeners = [];
  const box = { className: '', innerHTML: '', firstChild: { textContent: '' }, classList: { on: false, add() { this.on = true; }, remove() { this.on = false; } }, setAttribute() {} };
  const KP = load(['live-reminders.js'], {
    Date: { now: () => Date.now() },
    window: { addEventListener: (t, fn, cap) => listeners.push({ t, fn, cap }) },
    document: { createElement: () => box, body: { appendChild() {} }, activeElement: null }
  });
  KP.app = { load: (k) => (k in store ? JSON.parse(store[k]) : null), save: (k, v) => { store[k] = JSON.stringify(v); return true; }, push: (n, a) => pushed.push([n, a]) };
  KP.player = { stop() {} };
  return { R: KP.reminders, store, pushed, listeners, box };
}

test('due: started and not over fire, coming ones stay, finished ones go', () => {
  const { R } = boot();
  const l = [{ title: 'fini', start: NOW - 60 * M, end: NOW - M }, { title: 'en cours', start: NOW - M, end: NOW + 30 * M }, { title: 'bientôt', start: NOW + M, end: NOW + 9 * M }];
  const d = R.due(l, NOW);
  assert.deepEqual(plain(d.fire.map((r) => r.title)), ['en cours']);
  assert.deepEqual(plain(d.keep.map((r) => r.title)), ['bientôt']);
});

test('toggle sets then clears, kept sorted; start shows the toast and OK opens the channel', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: NOW });
  const { R, store, pushed, listeners, box } = boot();
  const ch = { id: 12, name: 'Douze' };
  assert.equal(R.toggle(ch, { title: 'B', start: NOW + 20 * M, end: NOW + 50 * M }), true);
  assert.equal(R.toggle(ch, { title: 'A', start: NOW + 10 * M, end: NOW + 20 * M }), true);
  assert.deepEqual(JSON.parse(store.reminders).map((r) => r.title), ['A', 'B']);
  assert.equal(R.has(12, NOW + 10 * M), true);
  assert.equal(R.toggle(ch, { title: 'B', start: NOW + 20 * M }), false);
  assert.deepEqual(JSON.parse(store.reminders).map((r) => r.title), ['A']);
  assert.equal(listeners.length, 1, 'toggle started the scheduler once');
  R.start();
  assert.equal(listeners.length, 1, 'start is idempotent');
  assert.equal(box.classList.on, false);
  t.mock.timers.tick(10 * M);
  assert.equal(box.classList.on, true);
  assert.equal(box.firstChild.textContent, 'A commence sur Douze');
  assert.deepEqual(JSON.parse(store.reminders), [], 'announced once');
  let stopped = false;
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  assert.deepEqual(plain(pushed), [['watch', { kind: 'live', list: [{ id: 12, name: 'Douze' }], index: 0 }]]);
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { throw new Error('toast gone: OK is the screen’s again'); } });
});
