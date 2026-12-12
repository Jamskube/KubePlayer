import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const NOW = 1800000000;
const programmes = id => ({ epg_listings: [
  { title: 'Journal ' + id, start_timestamp: NOW - 1800, stop_timestamp: NOW + 1800 },
  { title: 'Ensuite ' + id, start_timestamp: NOW + 1800, stop_timestamp: NOW + 5400 }
] });
const flush = () => new Promise(resolve => setImmediate(resolve));

function harness(t, answer = programmes) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: NOW * 1000 });
  let focused;
  const calls = [], tuned = [], elements = {};
  function node(tag) {
    return {
      hidden: true, style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} },
      firstElementChild: { style: {} },
      children: tag === 'button' ? [{}, {}, { firstElementChild: { style: {} } }] : [],
      appendChild(el) { this.children.push(el); el.parentNode = this; },
      removeChild(el) { this.children.splice(this.children.indexOf(el), 1); el.parentNode = null; },
      querySelector(key) { return elements[key] || (elements[key] = node()); },
      getAttribute() { return ''; }
    };
  }
  const KP = load(['xtream.js', 'scroll.js', 'ui.js', 'live-epg.js', 'synopsis.js', 'sub-style.js', 'screens/watch.js'], {
    KP: { screens: {}, icons: {} }, document: { createElement: node },
    Date, requestAnimationFrame: fn => setTimeout(fn, 16), cancelAnimationFrame: clearTimeout
  });
  KP.app = {
    esc: String, settings: () => ({}), account: () => ({}), toast() {},
    focus(buttons, i) { focused = buttons[i]; },
    api: async (action, params, tries) => {
      calls.push({ action, id: params.stream_id, tries });
      return answer(params.stream_id);
    }
  };
  KP.fmt = { title: title => ({ title }) };
  KP.playerLogic = { adaptiveInfo() {}, hhmm: KP.liveEpg.hhmm };
  KP.player = { state: () => 'playing', zap(id) { tuned.push(id); } };
  KP.xtream.streamUrl = (account, path, id) => id;
  KP.profiles = { restricted: () => true, allowed: (type, ch) => ch.id !== 72 };
  const list = Array.from({ length: 5000 }, (_, id) => ({ id, name: 'Ch ' + id }));
  const screen = KP.screens.watch({ kind: 'live', list, index: 50 });
  function press(key) { if (screen.scroll) screen.scroll.press(key); screen.key(key); }
  function release(key) { if (screen.scroll) screen.scroll.release(key); }
  async function advance(ms) { t.mock.timers.tick(ms); await flush(); }
  return { KP, list, calls, tuned, elements, screen, focus: () => focused, press, release, advance };
}

test('mini-guide: held arrows never request programmes, then the focused channel precedes its visible neighbours', async t => {
  const { calls, tuned, elements, screen, focus, press, release, advance } = harness(t);
  press('right');
  assert.equal(elements['.spick-list'].children.length, 13);
  for (let i = 0; i < 20; i++) { press('down'); await advance(80); }
  assert.equal(focus().children[0].textContent, 'Ch 70');
  assert.deepEqual(calls, []);
  release('down');
  await advance(160);
  assert.deepEqual(calls, [{ action: 'get_short_epg', id: 70, tries: Infinity }]);
  assert.match(focus().children[1].textContent, /Reste 30 min · Journal 70/);
  assert.equal(focus().children[2].firstElementChild.style.transform, 'scaleX(0.5)');
  assert.match(elements['.spick-next'].textContent, /Ensuite 70$/);
  for (let i = 0; i < 10; i++) await advance(150);
  assert.deepEqual(calls.map(x => x.id), [70, 71, 69, 68, 73, 67, 74, 66], 'skip the locked channel and all offscreen rows');
  assert.deepEqual(tuned, []);
  press('down'); release('down');
  assert.match(elements['.spick-next'].textContent, /Ensuite 71$/);
  press('enter');
  await advance(5000);
  assert.deepEqual(tuned, [71]);
  assert.equal(calls.length, 8, 'the banner shares the short guide, and closing cancels queued reads');
  assert.equal(screen.scroll, null);
});

test('mini-guide: one pending request, recycled rows and closed windows ignore late replies', async t => {
  const replies = [];
  const { calls, elements, focus, press, release, advance } = harness(t, id => new Promise(resolve => replies.push(() => resolve(programmes(id)))));
  press('right');
  await advance(160);
  for (let i = 0; i < 13; i++) press('up');
  release('up');
  await advance(2000);
  assert.equal(focus().children[0].textContent, 'Ch 37');
  assert.equal(calls.length, 1);
  replies.shift()();
  await flush();
  assert.equal(focus().children[1].textContent, '');
  assert.equal(elements['.spick-next'].textContent, '');
  await advance(160);
  assert.deepEqual(calls.map(x => x.id), [50, 37]);
  press('back');
  replies.shift()();
  await flush();
  await advance(65000);
  assert.equal(calls.length, 2);
  assert.equal(elements['.spick-next'].textContent, '');
});

test('mini-guide: reuse both caches, ignore gaps and stale offsets, stop on Back before a first load', async t => {
  const { KP, list, elements, calls, focus, press, advance } = harness(t);
  const E = KP.liveEpg;
  await E.full(list[50]);
  await E.short(list[51]);
  press('right');
  assert.match(focus().children[1].textContent, /Journal 50/);
  assert.match(elements['.spick-next'].textContent, /Ensuite 50$/);
  press('back');
  await advance(2000);
  assert.equal(calls.length, 2);
  assert.equal(E.nowNext(51, NOW * 1000, 3600000).current, null);
  assert.equal(E.nowNext(51, NOW * 1000, 3600000).next, null);
  const gap = E.nowNext(50, (NOW - 1900) * 1000, 0);
  assert.equal(gap.current, null);
  assert.equal(gap.next.title, 'Journal 50');
});

test('mini-guide: a still visible reply fills its own row after a move and never replaces the selected next programme', async t => {
  let answer;
  const { calls, elements, focus, press, release, advance } = harness(t,
    id => id === 50 ? new Promise(resolve => { answer = resolve; }) : programmes(id));
  press('right');
  const previous = focus();
  await advance(160);
  press('up'); release('up');
  await advance(100);
  answer(programmes(50));
  await flush();
  assert.match(previous.children[1].textContent, /Journal 50/);
  assert.equal(elements['.spick-next'].textContent, '');
  await advance(160);
  assert.match(elements['.spick-next'].textContent, /Ensuite 49$/);
  await advance(120);
  assert.deepEqual(calls.map(x => x.id), [50, 49, 48]);
  press('back');
});

test('mini-guide: OK on a locked channel never requests its programme or tunes the player', async t => {
  const { calls, tuned, focus, press, release, advance } = harness(t);
  press('right');
  for (let i = 0; i < 22; i++) press('down');
  release('down');
  assert.equal(focus().children[0].textContent, 'Chaîne verrouillée');
  press('enter');
  await advance(2000);
  assert.deepEqual(tuned, []);
  assert.deepEqual(calls, []);
});

test('mini-guide: a programme ending soon rolls over without another key or a duplicate request', async t => {
  const { calls, elements, focus, press, advance } = harness(t, id => ({ epg_listings: [
    { title: 'Journal ' + id, start_timestamp: NOW - 200, stop_timestamp: NOW + 2 },
    { title: 'Suite ' + id, start_timestamp: NOW + 2, stop_timestamp: NOW + 600 }
  ] }));
  press('right');
  await advance(160);
  assert.match(elements['.spick-next'].textContent, /Suite 50/);
  await advance(2000);
  assert.match(focus().children[1].textContent, /Suite 50/);
  assert.equal(elements['.spick-next'].textContent, '');
  assert.equal(calls.filter(x => x.id === 50).length, 1);
  press('back');
});

test('mini-guide: back off after a busy panel and cancel the remaining work on Back', async t => {
  const { calls, press, advance } = harness(t, () => { throw new Error('HTTP 429'); });
  press('right');
  await advance(160);
  await advance(1500);
  assert.equal(calls.length, 1);
  press('back');
  await advance(65000);
  assert.equal(calls.length, 1);
});

test('short guides: bound the cache and renew a channel that only supplied one programme', async t => {
  const { KP, list, calls, advance } = harness(t, id => ({ epg_listings: [
    { title: 'Journal ' + id, start_timestamp: NOW - 1800, stop_timestamp: NOW + 2 }
  ] }));
  const E = KP.liveEpg;
  for (const ch of list.slice(0, 241)) await E.short(ch);
  assert.equal(E.pool().length, 240);
  assert.equal(E.peek(0), undefined);
  await E.short(list[1]);
  assert.equal(calls.length, 241);
  await advance(2100);
  await E.short(list[1]);
  assert.equal(calls.length, 242);
});
