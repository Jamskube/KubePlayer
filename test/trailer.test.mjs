import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const v = (key, type, lang, official = false, site = 'YouTube') => ({ key, type, iso_639_1: lang, official, site });

test('pick: French trailer, French teaser, English trailer, then any; official first; clips and other sites out', () => {
  const KP = load(['tmdb.js', 'trailer.js']);
  const ids = KP.trailer.pick([
    v('clipFR00001', 'Clip', 'fr'),
    v('teaserEN001', 'Teaser', 'en'),
    v('trailerEN01', 'Trailer', 'en', true),
    v('teaserFR001', 'Teaser', 'fr'),
    v('trailerFR02', 'Trailer', 'fr'),
    v('trailerFR01', 'Trailer', 'fr', true),
    v('trailerDE01', 'Trailer', 'de'),
    v('vimeo000001', 'Trailer', 'fr', true, 'Vimeo')
  ]);
  assert.deepEqual(plain(ids), ['trailerFR01', 'trailerFR02', 'teaserFR001', 'trailerEN01', 'trailerDE01', 'teaserEN001']);
  assert.deepEqual(plain(KP.trailer.pick(null)), []);
});

test('candidates: TMDB ids first, the provider id last and once; no key means the provider id alone', async () => {
  let asked = '';
  const fetch = async (url) => { asked = url; return { ok: true, json: async () => ({ results: [v('trailerFR01', 'Trailer', 'fr'), v('pprqFcZJheU', 'Teaser', 'fr')] }) }; };
  const KP = load(['tmdb.js', 'trailer.js'], { fetch });
  let settings = { tmdbKey: 'k1' };
  KP.app = { settings: () => settings };

  assert.deepEqual(plain(await KP.trailer.candidates('series', '296206', 'https://youtu.be/pprqFcZJheU')), ['trailerFR01', 'pprqFcZJheU']);
  assert.match(asked, /\/tv\/296206\/videos\?api_key=k1&/);
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1220564', 'M7lc1UVf-VE')), ['trailerFR01', 'pprqFcZJheU', 'M7lc1UVf-VE']);
  assert.match(asked, /\/movie\/1220564\//);

  settings = {};
  asked = '';
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1220564', 'M7lc1UVf-VE')), ['M7lc1UVf-VE']);
  assert.equal(asked, '');
  assert.equal(KP.trailer.available('1220564', ''), false);
  assert.equal(KP.trailer.available('', 'M7lc1UVf-VE'), true);
});

test('candidates: a TMDB failure falls back to the provider id', async () => {
  const KP = load(['tmdb.js', 'trailer.js'], { fetch: async () => ({ ok: false, status: 401 }) });
  KP.app = { settings: () => ({ tmdbKey: 'bad' }) };
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1', 'M7lc1UVf-VE')), ['M7lc1UVf-VE']);
  assert.deepEqual(plain(await KP.trailer.candidates('vod', '1', '')), []);
});

const key = 'trailerFR01';
const master = 'https://manifest.googlevideo.com/example/master.m3u8';
const tick = () => new Promise(resolve => setImmediate(resolve));

function service(reply, calls) {
  return async (url, opts) => {
    calls.push({url, opts});
    if (url.endsWith('sw.js_data')) {
      const info = [];
      info[13] = 'test-session';
      return {ok: true, text: async () => ")]}'\n" + JSON.stringify([[0, 0, [[info]]]])};
    }
    return {ok: true, json: async () => ({
      playabilityStatus: {status: 'OK'}, videoDetails: {videoId: key},
      streamingData: {hlsManifestUrl: master}, ...reply
    })};
  };
}

test('direct accepts only the requested public HLS master and does not send account cookies', async () => {
  const calls = [], signal = new AbortController().signal;
  const KP = load(['trailer-hd.js', 'trailer.js'], {fetch: service({}, calls)});
  assert.equal(await KP.trailer.direct('bad', signal), '');
  assert.deepEqual(plain(await KP.trailer.direct(key, signal)), {hls: master, hd: null});
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.opts.credentials === 'omit' && c.opts.redirect === 'error' && c.opts.signal === signal));
  assert.equal(JSON.parse(calls[1].opts.body).videoId, key);
  for (const bad of [
    {playabilityStatus: {status: 'LOGIN_REQUIRED'}},
    {playabilityStatus: {status: 'OK', playableInEmbed: false}},
    {videoDetails: {videoId: 'trailerEN01'}},
    {videoDetails: {videoId: key, isLive: true}},
    {streamingData: {hlsManifestUrl: 'https://manifest.googlevideo.com.example.org/test.m3u8'}},
    {streamingData: {hlsManifestUrl: 'http://manifest.googlevideo.com/test.m3u8'}},
    {streamingData: {hlsManifestUrl: 'https://manifest.googlevideo.com/test.js'}}
  ]) {
    const seen = [];
    const testKP = load(['trailer.js'], {fetch: service(bad, seen)});
    assert.equal(await testKP.trailer.direct(key, signal), '');
    assert.equal(seen.length, 2);
  }
});

function screen(t, {fetch = service({}, []), tmdb, tv = true} = {}) {
  const classes = new Set(), frames = [], videos = [], events = [], messages = new Set(), prompts = [];
  function element(tag) {
    const children = {};
    const node = {
      classList: {add: name => classes.add(name), remove: name => classes.delete(name)},
      querySelector: s => children[s] ||= element('div'), setAttribute() {}, insertBefore() {}
    };
    if (tag === 'iframe') {
      frames.push(node);
      node.contentWindow = {postMessage() {}};
    }
    if (tag === 'video') {
      videos.push(node);
      Object.assign(node, {
        addEventListener() {}, style: {}, currentTime: 0, duration: 38,
        load() { this.oncanplay?.(); }, play() { events.push('video play'); },
        pause() {}, removeAttribute(k) { delete this[k]; }, remove() { events.push('video removed'); }
      });
    }
    return node;
  }
  const av = {
    state: 'NONE', getState() { return this.state; },
    open(url) { this.state = 'IDLE'; events.push(url); },
    setDisplayRect() {}, setDisplayMethod() {}, setListener(l) { this.listener = l; },
    prepareAsync(ok) { ok(); }, play() { this.state = 'PLAYING'; events.push('play'); },
    pause() { this.state = 'PAUSED'; events.push('pause'); },
    stop() { events.push('stop'); }, close() { this.state = 'NONE'; }, suspend() {},
    restore() { events.push('restore'); throw Error('closed'); },
    getCurrentTime: () => 6000, getDuration: () => 15000, seekTo: ms => events.push(ms),
    getCurrentStreamInfo: () => [{type: 'AUDIO', index: 0}],
    getTotalTrackInfo: () => [{type: 'AUDIO', index: 2, extra_info: '{"language":"fr-FR"}'}],
    setSelectTrack: (type, index) => events.push([type, index])
  };
  const KP = load(['lang.js', 'player-logic.js', 'player.js', 'trailer-hd.js', 'trailer.js', 'screens/trailer.js'], {
    KP: {screens: {}}, fetch, webapis: tv ? {avplay: av} : undefined,
    document: {createElement: element, body: element('body'), getElementById: () => null},
    addEventListener: (_, listener) => messages.add(listener), removeEventListener: (_, listener) => messages.delete(listener)
  });
  let page;
  KP.tmdb = {enabled: () => !!tmdb, videos: tmdb};
  KP.app = {
    settings: () => ({}),
    push(name, arg) { page = KP.screens[name](arg); page.enter(); },
    back() { events.push('back'); page.leave(); },
    ask(title, text, buttons, answer) { prompts.push({text, buttons, answer}); }
  };
  KP.trailer.show('series', '42', key, 'Test');
  t.after(() => page.leave());
  return {KP, av, page, frames, videos, classes, events, messages, prompts, press: k => page.key(k)};
}

test('TV trailer uses AVPlay once, selects French, pauses, bounds seeks and closes on end', async t => {
  const s = screen(t);
  s.press('enter');
  await tick();
  assert.ok(s.classes.has('video'));
  for (const k of ['enter', 'playPause', 'left', 'right']) s.press(k);
  assert.deepEqual(s.events, [master, 'play', ['AUDIO', 2], 'pause', 'play', 0, 15000]);
  s.av.listener.onstreamcompleted();
  assert.deepEqual(s.events.slice(-2), ['stop', 'back']);
  assert.equal(s.KP.player.state(), 'idle');
  assert.ok(!s.classes.has('video'));
  assert.equal(s.frames.length, 0);
});

test('Back cancels both a pending TMDB lookup and a late direct response', async t => {
  let done;
  const a = screen(t, {tmdb: () => new Promise(r => { done = r; })});
  a.press('back');
  done([v(key, 'Trailer', 'fr')]);
  await tick();
  assert.deepEqual(a.events, ['back']);
  let signal;
  const b = screen(t, {fetch: (_, opts) => { signal = opts.signal; return new Promise(r => { done = r; }); }});
  await tick();
  b.press('back');
  assert.ok(signal.aborted);
  done({ok: false});
  await tick();
  assert.deepEqual(b.events, ['back']);
  assert.equal(b.prompts.length + b.frames.length, 0);
});

test('AVPlay failure stops the stream before offering the embed, only an explicit choice starts it', async t => {
  const s = screen(t);
  await tick();
  s.av.listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
  assert.equal(s.events.at(-1), 'stop');
  assert.equal(s.frames.length, 0);
  assert.match(s.prompts[0].text, /publicités/);
  assert.equal(s.prompts[0].buttons[0], 'Retour');
  s.prompts[0].answer(1);
  assert.equal(s.frames[0].src, s.KP.trailer.relay + '?v=' + key);
  const send = origin => s.messages.forEach(fn => fn({source: s.frames[0].contentWindow, origin, data: {event: 'onError', info: 153}}));
  send('https://example.org');
  assert.notEqual(s.frames[0].src, 'about:blank');
  send(new URL(s.KP.trailer.relay).origin);
  assert.equal(s.frames[0].src, 'about:blank');
  s.press('enter');
  assert.equal(s.events.at(-1), 'back');
  assert.equal(s.messages.size, 0);
});

test('a refusal, network failure or unreadable response never auto-starts YouTube', async t => {
  for (const fetch of [service({playabilityStatus: {status: 'LOGIN_REQUIRED'}}, []),
    async () => { throw Error('network'); }, async () => ({ok: true, text: async () => ")]}'\n{}"})]) {
    const s = screen(t, {fetch});
    await tick();
    s.prompts[0].answer(0);
    assert.equal(s.frames.length, 0);
    assert.deepEqual(s.events, ['back']);
  }
});

test('closing a suspended trailer prevents restore from reopening it over the film sheet', async t => {
  const s = screen(t);
  await tick();
  s.KP.player.suspend();
  s.press('stop');
  s.KP.player.restore();
  assert.deepEqual(s.events.slice(-2), ['back', 'stop']);
  assert.equal(s.KP.player.state(), 'idle');
});

test('a missing TV player and a timed out direct lookup both require opt-in', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const pc = screen(t, {tv: false});
  const tv = screen(t, {fetch: () => new Promise(() => {})});
  await tick();
  t.mock.timers.tick(5000);
  for (const s of [pc, tv]) {
    assert.equal(s.frames.length, 0);
    assert.equal(s.prompts.length, 1);
    s.prompts[0].answer(-1);
    assert.deepEqual(s.events, ['back']);
  }
});

test('returning from a reminder skips the abandoned trailer', async t => {
  const s = screen(t);
  await tick();
  s.page.leave();
  s.page.enter();
  await tick();
  assert.deepEqual(s.events.slice(-2), ['stop', 'back']);
});

test('a failed HD pair gives way to AVPlay at the same position, without a second player or an embed', async t => {
  const s = screen(t);
  let failHD;
  s.KP.trailer.direct = async () => ({hls: master, hd: []});
  s.KP.trailerHD.create = (_, fail) => {
    failHD = fail;
    return {url: 'blob:clip', close: () => s.events.push('revoked')};
  };
  await tick();
  assert.deepEqual(s.events, ['video play']);
  assert.equal(s.videos.length, 1);
  s.videos[0].currentTime = 3.5;
  failHD();
  assert.deepEqual(s.events, ['video play', 'revoked', 'video removed', master, 3500, 'play', ['AUDIO', 2]]);
  assert.equal(s.frames.length + s.prompts.length, 0);
  s.press('back');
  assert.equal(s.av.state, 'NONE');
});
