import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const flush = () => new Promise(resolve => setImmediate(resolve));

async function watch(t, kind = 'vod') {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const events = {}, saved = [], watched = {}, subtitles = [], scrobbles = [], reads = {pos: 0, dur: 0};
  function node() {
    const children = {}, classes = new Set();
    return {
      hidden: true, style: { setProperty() {} }, querySelector: s => children[s] ||= node(), getAttribute: () => '',
      classList: { add: c => classes.add(c), remove: c => classes.delete(c), toggle() {}, contains: c => classes.has(c) }
    };
  }
  const KP = load(['db.js', 'fmt.js', 'player-logic.js', 'sub-style.js', 'ui.js', 'screens/watch.js'], {
    Date, KP: { icons: {}, screens: {} },
    document: { body: node(), createElement: node, addEventListener() {}, removeEventListener() {} }
  });
  let current = 'idle';
  function state(s) { current = s; events.state(s); }
  KP.player = {
    on(name, fn) { events[name] = fn; return () => {}; },
    state: () => current, open: () => state('opening'), stop() {}, setFit() {}, getTracks: () => [],
    subtitles: on => subtitles.push(on),
    position() { reads.pos++; return 0; }, duration() { reads.dur++; return 1800000; }
  };
  KP.app = {
    settings: () => ({simklToken: 'mock', simklClient: 'mock', skipIntro: 'off'}), info: async () => ({}),
    esc: String, clock: () => () => {}, account() {}, focus() {}, back() {}, ask() {},
    load() {}, save(key, value) { if (key === 'watched') Object.assign(watched, value); }
  };
  KP.xtream = {
    streamUrl: () => 'mock.mp4', timeshiftUrl: () => 'mock.ts', tmdbOf: () => 1,
    seasons: () => ({list: [1], byS: {1: [{id: 1, season: 1, episode_num: 1, title: 'Test'}]}})
  };
  KP.simkl = {scrobble: (_, action) => scrobbles.push(action)};
  KP.omdb = {idFrom: () => ''};
  KP.liveEpg = {short: async () => [], at: () => -1};
  KP.catlib = { index: async () => [], hiddenCats: () => ({}) };
  KP.db.getMeta = async () => ({});
  KP.db.resume.save = (kind, id, rec) => saved.push([rec.pos, rec.dur]);
  const page = KP.screens.watch({kind, id: 1, name: 'Test', ext: 'mp4', seriesId: 2,
    list: [{id: 1, name: 'Test'}], index: 0, startMs: 0, durMin: 30});
  page.enter();
  await flush();
  const wait = page.el.querySelector('.wait'), banner = () => page.el.querySelector('.osd').classList.contains('on');
  assert.equal(wait.hidden, false, 'opening is immediate');
  state('playing');
  await flush();
  let left = false;
  function leave() { if (!left) { left = true; page.leave(); } }
  t.after(leave);
  return {events, saved, watched, reads, wait, banner, state, subtitles, scrobbles, leave};
}

test('VOD saves the time event, limits AVPlay reads during credits and waits for ended to mark watched', async t => {
  const {events, saved, watched, reads} = await watch(t);
  t.mock.timers.tick(29999); // The player banner has faded.
  reads.pos = reads.dur = 0;
  events.time(899999);
  assert.equal(saved.length, 0);
  t.mock.timers.tick(1);
  events.time(900000);
  assert.deepEqual(saved, [[900000, 1800000]]);

  t.mock.timers.tick(30000);
  reads.dur = 0;
  // Four events per second for a minute, starting exactly at 95%.
  for (let ms = 1710000; ms < 1770000; ms += 250) {
    events.time(ms);
    t.mock.timers.tick(250);
  }
  assert.equal(reads.pos, 0);
  assert.ok(reads.dur <= 2, reads.dur + ' duration reads in 60 seconds');
  assert.equal(saved.length, 1);
  assert.deepEqual(watched, {});
  events.ended();
  assert.equal(watched['vod:1'], 1);
});

for (const kind of ['vod', 'episode']) {
  test(kind + ': short refills stay invisible, a sustained refill shows only the waiting label at 400 ms', async t => {
    const s = await watch(t, kind);
    t.mock.timers.tick(5000);
    for (const delay of [100, 399, 400]) {
      s.state('buffering');
      t.mock.timers.tick(Math.min(delay, 399));
      assert.ok(s.wait.hidden);
      assert.ok(!s.banner());
      if (delay === 400) {
        t.mock.timers.tick(1);
        assert.ok(!s.wait.hidden);
        assert.match(s.wait.innerHTML, /Chargement/);
        assert.ok(!s.banner());
      }
      s.state('playing');
      assert.ok(s.wait.hidden && !s.banner());
    }
    await flush();
    assert.deepEqual(s.subtitles, [false]);
    assert.deepEqual(s.scrobbles, ['start']);
  });
}

test('a refill keeps the original banner deadline, pause and resume still update the controls and Simkl', async t => {
  const s = await watch(t);
  t.mock.timers.tick(4900);
  s.state('buffering');
  t.mock.timers.tick(50);
  s.state('playing');
  assert.ok(s.banner());
  t.mock.timers.tick(50);
  assert.ok(!s.banner());
  s.state('buffering');
  s.state('paused');
  t.mock.timers.tick(5000);
  assert.ok(s.wait.hidden && s.banner());
  s.state('playing');
  await flush();
  assert.deepEqual(s.scrobbles, ['start', 'pause', 'start']);
  t.mock.timers.tick(5000);
  assert.ok(!s.banner());
});

test('a real reconnect overrides the pending refill and restores the first-frame actions', async t => {
  const s = await watch(t);
  s.state('buffering');
  s.events.reconnect({});
  s.state('opening');
  assert.ok(!s.wait.hidden);
  t.mock.timers.tick(500);
  assert.match(s.wait.innerHTML, /Reconnexion/);
  s.state('playing');
  await flush();
  assert.ok(s.wait.hidden && s.banner());
  assert.deepEqual(s.subtitles, [false, false]);
  assert.deepEqual(s.scrobbles, ['start', 'start']);
});

for (const action of ['leave', 'suspend']) {
  test(action + ' during a refill cancels the waiting label', async t => {
    const s = await watch(t);
    s.state('buffering');
    t.mock.timers.tick(399);
    if (action === 'leave') s.leave(); else s.events.suspend();
    t.mock.timers.tick(1000);
    assert.ok(s.wait.hidden);
  });
}

for (const kind of ['live', 'replay']) {
  test(kind + ': buffering still shows the waiting label immediately', async t => {
    const s = await watch(t, kind);
    assert.ok(s.wait.hidden);
    s.state('buffering');
    assert.ok(!s.wait.hidden);
    s.state('playing');
    assert.ok(s.wait.hidden);
  });
}

test('live: a refused channel keeps its screen, and OK opens it again; the repeats of a held OK do not', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const node = () => ({
    hidden: true, style: { setProperty() {} }, querySelector: node, querySelectorAll: () => [],
    getAttribute: () => null, setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });
  const KP = load(['db.js', 'fmt.js', 'player-logic.js', 'sub-style.js', 'ui.js', 'screens/watch.js'], {
    Date, KP: { icons: {}, screens: {} },
    document: { body: node(), createElement: node, addEventListener() {}, removeEventListener() {} }
  });
  const events = {}, opened = [];
  let backs = 0;
  KP.player = {
    on: (name, fn) => { events[name] = fn; return () => {}; }, state: () => 'idle', open(url) { opened.push(url); }, stop() {}, setFit() {},
    retry() { assert.fail('nothing is waiting'); }, position: () => 0, duration: () => 0
  };
  KP.app = {
    settings: () => ({}), esc: String, clock: () => () => {}, account() {}, focus() {}, back() { backs++; }, toast() {}, load() {}, save() {}
  };
  KP.xtream = { streamUrl: (account, kind, id) => 'mock-' + id };
  KP.liveEpg = { short: async () => [], at: () => -1 };
  const page = KP.screens.watch({ kind: 'live', list: [{ id: 1, name: 'Une' }], index: 0 });
  page.enter();
  t.after(() => page.leave());
  await new Promise(setImmediate);
  const before = opened.length;
  events.error({ message: 'Lecture refusée par le serveur (HTTP 403).' });
  assert.equal(backs, 0);
  page.key('enter', { repeat: true });
  assert.equal(opened.length, before);
  page.key('enter', {});
  assert.equal(opened.length, before + 1);
});

test('OK and the media keys held do nothing more: neither pause and resume of live, nor a new opening', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1e12 });
  const node = () => ({
    hidden: true, style: { setProperty() {} }, querySelector: node, querySelectorAll: () => [],
    getAttribute: () => null, setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });
  const KP = load(['db.js', 'fmt.js', 'player-logic.js', 'sub-style.js', 'ui.js', 'screens/watch.js'], {
    Date, KP: { icons: {}, screens: {} },
    document: { body: node(), createElement: node, addEventListener() {}, removeEventListener() {} }
  });
  let opens = 0;
  KP.player = {
    on: () => () => {}, state: () => 'playing', open() { opens++; }, stop() {}, setFit() {}, pause() {}, resume() {},
    position: () => 0, duration: () => 0
  };
  KP.app = {
    settings: () => ({}), esc: String, clock: () => () => {}, account() {}, focus() {}, back() {}, toast() {}, load() {}, save() {}
  };
  KP.xtream = { streamUrl: (account, kind, id) => 'mock-' + id };
  KP.liveEpg = { short: async () => [], at: () => -1 };
  const page = KP.screens.watch({ kind: 'live', list: [{ id: 1, name: 'Une' }], index: 0 });
  page.enter();
  t.after(() => page.leave());
  await new Promise(setImmediate);
  const before = opens;
  page.key('playPause', {});
  page.key('playPause', {});
  assert.equal(opens, before + 1, 'paused, then opened again: two presses');
  page.key('playPause', {});
  for (let i = 0; i < 20; i++) page.key('playPause', { repeat: true });
  for (let i = 0; i < 20; i++) page.key('enter', { repeat: true });
  for (let i = 0; i < 20; i++) page.key('enter', {}, true);
  assert.equal(opens, before + 1, 'held');
});

test('live: ▲ ▼ do nothing in a list of one channel, unless its stream is closed; a longer list still zaps', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const node = () => ({
    hidden: true, style: { setProperty() {} }, querySelector: node, querySelectorAll: () => [],
    getAttribute: () => null, setAttribute() {}, removeAttribute() {}, appendChild() {}, remove() {},
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false }
  });
  for (const [size, zaps] of [[1, 0], [2, 2]]) {
    const KP = load(['db.js', 'fmt.js', 'player-logic.js', 'sub-style.js', 'ui.js', 'screens/watch.js'], {
      Date, KP: { icons: {}, screens: {} },
      document: { body: node(), createElement: node, addEventListener() {}, removeEventListener() {} }
    });
    const zapped = [];
    let state = 'playing';
    KP.player = {
      on: () => () => {}, state: () => state, open() {}, stop() {}, setFit() {},
      zap(url) { zapped.push(url); }, position: () => 0, duration: () => 0
    };
    KP.app = {
      settings: () => ({}), esc: String, clock: () => () => {}, account() {}, focus() {}, back() {}, toast() {}, load() {}, save() {}
    };
    KP.xtream = { streamUrl: (account, kind, id) => 'mock-' + id };
    KP.liveEpg = { short: async () => [] };
    const list = [{ id: 1, name: 'Une' }, { id: 2, name: 'Deux' }].slice(0, size);
    const page = KP.screens.watch({ kind: 'live', list, index: 0 });
    page.enter();
    page.key('up');
    page.key('down');
    assert.equal(zapped.length, zaps, size + ' channel(s)');
    state = 'idle';
    page.key('up');
    assert.equal(zapped.length, zaps + 1, 'after a failure the key still asks for the stream');
    page.leave();
  }
});
