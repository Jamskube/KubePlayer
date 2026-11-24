import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const M = 60000, NOW = Date.UTC(2026, 10, 24, 20, 0);
const flush = () => new Promise((r) => setImmediate(r));
// Late-bound so node:test's mocked Date is the one the module sees.
function lateDate(...a) { return new globalThis.Date(...a); }
lateDate.now = () => globalThis.Date.now();

function boot(o = {}) {
  const store = {}, pushed = [], listeners = [], toasts = [], dom = { dialog: false };
  const box = { className: '', innerHTML: '', firstChild: { textContent: '' }, classList: { on: false, add() { this.on = true; }, remove() { this.on = false; } }, setAttribute() {} };
  const KP = load(['live-reminders.js'], {
    Date: lateDate,
    window: { addEventListener: (t, fn, cap) => listeners.push({ t, fn, cap }) },
    document: { createElement: () => box, body: { appendChild() {} }, activeElement: null, querySelector: () => (dom.dialog ? {} : null) }
  });
  KP.app = {
    load: (k) => (k in store ? JSON.parse(store[k]) : null),
    save: (k, v) => { if (o.full) return false; store[k] = JSON.stringify(v); return true; },
    push: (n, a) => pushed.push([n, a]),
    toast: (m) => toasts.push(m)
  };
  KP.player = { stop() { throw new Error('the reminder must not stop the stream itself'); } };
  if (o.db) KP.db = o.db;
  return { R: KP.reminders, store, pushed, listeners, box, toasts, dom };
}

test('due: started and not over fire, coming ones stay, finished ones go', () => {
  const { R } = boot();
  const l = [{ title: 'fini', start: NOW - 60 * M, end: NOW - M }, { title: 'en cours', start: NOW - M, end: NOW + 30 * M }, { title: 'bientôt', start: NOW + M, end: NOW + 9 * M }];
  const d = R.due(l, NOW);
  assert.deepEqual(plain(d.fire.map((r) => r.title)), ['en cours']);
  assert.deepEqual(plain(d.keep.map((r) => r.title)), ['bientôt']);
});

test('toggle sets then clears, kept sorted; the toast opens the synced channel; dialogs keep their OK', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: NOW });
  const full12 = { id: 12, name: 'Douze', icon: 'd.png', num: 12, arch: true, archDays: 3 };
  const db = { getIndex: () => Promise.resolve([['douze', 12, 'c1']]), getItems: (type, cat) => Promise.resolve(cat === 'c1' ? [full12] : []) };
  const { R, store, pushed, listeners, box, toasts, dom } = boot({ db });
  const ch = { id: 12, name: 'Douze' };
  assert.equal(R.toggle(ch, { title: 'B', start: NOW + 20 * M, end: NOW + 50 * M }), 'on');
  assert.equal(R.toggle(ch, { title: 'A', start: NOW + 10 * M, end: NOW + 20 * M }), 'on');
  assert.deepEqual(JSON.parse(store.reminders).map((r) => r.title), ['A', 'B']);
  assert.equal(R.has(12, NOW + 10 * M), true);
  assert.equal(R.toggle(ch, { title: 'B', start: NOW + 20 * M }), 'off');
  assert.deepEqual(JSON.parse(store.reminders).map((r) => r.title), ['A']);
  assert.match(toasts[0], /^Rappel : B à \d+:\d\d sur Douze$/);
  assert.equal(toasts[2], 'Rappel annulé');
  assert.equal(listeners.length, 1, 'toggle started the scheduler once');
  R.start();
  assert.equal(listeners.length, 1, 'start is idempotent');
  assert.equal(box.classList.on, false);
  t.mock.timers.tick(10 * M);
  assert.equal(box.classList.on, true);
  assert.equal(box.firstChild.textContent, 'A commence sur Douze');
  assert.deepEqual(JSON.parse(store.reminders), [], 'announced once');
  dom.dialog = true;
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { throw new Error('a dialog is open: its OK'); } });
  dom.dialog = false;
  let stopped = false;
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true);
  await flush();
  assert.deepEqual(plain(pushed), [['watch', { kind: 'live', list: [full12], index: 0 }]]);
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { throw new Error('toast gone: OK is the screen’s again'); } });
});

test('opening falls back to {id, name} when the channel is not in the synced lists', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { R, pushed, listeners, box } = boot({ db: { getIndex: () => Promise.resolve([]), getItems: () => Promise.resolve([]) } });
  const ch = { id: 5, name: 'Cinq' };
  R.toggle(ch, { title: 'X', start: Date.now() - M, end: Date.now() + 30 * M });
  assert.equal(box.classList.on, true);
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() {} });
  await flush();
  assert.deepEqual(plain(pushed), [['watch', { kind: 'live', list: [{ id: 5, name: 'Cinq' }], index: 0 }]]);
});

test('at 50 reminders finished ones make room; 50 still to come refuse the new one', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const now = Date.now();
  const { R, store, toasts } = boot();
  const fifty = (endOffset) => Array.from({ length: 50 }, (_, i) => ({ chId: i, chName: 'C', title: 'T' + i, start: now + (i + 1) * M, end: now + endOffset }));
  store.reminders = JSON.stringify(fifty(-1).map((r, i) => (i < 3 ? { ...r, start: now - 9 * M } : { ...r, end: now + 99 * M })));
  assert.equal(R.toggle({ id: 99, name: 'N' }, { title: 'new', start: now + 5 * M, end: now + 9 * M }), 'on');
  assert.equal(JSON.parse(store.reminders).length, 48, '3 finished dropped, 1 added');
  store.reminders = JSON.stringify(fifty(99 * M));
  assert.equal(R.toggle({ id: 99, name: 'N' }, { title: 'new', start: now + 5 * M, end: now + 9 * M }), 'full');
  assert.equal(JSON.parse(store.reminders).length, 50);
  assert.match(toasts[toasts.length - 1], /50 rappels/);
});

test('a failed save says so instead of claiming the reminder', () => {
  const { R, toasts } = boot({ full: true });
  assert.equal(R.toggle({ id: 1, name: 'U' }, { title: 'x', start: Date.now() + M, end: Date.now() + 2 * M }), 'full');
  assert.match(toasts[0], /non enregistré/);
});
