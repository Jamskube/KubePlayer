import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const base = 'https://rr1---sn-test.googlevideo.com/videoplayback?itag=';
const video = {url: base + '137', mimeType: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, bitrate: 3000000, contentLength: '1234'};
const audio = {url: base + '140', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, contentLength: '234'};
const tick = () => new Promise(resolve => setImmediate(resolve));
const range = size => new Response(new ArrayBuffer(size), {status: 206});

class MediaEvents extends EventTarget {
  emit(type) {
    const event = new Event(type);
    this.dispatchEvent(event);
    this['on' + type]?.(event);
  }
}

function fixture(reply) {
  const sources = [], revoked = [], requests = [], errors = [];
  class MediaSource extends MediaEvents {
    static isTypeSupported() { return true; }
    readyState = 'closed';
    buffers = [];
    open() { this.readyState = 'open'; this.emit('sourceopen'); }
    addSourceBuffer(mime) {
      const buffer = Object.assign(new MediaEvents(), {
        mime, updating: false, bytes: 0, buffered: {length: 0},
        appendBuffer(data) { this.bytes += data.byteLength; this.updating = true; },
        finish() { this.updating = false; this.emit('updateend'); },
        abort() { this.updating = false; }
      });
      this.buffers.push(buffer);
      return buffer;
    }
    endOfStream() { this.readyState = 'ended'; }
  }
  class FakeURL extends URL {
    static createObjectURL(source) { sources.push(source); return 'blob:trailer'; }
    static revokeObjectURL(url) { revoked.push(url); }
  }
  const fetch = async (url, opts) => {
    requests.push({url, opts});
    return reply(url, opts);
  };
  const hd = load(['trailer-hd.js'], {MediaSource, URL: FakeURL, fetch}).trailerHD;
  const start = (v = video, position) => hd.create([v, audio], err => errors.push(err), position);
  return {pick: hd.pick, start, sources, revoked, requests, errors};
}

test('only 1080p AVC qualifies, independent of the VOD quality cap', () => {
  const {pick} = fixture();
  const hd = {...video, url: base + '136', width: 1280, height: 720, bitrate: 1500000};
  const formats = [audio, hd, {...video, height: 2160}, video];
  assert.deepEqual(plain(pick(formats)), [video, audio]);
  assert.deepEqual(plain(pick(formats, '720')), [video, audio]);
  assert.equal(pick([hd, audio]), null);
  assert.deepEqual(plain(pick([hd, audio], 720)), [hd, audio]);
  assert.equal(pick([{...hd, width: 1024}, audio], 720), null);
  assert.equal(pick([{...hd, height: 480, width: 854}, audio], 720), null);
  const {width, ...noWidth} = video;
  assert.deepEqual(plain(pick([noWidth, audio])), [noWidth, audio]);
  for (const height of [480, 720, 1079, 1081, 2160]) assert.equal(pick([{...video, height}, audio]), null);
  for (const width of [0, 1440, 2560]) assert.equal(pick([{...video, width}, audio]), null);
  assert.equal(pick([{...video, mimeType: 'video/webm; codecs="vp9"'}, audio]), null);
});

test('HD prefers French audio, then the default track, then unlabelled audio', () => {
  const {pick} = fixture();
  const en = {...audio, url: base + '141', audioTrack: {id: 'en.1', audioIsDefault: true}};
  const fr = {...audio, url: base + '142', audioTrack: {id: 'fr-FR.10', audioIsDefault: false}};
  assert.deepEqual(plain(pick([video, audio, en, fr])), [video, fr]);
  assert.deepEqual(plain(pick([video, audio, en])), [video, en]);
  assert.deepEqual(plain(pick([video, audio])), [video, audio]);
  assert.equal(pick([video, {...audio, audioTrack: {id: 'de.1', audioIsDefault: false}}]), null);
  assert.equal(pick([video]), null);
});

test('HD rejects malformed lengths and oversized tracks before opening a source', () => {
  const {pick} = fixture();
  for (const contentLength of ['', '0', '-1', '123.4', 'NaN']) {
    assert.equal(pick([{...video, contentLength}, audio]), null);
  }
  assert.equal(pick([{...video, contentLength: String(49 * 1024 * 1024)}, audio]), null);
  assert.equal(pick([video, {...audio, contentLength: String(9 * 1024 * 1024)}]), null);
});

test('HD requires HTTPS and an authentic media host on both tracks', () => {
  const {pick} = fixture();
  for (const url of [base.replace('https:', 'http:'), base.replace('.com/', '.com.example.org/')]) {
    assert.equal(pick([{...video, url}, audio]), null);
    assert.equal(pick([video, {...audio, url}]), null);
  }
});

test('one MediaSource fetches both ranges and ends only after both buffers finish', async t => {
  const f = fixture(url => {
    const length = Number(url === video.url ? video.contentLength : audio.contentLength);
    return new Response(new ArrayBuffer(length), {status: 206, headers: {'Content-Range': `bytes 0-${length - 1}/${length}`}});
  });
  const session = f.start();
  t.after(() => session.close());
  assert.equal(session.url, 'blob:trailer');
  assert.equal(f.sources.length, 1);
  const [source] = f.sources;
  source.open();
  await tick();
  assert.equal(f.requests.length, 2);
  assert.equal(source.buffers.length, 2);
  for (const format of [video, audio]) {
    const {opts} = f.requests.find(r => r.url === format.url);
    assert.equal(opts.credentials, 'omit');
    assert.equal(opts.redirect, 'error');
    assert.equal(new Headers(opts.headers).get('range'), 'bytes=0-' + (Number(format.contentLength) - 1));
    assert.equal(source.buffers.find(b => b.mime === format.mimeType).bytes, Number(format.contentLength));
  }
  source.buffers[0].finish();
  await tick();
  assert.equal(source.readyState, 'open');
  source.buffers[1].finish();
  await tick();
  assert.equal(source.readyState, 'ended');
  assert.deepEqual(f.errors, []);
});

test('close aborts pending requests, revokes the URL once and ignores late errors', async () => {
  let reject;
  const pending = new Promise((_, fail) => { reject = fail; });
  const f = fixture(() => pending);
  const session = f.start();
  f.sources[0].open();
  await tick();
  session.close();
  session.close();
  assert.ok(f.requests.length > 0 && f.requests.every(r => r.opts.signal.aborted));
  assert.deepEqual(f.revoked, [session.url]);
  reject(new Error('late'));
  await tick();
  assert.deepEqual(f.errors, []);
});

function playback(t, reply, track, position) {
  t.mock.timers.enable({apis: ['setTimeout']});
  const f = fixture((url, opts) => url === audio.url ? range(Number(audio.contentLength)) : reply(opts));
  const session = f.start(track, position);
  t.after(() => session.close());
  const source = f.sources[0];
  source.open();
  const advance = async ms => { t.mock.timers.tick(ms); await tick(); };
  return {session, advance, buffer: source.buffers[0], errors: f.errors,
    attempts: () => f.requests.filter(r => r.url === video.url).map(r => r.opts)};
}

test('a mid-stream 503 retries only the missing range and appends it once', async t => {
  const size = 1024 * 1024;
  const replies = [() => range(size), () => new Response(null, {status: 503}), () => range(3)];
  const {buffer, attempts, advance, errors} = playback(t, () => replies.shift()(), {...video, contentLength: String(size + 3)});
  await tick();
  assert.equal(buffer.bytes, size);
  assert.equal(attempts().length, 1);
  buffer.finish();
  await tick();
  assert.equal(attempts().length, 2, 'no immediate retry');
  await advance(1000);
  const tail = 'bytes=' + size + '-' + (size + 2);
  assert.deepEqual(attempts().map(o => o.headers.Range), ['bytes=0-' + (size - 1), tail, tail]);
  assert.equal(buffer.bytes, size + 3);
  assert.deepEqual(errors, []);
});

test('a truncated response is never appended and is requested again', async t => {
  const sizes = [1233, 1234];
  const {buffer, attempts, advance, errors} = playback(t, () => range(sizes.shift()));
  await tick();
  assert.equal(buffer.bytes, 0);
  await advance(1000);
  assert.equal(attempts().length, 2);
  assert.equal(buffer.bytes, 1234);
  assert.deepEqual(errors, []);
});

test('a stalled body times out and its late completion cannot append twice', async t => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let first = true;
  const {attempts, buffer, advance, errors} = playback(t, () => {
    if (!first) return range(1234);
    first = false;
    return {status: 206, arrayBuffer: () => pending};
  });
  await tick();
  await advance(5999);
  assert.equal(attempts()[0].signal.aborted,false);
  await advance(1);
  assert.ok(attempts()[0].signal.aborted);
  await advance(1000);
  assert.equal(attempts().length, 2);
  release(new ArrayBuffer(1234));
  await tick();
  assert.equal(buffer.bytes, 1234);
  assert.deepEqual(errors, []);
});

test('repeated transport failures stop after three attempts', async t => {
  const {attempts, advance, errors} = playback(t, () => { throw new Error('offline'); });
  await tick();
  for (let i = 0; i < 4; i++) await advance(1000);
  assert.equal(attempts().length, 3);
  assert.equal(errors.length, 1);
  assert.equal(errors[0].retryable, true);
});

test('Back during retry delay cancels the next request without reporting a failure', async t => {
  const {attempts, advance, session, errors} = playback(t, () => new Response(null, {status: 502}));
  await tick();
  session.close();
  await advance(30000);
  assert.equal(attempts().length, 1);
  assert.deepEqual(errors, []);
});

for (const status of [200, 403, 429]) {
  test(`range request answered with ${status} fails once without retrying or appending the body`, async t => {
    const {attempts, advance, errors, buffer} = playback(t, () => new Response('unexpected', {status}));
    await tick();
    assert.equal(errors.length, 1);
    assert.equal(errors[0].retryable, false);
    await advance(30000);
    assert.equal(attempts().length, 1);
    assert.equal(buffer.bytes, 0);
  });
}

test('a large trailer stops fetching ahead, resumes at the same byte after a seek and cancels on Back', async t => {
  const size = 1024 * 1024;
  let ms = 1000, end = 20;
  const {buffer, attempts, advance, session, errors} =
    playback(t, () => range(size), {...video, contentLength: String(45 * size)}, () => ms);
  await tick();
  buffer.buffered = {length: 1, end: () => end};
  buffer.finish();
  await advance(5000);
  assert.equal(attempts().length, 1, 'paused or already far enough ahead');
  ms = 11000;
  await advance(500);
  assert.equal(attempts()[1].headers.Range, 'bytes=1048576-2097151');
  end = 29;
  buffer.finish();
  ms = 41000;
  await advance(500);
  assert.equal(attempts().length, 3, 'a forward seek can require more data than currently buffered');
  end = 60;
  buffer.finish();
  session.close();
  await advance(30000);
  assert.equal(attempts().length, 3);
  assert.deepEqual(errors, []);
});
