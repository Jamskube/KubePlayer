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
      { index: 1, type: 'AUDIO', extra_info: '{"language":"fra","channels":"6","fourCC":"DTS"}' },
      { index: 2, type: 'TEXT', extra_info: '{"track_lang":"eng"}' }
    ],
    setSelectTrack(type, i) { f.selected = [type, i]; },
    getCurrentStreamInfo: () => [{ index: 0, type: 'VIDEO' }, { index: 1, type: 'AUDIO' }],
    setSilentSubtitle(on) { f.silent = on; }
  };
  return f;
}

function setup() {
  const { player } = load(['xtream.js', 'player.js']);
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
    { type: 'AUDIO', index: 1, lang: 'fra', channels: 6, codec: 'DTS', on: true },
    { type: 'TEXT', index: 2, lang: 'eng', channels: 0, codec: '', on: false }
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

test('reconnect: the count starts again once the stream has played a minute, not 12 s', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setup();
  const tries = [];
  player.on('reconnect', (r) => tries.push(r.n));
  player.open('L', { retries: 1 });
  av.prepares[0].ok();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  av.prepares[1].ok();
  const play = (s) => { for (let i = 0; i < s; i++) { av.pos += 1000; t.mock.timers.tick(1000); } };
  play(62);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.deepEqual(tries, [1, 1]);
  t.mock.timers.tick(2000);
  av.prepares[2].ok();
  play(12);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.deepEqual(tries, [1, 1], 'cut again after 12 s: the same trouble, not a new one');
  assert.equal(player.state(), 'idle');
  player.stop();
});

test('stream info: avplay extra_info strings parsed, bandwidth read, missing fields left empty', () => {
  const { player, av } = setup();
  av.getCurrentStreamInfo = () => [{ index: 0, type: 'VIDEO', extra_info: '{"fourCC":"H264","Width":"1920","Height":"1080","Bit_rate":" 477000"}' }, { index: 1, type: 'AUDIO', extra_info: '{"fourCC":"AAC"}' }];
  av.getStreamingProperty = (p) => (p === 'CURRENT_BANDWIDTH' ? '5000000' : '');
  player.open('V');
  av.listener.onbufferingprogress(60);
  assert.deepEqual(JSON.parse(JSON.stringify(player.streamInfo())), { w: 1920, h: 1080, codec: 'H264', bitrate: 477000, audio: 'AAC', bandwidth: '5000000', buffer: { pct: 60 }, rebuffers: 0, reconnects: 0, net: '' });
  delete av.getStreamingProperty;
  av.getCurrentStreamInfo = () => { throw new Error('closed'); };
  assert.deepEqual(JSON.parse(JSON.stringify(player.streamInfo())), { w: 0, h: 0, codec: '', bitrate: 0, audio: '', bandwidth: '', buffer: { pct: 60 }, rebuffers: 0, reconnects: 0, net: '' });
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
  const { player } = load(['xtream.js', 'player.js'], { XMLHttpRequest: X });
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
  const { player } = load(['xtream.js', 'player.js'], { XMLHttpRequest: X });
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

// The watch screen's stream: opts.persist. clock stands in for Date.now(), net for the TV's link to its router.
function setupHeld(extra = {}) {
  const clock = { t: 1e12 }, net = { up: true, type: 1, level: 4 }, lines = [];
  const KP = load(['xtream.js', 'player.js'], {
    Date: { now: () => clock.t },
    webapis: { network: { isConnectedToGateway: () => net.up, getActiveConnectionType: () => net.type, getWiFiSignalStrengthLevel: () => net.level } },
    ...extra
  });
  KP.errlog = { record: (l) => lines.push(l) };
  const av = fakeAvplay(), events = [], seeks = [];
  av.seekTo = (ms) => seeks.push(ms);
  KP.player.use(av);
  ['error', 'reconnect', 'suspend'].forEach((e) => KP.player.on(e, (d) => events.push([e, d])));
  return { KP, player: KP.player, av, events, seeks, clock, net, lines };
}
const count = (events, name) => events.filter((e) => e[0] === name).length;
const copy = (v) => JSON.parse(JSON.stringify(v));

test('persist: a stream that never holds is asked for 5 min more, then only on retry(); back in the preview it is dropped', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  // One second at a time: a single long tick() runs a chain of timeouts only once.
  let clock;
  const wait = (s) => { for (let i = 0; i < s; i++) { clock.t += 1000; t.mock.timers.tick(1000); } };
  // Refused at once, or cut after 12 s of picture (the account in use elsewhere): 950 and 2000 opens in 8 h before.
  for (const seconds of [0, 12]) {
    const { player, av, events, ...held } = setupHeld();
    clock = held.clock;
    let answered = 0;
    const night = (s) => {
      for (let i = 0; i < s; i++) {
        if (av.prepares.length > answered) {
          const p = av.prepares[answered++];
          if (seconds) {
            p.ok();
            for (let k = 0; k < seconds; k++) { av.pos += 1000; wait(1); }
            av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
          } else p.ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
        }
        wait(1);
      }
    };
    player.open('L', { retries: 6, persist: true });
    night(1800);
    assert.equal(av.opened.length, 17, 'the open, 6 quick tries and 10 slow ones');
    assert.equal(copy(events.at(-1)[1]).stopped, true);
    assert.equal(count(events, 'error'), 0, 'the viewer keeps the screen and the choice');
    wait(3600);
    assert.equal(av.opened.length, 17);
    assert.equal(av.live, 0);
    player.retry();
    assert.equal(av.opened.length, 18, 'OK asks again');
    night(1800);
    assert.equal(av.opened.length, 28, 'and gives it 5 min more');
    player.persist(false);
    assert.equal(player.state(), 'idle');
    assert.equal(av.maxOpen, 1);
  }
});

test('persist: the tries spent, the stream is asked again every 30 s and at once on retry()', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events, clock } = setupHeld();
  const ko = () => av.prepares.at(-1).ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  player.open('L', { retries: 1, persist: true });
  ko();
  t.mock.timers.tick(2000);
  ko();
  assert.equal(count(events, 'error'), 0, 'no error: the viewer is not thrown out');
  assert.equal(copy(events.at(-1)[1]).slow, true);
  t.mock.timers.tick(29999);
  assert.equal(av.opened.length, 2, 'the slow try waits 30 s');
  t.mock.timers.tick(1);
  assert.equal(av.opened.length, 3);
  ko();
  for (let i = 0; i < 10; i++) player.retry();
  assert.equal(av.opened.length, 3, 'not twice within 5 s of the last start');
  clock.t += 5000;
  player.retry();
  assert.equal(av.opened.length, 4, 'OK asks again now');
  av.prepares.at(-1).ok();
  for (let i = 0; i < 31; i++) { av.pos += 1000; t.mock.timers.tick(1000); }
  assert.equal(av.opened.length, 4, 'the try it replaced does not fire');
  player.retry();
  assert.equal(av.opened.length, 4, 'nothing to retry while it plays');
  assert.equal(av.maxOpen, 1);
  player.stop();
  // Witness: without persist the same failures end in an error, as before.
  const w = setupHeld();
  w.player.open('L', { retries: 1 });
  w.av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  t.mock.timers.tick(2000);
  w.av.prepares[1].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.equal(count(w.events, 'error'), 1);
});

test('persist: off the network no try is spent, the stream opens when the link is back, and after 30 s anyway', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events, net } = setupHeld();
  player.open('L', { retries: 2, persist: true });
  av.prepares[0].ok();
  net.up = false;
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.deepEqual(copy(events.at(-1)[1]), { n: 0, max: 2, slow: false, offline: true });
  // One second at a time: a single long tick() runs a chain of timeouts only once.
  const wait = (s) => { for (let i = 0; i < s; i++) t.mock.timers.tick(1000); };
  wait(21);
  assert.equal(av.opened.length, 1, 'nothing opens into a dead link');
  net.up = true;
  wait(2);
  assert.equal(av.opened.length, 2, 'opened within 2 s of the link coming back');
  av.prepares[1].ok();
  // A TV that says "off" for ever while the stream would answer.
  net.up = false;
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  wait(29);
  assert.equal(av.opened.length, 2);
  wait(1);
  assert.equal(av.opened.length, 3, 'tried anyway after 30 s');
  av.prepares[2].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.equal(copy(events.at(-1)[1]).n, 0, 'still no try spent');
  assert.equal(count(events, 'error'), 0);
  for (let i = 0; i < 1800; i++) {
    wait(1);
    if (av.prepares.length === av.opened.length && av.live) av.prepares.at(-1).ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  }
  assert.equal(av.opened.length, 12, 'ten blind openings in all, then only the link is watched');
  net.up = true;
  wait(2);
  assert.equal(av.opened.length, 13, 'the link back still opens');
  player.stop();
  // Witness: the Direct preview (no persist) does not wait for the network, it counts its tries.
  const w = setupHeld();
  w.net.up = false;
  w.player.open('L', { retries: 1 });
  w.av.prepares[0].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.deepEqual(copy(w.events.at(-1)[1]), { n: 1, max: 1, slow: false, offline: false });
  w.player.stop();
});

test('a stream that has shown pictures is retried whatever avplay says; one that never played is not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setupHeld();
  player.open('V', { seekable: true, retries: 2 });
  av.prepares[0].ok();
  av.pos = 900000;
  for (let i = 0; i < 5; i++) { av.pos += 1000; t.mock.timers.tick(1000); }
  av.listener.onerror('PLAYER_ERROR_NOT_SUPPORTED_FILE');
  assert.equal(count(events, 'error'), 0, 'fifteen minutes in, it is a cut, not a format');
  t.mock.timers.tick(2000);
  assert.equal(av.opened.length, 2);
  av.prepares[1].ko({ name: 'PLAYER_ERROR_GENEREIC' });
  assert.equal(count(events, 'error'), 0, 'the reopen of a film that played is retried too');
  // A resumed film: the playhead jumps once, from 0 to where it resumes, and nothing has been shown yet.
  player.open('W', { seekable: true, start: 600000, retries: 2 });
  av.prepares.at(-1).ok();
  av.pos = 0;
  t.mock.timers.tick(1000);
  av.pos = 600000;
  t.mock.timers.tick(1000);
  av.listener.oncurrentplaytime(600000);
  av.listener.onerror('PLAYER_ERROR_NOT_SUPPORTED_FILE');
  assert.equal(count(events, 'error'), 1, 'a seek that lands is not a picture: the format error is told');
});

test('persist(false) reaches a channel change still waiting: back in the preview it does not hold on for ever', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, events } = setupHeld();
  player.open('L1', { retries: 1 });
  av.prepares[0].ok();
  player.persist(true);
  player.zap('L2', { retries: 1, persist: true });
  player.persist(false);
  t.mock.timers.tick(300);
  av.prepares[1].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  t.mock.timers.tick(2000);
  av.prepares[2].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  assert.equal(count(events, 'error'), 1, 'the preview gives up and says so');
});

test('soft repair: a film frozen 8 s is asked for again in place; the reopen only comes if nothing moves', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const play = (h, n) => { for (let i = 0; i < n; i++) { h.av.pos += 1000; t.mock.timers.tick(1000); } };
  const h = setupHeld();
  h.player.open('V', { seekable: true, soft: true, retries: 1 });
  h.av.prepares[0].ok();
  h.av.pos = 60000;
  play(h, 5);
  t.mock.timers.tick(7000);
  assert.deepEqual(h.seeks, [], 'not before 8 s');
  t.mock.timers.tick(1000);
  assert.deepEqual(h.seeks, [65000], 'the same place, asked again');
  assert.equal(h.av.live, 1, 'the stream stays open: the picture stays on screen');
  play(h, 4);
  assert.equal(h.av.opened.length, 1, 'it moved again: no reopen');
  assert.ok(h.lines.some((l) => /réparé sans réouverture/.test(l)), 'the journal says which repair worked');
  t.mock.timers.tick(14000);
  assert.deepEqual(h.seeks, [65000], 'one soft repair until the film has played 10 s in a row');
  t.mock.timers.tick(1000);
  assert.equal(h.av.live, 0, 'frozen again: the reopen at 15 s, as before');
  assert.ok(!h.lines.some((l) => /sans effet/.test(l)), 'the repair that worked is not written off as useless');
  h.player.stop();
  // A soft try that changes nothing: avplay answers the seek with a refill, whose 30 s must not delay the reopen.
  const n = setupHeld();
  n.player.open('V', { seekable: true, soft: true, retries: 1 });
  n.av.prepares[0].ok();
  play(n, 5);
  t.mock.timers.tick(8000);
  assert.equal(n.seeks.length, 1);
  n.av.listener.onbufferingstart();
  t.mock.timers.tick(11000);
  assert.equal(n.av.live, 1, '12 s are given to the soft try');
  t.mock.timers.tick(1000);
  assert.equal(n.av.live, 0, 'then the reopen, 20 s after the freeze and not 30');
  assert.ok(n.lines.some((l) => /flux redemandé sans effet/.test(l)));
  n.player.stop();
  // Witnesses: live or replay (no opts.soft) is never seeked; a film that has not moved yet neither.
  const w = setupHeld();
  w.player.open('L', { retries: 1 });
  w.av.prepares[0].ok();
  play(w, 5);
  t.mock.timers.tick(14000);
  assert.deepEqual(w.seeks, []);
  w.player.stop();
  const f = setupHeld();
  f.player.open('V', { seekable: true, soft: true, retries: 1 });
  f.av.prepares[0].ok();
  t.mock.timers.tick(14000);
  assert.deepEqual(f.seeks, [], 'an opening that has shown nothing is left to its own seek');
  f.player.stop();
});

test('refill: a percentage that moves is not a frozen picture; 90 s of it is', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, seeks, lines } = setupHeld();
  player.open('V', { seekable: true, soft: true, retries: 1 });
  av.prepares[0].ok();
  for (let i = 0; i < 5; i++) { av.pos += 1000; t.mock.timers.tick(1000); }
  av.listener.onbufferingstart();
  for (let i = 1; i <= 89; i++) { av.listener.onbufferingprogress(i); t.mock.timers.tick(1000); }
  assert.equal(av.live, 1, 'slow but alive: left alone well past 30 s');
  assert.deepEqual(seeks, [], 'and not seeked: that would throw away what it has loaded');
  av.listener.onbufferingprogress(90);
  t.mock.timers.tick(1000);
  assert.equal(av.live, 0, 'a refill that takes 90 s is reopened');
  assert.ok(lines.some((l) => /tampon trop lent/.test(l)));
  player.stop();
  // Witness: live keeps its 30 s, a reopen being also what brings it back to the live edge.
  const w = setupHeld();
  w.player.open('L', { retries: 1 });
  w.av.prepares[0].ok();
  for (let i = 0; i < 5; i++) { w.av.pos += 1000; t.mock.timers.tick(1000); }
  w.av.listener.onbufferingstart();
  for (let i = 1; i <= 30; i++) { w.av.listener.onbufferingprogress(i); t.mock.timers.tick(1000); }
  assert.equal(w.av.live, 0);
  w.player.stop();
});

test('long pause: a film paused 5 min is reopened at its position on resume; a short pause is not', () => {
  const h = setupHeld();
  h.player.open('V', { seekable: true, soft: true });
  h.av.prepares[0].ok();
  h.av.pos = 1200000;
  h.player.pause();
  h.clock.t += 299000;
  h.player.resume();
  assert.deepEqual([h.av.opened.length, h.player.state(), h.seeks.length], [1, 'playing', 0], 'under 5 min: plain resume');
  h.player.pause();
  h.clock.t += 300000;
  let openAtEvent = -1;
  h.player.on('reconnect', () => { openAtEvent = h.av.live; });
  h.player.resume();
  assert.equal(openAtEvent, 1, 'announced while the old stream is still open: its audio track can be read');
  assert.deepEqual(copy(h.events.at(-1)), ['reconnect', { n: 0, max: 3, resumed: true }]);
  assert.deepEqual([h.av.opened.length, h.av.maxOpen, h.player.state(), h.seeks.length], [2, 1, 'opening', 0], 'reopened at once, no seek in place');
  h.av.prepares[1].ok();
  assert.deepEqual([h.seeks, h.player.state()], [[1200000], 'playing'], 'at the position, playing');
  assert.ok(h.lines.some((l) => /reprise après 5 min de pause : flux rouvert/.test(l)));
  h.player.stop();
  const w = setupHeld();
  w.player.open('R', { seekable: true });
  w.av.prepares[0].ok();
  w.player.pause();
  w.clock.t += 3600000;
  w.player.resume();
  assert.deepEqual([w.av.opened.length, w.seeks.length], [1, 0], 'a replay (no opts.soft) is never reopened');
  w.player.stop();
});

test('journal: refills of 3 s and more with their length, the network beside every line; suspend is announced first', () => {
  const { player, av, events, clock, net, lines } = setupHeld();
  player.open('L');
  av.prepares[0].ok();
  av.listener.onbufferingstart();
  clock.t += 2900;
  av.listener.onbufferingcomplete();
  assert.deepEqual(lines, [], 'a blink is not written');
  av.listener.onbufferingstart();
  clock.t += 7400;
  av.listener.onbufferingcomplete();
  assert.equal(lines.length, 1);
  assert.ok(lines[0].includes('rechargement de 7 s'));
  assert.ok(lines[0].includes('Wi-Fi 4/5'));
  assert.equal(player.streamInfo().net, 'Wi-Fi 4/5');
  net.type = 3;
  assert.equal(player.streamInfo().net, 'câble');
  av.suspend = () => { av.suspendedAfter = count(events, 'suspend'); };
  player.suspend();
  assert.equal(av.suspendedAfter, 1, 'the position can still be read when the screen is told');
  player.stop();
});

test('resolve: a reconnection that cannot ask does not mark the host as one without redirect', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { X, reqs } = fakeXhr();
  const { player, av } = setupHeld({ XMLHttpRequest: X });
  player.open('http://panel:8080/movie/u/p/1.mkv', { seekable: true, resolve: true, persist: true });
  reqs[0].answer('http://cdn7:80/movie/tok1/1.mkv');
  av.prepares[0].ok();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  reqs[1].onerror();
  assert.equal(av.opened.at(-1), 'http://panel:8080/movie/u/p/1.mkv', 'the panel URL meanwhile');
  player.open('http://panel:8080/movie/u/p/2.mkv', { seekable: true, resolve: true });
  assert.equal(reqs.length, 3, 'the next film still asks for its redirect');
  player.stop();
});

test('restore: a try still waiting from a cut during the sleep does not reopen over the stream restore() opened', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setupHeld();
  player.open('L', { retries: 3, persist: true });
  av.prepares[0].ok();
  player.suspend();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  av.restore = () => { throw new Error('InvalidStateError'); };
  player.restore();
  assert.equal(av.opened.length, 2, 'the TV wakes: reopened at once');
  t.mock.timers.tick(2000);
  assert.equal(av.opened.length, 2, 'and not a second time by the try that was waiting');
  assert.equal(av.maxOpen, 1);
  player.stop();
});

test('journal: a cut and every quick try that fails are written, numbered; the slow tries once', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av, lines } = setupHeld();
  const ko = () => av.prepares.at(-1).ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  player.open('L', { retries: 2, persist: true });
  av.prepares[0].ok();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(2000);
  ko();
  t.mock.timers.tick(5000);
  ko();
  t.mock.timers.tick(30000);
  ko();
  const cuts = lines.filter((l) => /CONNECTION_FAILED/.test(l));
  assert.equal(cuts.length, 3, 'the cut, try 1 and try 2; the first slow try repeats try 2 and is not written');
  assert.match(cuts[1], /· essai 1 ·/);
  assert.match(cuts[2], /· essai 2 ·/);
  assert.doesNotMatch(cuts[0], /essai/);
  player.stop();
});

test('jerks: four refills begun within 20 s reopen a film once; a seek, a slower pace and a live stream do not', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const blink = (h, gap) => { h.clock.t += gap; h.av.listener.onbufferingstart(); h.av.listener.onbufferingcomplete(); };
  const h = setupHeld();
  h.player.open('V', { seekable: true, soft: true });
  h.av.prepares[0].ok();
  h.av.pos = 600000;
  t.mock.timers.tick(1000);
  for (let i = 0; i < 3; i++) blink(h, 2000);
  assert.equal(h.av.opened.length, 1, 'three: left alone');
  h.clock.t += 2000;
  h.av.listener.onbufferingstart();
  assert.deepEqual([h.av.live, count(h.events, 'reconnect')], [0, 1], 'the fourth closes the stream');
  assert.ok(h.lines.some((l) => /saccades/.test(l)));
  t.mock.timers.tick(2000);
  h.av.prepares[1].ok();
  assert.deepEqual(h.seeks, [600000], 'reopened where the film was');
  for (let i = 0; i < 6; i++) blink(h, 2000);
  assert.equal(h.av.opened.length, 2, 'still jerky after the reopen: a slow line, not reopened in a loop');
  h.clock.t += 120000;
  for (let i = 0; i < 4; i++) blink(h, 2000);
  assert.equal(h.av.live, 0, 'two minutes later it is tried again: closed, the reopen waiting its turn');
  h.player.stop();
  const slow = setupHeld();
  slow.player.open('V', { seekable: true, soft: true });
  slow.av.prepares[0].ok();
  for (let i = 0; i < 8; i++) blink(slow, 7000);
  assert.equal(slow.av.opened.length, 1, 'a refill every 7 s is three within 20 s');
  for (let i = 0; i < 8; i++) { blink(slow, 1000); if (i % 3 === 2) slow.player.seek(1000 * i); }
  assert.equal(slow.av.opened.length, 1, 'each seek refills once and starts the count again');
  slow.player.stop();
  const live = setupHeld();
  live.player.open('L', {});
  live.av.prepares[0].ok();
  for (let i = 0; i < 8; i++) blink(live, 1000);
  assert.equal(live.av.opened.length, 1, 'live: its refills are its line');
  live.player.stop();
});

// Start in the final minutes of a title, with independent AVPlay clock and time events.
function credits(t, duration, remaining) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld();
  h.av.getDuration = () => duration;
  h.player.on('ended', () => h.events.push(['ended']));
  h.player.open('V', { seekable: true, soft: true, persist: true });
  h.av.prepares[0].ok();
  let pos = duration - remaining - 5000;
  h.advance = (ms, poll = true) => {
    pos += ms;
    h.clock.t += ms;
    if (poll) h.av.pos = pos;
    h.av.listener.oncurrentplaytime(pos);
    t.mock.timers.tick(ms);
  };
  h.refill = () => {
    h.av.listener.onbufferingstart();
    h.av.listener.onbufferingcomplete();
  };
  for (let i = 0; i < 5; i++) h.advance(1000);
  return h;
}

test('film credits: a burst of refills does not close the file or swallow its completion', t => {
  const h = credits(t, 6000000, 120000);
  for (let i = 0; i < 4; i++) { h.advance(200); h.refill(); }
  for (let i = 0; i < 119; i++) h.advance(1000);
  assert.deepEqual(h.events, []);
  assert.equal(h.av.live, 1);
  assert.deepEqual(h.seeks, []);
  assert.equal(h.player.streamInfo().rebuffers, 4);
  assert.equal(h.player.streamInfo().reconnects, 0);
  h.advance(200);
  h.av.listener.onstreamcompleted();
  t.mock.timers.tick(30000);
  assert.deepEqual(h.events, [['ended']]);
  assert.equal(h.av.opened.length, 1);
});

test('episode credits: repeated buffer events while playback keeps pace are not a cut', t => {
  const h = credits(t, 1320000, 174000);
  for (let i = 0; i < 8; i++) {
    h.advance(1000);
    h.advance(1000);
    h.refill();
  }
  assert.deepEqual(h.events, []);
  assert.equal(h.player.state(), 'playing');
  assert.equal(h.av.opened.length, 1);
  assert.equal(h.lines.length, 0, 'no synchronous log writes during the burst');
  h.player.stop();
  assert.equal(h.lines.length, 1);
  assert.match(h.lines[0], /rechargements rapprochés.*retard estimé 0 ms.*8 rechargements au total/);
});

test('credits: keep the largest short delay and log it once after completion', t => {
  const h = credits(t, 3600000, 120000);
  for (let i = 0; i < 6; i++) {
    h.advance(1000);
    h.av.listener.onbufferingstart();
    h.clock.t += 250;
    t.mock.timers.tick(250);
    h.av.listener.onbufferingcomplete();
  }
  assert.deepEqual(h.lines, []);
  assert.equal(h.player.streamInfo().reconnects, 0);
  h.av.listener.onstreamcompleted();
  h.player.stop();
  h.player.open('next', { seekable: true, soft: true });
  h.player.stop();
  assert.equal(h.lines.length, 1);
  assert.match(h.lines[0], /vers 3486 s.*retard estimé 1250 ms sur 6250 ms.*6 rechargements au total/);
  assert.deepEqual(h.events, [['ended']]);
});

test('credits: advancing time events keep a stale clock read from triggering repair', t => {
  const h = credits(t, 6000000, 120000);
  for (let i = 0; i < 20; i++) h.advance(1000, false);
  assert.deepEqual(h.seeks, []);
  assert.deepEqual(h.events, []);
  assert.equal(h.player.position(), 5900000, 'save the advancing time on exit');
  h.av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(h.events.at(-1)[1].position, 5900000);
  h.player.stop();
});

test('credits: repeated refills with real lost playback still reconnect at the last position', t => {
  const h = credits(t, 6000000, 120000);
  for (let i = 0; i < 4; i++) {
    h.advance(1000);
    h.clock.t += 2000;
    t.mock.timers.tick(2000);
    h.refill();
  }
  assert.equal(count(h.events, 'reconnect'), 1);
  assert.ok(h.lines.some(l => /saccades.*retard 6 s/.test(l)));
  t.mock.timers.tick(2000);
  h.av.prepares[1].ok();
  assert.deepEqual(h.seeks, [5884000]);
  assert.equal(h.av.maxOpen, 1);
  h.player.stop();
});

test('credits: a harmless burst does not mask a later freeze, even with repeated time events', t => {
  const h = credits(t, 6000000, 120000);
  for (let i = 0; i < 4; i++) h.refill();
  h.advance(1000);
  for (let i = 0; i < 15; i++) {
    h.clock.t += 1000;
    h.av.listener.oncurrentplaytime(h.av.pos);
    t.mock.timers.tick(1000);
  }
  assert.deepEqual(h.seeks, [5881000]);
  assert.ok(h.lines.some(l => /position figée/.test(l)));
  assert.equal(count(h.events, 'reconnect'), 1);
  assert.equal(count(h.events, 'ended'), 0);
  t.mock.timers.tick(2000);
  h.av.prepares[1].ok();
  assert.deepEqual(h.seeks, [5881000, 5881000]);
  assert.equal(h.av.maxOpen, 1);
  h.player.stop();
});

test('refill timing excludes a pause or suspension and forgets old time events on rewind', t => {
  const h = credits(t, 6000000, 120000);
  for (const [stop, resume] of [['pause', 'resume'], ['suspend', 'restore']]) {
    for (let i = 0; i < 3; i++) { h.advance(1000); h.refill(); }
    h.player[stop]();
    h.clock.t += 5000;
    t.mock.timers.tick(5000);
    h.player[resume]();
    h.advance(1000);
    h.refill();
  }
  assert.equal(count(h.events, 'reconnect'), 0);
  h.player.seek(60000);
  h.av.listener.oncurrentplaytime(h.av.pos + 1); // One last event from before the rewind.
  for (let i = 1; i <= 20; i++) { h.av.pos = 60000 + i * 1000; t.mock.timers.tick(1000); }
  assert.deepEqual(h.seeks, [60000]);
  assert.equal(count(h.events, 'reconnect'), 0);
  h.av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(h.events.at(-1)[1].position, 80000);
  h.player.stop();
});

test('rewind: time events progressing below a stale clock still count as playback', t => {
  const h = credits(t, 6000000, 120000);
  h.player.seek(60000);
  for (let i = 1; i <= 20; i++) {
    h.av.listener.oncurrentplaytime(60000 + i * 1000);
    t.mock.timers.tick(1000);
  }
  assert.deepEqual(h.seeks, [60000]);
  assert.equal(h.player.position(), 80000);
  assert.deepEqual(h.events, []);
  h.player.stop();
});

test('rapid consecutive refills still detect accumulated delay when each burst is brief', t => {
  const h = credits(t, 6000000, 120000);
  for (let i = 0; i < 10 && h.av.live; i++) {
    h.advance(100);
    h.clock.t += 400;
    t.mock.timers.tick(400);
    h.refill();
  }
  assert.equal(count(h.events, 'reconnect'), 1);
  assert.ok(h.lines.some(l => /saccades/.test(l)));
  h.player.stop();
});

test('terminal error offers the last playable position after closing, including before the first frame', () => {
  const { player, av, events } = setup();
  player.open('a', { seekable: true, start: 67000, retries: 0 });
  av.prepares[0].ko({ name: 'PLAYER_ERROR_NOT_SUPPORTED_FORMAT' });
  assert.equal(av.live, 0);
  assert.equal(events.at(-1)[1].position, 67000);
  player.open('b', { seekable: true, start: events.at(-1)[1].position, retries: 0 });
  av.prepares[1].ok();
  av.listener.oncurrentplaytime(120200);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(events.at(-1)[1].position, 120200);
  assert.equal(av.maxOpen, 1);
  assert.equal(av.live, 0);
});

for (const status of [403, 511, 513]) test('explicit '+status+' on a media probe stops before opening AVPlay and Back aborts outstanding probes', t => {
  t.mock.timers.enable({ apis: ['setTimeout','setInterval'] });
  const { X, reqs } = fakeXhr(), av = fakeAvplay();
  const { player } = load(['xtream.js', 'player.js'], { XMLHttpRequest: X });
  player.use(av);
  const url = 'http://panel/movie/demo/demo/1.mp4';
  const opts = { seekable:true, resolve:true, retries:3, persist:true };
  player.open(url, opts);
  reqs[0].status = status;
  reqs[0].answer(url);
  t.mock.timers.tick(600000);
  assert.equal(player.state(), 'idle');
  assert.equal(reqs.length, 1);
  assert.equal(av.opened.length, 0);
  for (let i = 0; i < 10; i++) player.open(url, opts);
  assert.equal(reqs.length, 1, 'OK held on a refusal sends nothing at once');
  t.mock.timers.tick(5000);
  assert.equal(reqs.length, 2, 'then one request');
  player.stop();
  assert.ok(reqs[1].aborted);
  t.mock.timers.tick(5000);
  assert.equal(av.opened.length, 0);
});

// Plays `s` seconds of picture on the stream now open.
function roll(t, h, s) { for (let i = 0; i < s; i++) { h.av.pos += 1000; h.clock.t += 1000; t.mock.timers.tick(1000); } }

for (const seekable of [true, false]) test('a refusal after a picture gets the three quick tries, no more, then the account rests: ' + (seekable ? 'film' : 'live'), t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld(), rests = [];
  const { player, av, events } = h;
  h.KP.app = { refused: () => false, streamRefused: s => rests.push(s) };
  player.open('V', { seekable, persist: true });
  av.prepares[0].ok();
  roll(t, h, 5);
  const refuse = () => { av.listener.onevent('PLAYER_MSG_HTTP_ERROR_CODE', '403'); av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED'); };
  refuse();
  const at = [];
  for (let s = 1; s <= 600; s++) {
    const n = av.opened.length;
    t.mock.timers.tick(1000);
    if (av.opened.length > n) { at.push(s); refuse(); }
  }
  assert.deepEqual(at, [2, 7, 17], '2, 5 then 10 s');
  assert.equal(player.state(), 'idle');
  assert.equal(count(events, 'error'), 1);
  assert.match(events.at(-1)[1].message, /HTTP 403/);
  assert.deepEqual(rests, [403]);
});

test('a refusal seen in passing is forgotten after a minute of picture: a cut later neither names it nor rests the account', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld(), { player, av, events } = h, rests = [];
  h.KP.app = { refused: () => false, streamRefused: s => rests.push(s) };
  player.open('V', { seekable: true, retries: 0 });
  av.prepares[0].ok();
  roll(t, h, 5);
  av.listener.onevent('PLAYER_MSG_HTTP_ERROR_CODE', '403');
  roll(t, h, 61);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(count(events, 'error'), 1);
  assert.match(events.at(-1)[1].message, /ne répond pas/);
  assert.deepEqual(rests, []);
});

test('an account refused by the API reopens nothing by itself after a cut; OK still asks', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld(), { player, av, events, clock, net } = h;
  h.KP.app = { refused: () => true };
  player.open('V', { seekable: true, persist: true });
  av.prepares[0].ok();
  roll(t, h, 20);
  net.up = false;
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(copy(events.at(-1)[1]).stopped, true);
  for (let i = 0; i < 600; i++) t.mock.timers.tick(1000);
  assert.equal(av.opened.length, 1);
  clock.t += 600000;
  player.retry();
  assert.equal(av.opened.length, 2);
  player.stop();
});

test('refused after a picture on a TV that says it is off the network: still three tries', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld(), { player, av, net } = h;
  player.open('V', { seekable: true, persist: true });
  av.prepares[0].ok();
  roll(t, h, 5);
  net.up = false;
  const refuse = () => { av.listener.onevent('PLAYER_MSG_HTTP_ERROR_CODE', '403'); av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED'); };
  refuse();
  for (let s = 0, n = 1; s < 900; s++) { t.mock.timers.tick(1000); if (av.opened.length > n) { n++; refuse(); } }
  assert.equal(av.opened.length, 4);
});

test('the account refused while a try waits: it does not open; the preview gives up; a trailer goes on', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  for (const [opts, opened, last] of [[{ seekable: true, persist: true }, 1, 'reconnect'], [{}, 1, 'error'], [{ seekable: true, trailer: true }, 2, 'reconnect']]) {
    const h = setupHeld(), { player, av, events } = h;
    let refused = false;
    h.KP.app = { refused: () => refused };
    player.open('V', opts);
    av.prepares[0].ok();
    roll(t, h, 20);
    av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
    refused = true;
    t.mock.timers.tick(2000);
    assert.equal(av.opened.length, opened, JSON.stringify(opts));
    assert.equal(events.at(-1)[0], last);
    if (opts.persist) assert.equal(copy(events.at(-1)[1]).stopped, true);
    player.stop();
  }
  // Already refused when the preview is cut: an error, not a wait nobody ends.
  const h = setupHeld(), { player, av, events } = h;
  h.KP.app = { refused: () => true };
  player.open('L', {});
  av.prepares[0].ok();
  roll(t, h, 20);
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(events.at(-1)[0], 'error');
});

test('nothing opens behind another app: a zap, a start asked by hand, a late open; restore() opens the last one', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setupHeld();
  player.open('A', {});
  av.prepares[0].ok();
  player.zap('B', {});
  player.suspend();
  t.mock.timers.tick(60000);
  assert.deepEqual(av.opened, ['A']);
  player.open('C', {});
  assert.deepEqual(av.opened, ['A']);
  assert.equal(av.live, 0);
  player.restore();
  assert.deepEqual(av.opened, ['A', 'C']);
  av.prepares[1].ko({ name: 'PLAYER_ERROR_NOT_SUPPORTED_FILE' });
  player.open('C', {});
  player.suspend();
  t.mock.timers.tick(60000);
  assert.equal(av.opened.length, 2, 'the 5 s wait of a start by hand');
  player.stop();
  player.restore();
  t.mock.timers.tick(60000);
  assert.equal(av.opened.length, 2, 'closed meanwhile: nothing comes back');
  assert.equal(av.maxOpen, 1);
});

test('cut behind another app on a refused account: the way back opens nothing', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const h = setupHeld(), { player, av } = h;
  h.KP.app = { refused: () => true };
  player.open('V', { seekable: true, persist: true });
  av.prepares[0].ok();
  roll(t, h, 20);
  player.suspend();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  av.restore = () => { throw new Error('InvalidStateError'); };
  player.restore();
  assert.equal(av.opened.length, 1);
});

test('resolve: a server that answers 404 to the probe is asked again next time', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { X, reqs } = fakeXhr(), { player } = setupHeld({ XMLHttpRequest: X });
  for (const [n, status] of [[1, 404], [2, 200], [2, 200]]) {
    player.open('http://panel:8080/movie/u/p/' + status + '.mkv', { seekable: true, resolve: true });
    assert.equal(reqs.length, n);
    if (reqs[n - 1].readyState < 2) { reqs[n - 1].status = status; reqs[n - 1].answer(reqs[n - 1].url); }
  }
  player.stop();
});

test('suspend: a stream opening or waiting for its next try is dropped, and asked again on the way back', t => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  const { player, av } = setupHeld();
  player.open('L', { retries: 3, persist: true });
  player.suspend();
  assert.equal(av.live, 0, 'the opening is closed');
  t.mock.timers.tick(60000);
  assert.equal(av.opened.length, 1);
  player.restore();
  assert.equal(av.opened.length, 2);
  av.prepares[1].ko({ name: 'PLAYER_ERROR_CONNECTION_FAILED' });
  player.suspend();
  t.mock.timers.tick(60000);
  assert.equal(av.opened.length, 2, 'no try behind another app');
  player.restore();
  assert.equal(av.opened.length, 3);
  // Cut while hidden: nothing either until the way back.
  av.prepares[2].ok();
  player.suspend();
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(60000);
  assert.equal(av.opened.length, 3);
  player.restore();
  assert.equal(av.opened.length, 4);
  assert.equal(av.maxOpen, 1);
  player.stop();
});

for (const status of ['403', '513']) test('an AVPlay '+status+' alone leaves the picture up and prevents an endless reconnect on failure', t => {
  t.mock.timers.enable({ apis: ['setTimeout','setInterval'] });
  const av = fakeAvplay(), {player}=load(['xtream.js', 'player.js']);
  player.use(av);
  player.open('V',{seekable:true,retries:3,persist:true});
  av.prepares[0].ok();
  av.listener.onevent('PLAYER_MSG_HTTP_ERROR_CODE',status);
  assert.equal(player.state(),'playing');
  av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  t.mock.timers.tick(600000);
  assert.equal(player.state(),'idle');
  assert.equal(av.opened.length,1);
});
