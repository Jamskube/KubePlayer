// Node 22 has no IndexedDB: only db.js's pure resume rule is tested here. The IndexedDB paths need a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './load.mjs';

const { db } = load(['db.js']);
const MIN = 60000;

test('resume rule: under 2 min skipped, past 95 % removed, in between saved', () => {
  assert.equal(db.resumeDecision(119999, 90 * MIN), 'skip');
  assert.equal(db.resumeDecision(2 * MIN, 90 * MIN), 'save');
  assert.equal(db.resumeDecision(85 * MIN, 90 * MIN), 'save');
  assert.equal(db.resumeDecision(85.5 * MIN, 90 * MIN), 'remove');
  assert.equal(db.resumeDecision(10 * MIN, 0), 'save', 'unknown duration still saved');
});

test('loading db.js does not touch IndexedDB', () => {
  assert.equal(typeof db.open, 'function');
});

test('same film: one TMDB id is one film, whatever its name; without one, the very same name', () => {
  assert.equal(db.sameFilm({ name: 'EN - X (2026)', tmdb: 7 }, { name: 'FR - X (2026)', tmdb: 7 }), true);
  assert.equal(db.sameFilm({ name: 'X', tmdb: 7 }, { name: 'X', tmdb: 8 }), false);
  assert.equal(db.sameFilm({ name: 'X' }, { name: 'X', tmdb: 7 }), true);
  assert.equal(db.sameFilm({ name: 'X' }, { name: 'Y' }), false);
  assert.equal(db.sameFilm({ name: '' }, { name: '' }), false);
  assert.equal(db.sameFilm(null, { name: 'X' }), false);
});
