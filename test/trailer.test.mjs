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
const base = 'https://rr1---sn-test.googlevideo.com/videoplayback?itag=';
const video = {url: base + '137', mimeType: 'video/mp4; codecs="avc1.640028"', width: 1920, height: 1080, contentLength: '1234'};
const audio = {url: base + '140', mimeType: 'audio/mp4; codecs="mp4a.40.2"', contentLength: '234'};
const media = {streamingData: {adaptiveFormats: [video, audio]}};
const MediaSource = {isTypeSupported: () => true};
const tick = () => new Promise(resolve => setImmediate(resolve));

function service(reply, calls = []) {
  return async (url, opts) => {
    calls.push({url, opts});
    if (url.endsWith('sw.js_data')) {
      const info = [];
      info[13] = 'test-session';
      return {ok: true, text: async () => ")]}'\n" + JSON.stringify([[0, 0, [[info]]]])};
    }
    return {ok: true, json: async () => ({
      playabilityStatus: {status: 'OK'}, videoDetails: {videoId: JSON.parse(opts.body).videoId},
      streamingData: {hlsManifestUrl: master}, ...reply
    })};
  };
}

test('direct accepts a 1080p pair without HLS and does not send account cookies', async () => {
  const calls = [], signal = new AbortController().signal;
  const KP = load(['trailer-hd.js', 'trailer.js'], {MediaSource, fetch: service(media, calls)});
  assert.equal(await KP.trailer.direct('bad', signal), '');
  assert.deepEqual(plain(await KP.trailer.direct(key, signal)), {hd: [video, audio]});
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.opts.credentials === 'omit' && c.opts.redirect === 'error' && c.opts.signal === signal));
  assert.equal(JSON.parse(calls[1].opts.body).videoId, key);
});

test('direct distinguishes a missing 1080p pair from a refused or mismatched video', async () => {
  const signal = new AbortController().signal;
  for (const streamingData of [
    {hlsManifestUrl: master},
    {hlsManifestUrl: master, adaptiveFormats: [{...video, width: 1280, height: 720}, audio]}
  ]) {
    const KP = load(['trailer-hd.js', 'trailer.js'], {MediaSource, fetch: service({streamingData})});
    assert.deepEqual(plain(await KP.trailer.direct(key, signal)), {hd: null, reserve: streamingData.adaptiveFormats || null});
  }
  for (const bad of [
    {playabilityStatus: {status: 'LOGIN_REQUIRED'}},
    {playabilityStatus: {status: 'OK', playableInEmbed: false}},
    {videoDetails: {videoId: 'trailerEN01'}},
    {videoDetails: {videoId: key, isLive: true}}
  ]) {
    const seen = [];
    const testKP = load(['trailer-hd.js', 'trailer.js'], {MediaSource, fetch: service({...media, ...bad}, seen)});
    assert.equal(await testKP.trailer.direct(key, signal), '');
    assert.equal(seen.length, 2);
  }
});

function screen(t, {fetch = service(media), tmdb, tv = true, canPlay = true} = {}) {
  const classes = new Set(), frames = [], videos = [], events = [], messages = new Set(), prompts = [];
  const clips = [], opens = [], lookups = [];
  function element(tag) {
    const children = {};
    const node = {
      classList: {add: name => classes.add(name), remove: name => classes.delete(name)},
      querySelector: s => children[s] ||= element('div'), setAttribute() {}, insertBefore(child) { child.parentNode = node; }
    };
    if (tag === 'iframe') {
      frames.push(node);
      node.contentWindow = {postMessage() {}};
    }
    if (tag === 'video') {
      videos.push(node);
      const callbacks = {};
      Object.assign(node, {
        style: {}, currentTime: 0, duration: 165, videoWidth: 1920, videoHeight: 1080, buffered: {length: 0},
        addEventListener(name, fn) { (callbacks[name] ||= []).push(fn); },
        emit(name) {
          this['on' + name]?.();
          for (const fn of callbacks[name] || []) fn.call(this);
        },
        load() { if (canPlay && this.src) this.emit('canplay'); },
        play() { events.push('video play'); },
        pause() { events.push('video pause'); },
        removeAttribute(k) { delete this[k]; }, remove() { events.push('video removed'); }
      });
    }
    return node;
  }
  const av = {getState: () => 'NONE', open: url => opens.push(url)};
  const KP = load(['lang.js', 'ui.js', 'player-logic.js', 'xtream.js', 'player.js', 'trailer-hd.js', 'trailer.js', 'screens/trailer.js'], {
    KP: {screens: {}}, Date, fetch, MediaSource, webapis: tv ? {avplay: av} : undefined,
    document: {createElement: element, body: element('body'), getElementById: () => null},
    addEventListener: (type, listener) => { if (type === 'message') messages.add(listener); },
    removeEventListener: (type, listener) => { if (type === 'message') messages.delete(listener); }
  });
  let page;
  const direct = KP.trailer.direct;
  KP.trailer.direct = (...args) => { lookups.push(args); return direct(...args); };
  KP.trailerHD.create = (pair, fail) => {
    const clip = {pair, fail, url: 'blob:clip' + clips.length, closed: false, close() { this.closed = true; }};
    clips.push(clip);
    return clip;
  };
  KP.tmdb = {enabled: () => !!tmdb, videos: tmdb};
  KP.app = {
    esc: String,
    settings: () => ({qualityCap: '720'}),
    push(name, arg) { page = KP.screens[name](arg); page.enter(); },
    back() { events.push('back'); page.leave(); },
    ask(title, text, buttons, answer) { prompts.push({text, buttons, answer}); }
  };
  KP.trailer.show('series', '42', key, 'Test');
  t.after(() => {
    page.leave();
    assert.deepEqual(opens, [], 'no AVPlay master');
    if (tv) assert.equal(frames.length, 0, 'no TV iframe');
    assert.ok(clips.every(c => c.closed), 'release all MediaSources');
  });
  return {KP, page, frames, clips, videos, classes, events, messages, prompts, lookups, press: k => page.key(k)};
}

function retryPrompt(s) {
  assert.equal(s.prompts.length, 1);
  assert.deepEqual(plain(s.prompts[0].buttons), ['Réessayer', 'Retour']);
  assert.equal(s.KP.player.state(), 'idle');
  assert.ok(s.clips.every(c => c.closed));
  return s.prompts[0];
}

test('TV plays a single 1080p pair despite a 720p VOD cap, pauses, bounds seeks and closes on end', async t => {
  const s = screen(t);
  s.press('enter');
  await tick();
  assert.ok(s.classes.has('video'));
  assert.equal(s.lookups[0].length, 2, 'no VOD cap passed to direct');
  assert.deepEqual(plain(s.clips[0].pair), [video, audio]);
  const file = s.videos[0];
  assert.equal(file.src, s.clips[0].url);
  assert.ok(file.parentNode === s.page.el, 'the video sits above the idle AVPlay surface');
  file.emit('playing');
  s.press('enter');
  assert.equal(s.KP.player.state(), 'paused');
  s.press('playPause');
  assert.equal(s.KP.player.state(), 'playing');
  file.currentTime = 3.5;
  s.press('left');
  assert.equal(file.currentTime, 0);
  s.press('right');
  assert.equal(file.currentTime, 10);
  file.currentTime = 160;
  s.press('right');
  assert.equal(file.currentTime, 165);
  file.emit('ended');
  assert.ok(s.events.includes('back'));
  assert.equal(s.clips.length, 1);
  assert.ok(s.clips[0].closed);
  assert.equal(s.KP.player.state(), 'idle');
  assert.ok(!s.classes.has('video'));
  assert.equal(s.prompts.length, 0);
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

test('only an explicit desktop choice starts the embed, which ignores messages from other origins', async t => {
  const s = screen(t, {tv: false});
  await tick();
  assert.equal(s.lookups.length, 0);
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

test('TV stops on a sign-in request, a refusal or a server pause without a silent retry', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  for (const fetch of [service({playabilityStatus: {status: 'LOGIN_REQUIRED'}}),
    async () => new Response(null, {status: 403}), async () => new Response(null, {status: 429}),
    async () => new Response(null, {status: 503, headers: {'Retry-After':'60'}})]) {
    const s = screen(t, {fetch, tmdb: candidates});
    await tick();
    t.mock.timers.tick(30000);
    assert.equal(s.lookups.length, 1);
    retryPrompt(s).answer(1);
    assert.deepEqual(s.events, ['back']);
  }
});

test('one silent restart recovers an early transport or temporary server failure and keeps the same 1080p trailer', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval', 'Date']});
  for (const failure of [async () => { throw Error('network'); }, async () => new Response(null,{status:503}),
    async () => ({ok:true,text:async () => ")]}'\n{}"})]) {
    let first = true;
    const good = service(media);
    const s = screen(t, {fetch: (...args) => {
      if (first) { first=false; return failure(); }
      return good(...args);
    }, tmdb:candidates});
    await tick();
    assert.equal(s.prompts.length, 0);
    t.mock.timers.tick(1999);
    assert.equal(s.lookups.length, 1);
    t.mock.timers.tick(1);
    await tick();
    assert.deepEqual(s.lookups.map(x=>x[0]), ['trailerFR02','trailerFR02']);
    assert.equal(s.KP.player.state(),'playing');
    assert.deepEqual(plain(s.clips[0].pair), [video, audio]);
    assert.equal(s.prompts.length, 0);
    s.press('back');
  }
});

test('Back cancels the silent delay and a persistent failure offers the manual choice once', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const fetch=async()=>{ throw Error('offline'); };
  const cancel=screen(t,{fetch}), failed=screen(t,{fetch});
  await tick();
  cancel.press('back');
  t.mock.timers.tick(2000);
  await tick();
  t.mock.timers.tick(60000);
  assert.equal(cancel.lookups.length,1);
  assert.equal(cancel.prompts.length,0);
  assert.equal(failed.lookups.length,2);
  retryPrompt(failed);
});

test('TV can recheck one public clip after an incomplete format response without switching to HLS', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  let found=false;
  const s=screen(t,{fetch:(...args)=>service(found?media:{})(...args)});
  await tick();
  assert.equal(s.prompts.length,0);
  found=true;
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(s.clips.length,1);
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.prompts.length,0);
});

test('closing a suspended trailer prevents restore from reopening it over the film sheet', async t => {
  const s = screen(t);
  await tick();
  s.KP.player.suspend();
  s.press('stop');
  s.KP.player.restore();
  assert.equal(s.events.at(-1), 'video removed');
  assert.equal(s.clips.length, 1);
  assert.ok(s.clips[0].closed);
  assert.equal(s.KP.player.state(), 'idle');
});

test('cancel closes the desktop prompt and a timed-out TV lookup without starting playback', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const pc = screen(t, {tv: false});
  const tv = screen(t, {fetch: () => new Promise(() => {})});
  await tick();
  t.mock.timers.tick(9999);
  assert.equal(tv.prompts.length, 0);
  t.mock.timers.tick(1);
  assert.ok(tv.lookups[0][1].aborted);
  assert.equal(tv.prompts.length,0);
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(tv.lookups.length,2);
  t.mock.timers.tick(10000);
  retryPrompt(tv);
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
  assert.deepEqual(s.events.slice(-2), ['video removed', 'back']);
  assert.equal(s.clips.length, 1);
});

const candidates = async () => ['trailerFR02', 'trailerFR03', 'trailerFR04', 'trailerFR05'].map(id => v(id, 'Trailer', 'fr'));

test('TV skips missing pairs, retries the selected candidate at its last position and ignores late errors', async t => {
  const missing = service({}), ok = service(media);
  const s = screen(t, {tmdb: candidates, fetch: (url, opts) =>
    (opts.body && JSON.parse(opts.body).videoId === 'trailerFR02' ? missing : ok)(url, opts)});
  await tick();
  assert.deepEqual(s.lookups.map(args => args[0]), ['trailerFR02', 'trailerFR03']);
  const first = s.videos[0];
  first.currentTime = 75.5;
  first.emit('timeupdate');
  s.clips[0].fail();
  assert.equal(s.clips.length, 1);
  retryPrompt(s).answer(0);
  await tick();
  assert.deepEqual(s.lookups.map(args => args[0]), ['trailerFR02', 'trailerFR03', 'trailerFR03']);
  assert.equal(s.videos.length, 2);
  assert.equal(s.videos[1].currentTime, 75.5);
  s.clips[0].fail();
  first.emit('ended');
  assert.equal(s.KP.player.state(), 'playing');
  assert.equal(s.clips[1].closed, false);
  s.press('back');
  s.clips[1].fail();
  s.videos[1].emit('ended');
  assert.equal(s.events.filter(e => e === 'back').length, 1);
  assert.equal(s.prompts.length, 1);
  assert.equal(s.KP.player.state(), 'idle');
});

test('TV tries distinct candidates first and caps both passes together at six lookups', async t => {
  t.mock.timers.enable({apis:['setTimeout','Date']});
  const s = screen(t, {tmdb: candidates, fetch: service({})});
  await tick();
  const first=['trailerFR02','trailerFR03','trailerFR04','trailerFR05',key];
  assert.deepEqual(s.lookups.map(args => args[0]), first);
  assert.equal(s.prompts.length,0);
  t.mock.timers.tick(2000);
  await tick();
  t.mock.timers.tick(30000);
  assert.deepEqual(s.lookups.map(args => args[0]), first.concat(first[0]));
  assert.equal(s.videos.length, 0);
  const p=retryPrompt(s);
  assert.match(p.text,/piste 1080p/);
  p.answer(1);
  assert.deepEqual(s.events, ['back']);
});

test('TV never changes clips if the original pair becomes unavailable during retry', async t => {
  let available = true;
  const s = screen(t, {tmdb: candidates, fetch: (...args) => service(available ? media : {})(...args)});
  await tick();
  s.videos[0].currentTime = 27;
  s.videos[0].emit('timeupdate');
  s.clips[0].fail();
  available = false;
  retryPrompt(s).answer(0);
  await tick();
  assert.equal(s.prompts.length, 2);
  assert.equal(s.clips.length, 1);
  available = true;
  s.prompts[1].answer(0);
  await tick();
  assert.deepEqual(s.lookups.map(args => args[0]), ['trailerFR02', 'trailerFR02', 'trailerFR02']);
  assert.equal(s.videos[1].currentTime, 27);
});

test('an undecided size stays hidden and starts on a late 1080p resize', async t => {
  const s = screen(t, {canPlay:false});
  await tick();
  const file = s.videos[0];
  file.videoWidth = file.videoHeight = 0;
  file.emit('canplay');
  assert.equal(file.style.visibility,'hidden');
  assert.equal(s.KP.player.state(),'opening');
  file.videoWidth=1920;
  file.videoHeight=1080;
  file.emit('resize');
  assert.equal(file.style.visibility,'visible');
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.lookups.length,1);
  assert.equal(s.prompts.length,0);
});

test('TV allows a slow first picture and bounds two attempts by a common 26 s deadline', async t => {
  t.mock.timers.enable({apis: ['Date','setTimeout', 'setInterval']});
  const s = screen(t, {canPlay: false});
  await tick();
  const file = s.videos[0];
  t.mock.timers.tick(18999);
  assert.equal(s.KP.player.state(), 'opening');
  assert.equal(s.prompts.length, 0);
  t.mock.timers.tick(1);
  assert.ok(s.clips[0].closed);
  file.emit('canplay');
  t.mock.timers.tick(650);
  await tick();
  assert.equal(s.videos.length,2);
  t.mock.timers.tick(6349);
  assert.equal(s.prompts.length,0);
  t.mock.timers.tick(1);
  assert.ok(!s.events.includes('video play'));
  retryPrompt(s);
});

test('TV silently recovers an interrupted startup, never a rejected media request', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const s=screen(t,{canPlay:false});
  await tick();
  s.clips[0].fail({retryable:true});
  assert.ok(s.clips[0].closed);
  t.mock.timers.tick(2000);
  await tick();
  s.videos[1].emit('canplay');
  assert.equal(s.prompts.length,0);
  assert.equal(s.KP.player.state(),'playing');
  s.press('back');
  const denied=screen(t,{canPlay:false});
  await tick();
  denied.clips[0].fail({retryable:false});
  retryPrompt(denied);
  t.mock.timers.tick(2000);
  assert.equal(denied.lookups.length,1);
});

test('TV checks both decoded dimensions at canplay and after resize', async t => {
  for (const name of ['canplay', 'resize']) {
    for (const mismatch of [{videoWidth: 1280}, {videoHeight: 720}]) {
      const s = screen(t, {canPlay: name === 'resize'});
      await tick();
      const file = s.videos[0];
      if (name === 'resize') {
        file.emit('resize');
        assert.equal(s.KP.player.state(), 'playing');
        assert.equal(file.style.visibility, 'visible');
        if (mismatch.videoWidth) s.press('enter');
      }
      Object.assign(file, mismatch);
      file.emit(name);
      if (name === 'canplay') assert.ok(!s.events.includes('video play'));
      assert.equal(file.style.visibility, 'hidden');
      retryPrompt(s);
    }
  }
});

function waitAt(s, t, seconds) {
  const file = s.videos[0];
  file.currentTime = seconds;
  file.emit('timeupdate');
  t.mock.timers.tick(1000);
  file.emit('waiting');
  assert.equal(s.KP.player.state(), 'buffering');
  assert.match(s.page.el.querySelector('.tr-hint').textContent, /1080p.*Chargement/);
  t.mock.timers.tick(29999);
  assert.equal(s.prompts.length, 0);
  assert.equal(s.clips[0].closed, false);
  return file;
}

test('TV resumes the same 1080p video after buffering and plays to completion', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const s = screen(t);
  await tick();
  const file = waitAt(s, t, 75);
  file.emit('playing');
  assert.equal(s.KP.player.state(), 'playing');
  for (let second = 76; second <= file.duration; second++) {
    file.currentTime = second;
    file.emit('timeupdate');
    t.mock.timers.tick(1000);
  }
  assert.equal(s.videos.length, 1);
  assert.equal(s.clips.length, 1);
  assert.equal(file.src, s.clips[0].url);
  assert.equal(s.KP.player.streamInfo().h, 1080);
  file.emit('ended');
  assert.equal(s.prompts.length, 0);
  assert.equal(s.KP.player.state(), 'idle');
});

test('TV stops after 30 seconds of empty buffer and only restarts in 1080p on explicit retry', async t => {
  t.mock.timers.enable({apis: ['setTimeout', 'setInterval']});
  const s = screen(t);
  await tick();
  waitAt(s, t, 75);
  t.mock.timers.tick(1);
  const prompt = retryPrompt(s);
  t.mock.timers.tick(30000);
  assert.equal(s.clips.length, 1);
  prompt.answer(0);
  await tick();
  assert.equal(s.clips.length, 2);
  assert.deepEqual(plain(s.clips[1].pair), [video, audio]);
  assert.equal(s.videos[1].currentTime, 75);
  assert.equal(s.KP.player.state(), 'playing');
});

test('a late first response inside ten seconds starts without any second request', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
  let release;
  const good=service(media);
  const s=screen(t,{fetch:(url,opts)=>opts.body?good(url,opts):new Promise(ok=>{release=()=>ok(good(url,opts));})});
  await tick();
  t.mock.timers.tick(8500);
  assert.equal(s.lookups[0][1].aborted,false);
  release();
  await tick();
  assert.equal(s.lookups.length,1);
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.prompts.length,0);
});

test('a rejected play promise at zero is still a startup error', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const s=screen(t,{canPlay:false});
  await tick();
  s.videos[0].play = () => Promise.reject(new Error('not ready'));
  s.videos[0].emit('canplay');
  await tick();
  assert.equal(s.clips[0].closed,true);
  assert.equal(s.prompts.length,0);
  t.mock.timers.tick(2000);
  await tick();
  s.videos[1].emit('canplay');
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.lookups.length,2);
  assert.equal(s.prompts.length,0);
});

test('the film and episode shimmer stays visible through trailer lookup, retry and preparation, and stops on playback', async t => {
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  let first=true;
  const good=service(media);
  const s=screen(t,{canPlay:false,fetch:(...args)=>{
    if (first) { first=false; return Promise.reject(new Error('network')); }
    return good(...args);
  }});
  const loader=s.page.el.querySelector('.tr-wait');
  assert.ok(s.page.el.innerHTML.includes('<div class="wait tr-wait" role="status">' + s.KP.ui.waitMessage('Chargement') + '</div>'));
  assert.doesNotMatch(s.page.el.innerHTML, /tr-wheel|logo\.png/);
  assert.equal(loader.hidden,false);
  await tick();
  assert.equal(s.prompts.length,0);
  assert.equal(loader.hidden,false);
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(loader.hidden,false);
  assert.equal(s.lookups.length,2);
  s.videos[0].emit('canplay');
  assert.equal(loader.hidden,true);
  s.press('enter');
  assert.equal(loader.hidden,true);
  s.press('play');
  s.videos[0].emit('waiting');
  assert.equal(loader.hidden,true,'a refill does not cover a picture with the startup screen');
});

test('the loader yields to prompts, returns on a manual retry, and stops on Back', async t=>{
  const s=screen(t,{fetch:async()=>new Response(null,{status:403})});
  const loader=s.page.el.querySelector('.tr-wait');
  await tick();
  assert.equal(loader.hidden,true);
  retryPrompt(s).answer(0);
  assert.equal(loader.hidden,false);
  s.press('back');
  assert.equal(loader.hidden,true);
  await tick();
  assert.equal(s.prompts.length,1);
  const pc=screen(t,{tv:false});
  await tick();
  assert.equal(pc.page.el.querySelector('.tr-wait').hidden,true);
});

test('after several incomplete candidates, the TV silently repeats the manual startup path from the first clip', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
  const ids=['trailerFR02','trailerFR03'];
  let initial=true;
  const s=screen(t,{tmdb:async()=>ids.map(id=>v(id,'Trailer','fr')),
    fetch:(...args)=>service(initial?{}:media)(...args)});
  await tick();
  assert.deepEqual(s.lookups.map(x=>x[0]),ids.concat(key));
  assert.equal(s.prompts.length,0);
  assert.equal(s.page.el.querySelector('.tr-wait').hidden,false);
  initial=false;
  t.mock.timers.tick(2000);
  await tick();
  assert.deepEqual(s.lookups.map(x=>x[0]),ids.concat(key,ids[0]));
  assert.equal(s.prompts.length,0);
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.page.el.querySelector('.tr-wait').hidden,true);
  assert.equal(s.clips.length,1);
  assert.ok(s.lookups.slice(0,3).every(x=>x[1].aborted));
});

test('an early local decoder failure gets one fresh start, keeping the loader until the new picture', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
  const s=screen(t,{canPlay:false});
  await tick();
  s.videos[0].error={code:4};
  s.videos[0].emit('error');
  assert.equal(s.prompts.length,0);
  assert.equal(s.clips[0].closed,true);
  assert.equal(s.page.el.querySelector('.tr-wait').hidden,false);
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(s.lookups.length,2);
  s.videos[1].emit('canplay');
  assert.equal(s.KP.player.state(),'playing');
  assert.equal(s.prompts.length,0);
});

const small = {...video, url:base+'136', width:1280, height:720};
const hd720 = {streamingData:{adaptiveFormats:[small, audio]}};

test('a later Full HD trailer wins over 720p, even after the third result', async t => {
  const s=screen(t,{tmdb:candidates,fetch:(url,opts)=>{
    const id=opts.body && JSON.parse(opts.body).videoId;
    return service(id==='trailerFR05'?media:hd720)(url,opts);
  }});
  await tick();
  assert.equal(s.lookups.length,4);
  assert.equal(s.clips.length,1);
  assert.equal(s.clips[0].pair[0].height,1080);
});

test('a removed clip yields to a separate playable trailer without attempting the removed clip again', async t => {
  const s=screen(t,{tmdb:candidates,fetch:(url,opts)=>{
    const id=opts.body && JSON.parse(opts.body).videoId;
    return service(id==='trailerFR02'?{playabilityStatus:{status:'UNPLAYABLE'}}:media)(url,opts);
  }});
  await tick();
  assert.deepEqual(s.lookups.map(x=>x[0]),['trailerFR02','trailerFR03']);
  assert.equal(s.KP.player.state(),'playing');
});

test('a fixed 720p pair is the last resort, with its own dimensions, label and resume position', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
  const s=screen(t,{canPlay:false,fetch:service(hd720)});
  await tick();
  assert.equal(s.clips.length,0);
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(s.clips.length,1);
  assert.equal(s.clips[0].pair[0].height,720);
  const file=s.videos[0];
  Object.assign(file,{videoWidth:1280,videoHeight:720});
  file.emit('canplay');
  assert.equal(s.KP.player.state(),'playing');
  assert.match(s.page.el.querySelector('.tr-hint').textContent,/720p/);
  file.currentTime=14;
  file.emit('timeupdate');
  s.clips[0].fail();
  const p=retryPrompt(s);
  assert.match(p.text,/720p/);
  p.answer(0);
  await tick();
  const resumed=s.videos[1];
  Object.assign(resumed,{videoWidth:1280,videoHeight:720});
  resumed.emit('canplay');
  assert.equal(resumed.currentTime,14);
  resumed.videoHeight=480;
  resumed.emit('resize');
  assert.equal(resumed.style.visibility,'hidden');
  assert.equal(s.KP.player.state(),'idle');
});

test('a second pass can still find 1080p before committing to the 720p reserve', async t => {
  t.mock.timers.enable({apis:['Date','setTimeout','setInterval']});
  let available=false;
  const s=screen(t,{fetch:(...args)=>service(available?media:hd720)(...args)});
  await tick();
  available=true;
  t.mock.timers.tick(2000);
  await tick();
  assert.equal(s.clips.length,1);
  assert.equal(s.clips[0].pair[0].height,1080);
});

test('a fallback never overrides a sign-in or server refusal', async t=>{
  const s=screen(t,{tmdb:candidates,fetch:(url,opts)=>{
    const id=opts.body && JSON.parse(opts.body).videoId;
    if(id==='trailerFR03')return Promise.resolve(new Response(null,{status:403}));
    return service(hd720)(url,opts);
  }});
  await tick();
  assert.equal(s.clips.length,0);
  assert.match(retryPrompt(s).text,/403/);
});
