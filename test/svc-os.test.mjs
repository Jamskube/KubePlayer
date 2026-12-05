import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

function setup(answers) {
  const calls = [];
  const fetch = async (u, o = {}) => {
    calls.push({ u, o });
    const a = answers.shift();
    return { ok: a.status < 400, status: a.status, json: async () => a.body, text: async () => a.text };
  };
  const KP = load(['svc-os.js'], { fetch });
  return { OS: KP.opensubs, calls };
}

test('SRT to WebVTT: header, dot before the milliseconds, CRLF and BOM gone, text kept', () => {
  const { OS } = setup([]);
  const srt = '﻿1\r\n00:00:01,500 --> 00:00:03,250\r\nBonjour, ça va ?\r\n\r\n2\r\n0:01:02,05 --> 0:01:04,000\r\n<i>Oui</i>\r\n';
  assert.equal(OS.srtToVtt(srt), 'WEBVTT\n\n1\n00:00:01.500 --> 00:00:03.250\nBonjour, ça va ?\n\n2\n0:01:02.050 --> 0:01:04.000\n<i>Oui</i>\n');
  assert.equal(OS.srtToVtt(''), 'WEBVTT\n\n\n');
});

test('query: a film by tmdb_id, an episode by parent_tmdb_id + season + episode, sorted and lower case', () => {
  const { OS } = setup([]);
  assert.equal(OS.query({ tmdb: 603 }, 'FR'), '/subtitles?languages=fr&tmdb_id=603');
  assert.equal(OS.query({ tmdb: '1399', season: 1, episode: 3 }, 'en'), '/subtitles?episode_number=3&languages=en&parent_tmdb_id=1399&season_number=1');
});

test('query without a TMDB id: the IMDb id without tt and leading zeros, else the title and year', () => {
  const { OS } = setup([]);
  assert.equal(OS.query({ tmdb: '', imdb: 'tt0133093', title: 'Matrix', year: '1999' }, 'fr'), '/subtitles?imdb_id=133093&languages=fr');
  assert.equal(OS.query({ tmdb: '', imdb: 'tt0944947', title: 'Game of Thrones', season: 1, episode: 2 }, 'fr'), '/subtitles?episode_number=2&languages=fr&parent_imdb_id=944947&season_number=1');
  assert.equal(OS.query({ tmdb: '', imdb: '', title: 'Equilibrium', year: '2002' }, 'fr'), '/subtitles?languages=fr&query=equilibrium&year=2002');
});

test('search sends the key and keeps results that carry a file; download asks for SRT and returns the quota', async () => {
  const { OS, calls } = setup([
    { status: 200, body: { total_count: 3, data: [
      { attributes: { release: 'Film.2021.1080p', language: 'fr', download_count: 900, hearing_impaired: false, files: [{ file_id: 11, file_name: 'a.srt' }] } },
      { attributes: { release: 'No file', files: [] } },
      { attributes: { language: 'fr', download_count: '4', hearing_impaired: true, files: [{ file_id: 12, file_name: 'b.srt' }] } }
    ] } },
    { status: 200, body: { link: 'https://dl.example/x.srt', remaining: 4, requests: 1 } },
    { status: 200, text: '1\n00:00:01,000 --> 00:00:02,000\nSalut\n' }
  ]);
  const list = await OS.search('KEY', { tmdb: 603 }, 'fr');
  assert.deepEqual(plain(list), [
    { id: 11, name: 'Film.2021.1080p', lang: 'fr', count: 900, hi: false },
    { id: 12, name: 'b.srt', lang: 'fr', count: 4, hi: true }
  ]);
  assert.equal(calls[0].u, 'https://api.opensubtitles.com/api/v1/subtitles?languages=fr&tmdb_id=603');
  assert.equal(calls[0].o.headers['Api-Key'], 'KEY');
  const d = await OS.download('KEY', 11);
  assert.equal(calls[1].o.method, 'POST');
  assert.deepEqual(JSON.parse(calls[1].o.body), { file_id: 11, sub_format: 'srt' });
  assert.equal(calls[2].u, 'https://dl.example/x.srt');
  assert.deepEqual(plain(d), { text: '1\n00:00:01,000 --> 00:00:02,000\nSalut\n', remaining: 4 });
});

test('errors are French sentences without the key: refused key, quota reached', async () => {
  const { OS } = setup([{ status: 401, body: {} }, { status: 406, body: { message: 'You have downloaded your allowed 5 subtitles', remaining: 0 } }]);
  await assert.rejects(OS.search('SECRETKEY', { tmdb: 1 }), (e) => e.message === 'OpenSubtitles refuse la clé enregistrée.' && !e.message.includes('SECRETKEY'));
  await assert.rejects(OS.download('SECRETKEY', 1), /Quota de téléchargements du jour atteint/);
});

test('keep: on Tizen the SRT goes to wgt-private-tmp and the absolute path comes back', async () => {
  const written = {};
  const tizen = { filesystem: {
    openFile: (p, mode) => ({ writeString: (t) => { written[p] = [mode, t]; }, close() {} }),
    toURI: (p) => 'file:///opt/usr/home/owner/apps_rw/KubPlay001/tmp/' + p.split('/').pop()
  } };
  const KP = load(['svc-os.js'], { tizen });
  const where = await KP.opensubs.keep('1\n00:00:01,000 --> 00:00:02,000\nSalut\n', 42);
  assert.equal(where, '/opt/usr/home/owner/apps_rw/KubPlay001/tmp/kp-sub-42.srt');
  assert.deepEqual(written['wgt-private-tmp/kp-sub-42.srt'][0], 'w');
});

test('network failure or a body that is not JSON: a French sentence, never the raw error', async () => {
  const KP = load(['svc-os.js'], { fetch: () => Promise.reject(new TypeError('Failed to fetch')) });
  await assert.rejects(KP.opensubs.search('K', { tmdb: 1 }), { message: 'Connexion impossible à OpenSubtitles.' });
  await assert.rejects(KP.opensubs.download('K', 1), { message: 'Connexion impossible à OpenSubtitles.' });
  const KP2 = load(['svc-os.js'], { fetch: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <'); } }) });
  await assert.rejects(KP2.opensubs.search('K', { tmdb: 1 }), { message: 'Connexion impossible à OpenSubtitles.' });
});
