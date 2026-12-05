import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const KP = load(['fmt.js']);
const F = KP.fmt;

test('title: language prefix and trailing year leave the displayed title', () => {
  assert.deepEqual({ ...F.title('EN - The Secret Agent (2025)') }, { title: 'The Secret Agent', year: '2025' });
  assert.deepEqual({ ...F.title('FR| Brume [2024]') }, { title: 'Brume', year: '2024' });
  assert.deepEqual({ ...F.title('|FR| Le Dernier Tram') }, { title: 'Le Dernier Tram', year: '' });
  assert.deepEqual({ ...F.title('1917') }, { title: '1917', year: '' });
  assert.deepEqual({ ...F.title('EN - The Witch Farm (2026) (GB)') }, { title: 'The Witch Farm', year: '2026' });
  assert.deepEqual({ ...F.title('Bluey (US)') }, { title: 'Bluey (US)', year: '' });
});

// The owner's second panel (probe of 2026-12-05): a symbol after the language, the year after a dash, tags last.
test('title: second panel names, "FR ★ Title - 2002 [HD]"', () => {
  assert.deepEqual({ ...F.title('FR ★ Equilibrium - 2002 [HD]') }, { title: 'Equilibrium', year: '2002' });
  assert.deepEqual({ ...F.title('EN ★ Clayface - 2026 [CAM-VERSION] [FHD]') }, { title: 'Clayface', year: '2026' });
  assert.deepEqual({ ...F.title('FR ★ Dieudonné - 1905 - 2006 [SD]') }, { title: 'Dieudonné - 1905', year: '2006' });
  assert.deepEqual({ ...F.title('EN ★ Silo [Multi Sub]') }, { title: 'Silo', year: '' });
  assert.deepEqual({ ...F.title('FR ★ Naruto') }, { title: 'Naruto', year: '' });
  assert.deepEqual({ ...F.title('Spider-Man - Far From Home') }, { title: 'Spider-Man - Far From Home', year: '' });
});

test('title: chained codes and a language word after the year (fourth panel, 2026-12-05)', () => {
  assert.deepEqual({ ...F.title('4K-FR-HDR - Retour à Zombieland (2019)') }, { title: 'Retour à Zombieland', year: '2019' });
  assert.deepEqual({ ...F.title('4K-FR - Raiponce (2010)') }, { title: 'Raiponce', year: '2010' });
  assert.deepEqual({ ...F.title('FR - Big Brother (2018)  VOSTFR') }, { title: 'Big Brother', year: '2018' });
  assert.deepEqual({ ...F.title('FR - Dragon Ball Super : Beerus (2026) (JP) VOSTFR') }, { title: 'Dragon Ball Super : Beerus', year: '2026' });
});

test('ago and arrived count whole days back from now', () => {
  const now = Date.UTC(2026, 10, 23, 20) , s = now / 1000;
  assert.equal(F.ago(s - 3600, now), 'Nouveau');
  assert.equal(F.arrived(s - 3600, now), 'arrivé aujourd’hui');
  assert.equal(F.arrived(s - 86400 - 60, now), 'arrivé hier');
  assert.equal(F.ago(s - 3 * 86400, now), '3 j');
  assert.equal(F.arrived(s - 15 * 86400, now), 'arrivé il y a 2 semaines');
  assert.equal(F.ago(0, now), '');
});

test('duration, clock, seconds and rating', () => {
  assert.equal(F.duration(6720), '1 h 52');
  assert.equal(F.duration(840), '14 min');
  assert.equal(F.clock(2045000), '34:05');
  assert.equal(F.clock(3725000), '1:02:05');
  assert.equal(F.seconds('01:52:00'), 6720);
  assert.equal(F.seconds('bad'), 0);
  // The text duration wins; minutes written as seconds ("102") are read as minutes; real seconds stay.
  assert.equal(F.infoSeconds({ duration: '01:20:00', duration_secs: '102' }), 4800);
  assert.equal(F.infoSeconds({ duration_secs: '102' }), 6120);
  assert.equal(F.infoSeconds({ duration_secs: 5400 }), 5400);
  assert.equal(F.infoSeconds({}), 0);
  assert.equal(F.rating(6.94), '6,9/10');
  assert.equal(F.rating(0), '');
});

test('episodeTitle drops the repeated series name and code, empty when nothing is left', () => {
  assert.equal(F.episodeTitle({ title: 'FR| Brume - S01E02 - La Nuit' }, 'Brume'), 'La Nuit');
  assert.equal(F.episodeTitle({ title: 'Brume S01E02' }, 'Brume'), '');
  assert.equal(F.episodeTitle({ title: 'Le Retour' }, 'Brume'), 'Le Retour');
  assert.equal(F.episodeTitle({ title: 'Grey’s Anatomy - S01E02 - La Nuit' }, 'Grey’s Anatomy : Les Chirurgiens'), 'La Nuit');
  assert.equal(F.episodeTitle({ title: 'Mission S01 : Le Plan' }, 'Brume'), 'Mission S01 : Le Plan', 'no episode code: kept');
});
