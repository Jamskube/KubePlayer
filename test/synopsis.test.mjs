// Episode summaries: the panel's own first, else TMDB's season by episode number; TMDB asked once per season.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

test('seasonMap keys TMDB episodes by number; plotOf prefers the panel', () => {
  const KP = load(['synopsis.js']);
  const map = KP.synopsis.seasonMap({ episodes: [
    { episode_number: 1, name: 'Le départ', overview: '  Elle part.  ' },
    { episode_number: 2, name: 'Épisode 2', overview: '' }
  ] });
  assert.deepEqual(plain(map), { 1: { plot: 'Elle part.', name: 'Le départ' }, 2: { plot: '', name: 'Épisode 2' } });
  assert.equal(KP.synopsis.plotOf({ episode_num: 1, info: { plot: 'Du panel.' } }, map), 'Du panel.');
  assert.equal(KP.synopsis.plotOf({ episode_num: '1', info: { plot: '  ' } }, map), 'Elle part.', 'blank panel summary, number as a string');
  assert.equal(KP.synopsis.plotOf({ episode_num: 3, info: {} }, map), '', 'neither has one');
  assert.equal(KP.synopsis.plotOf({ episode_num: 1 }, undefined), '');
  assert.deepEqual(plain(KP.synopsis.seasonMap(null)), {});
});

test('season: no key asks nothing; one request per season, French; a failure is asked again', async () => {
  const urls = [];
  let fail = true;
  const fetch = async (u) => {
    urls.push(u);
    if (fail) return { ok: false, status: 500 };
    return { ok: true, json: async () => ({ episodes: [{ episode_number: 4, overview: 'Quatre.' }] }) };
  };
  let key = '';
  const KP = load(['synopsis.js'], { fetch });
  KP.app = { settings: () => ({ tmdbKey: key }) };
  assert.deepEqual(plain(await KP.synopsis.season('77', '2')), {});
  assert.equal(urls.length, 0, 'no key, no request');
  key = 'k';
  assert.deepEqual(plain(await KP.synopsis.season('77', '2')), {}, 'a failed answer is an empty map');
  fail = false;
  const m = await KP.synopsis.season('77', '2');
  assert.equal(m['4'].plot, 'Quatre.');
  await KP.synopsis.season('77', '2');
  assert.equal(urls.length, 2, 'the failure was asked again, the answer is kept');
  assert.match(urls[1], /\/tv\/77\/season\/2\?api_key=k&language=fr-FR$/);
  assert.deepEqual(plain(await KP.synopsis.season('', '2')), {}, 'no TMDB id');
});

test('remote picker: at most nine DOM rows for 5000 channels, exact selection across repeated keys and edges', () => {
  let focused, chosen, described = 0;
  const list = { style: {}, children: [], appendChild(el) { this.children.push(el); } };
  const document = { createElement: () => ({ style: {}, classList: { toggle() {} }, children: [{}, {}], querySelector: () => list }) };
  const K = load(['synopsis.js'], { document });
  K.app = { esc: String, focus(buttons, i) { focused = buttons[i].children[0].textContent; } };
  const rows = Array.from({ length: 5000 }, (_, i) => 'Ch ' + i);
  const win = K.synopsis.pick({ appendChild() {} }, '', '', rows, (v, i) => { chosen = [v, i]; }, 4900,
    label => { described++; return { label }; });
  assert.equal(focused, 'Ch 4900');
  assert.equal(described, 9);
  for (let i = 0; i < 120; i++) win.key('down');
  assert.equal(focused, 'Ch 4999');
  assert.ok(described <= 109);
  for (let i = 0; i < 103; i++) win.key('up');
  assert.equal(focused, 'Ch 4896');
  assert.equal(list.children.length, 9);
  assert.equal(win.key('enter'), false);
  assert.deepEqual(chosen, ['Ch 4896', 4896]);
});
