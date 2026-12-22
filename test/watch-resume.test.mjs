import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

test('VOD saves the time event, limits AVPlay reads during credits and waits for ended to mark watched', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const events = {}, saved = [], watched = {};
  const node = () => ({
    hidden: true, style: { setProperty() {} }, querySelector: node,
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });
  const KP = load(['db.js', 'fmt.js', 'player-logic.js', 'sub-style.js', 'ui.js', 'screens/watch.js'], {
    Date, KP: { icons: {}, screens: {} },
    document: { body: node(), createElement: node, addEventListener() {}, removeEventListener() {} }
  });
  let positions = 0, durations = 0;
  KP.player = {
    on(name, fn) { events[name] = fn; return () => {}; },
    state: () => 'playing', open() {}, stop() {}, setFit() {},
    position() { positions++; return 0; }, duration() { durations++; return 1800000; }
  };
  KP.app = {
    settings: () => ({}), esc: String, clock: () => () => {}, account() {}, focus() {}, back() {},
    load() {}, save(key, value) { if (key === 'watched') Object.assign(watched, value); }
  };
  KP.xtream = { streamUrl: () => 'mock.mp4' };
  KP.catlib = { index: async () => [], hiddenCats: () => ({}) };
  KP.db.resume.save = (kind, id, rec) => saved.push([rec.pos, rec.dur]);
  const page = KP.screens.watch({ kind: 'vod', id: 1, name: 'Film', ext: 'mp4' });
  page.enter();
  t.after(() => page.leave());
  await Promise.resolve();
  t.mock.timers.tick(29999); // The player banner has faded.
  positions = durations = 0;
  events.time(899999);
  assert.equal(saved.length, 0);
  t.mock.timers.tick(1);
  events.time(900000);
  assert.deepEqual(saved, [[900000, 1800000]]);

  t.mock.timers.tick(30000);
  durations = 0;
  // Four events per second for a minute, starting exactly at 95%.
  for (let ms = 1710000; ms < 1770000; ms += 250) {
    events.time(ms);
    t.mock.timers.tick(250);
  }
  assert.equal(positions, 0);
  assert.ok(durations <= 2, durations + ' duration reads in 60 seconds');
  assert.equal(saved.length, 1);
  assert.deepEqual(watched, {});
  events.ended();
  assert.equal(watched['vod:1'], 1);
});
