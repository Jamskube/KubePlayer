import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const KP = load(['names.js']);
// Spread: the object comes from the vm context, whose Object prototype differs from this one.
const cat = (raw) => ({ ...KP.names.category(raw) });

// Real category names of the owner's panel (probe of 2026-11-23).
test('films and series: prefix and language tag go, genres are translated', () => {
  const cases = {
    'VOD - NEW ADDED [EN]': 'Nouveautés',
    'VOD - RÉCEMMENT AJOUTER [FR]': 'Nouveautés',
    'VOD - COMEDIE [FR]': 'Comédie',
    'VOD - CRIME-THRILLER [FR]': 'Policier et thriller',
    'VOD - FRENCH 4K': '4K',
    'VOD - ENGLISH 4K': '4K',
    'VOD - PRIME+ [FR]': 'Prime Video',
    'VOD - TOP 500 IMDB': 'Top 500 IMDb',
    'VOD - NETFLIX KIDS [MULTISUB]': 'Netflix enfants',
    'VOD - FILMOGRAPHIE LOUIS DE FUNES [FR]': 'Louis de Funès',
    'SRS - CRIME/MYSTERE [FR]': 'Policier et mystère',
    'SRS - CANAL+/TF1 [FR]': 'Canal+ et TF1',
    'SRS - SERIES 2026 [FR]': 'Séries 2026',
    'SRS - QUEBEC SERIES [QC]': 'Séries québécoises',
    'Autres': 'Autres',
  };
  for (const [raw, name] of Object.entries(cases)) assert.deepEqual(cat(raw), { name, country: '' }, raw);
});

test('live: the country is returned apart, so "Info" of two countries stay distinct', () => {
  const cases = {
    '|UK| NEWS': ['Info', 'Royaume-Uni'],
    '|NA| USA NEWS': ['Info', 'États-Unis'],
    '|EU| FRANCE GÉNÉRAL': ['Généralistes', 'France'],
    '|FR| EUROSPORTS 360': ['Eurosport 360', 'France'],
    '|EU| FRANCE CANAL+ LIVE': ['Canal+ Live', 'France'],
    '|NA| CANADA FR': ['Français', 'Canada'],
    '|IE| IRELAND': ['Irlande', ''],
    '|AS| ENGLISH': ['Anglais', ''],
    '|EU| LE MEILLEUR DES FILMS': ['Le meilleur des films', ''],
    '|EU| DAZN LA LIGA': ['DAZN La Liga', ''],
    '|NA| USA ESPN+': ['ESPN+', 'États-Unis'],
    '|NA| USA HBO MAX NETWORK': ['HBO Max Network', 'États-Unis'],
    '|AM| COSTA RICA': ['Costa Rica', ''],
    '|UK| EPL SOCCER': ['EPL football', 'Royaume-Uni'],
  };
  for (const [raw, [name, country]] of Object.entries(cases)) assert.deepEqual(cat(raw), { name, country }, raw);
});

// The owner's second panel (probe of 2026-12-05): a symbol after the language code, English genre words.
test('second panel: the symbol goes, English genres read as the French ones, other bracket tags stay', () => {
  const cases = {
    'FR ✪ NOUVEAUTES 2026': 'Nouveautés 2026',
    'FR ◉ SERIES NOUVEAUTES 2026': 'Séries nouveautés 2026',
    'FR ✪ COMÉDIE': 'Comédie',
    'EN ✪ COMEDY': 'Comédie',
    'EN ✪ DRAMA': 'Drame',
    'EN ✪ SCI-FI': 'Science-fiction',
    'EN ✪ THRILLER': 'Thriller',
    'EN ✪ ACTION [4K]': 'Action 4K',
    'FR ✪ FILMS[4K]': 'Films 4K',
    'FR ✪ FILMS [VOSTFR]': 'Films',
    'EN ✪ TOP 500 [IMDB]': 'Top 500 IMDb',
    'FR ✪ NOEL': 'Noël',
  };
  for (const [raw, name] of Object.entries(cases)) assert.equal(cat(raw).name, name, raw);
  assert.deepEqual(cat('FR ❖ SPORTS'), { name: 'Sport', country: 'France' });
});

// Third and fourth panels (2026-12-05): "VOD | FR - …", "FR| …", superscript decorations, "newest" in many spellings.
test('more panels: leading codes, superscripts and the newest titles under any name', () => {
  const cases = {
    'VOD | FR - COMÉDIE': 'Comédie',
    'FR - DRAME': 'Drame',
    'FR - FILM ᴰᴼᴸᴮʸ ᴬᵁᴰᴵᴼ ⁴ᴷ ³⁸⁴⁰ᴾ': 'Films dolby audio 4K',
    'NETFLIX MOVIES ⁴ᴷ ³⁸⁴⁰ᴾ ᴰᵒˡᵇʸ ⱽᶦˢᶦᵒⁿ': 'Netflix films 4K dolby vision',
    'FR - LE DRENIER AJOUTEE': 'Nouveautés',
    'FRANCE DERNIER AJOUT': 'Nouveautés',
    'VOD | FR - LATEST MOVIES': 'Nouveautés',
    'SRS | EN - NEW RELEASES': 'Nouveautés',
  };
  for (const [raw, name] of Object.entries(cases)) assert.equal(cat(raw).name, name, raw);
  assert.deepEqual(cat('FR| FRANCE ⱽᴵᴾ ᴿᴬᵂ'), { name: 'France VIP RAW', country: 'France' });
});

test('names without Latin letters are kept as they are', () => {
  assert.deepEqual(cat('مسلسلات أجنبيه'), { name: 'مسلسلات أجنبيه', country: '' });
  assert.deepEqual(cat(''), { name: '', country: '' });
  assert.deepEqual(cat(null), { name: '', country: '' });
});

test('a channel name tells its country by its leading code', () => {
  const cases = { 'FR| TF1 HD': 'France', '|BE| RTL TVI': 'Belgique', 'BE: LA UNE': 'Belgique', 'USA - FOX NEWS HD': 'États-Unis',
    'UK ★ BBC ONE': 'Royaume-Uni', 'TF1 HD': '', 'FRANCE 2 HD': '', 'DE| ZDF': '' };
  for (const [name, want] of Object.entries(cases)) assert.equal(KP.names.countryOf(name), want, name);
});
