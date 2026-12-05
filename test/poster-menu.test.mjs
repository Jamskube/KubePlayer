// Held OK on a poster (catalog-rows.js KP.posterMenu): the fiche's marks without opening it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

function setup(store = {}) {
  const KP = load(['fmt.js', 'search.js', 'lang.js', 'catalog-lib.js', 'catalog-rows.js']);
  const toasts = [], pushed = [], favs = new Set();
  KP.app = {
    load: (k) => (k in store ? JSON.parse(JSON.stringify(store[k])) : null), save: (k, v) => { store[k] = v; return true; },
    settings: () => ({}), toast: (m) => toasts.push(m), push: (n, a) => pushed.push([n, a.id])
  };
  KP.db = { favs: { has: async (t, id) => favs.has(t + id), toggle: async (it) => { const k = it.type + it.id; if (favs.has(k)) favs.delete(k); else favs.add(k); return favs.has(k); } } };
  let rows = null;
  KP.catmenu = (root, title, r) => { rows = r; return { title }; };
  const open = async (type, it, changed) => { const m = await KP.posterMenu({}, type, it, changed); return { m, labels: plain(rows.map((x) => x.label)), run: (l) => rows.find((x) => x.label === l).run() }; };
  return { KP, toasts, pushed, store, open };
}

test('a film offers its fiche, favourites, watched and À voir; each mark toggles and tells', async () => {
  const { open, toasts, pushed, store } = setup();
  let changed = 0;
  const film = { id: 7, name: 'FR - Heat (1995)' };
  let menu = await open('vod', film, () => changed++);
  assert.equal(menu.m.title, 'Heat');
  assert.deepEqual(menu.labels, ['Voir la fiche', 'Ajouter aux favoris', 'Marquer comme vu', 'Ajouter à « À voir »', 'Annuler']);
  menu.run('Marquer comme vu');
  menu.run('Ajouter à « À voir »');
  await menu.run('Ajouter aux favoris');
  await new Promise((r) => setTimeout(r, 0));
  menu = await open('vod', film);
  assert.deepEqual(menu.labels.slice(1, 4), ['Retirer des favoris', 'Marquer comme non vu', 'Retirer de « À voir »']);
  menu.run('Voir la fiche');
  assert.deepEqual(pushed, [['film', 7]]);
  assert.equal(changed, 3);
  assert.ok(store.watchlist && store.watchlist.vod.length === 1);
  assert.deepEqual(toasts.slice(0, 2), ['Marqué comme vu', 'Ajouté à « À voir » : retrouvez-le dans Découvrir']);
});

test('a series has no watched mark (episodes carry it)', async () => {
  const { open } = setup();
  const menu = await open('series', { id: 3, name: 'Dark (2017)' });
  assert.deepEqual(menu.labels, ['Voir la fiche', 'Ajouter aux favoris', 'Ajouter à « À voir »', 'Annuler']);
});
