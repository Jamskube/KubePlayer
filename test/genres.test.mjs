import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, plain } from './load.mjs';

const KP = load(['genres.js']);
const tags = (name) => plain(KP.genres.tags(name)).sort();

// Real category names of the four panels tried on 2026-12-05, every language and decoration.
test('a panel category name points to the app genres, platforms and Nouveautés it names', () => {
  const cases = {
    'VOD - COMEDIE [FR]': ['g-comedie'],
    'EN ✪ HORROR [4K]': ['g-horreur'],
    'VOD | FR - HORREUR & THRILLER': ['g-horreur', 'g-thriller'],
    'FR - SCI-FI & FANTASTIQUE': ['g-fantastique', 'g-sf'],
    'VOD - SCIENCE-FICTION [FR]': ['g-sf'],
    'NETFLIX DOCU-MOVIES': ['g-documentaire', 'p-netflix'],
    'NETFLIX MOVIES ⁴ᴷ ³⁸⁴⁰ᴾ ᴰᵒˡᵇʸ ⱽᶦˢᶦᵒⁿ': ['p-netflix'],
    'FR ✪ AMAZON PRIME+': ['p-prime'],
    'VOD - PRIME+ [FR]': ['p-prime'],
    'EN ◉ HBO MAX': ['p-hbo'],
    'SRS - CANAL+/TF1 [FR]': ['p-canal'],
    'FR - LE DRENIER AJOUTEE': ['new'],
    'VOD | EN - LATEST MOVIES': ['new'],
    'FR ✪ NOUVEAUTES 2026': ['new'],
    'SRS | FR - TELE REALITE': ['g-telerealite'],
    'FR ◉ TÉLÉ-RÉALITÉ': ['g-telerealite'],
    'VOD - FAMILLE & ENFANTS': ['g-enfants'],
    'FR ✪ FILMS[4K]': [],
    'EN ✪ MULTI-SUB [2025/2026]': [],
    'FR - FILM ᴰᴼᴸᴮʸ ᴬᵁᴰᴵᴼ ⁴ᴷ ³⁸⁴⁰ᴾ': [],
  };
  for (const [name, want] of Object.entries(cases)) assert.deepEqual(tags(name), want, name);
});

test('a series genre field reads the same way, TMDB names included', () => {
  assert.deepEqual(tags('Action & Adventure, Sci-Fi & Fantasy'), ['g-action', 'g-aventure', 'g-fantastique', 'g-sf']);
  assert.deepEqual(tags('Drame, Crime'), ['g-drame', 'g-policier']);
  assert.deepEqual(tags(''), []);
});

test('every app category in order, and the TMDB query of a genre', () => {
  const ids = plain(KP.genres.all().map((c) => c.id));
  assert.equal(ids[0], 'new');
  assert.ok(ids.indexOf('g-horreur') < ids.indexOf('p-netflix'), 'genres before platforms');
  assert.equal(KP.genres.tmdbQuery('vod', 'g-thriller'), 'with_genres=53');
  assert.equal(KP.genres.tmdbQuery('series', 'g-policier'), 'with_genres=80%7C9648');
  assert.equal(KP.genres.tmdbQuery('vod', 'p-netflix'), '');
});

test('adult content: the panel category or a XXX title, never Adult Swim nor a mainstream title with a strong word', () => {
  const G = KP.genres;
  for (const n of ['FOR ADULTS', 'VOD - XXX', 'FR - ADULTES 18+', '+18 ONLY', 'EN | PORN']) assert.equal(G.adultCat(n), true, n);
  for (const n of ['NETFLIX ADULT-SWIM', 'DISNEY+ ADULT SWIM', 'HBO MAX (ADULT SWIM)', 'EN - 2018 MOVIES', 'FR - DRAME']) assert.equal(G.adultCat(n), false, n);
  for (const n of ['XXX - Some Title (2019)', 'XXX-GAY - Other', '|XXX| Third']) assert.equal(G.adultTitle(n), true, n);
  for (const n of ['xXx (2002)', 'EN - xXx: Return of Xander Cage (2017)', 'Sex Education', 'Hustlers (2019)']) assert.equal(G.adultTitle(n), false, n);
  assert.equal(G.ADULT_ID, 'x-porno');
});
