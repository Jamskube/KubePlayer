// Language guess, with category names and titles taken from a real panel (2026-11-23).
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { lang: L } = load(['lang.js']);

test('categories: tags, country words, bare French/English codes, Arabic script; unstated stays empty', () => {
  const cases = {
    'VOD - DRAME [FR]': 'fr', 'VOD - OTHERS [EN]': 'en', 'VOD - NETFLIX [MULTISUB]': 'multi',
    '|EU| FRANCE GÉNÉRAL': 'fr', '|NA| CANADA FR': 'fr', '|AM| CANADA': 'en', '|EU| FR SOCCER PPV': 'fr',
    '|UK| SPORTS': 'en', '|NA| USA GENERAL': 'en', '|AS| ENGLISH': 'en', 'VOD - ENGLISH 4K': 'en', 'VOD - FRENCH 4K': 'fr',
    'SRS - TURKISH SERIES SUB [EN]': 'en', 'SRS - QUEBEC SERIES [QC]': 'fr', '|AR| BEIN SPORTS 8K': 'ar',
    'VOD - أفلام عربية': 'ar', '|DE| 4K+ PAKET': 'de', '|BLN| SERBIA': 'yu', 'VOD - INDIA': 'hi',
    '4K UHD': '', 'VOD - TOP 500 IMDB': '', 'SRS - NETFLIX KIDS': '', '|EU| BELGIUM VL': '', '|EU| DAZN LA LIGA': ''
  };
  for (const [name, code] of Object.entries(cases)) assert.equal(L.ofCategory(name), code, name);
});

test('titles: a language prefix wins, anything else falls back to the category', () => {
  assert.equal(L.ofTitle('FR - Al Pacino, le Bronx et la fureur (2022)', 'en'), 'fr');
  assert.equal(L.ofTitle('EN - 800 Meters (2022)', 'multi'), 'en');
  assert.equal(L.ofTitle('FR| DISNEY+ 1', ''), 'fr');
  assert.equal(L.ofTitle('CAFR - AMI-TELE HD', 'fr'), 'fr');
  assert.equal(L.ofTitle('USA  - FOX NEWS HD', ''), 'en');
  assert.equal(L.ofTitle('ENG - AND PRIVE UHD', 'hi'), 'en');
  assert.equal(L.ofTitle('AR - The Social Dilemma (2020)', ''), 'ar');
  assert.equal(L.ofTitle('4K - The Fix (2026)', 'en'), 'en');
  assert.equal(L.ofTitle('NF - The Irishman (2019)', 'multi'), 'multi');
  assert.equal(L.ofTitle('|4K| TF1 UHD/4K', ''), '');
  assert.equal(L.ofTitle('SP - TSN 1 HD', 'en'), 'en', 'SP means sports here, not Spanish');
  assert.equal(L.ofTitle('It - Chapitre 2', 'fr'), 'fr', 'a lower-case title word is not a prefix');
  assert.equal(L.ofTitle('العقرب (2026)', ''), 'ar');
  // Second panel (2026-12-05): a symbol, not a dash, ends the code.
  assert.equal(L.ofTitle('FR ★ Equilibrium - 2002 [HD]', 'en'), 'fr');
  assert.equal(L.ofTitle('EN ★ Dredd - 2012 [4K]', ''), 'en');
  assert.equal(L.ofTitle('TEN ★ Master Omur', 'en'), 'en', 'TEN is no language: the category decides');
  assert.equal(L.ofTitle('Cassex - 2021 [FHD]', 'en'), 'en');
  assert.equal(L.ofTitle('4K-FR-HDR - Retour à Zombieland (2019)', 'en'), 'fr', 'the language among chained codes');
  assert.equal(L.label('fr'), 'Français');
  assert.equal(L.label(''), 'Langue non indiquée');
});

test('tracks: ISO 639-2 B and T codes, 2-letter codes and regions; unknown kept, undetermined empty', () => {
  const cases = { fre: 'Français', fra: 'Français', FRE: 'Français', eng: 'Anglais', ger: 'Allemand', deu: 'Allemand', 'en-US': 'Anglais', fr: 'Français', jpn: 'JPN', und: '', '': '' };
  for (const [code, label] of Object.entries(cases)) assert.equal(L.ofTrack(code), label, code);
});
