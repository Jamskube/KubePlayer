// Glass foundation: KP.ui (segments, slider maths, marquee decision, hold and its OK latch) and the app.js side
// (repeats swallowed while a hold is busy, hold cancelled with its screen, toast escaping and display time).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

test('playback wait messages shimmer only while busy, with one accessible title and an escaped subtitle', () => {
  const { ui } = load(['app.js', 'ui.js'], {document: {addEventListener() {}}});
  assert.equal(ui.waitMessage('A & B', '<test>'),
    '<span class="wait-t kp-shim">A &amp; B<span class="kp-shim-w" aria-hidden="true">' +
    '<span class="kp-shim-h">A &amp; B</span></span></span><span class="wait-s">&lt;test&gt;</span>');
  assert.equal(ui.waitMessage('Hors réseau', '', true), '<span class="wait-t">Hors réseau</span>');
});

function fakeEl() {
  const cls = new Set();
  return {
    style: {}, innerHTML: '',
    classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c), has: (c) => cls.has(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }
  };
}
function fakeHold() { const el = fakeEl(); el.firstElementChild = { style: {} }; return el; }

test('seg: detached element, no measuring: thumb is 1/n of the inner width and moves by whole widths', () => {
  const { ui } = load(['ui.js']);
  const items = [fakeEl(), fakeEl(), fakeEl()], thumb = fakeEl();
  const el = { querySelectorAll: () => items, querySelector: () => thumb };   // never in a document
  ui.seg(el, 2);
  assert.equal(thumb.style.width, 'calc((100% - 8px) / 3)');
  assert.equal(thumb.style.transform, 'translateX(200%)');
  assert.deepEqual(items.map((i) => i.classList.has('on')), [false, false, true]);
  ui.seg(el, 9);
  assert.equal(thumb.style.transform, 'translateX(200%)', 'past the end: last item');
  ui.seg(el, -1);
  assert.equal(thumb.style.transform, 'translateX(0%)');
  assert.deepEqual(items.map((i) => i.classList.has('on')), [true, false, false]);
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

function fakeMarquee(textW, boxW) {
  const el = fakeEl(), span = { style: {} }, m = { el, span, reads: 0, boxW };
  Object.defineProperty(span, 'offsetWidth', { get: () => { m.reads++; return textW; } });
  Object.defineProperty(el, 'clientWidth', { get: () => { m.reads++; return m.boxW; } });
  el.firstElementChild = span;
  return m;
}

test('marquee: the widths are read once per card, not on every key', () => {
  const { ui } = load(['ui.js']);
  const m = fakeMarquee(600, 320);
  ui.marquee(m.el, true);
  assert.ok(m.el.classList.has('run'));
  const first = m.reads;
  ui.marquee(m.el, false);
  assert.ok(!m.el.classList.has('run'));
  ui.marquee(m.el, true);
  assert.ok(m.el.classList.has('run'));
  assert.equal(m.reads, first, 'the second focus reuses the first measure');
  assert.equal(m.span.style.animationDuration, ui.marqueeTime(600, 320) + 's');
});

test('marquee: a card not laid out yet is measured later; a title that fits never runs', () => {
  const { ui } = load(['ui.js']);
  const m = fakeMarquee(600, 0);
  ui.marquee(m.el, true);
  assert.ok(!m.el.classList.has('run'), 'no width yet: nothing decided, nothing kept');
  m.boxW = 320;
  ui.marquee(m.el, true);
  assert.ok(m.el.classList.has('run'));
  const fits = fakeMarquee(300, 320);
  ui.marquee(fits.el, true);
  const first = fits.reads;
  ui.marquee(fits.el, true);
  assert.ok(!fits.el.classList.has('run'));
  assert.equal(fits.reads, first);
});

test('hold: a full fill only arms; done runs once on the OK release; a lost release does nothing', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui } = load(['ui.js']);
  const el = fakeHold();
  let done = 0;
  assert.equal(ui.busy(), false);
  ui.hold(el, 1200, () => done++);
  assert.ok(el.classList.has('holding') && ui.busy());
  assert.equal(el.firstElementChild.style.transitionDuration, '1200ms');
  t.mock.timers.tick(5000);
  assert.equal(done, 0, 'no keyup, no action, however long');
  assert.ok(el.classList.has('holding'), 'the fill stays full while armed');
  ui.release('down');
  assert.equal(ui.busy(), true, 'only OK released ends it');
  assert.equal(done, 0);
  ui.release('enter');
  assert.equal(done, 1);
  assert.equal(ui.busy(), false);
  ui.release('enter');                             // a release with no press is harmless
  assert.equal(done, 1);
  ui.hold(el, 1200, () => done++);
  t.mock.timers.tick(1200);
  ui.cancel();                                     // armed, then the screen goes away: nothing runs
  ui.release('enter');
  assert.equal(done, 1);
});

test('hold: release before the end cancels; cancel() stops the fill but keeps the latch', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui } = load(['ui.js']);
  const el = fakeHold();
  let done = 0;
  ui.hold(el, 1200, () => done++);
  t.mock.timers.tick(500);
  ui.release('enter');
  assert.ok(!el.classList.has('holding'));
  assert.equal(el.firstElementChild.style.transitionDuration, '', 'roll back with the CSS duration');
  t.mock.timers.tick(5000);
  assert.equal(done, 0);
  ui.hold(el, 1200, () => done++);
  ui.cancel();
  assert.ok(!el.classList.has('holding') && ui.busy());
  t.mock.timers.tick(5000);
  assert.equal(done, 0);
  const other = fakeHold();
  ui.hold(el, 1200, () => done++);
  ui.hold(other, 1200, () => done += 10);          // a new hold replaces the old one
  assert.ok(!el.classList.has('holding') && other.classList.has('holding'));
  t.mock.timers.tick(1200);
  ui.release('enter');
  assert.equal(done, 10);
});

// app.js started on fakes: keydown/keyup listeners captured, one test screen on the stack.
function startApp(extra = {}, store = {}) {
  const on = {}, root = { innerHTML: '', appendChild() {} }, toast = fakeEl();
  const body = fakeEl();
  const doc = {
    activeElement: null, body,
    addEventListener: (type, fn) => { on[type] = fn; },
    getElementById: (id) => (id === 'app' ? root : toast)
  };
  const KP = load(['xtream.js', 'keys.js', 'scroll.js', 'app.js', 'ui.js'], {
    requestAnimationFrame: fn => setTimeout(fn, 16), cancelAnimationFrame: id => clearTimeout(id),
    KP: { player: { setFit() {} }, db: { getMeta: () => new Promise(() => {}) } },
    document: doc,
    localStorage: { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    addEventListener: (type, fn) => { on[type] = fn; }, ...extra
  });
  KP.app.start();
  KP.testDoc = doc;
  KP.on = on;
  const press = (type, keyCode) => on[type]({ keyCode, preventDefault() {} });
  return { KP, toast, body, down: (c) => press('keydown', c), up: (c) => press('keyup', c) };
}

test('app: the screen is told that OK is held, even by a remote that never says so', () => {
  const { KP, down, up } = startApp(), seen = [];
  KP.app.focus = () => {};
  KP.screens = { t: () => ({ el: fakeEl(), key: (act, e, again) => { seen.push(!!again); return true; } }) };
  KP.app.push('t');
  down(13); down(13); down(13); up(13); down(13);
  assert.deepEqual(seen, [false, true, true, false]);
});

test('app: the network or the app back on screen ends the rest of a dead link', async () => {
  for (const back of ['online', 'visibilitychange']) {
    const { KP } = startApp({ fetch: async () => { throw new TypeError('Failed to fetch'); } }, { 'kp.account': JSON.stringify({ server: 'http://example.invalid', user: 'u', pass: 'p' }) });
    Object.assign(KP.player, { suspend() {}, restore() {} });
    for (let i = 0; i < 3; i++) await assert.rejects(KP.app.api('get_vod_info'));
    assert.ok(KP.app.serverStats().rest > 0);
    KP.on[back]();
    assert.equal(KP.app.serverStats().rest, 0, back);
  }
});

test('app: OK held answers one question, not the one that comes back in its place', () => {
  const { KP, body, down, up } = startApp();
  const box = () => ({ ...fakeEl(), querySelector: () => null, querySelectorAll: () => [] });
  Object.assign(body, { appendChild() {}, removeChild() {} });
  KP.testDoc.createElement = box;
  KP.app.focus = () => {};
  KP.screens = { t: () => ({ el: fakeEl(), key: () => true }) };
  KP.app.push('t');
  let answers = 0;
  const again = () => KP.app.ask('Lecture interrompue', '', ['Réessayer', 'Retour'], () => { answers++; again(); });
  again();
  for (let i = 0; i < 20; i++) down(13);
  assert.equal(answers, 1);
  up(13);
  down(13);
  assert.equal(answers, 2, 'a new press answers');
});

test('app: OK repeats of a hold never reach the screen, the keyup lets the next OK through', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { KP, down, up } = startApp();
  const holdEl = fakeHold();
  let enters = 0, done = 0, released = [];
  KP.screens.t = () => ({
    el: fakeEl(),
    key: (act) => { if (act === 'enter') { enters++; KP.ui.hold(holdEl, 1200, () => done++); } return true; },
    release: (act) => released.push(act)
  });
  KP.app.show('t');
  down(13);
  assert.equal(enters, 1);
  down(13); down(13);                              // Tizen repeats while OK is held
  assert.equal(enters, 1);
  t.mock.timers.tick(1200);
  assert.equal(done, 0, 'armed, waiting for the release');
  down(13);                                        // still held after the fill
  assert.equal(enters, 1, 'no restart on the screen');
  down(40);
  up(13);
  assert.equal(done, 1);
  assert.deepEqual(released, ['enter']);
  assert.equal(KP.ui.busy(), false);
  down(13);
  assert.equal(enters, 2, 'a new press goes through');
});

test('app: leaving the screen cancels an unfinished hold, OK stays swallowed until released', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { KP, down, up } = startApp();
  const holdEl = fakeHold();
  let done = 0, enters = 0;
  KP.screens.a = () => ({ el: fakeEl(), key: (act) => { if (act === 'enter') KP.ui.hold(holdEl, 1200, () => done++); return true; } });
  KP.screens.b = () => ({ el: fakeEl(), key: (act) => { if (act === 'enter') enters++; return true; } });
  KP.app.show('a');
  down(13);
  KP.app.push('b');
  t.mock.timers.tick(5000);
  assert.equal(done, 0);
  assert.ok(!holdEl.classList.has('holding'));
  down(13);
  assert.equal(enters, 0);
  up(13); down(13);
  assert.equal(enters, 1);
});

test('app: toast escapes message and title, shows longer for longer text', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { KP, toast, body } = startApp();
  assert.ok(toast.classList.has('glass'));
  KP.app.toast('<img src=x onerror=alert(1)>', { title: '<img src=y onerror=alert(2)>' });
  assert.ok(!toast.innerHTML.includes('<img'), toast.innerHTML);
  assert.ok(toast.innerHTML.includes('&lt;img src=x') && toast.innerHTML.includes('&lt;img src=y'));
  assert.ok(toast.innerHTML.includes('maintenant'));
  KP.app.toast('Court');
  assert.ok(!toast.innerHTML.includes('kp-note-tl'), 'no title row without a title');
  assert.equal(KP.app.toastMs('Court'), 3200);
  assert.equal(KP.app.toastMs('x'.repeat(50), 'Rappel'), 3000 + 40 * 56);
  assert.equal(KP.app.toastMs('x'.repeat(500)), 8000, 'capped');
  t.mock.timers.tick(3199);
  assert.ok(toast.classList.has('on') && body.classList.has('toasting'), 'the clock steps aside while shown');
  t.mock.timers.tick(1);
  assert.ok(!toast.classList.has('on') && !body.classList.has('toasting'));
});

test('app: OK selects the last index before a scheduled frame, leaving cancels a held arrow', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { KP, down, up } = startApp();
  const el = fakeEl(), scroll = KP.scroll.create(el), log = [];
  let i = 0;
  KP.screens.a = () => ({ el, scroll, key(act) {
    if (act === 'down') { i++; scroll.draw(() => log.push('draw ' + i)); }
    if (act === 'enter') log.push('OK ' + i);
  } });
  KP.screens.b = () => ({ el: fakeEl(), key() {} });
  KP.app.show('a');
  down(40); down(40); down(40);
  down(13); up(13); up(40);
  assert.deepEqual(log, ['draw 1', 'draw 3', 'OK 3']);
  down(40); down(40);
  KP.app.push('b');
  up(40);
  t.mock.timers.tick(1000);
  assert.deepEqual(log, ['draw 1', 'draw 3', 'OK 3', 'draw 4']);
  assert.ok(!scroll.held());
});
