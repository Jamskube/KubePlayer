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

test('names without Latin letters are kept as they are', () => {
  assert.deepEqual(cat('مسلسلات أجنبيه'), { name: 'مسلسلات أجنبيه', country: '' });
  assert.deepEqual(cat(''), { name: '', country: '' });
  assert.deepEqual(cat(null), { name: '', country: '' });
});
