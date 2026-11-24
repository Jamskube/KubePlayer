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
  // app.js #toast as the reminder reads it: shown or not, and the text of the card it shows.
  // Like app.js: the card drops after opt.ms (8 s by default here); a newer card restarts the clock.
  const card = { on: false, textContent: '', title: null, icon: null, ms: null, gen: 0, hidden: 0, classList: { contains: (c) => c === 'on' && card.on } };
  const KP = load(['live-reminders.js'], {
    Date: lateDate,
    window: { addEventListener: (t, fn, cap) => listeners.push({ t, fn, cap }) },
    document: { getElementById: (id) => (id === 'toast' ? card : null), activeElement: null, querySelector: () => (dom.dialog ? {} : null) }
  });
  KP.app = {
    load: (k) => (k in store ? JSON.parse(store[k]) : null),
    save: (k, v) => { if (o.full) return false; store[k] = JSON.stringify(v); return true; },
    push: (n, a) => pushed.push([n, a]),
    toast: (m, opt) => {
      toasts.push(m);
      card.on = true;
      card.title = (opt && opt.title) || null;
      card.icon = (opt && opt.icon) || null;
      card.textContent = (card.title ? card.title + 'maintenant' : '') + m;
      card.ms = (opt && opt.ms) || null;
      const g = ++card.gen;
      setTimeout(() => { if (g === card.gen) card.on = false; }, card.ms || 8000);
    },
    hideToast: () => { card.hidden++; card.gen++; card.on = false; }
  };
  KP.player = { stop() { throw new Error('the reminder must not stop the stream itself'); } };
  if (o.db) KP.db = o.db;
  return { R: KP.reminders, KP, store, pushed, listeners, card, toasts, dom };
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
  const { R, store, pushed, listeners, card, toasts, dom } = boot({ db });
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
  assert.equal(card.title, null, 'only plain toasts so far');
  t.mock.timers.tick(10 * M);
  assert.deepEqual([card.on, card.title, card.icon], [true, 'Rappel', 'live']);
  assert.equal(toasts[toasts.length - 1], 'A commence sur Douze · OK : regarder');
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
  const { R, pushed, listeners, card } = boot({ db: { getIndex: () => Promise.resolve([]), getItems: () => Promise.resolve([]) } });
  const ch = { id: 5, name: 'Cinq' };
  R.toggle(ch, { title: 'X', start: Date.now() - M, end: Date.now() + 30 * M });
  assert.equal(card.title, 'Rappel');
  listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() {} });
  await flush();
  assert.deepEqual(plain(pushed), [['watch', { kind: 'live', list: [{ id: 5, name: 'Cinq' }], index: 0 }]]);
});

test('the reminder card keeps OK for 15 s and leaves at once when OK opens the channel', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const db = { getIndex: () => Promise.resolve([]), getItems: () => Promise.resolve([]) };
  const remind = (R) => R.toggle({ id: 5, name: 'Cinq' }, { title: 'X', start: Date.now() - M, end: Date.now() + 30 * M });
  const a = boot({ db });
  remind(a.R);
  assert.equal(a.card.ms, 15000);
  t.mock.timers.tick(14000);
  let stopped = false;
  a.listeners[0].fn({ keyCode: 13, preventDefault() {}, stopPropagation() { stopped = true; } });
  assert.equal(stopped, true, 'still the reminder’s OK at 14 s');
  assert.equal(a.card.hidden, 1, 'the card leaves when OK opens the channel');
  assert.equal(a.card.on, false);
  await flush();
  assert.equal(a.pushed.length, 1);
  const b = boot({ db });
  remind(b.R);
  t.mock.timers.tick(16000);
  b.listeners[0].fn({ keyCode: 13, preventDefault() { throw new Error('card gone at 16 s'); }, stopPropagation() { throw new Error('card gone at 16 s'); } });
  assert.deepEqual(b.pushed, []);
});

test('OK belongs to the screen again once the reminder card is replaced or gone', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout'] });
  const { R, KP, pushed, listeners, card } = boot();
  const pass = { keyCode: 13, preventDefault() { throw new Error('not the reminder’s OK'); }, stopPropagation() { throw new Error('not the reminder’s OK'); } };
  R.toggle({ id: 5, name: 'Cinq' }, { title: 'X', start: Date.now() - M, end: Date.now() + 30 * M });
  KP.app.toast('Ajoutée aux favoris');
  listeners[0].fn(pass);
  R.toggle({ id: 6, name: 'Six' }, { title: 'Y', start: Date.now() - M, end: Date.now() + 30 * M });
  t.mock.timers.tick(15000);
  assert.deepEqual([card.on, card.title, card.textContent], [true, 'Rappel', 'RappelmaintenantY commence sur Six · OK : regarder']);
  card.on = false;
  listeners[0].fn(pass);
  assert.deepEqual(pushed, []);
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
