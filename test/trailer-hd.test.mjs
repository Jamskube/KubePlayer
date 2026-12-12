import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const base = 'https://rr1---sn-test.googlevideo.com/videoplayback?itag=';
const video = {url: base + '137', mimeType: 'video/mp4; codecs="avc1.640028"', height: 1080, bitrate: 3000000, contentLength: '1234'};
const audio = {url: base + '140', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, contentLength: '234'};
const tick = () => new Promise(resolve => setImmediate(resolve));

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
        mime, updating: false, bytes: 0,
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
    return reply(url);
  };
  const hd = load(['trailer-hd.js'], {MediaSource, URL: FakeURL, fetch}).trailerHD;
  const start = () => hd.create([video, audio], err => errors.push(err));
  return {pick: hd.pick, start, sources, revoked, requests, errors};
}

test('HD picks the best AVC up to 1080p, honours a 720p cap and excludes SD', () => {
  const {pick} = fixture();
  const hd = {...video, url: base + '136', height: 720, bitrate: 1500000};
  const formats = [audio, hd, {...video, height: 2160}, video];
  assert.deepEqual(plain(pick(formats)), [video, audio]);
  assert.deepEqual(plain(pick(formats, '720')), [hd, audio]);
  assert.equal(pick([video, audio], '720'), null);
  assert.equal(pick([{...video, height: 480}, audio]), null);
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

test('a 403 reports one failure without appending the response body', async t => {
  const f = fixture(() => new Response('forbidden', {status: 403}));
  const session = f.start();
  t.after(() => session.close());
  f.sources[0].open();
  await tick();
  assert.equal(f.errors.length, 1);
  assert.ok(f.sources[0].buffers.every(b => b.bytes === 0));
});
