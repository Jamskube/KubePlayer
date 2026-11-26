import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

// Fake webapis.avplay: real state machine (NONE -> IDLE -> READY -> PLAYING), counts concurrently open streams
// and refuses to open while one is still open, as a one-connection provider would.
function fakeAvplay() {
  const f = {
    st: 'NONE', live: 0, maxOpen: 0, opened: [], pos: 0, listener: null, prepares: [], playCalls: 0, methods: [], refuse: null, rects: [],
    setDisplayMethod(m) { if (m === f.refuse) throw new Error('TypeMismatchError'); f.methods.push(m); },
    getState: () => f.st,
    open(url) {
      if (f.st !== 'NONE') throw new Error('second stream opened while one is open');
      f.st = 'IDLE'; f.live++; f.maxOpen = Math.max(f.maxOpen, f.live); f.opened.push(url);
    },
    setDisplayRect(x, y, w, h) { f.rects.push([x, y, w, h]); },
    setListener(l) { f.listener = l; },
    prepareAsync(ok, ko) { f.prepares.push({ ok: () => { f.st = 'READY'; ok(); }, ko }); },
    play() { f.st = 'PLAYING'; f.playCalls++; },
    pause() { f.st = 'PAUSED'; },
    stop() { f.st = 'IDLE'; },
    close() { if (f.st !== 'NONE') f.live--; f.st = 'NONE'; },
    seekTo() {},
    getCurrentTime: () => f.pos,
    getDuration: () => 0,
    suspend() { f.suspended = (f.suspended || 0) + 1; },
    restore() { f.restored = (f.restored || 0) + 1; },
    getTotalTrackInfo: () => [
      { index: 0, type: 'VIDEO', extra_info: '{}' },
      { index: 1, type: 'AUDIO', extra_info: '{"language":"fra","channels":"6"}' },
      { index: 2, type: 'TEXT', extra_info: '{"track_lang":"eng"}' }
    ],
    setSelectTrack(type, i) { f.selected = [type, i]; },
    getCurrentStreamInfo: () => [{ index: 0, type: 'VIDEO' }, { index: 1, type: 'AUDIO' }],
    setSilentSubtitle(on) { f.silent = on; }
  };
  return f;
}

function setup() {
  const { player } = load(['player.js']);
  const av = fakeAvplay();
  player.use(av);
  const events = [];
  ['state', 'error', 'ended'].forEach((e) => player.on(e, (d) => events.push([e, d])));
  return { player, av, events };
}

test('rapid zap of 10 URLs opens only the last, never two streams at once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  player.open('http://x/live/u/p/0.ts');
  av.prepares[0].ok();
  for (let i = 1; i <= 10; i++) { player.zap(`http://x/live/u/p/${i}.ts`); t.mock.timers.tick(100); }
  assert.deepEqual(av.opened, ['http://x/live/u/p/0.ts'], 'nothing opens while keys keep coming');
  t.mock.timers.tick(300);
  assert.deepEqual(av.opened, ['http://x/live/u/p/0.ts', 'http://x/live/u/p/10.ts']);
  assert.equal(av.maxOpen, 1);
  assert.equal(av.live, 1);
  player.stop();
});

test('direct opens back to back close the previous stream first', () => {
  const { player, av } = setup();
  for (let i = 0; i < 10; i++) player.open(`u${i}`);
  assert.equal(av.opened.length, 10);
  assert.equal(av.maxOpen, 1);
  player.stop();
  assert.equal(av.live, 0);
});

test('stale callbacks from an abandoned stream are ignored', () => {
  const { player, av, events } = setup();
  player.open('A');
  const oldListener = av.listener;
  player.open('B');
  av.prepares[0].ok();
  assert.equal(av.playCalls, 0, 'A prepared late: must not play');
  av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  oldListener.onerror('PLAYER_ERROR_NOT_SUPPORTED_FILE');
  oldListener.onstreamcompleted();
  assert.equal(events.filter((e) => e[0] !== 'state').length, 0);
  av.prepares[1].ok();
  assert.equal(av.playCalls, 1);
  assert.equal(player.state(), 'playing');
  player.stop();
});

test('errors carry a French message', () => {
  const { player, av, events } = setup();
  player.open('A');
  av.prepares[0].ko({ name: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' });
  const err = events.find((e) => e[0] === 'error')[1];
  assert.equal(err.message, 'Ce téléviseur ne sait pas lire ce format.');
  assert.equal(av.live, 0, 'a failed stream is closed');
});

test('watchdog: frozen position reopens once, then emits an error', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setup();
  player.open('A', { retries: 1 });
  av.prepares[0].ok();
  for (let i = 0; i < 20; i++) { av.pos += 1000; t.mock.timers.tick(1000); }
  assert.equal(av.opened.length, 1, 'moving playhead: no reopen');
  t.mock.timers.tick(14000);
  assert.equal(av.live, 1, 'still open after 14 s frozen');
  t.mock.timers.tick(1000);
  assert.equal(av.live, 0, 'closed at 15 s');
  t.mock.timers.tick(1999);
  assert.equal(av.opened.length, 1, 'the reopen waits 2 s: the provider still counts the closed stream');
  t.mock.timers.tick(1);
  assert.equal(av.opened.length, 2, 'reopened once');
  assert.equal(av.maxOpen, 1);
  av.prepares[1].ok();
  t.mock.timers.tick(16000);
  assert.equal(av.opened.length, 2, 'no second reopen');
  const err = events.find((e) => e[0] === 'error');
  assert.ok(err, 'error emitted after the retry also froze');
  assert.equal(err[1].message, 'Le flux ne répond pas. Réessayez dans un instant.');
  assert.equal(av.live, 0);
});

test('watchdog ignores pause and suspend', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  player.open('A');
  av.prepares[0].ok();
  player.pause();
  t.mock.timers.tick(30000);
  player.resume();
  player.suspend();
  t.mock.timers.tick(30000);
  assert.equal(av.opened.length, 1);
  assert.equal(av.suspended, 1);
  player.restore();
  assert.equal(av.restored, 1);
  player.stop();
});

test('suspend only from READY/PLAYING/PAUSED', () => {
  const { player, av } = setup();
  player.open('A');
  player.suspend();
  assert.equal(av.suspended, undefined, 'IDLE: not suspended');
  player.restore();
  assert.equal(av.restored, undefined);
  player.stop();
});

test('tracks: language, channels and the one in use; selection and subtitle hiding forwarded', () => {
  const { player, av } = setup();
  player.open('A');
  assert.deepEqual(JSON.parse(JSON.stringify(player.getTracks())), [
    { type: 'AUDIO', index: 1, lang: 'fra', channels: 6, on: true },
    { type: 'TEXT', index: 2, lang: 'eng', channels: 0, on: false }
  ]);
  assert.equal(player.selectTrack('AUDIO', 1), true);
  assert.deepEqual(av.selected, ['AUDIO', 1]);
  assert.equal(player.subtitles(false), true);
  assert.equal(av.silent, true);
  player.stop();
});

test('picture format: auto by default, changed live, kept for the next stream, unknown modes refused', () => {
  const { player, av } = setup();
  player.open('A');
  assert.deepEqual(av.methods, ['PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO'], 'never left on the stretching default');
  av.prepares[0].ok();
  assert.equal(player.setFit('fill'), 'fill');
  assert.equal(av.methods.at(-1), 'PLAYER_DISPLAY_MODE_FULL_SCREEN', 'applied while playing');
  player.open('B');
  assert.equal(av.methods.at(-1), 'PLAYER_DISPLAY_MODE_FULL_SCREEN', 'remembered for the next stream');
  assert.equal(player.setFit('zoom'), '');
  assert.equal(av.methods.at(-1), 'PLAYER_DISPLAY_MODE_FULL_SCREEN');
  player.stop();
  const n = av.methods.length;
  assert.equal(player.setFit('bars'), 'bars', 'stored when nothing plays');
  assert.equal(av.methods.length, n, 'nothing sent to a closed player');
});

test('picture format: a firmware refusing auto falls back to letterbox, not to the stretch', () => {
  const { player, av } = setup();
  av.refuse = 'PLAYER_DISPLAY_MODE_AUTO_ASPECT_RATIO';
  player.open('A');
  assert.deepEqual(av.methods, ['PLAYER_DISPLAY_MODE_LETTER_BOX']);
  av.prepares[0].ok();
  assert.equal(player.setFit('auto'), 'bars');
  player.stop();
});

test('reconnect: network errors reopen up to opts.retries times, VOD at the last position, then give up', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setup();
  const tries = [];
  player.on('reconnect', (r) => tries.push(r.n + '/' + r.max));
  const seeks = [];
  av.seekTo = (ms) => seeks.push(ms);
  player.open('V', { seekable: true, retries: 3 });
  av.prepares[0].ok();
  av.listener.oncurrentplaytime(42000);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(av.live, 0, 'the broken stream is closed before the retry');
  t.mock.timers.tick(1999);
  assert.equal(av.opened.length, 1, 'first retry waits 2 s');
  t.mock.timers.tick(1);
  assert.equal(av.opened.length, 2);
  av.prepares[1].ok();
  assert.deepEqual(seeks, [42000], 'resumed where it broke');
  av.prepares[1].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  t.mock.timers.tick(4999);
  assert.equal(av.opened.length, 2, 'second retry waits 5 s');
  t.mock.timers.tick(1);
  assert.equal(av.opened.length, 3);
  av.prepares[2].ko({ name: 'PLAYER_ERROR_NETWORK' });
  t.mock.timers.tick(10000);
  av.prepares[3].ko({ name: 'PLAYER_ERROR_NETWORK' });
  assert.deepEqual(tries, ['1/3', '2/3', '3/3']);
  assert.equal(events.filter((e) => e[0] === 'error').length, 1, 'error after the third retry');
  assert.equal(av.maxOpen, 1);
  assert.equal(av.live, 0);
});

test('reconnect: a cut while paused reopens at the position and stays paused until resume', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  const seeks = [];
  av.seekTo = (ms) => seeks.push(ms);
  player.open('V', { seekable: true, retries: 3 });
  av.prepares[0].ok();
  av.listener.oncurrentplaytime(61000);
  player.pause();
  const plays = av.playCalls;
  av.listener.onerror('PLAYER_ERROR_NETWORK');
  t.mock.timers.tick(2000);
  av.prepares[1].ok();
  assert.deepEqual(seeks, [61000]);
  assert.equal(av.playCalls, plays, 'not played by the reconnection');
  assert.equal(player.state(), 'paused');
  player.resume();
  assert.equal(player.state(), 'playing');
  assert.equal(av.playCalls, plays + 1);
  player.open('W');
  av.prepares[2].ok();
  assert.equal(player.state(), 'playing', 'a new open never inherits the pause');
  player.stop();
});

test('reconnect: off (retries 0) fails at once; a format error is never retried', () => {
  const { player, av, events } = setup();
  player.open('L', { retries: 0 });
  av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.equal(av.opened.length, 1);
  player.open('V', { retries: 3 });
  av.prepares[1].ko({ name: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' });
  assert.equal(av.opened.length, 2);
  assert.equal(events.filter((e) => e[0] === 'error').length, 2);
});

test('reconnect: the count starts again once the stream has played 10 s in a row', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  const tries = [];
  player.on('reconnect', (r) => tries.push(r.n));
  player.open('L', { retries: 1 });
  av.prepares[0].ok();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  av.prepares[1].ok();
  for (let i = 0; i < 12; i++) { av.pos += 1000; t.mock.timers.tick(1000); }
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.deepEqual(tries, [1, 1]);
  player.stop();
});

test('stream info: avplay extra_info strings parsed, bandwidth read, missing fields left empty', () => {
  const { player, av } = setup();
  av.getCurrentStreamInfo = () => [{ index: 0, type: 'VIDEO', extra_info: '{"fourCC":"H264","Width":"1920","Height":"1080","Bit_rate":" 477000"}' }, { index: 1, type: 'AUDIO', extra_info: '{"fourCC":"AAC"}' }];
  av.getStreamingProperty = (p) => (p === 'CURRENT_BANDWIDTH' ? '5000000' : '');
  player.open('V');
  av.listener.onbufferingprogress(60);
  assert.deepEqual(JSON.parse(JSON.stringify(player.streamInfo())), { w: 1920, h: 1080, codec: 'H264', bitrate: 477000, audio: 'AAC', bandwidth: '5000000', buffer: { pct: 60 }, rebuffers: 0, reconnects: 0 });
  delete av.getStreamingProperty;
  av.getCurrentStreamInfo = () => { throw new Error('closed'); };
  assert.deepEqual(JSON.parse(JSON.stringify(player.streamInfo())), { w: 0, h: 0, codec: '', bitrate: 0, audio: '', bandwidth: '', buffer: { pct: 60 }, rebuffers: 0, reconnects: 0 });
  assert.equal(player.subtitleOffset(500), false, 'no setSubtitlePosition: reported, not thrown');
  av.setSubtitlePosition = (ms) => { av.subPos = ms; };
  assert.equal(player.subtitleOffset(-500), true);
  assert.equal(av.subPos, -500);
  player.stop();
});

test('external subtitles and the quality cap are set in IDLE, before prepare; a firmware refusing them still plays', () => {
  const { player, av } = setup();
  const order = [];
  const open = av.open;
  av.open = (u) => { open(u); order.push('open'); };
  av.setStreamingProperty = (k, v) => order.push(['prop', k, v, av.st]);
  av.setExternalSubtitlePath = (p) => order.push(['sub', p, av.st]);
  const prep = av.prepareAsync;
  av.prepareAsync = (ok, ko) => { order.push('prepare'); prep(ok, ko); };
  player.open('http://x/movie/u/p/1.m3u8', { adaptive: 'BITRATES=0~4000|STARTBITRATE=HIGHEST', subtitlePath: '/tmp/kp-sub-1.srt' });
  assert.deepEqual(order, ['open', ['prop', 'ADAPTIVE_INFO', 'BITRATES=0~4000|STARTBITRATE=HIGHEST', 'IDLE'], ['sub', '/tmp/kp-sub-1.srt', 'IDLE'], 'prepare']);
  av.setExternalSubtitlePath = () => { throw new Error('NotSupportedError'); };
  player.open('http://x/movie/u/p/2.mkv', { subtitlePath: '/tmp/x.srt' });
  av.prepares[1].ok();
  assert.equal(player.state(), 'playing');
  player.stop();
});

test('picture subtitles (type 1) and binary text never reach the screen as text', () => {
  const { player, av } = setup();
  const subs = [];
  player.on('subtitle', (s) => subs.push(JSON.parse(JSON.stringify(s))));
  player.open('V');
  av.prepares[0].ok();
  av.listener.onsubtitlechange(2000, 'Bonjour', 0);
  av.listener.onsubtitlechange(3000, '\u0000\u0001\u0089PNG', 1);
  av.listener.onsubtitlechange(1000, 'x\u0003\u0010y');
  // Tizen 9 ends each text cue with CR and NUL, and gives the type as a string (measured on the TV, 2026-11-24).
  av.listener.onsubtitlechange('2333', 'Zentropa présente\r\u0000', '0');
  av.listener.onsubtitlechange('1500', 'Une ligne\r\nDeux lignes\r\u0000', '0');
  av.listener.onsubtitlechange('2667', 'Pourquoi tu veux plus<br>qu\'on t\'appelle<BR/>Man ?\r\u0000', '0');
  assert.deepEqual(subs, [
    { text: 'Bonjour', ms: 2000, image: false },
    { text: '', ms: 3000, image: true },
    { text: '', ms: 1000, image: true },
    { text: 'Zentropa présente', ms: 2333, image: false },
    { text: 'Une ligne\nDeux lignes', ms: 1500, image: false },
    { text: 'Pourquoi tu veux plus\nqu\'on t\'appelle\nMan ?', ms: 2667, image: false }
  ]);
  player.stop();
});

test('watchdog: avplay refilling is left alone for 30 s, a frozen picture while playing only 15 s', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  player.open('L', { retries: 1 });
  av.prepares[0].ok();
  av.listener.onbufferingstart();
  assert.equal(player.state(), 'buffering');
  t.mock.timers.tick(29000);
  assert.equal(av.live, 1, 'a long refill is not taken for a frozen picture');
  av.listener.onbufferingcomplete();
  av.pos += 1000;
  t.mock.timers.tick(1000);
  assert.equal(player.streamInfo().rebuffers, 1);
  av.listener.onbufferingstart();
  t.mock.timers.tick(31000);
  assert.equal(av.live, 0, 'a refill that never ends is a cut');
  assert.equal(player.streamInfo().reconnects, 1);
  player.stop();
});

test('reconnect: without opts.retries, live tries 6 times and a film 3 (the Direct preview going full screen)', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (const [o, n] of [[{}, 6], [{ seekable: true }, 3]]) {
    const { player, av } = setup();
    const max = [];
    player.on('reconnect', (r) => max.push(r.max));
    player.open('S', o);
    av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
    assert.deepEqual(max, [n]);
    player.stop();
  }
});

test('reconnect: the code may sit in the message of a generic exception; avplay reporting one cut twice retries once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setup();
  const tries = [];
  player.on('reconnect', (r) => tries.push(r.n));
  player.open('L', { retries: 3 });
  av.prepares[0].ok();
  const first = av.listener;
  first.onerror({ name: 'UnknownError', message: 'PLAYER_ERROR_CONNECTION_FAILED' });
  first.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.deepEqual(tries, [1], 'one cut, one retry');
  t.mock.timers.tick(2000);
  av.prepares[1].ko({ name: 'UnknownError', message: 'something else' });
  assert.deepEqual(tries, [1], 'a generic error without a network code is not retried');
  assert.equal(events.filter((e) => e[0] === 'error').length, 1);
});

test('reconnect: a reopen that never answers is retried after 20 s', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  player.open('L', { retries: 1 });
  t.mock.timers.tick(19999);
  assert.equal(av.opened.length, 1);
  t.mock.timers.tick(1);
  assert.equal(av.live, 0, 'the hung open is closed');
  t.mock.timers.tick(2000);
  assert.equal(av.opened.length, 2);
  av.prepares[1].ok();
  t.mock.timers.tick(20000);
  assert.equal(av.opened.length, 2, 'an open that answered has no timer left');
  player.stop();
});

test('end of stream: live reconnects, a film ends', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setup();
  player.open('L', { retries: 3 });
  av.prepares[0].ok();
  av.listener.onstreamcompleted();
  t.mock.timers.tick(2000);
  assert.equal(av.opened.length, 2, 'live has no end: reopened');
  assert.equal(events.filter((e) => e[0] === 'ended').length, 0);
  player.open('V', { seekable: true, retries: 3 });
  av.prepares[2].ok();
  av.listener.onstreamcompleted();
  t.mock.timers.tick(2000);
  assert.equal(av.opened.length, 3, 'a film is not reopened');
  assert.equal(events.filter((e) => e[0] === 'ended').length, 1);
});

test('buffers: 5 s to start, then 10 s (live) or 15 s (film) after a stall, set in IDLE before prepare', () => {
  const { player, av } = setup();
  const order = [];
  av.setBufferingParam = (o, u, n) => order.push([o, u, n, av.st]);
  const prep = av.prepareAsync;
  av.prepareAsync = (ok, ko) => { order.push('prepare'); prep(ok, ko); };
  player.open('L');
  player.open('V', { seekable: true });
  assert.deepEqual(order, [
    ['PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 5, 'IDLE'], ['PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 10, 'IDLE'], 'prepare',
    ['PLAYER_BUFFER_FOR_PLAY', 'PLAYER_BUFFER_SIZE_IN_SECOND', 5, 'IDLE'], ['PLAYER_BUFFER_FOR_RESUME', 'PLAYER_BUFFER_SIZE_IN_SECOND', 15, 'IDLE'], 'prepare'
  ]);
  av.setBufferingParam = () => { throw new Error('TypeMismatchError'); };
  player.open('W');
  av.prepares[2].ok();
  assert.equal(player.state(), 'playing', 'a firmware refusing the buffer still plays');
  player.stop();
});

test('buffers: opts.buffer (the larger film reserve) replaces the defaults', () => {
  const { player, av } = setup();
  const got = [];
  av.setBufferingParam = (o, u, n) => got.push(n);
  player.open('V', { seekable: true, buffer: { play: 10, resume: 30 } });
  assert.deepEqual(got, [10, 30]);
  player.stop();
});

// Fake XMLHttpRequest: each request waits for the test to answer it with a final URL (redirect followed), an error or nothing.
function fakeXhr() {
  const reqs = [];
  class X {
    constructor() { this.readyState = 0; this.headers = {}; this.aborted = false; reqs.push(this); }
    open(m, u) { this.method = m; this.url = u; this.readyState = 1; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send() {}
    abort() { this.aborted = true; }
    answer(final) { this.responseURL = final; this.readyState = 2; this.onreadystatechange(); }
  }
  return { X, reqs };
}

test('resolve: a film opens on the redirect target, asked again at each reconnection; a host without redirect is not asked again', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { X, reqs } = fakeXhr();
  const { player } = load(['player.js'], { XMLHttpRequest: X });
  const av = fakeAvplay();
  player.use(av);
  player.open('http://panel:8080/movie/u/p/1.mkv', { seekable: true, resolve: true, retries: 1 });
  assert.equal(av.opened.length, 0, 'avplay waits for the address');
  assert.deepEqual([reqs[0].method, reqs[0].headers.Range], ['GET', 'bytes=0-0'], 'one byte asked, not the film');
  reqs[0].answer('http://cdn7:80/movie/tok123/1.mkv');
  assert.ok(reqs[0].aborted, 'dropped once the headers are in');
  assert.deepEqual(av.opened, ['http://cdn7:80/movie/tok123/1.mkv']);
  av.prepares[0].ok();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  assert.equal(reqs.length, 2, 'the token may have expired: asked again');
  reqs[1].answer('http://cdn7:80/movie/tok456/1.mkv');
  assert.equal(av.opened.at(-1), 'http://cdn7:80/movie/tok456/1.mkv');
  player.open('http://other:80/movie/u/p/2.mp4', { seekable: true, resolve: true });
  reqs[2].answer('http://other:80/movie/u/p/2.mp4');
  player.open('http://other:80/movie/u/p/3.mp4', { seekable: true, resolve: true });
  assert.equal(reqs.length, 3, 'no redirect on that host: not asked again');
  assert.equal(av.opened.at(-1), 'http://other:80/movie/u/p/3.mp4');
  assert.equal(av.maxOpen, 1);
  player.stop();
});

test('resolve: an error or no answer in 4 s opens the panel URL; an open replaced meanwhile never opens the old one', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { X, reqs } = fakeXhr();
  const { player } = load(['player.js'], { XMLHttpRequest: X });
  const av = fakeAvplay();
  player.use(av);
  player.open('http://a/movie/u/p/1.mkv', { seekable: true, resolve: true });
  reqs[0].onerror();
  assert.deepEqual(av.opened, ['http://a/movie/u/p/1.mkv']);
  player.open('http://a/movie/u/p/4.mkv', { seekable: true, resolve: true });
  assert.equal(reqs.length, 1, 'a host that refused the question is not asked again');
  assert.equal(av.opened.at(-1), 'http://a/movie/u/p/4.mkv');
  player.open('http://b/movie/u/p/2.mkv', { seekable: true, resolve: true });
  t.mock.timers.tick(4000);
  assert.ok(reqs[1].aborted);
  assert.equal(av.opened.at(-1), 'http://b/movie/u/p/2.mkv');
  player.open('http://c/movie/u/p/3.mkv', { seekable: true, resolve: true });
  player.stop();
  reqs[2].answer('http://c2/movie/x/3.mkv');
  assert.equal(av.opened.filter((u) => u.includes('c2')).length, 0, 'the late answer of a stopped open opens nothing');
  assert.equal(av.live, 0);
});

test('seek: the playhead standing still meanwhile is not a stall, and a cut reopens at the target', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  const seeks = [];
  player.open('V', { seekable: true, retries: 1 });
  av.prepares[0].ok();
  av.listener.oncurrentplaytime(10000);
  t.mock.timers.tick(14000);
  player.seek(600000);
  t.mock.timers.tick(14000);
  assert.equal(av.live, 1, 'the frozen count started again at the seek');
  av.seekTo = (ms) => seeks.push(ms);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  av.prepares[1].ok();
  assert.deepEqual(seeks, [600000]);
  player.stop();
});

test('opts.paused: a stream reopened under a paused picture waits paused instead of playing', () => {
  const { player, av } = setup();
  player.open('V', { start: 5000, seekable: true, paused: true });
  av.prepares[0].ok();
  assert.equal(player.state(), 'paused');
  assert.equal(av.playCalls, 0);
  player.open('W', { start: 0 });
  av.prepares[1].ok();
  assert.equal(player.state(), 'playing', 'the next open plays as usual');
  player.stop();
});

test('setRect moves the playing picture, and a zap still waiting opens in the new frame', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  const FULL = { x: 0, y: 0, w: 1920, h: 1080 }, PREVIEW = { x: 864, y: 208, w: 960, h: 540 };
  player.open('http://x/live/u/p/1.ts', { rect: PREVIEW });
  av.prepares[0].ok();
  player.setRect(FULL);
  assert.deepEqual(av.rects.at(-1), [0, 0, 1920, 1080]);
  // Full screen, a channel key, then Back before ZAP_MS: the new channel belongs in the preview.
  player.zap('http://x/live/u/p/2.ts', { rect: FULL });
  player.setRect(PREVIEW);
  t.mock.timers.tick(300);
  assert.equal(av.opened.at(-1), 'http://x/live/u/p/2.ts');
  assert.deepEqual(av.rects.at(-1), [864, 208, 960, 540]);
  player.stop();
});
