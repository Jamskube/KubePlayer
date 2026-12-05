// The bench's verdicts (tools/server-bench/grade.mjs), on measures shaped like the servers measured on 2026-12-05.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { grade } from '../tools/server-bench/ui/grade.mjs';

const chan = (o) => ({ dureeS: 20, demarrageMs: 800, coupures: 0, secondesCoupees: 0, mbps: 15, ...o });
const base = (o) => ({
  date: '2026-12-05T14:18:00Z', api: { echecs: 0, authentificationMs: 70, ficheFilmMs: [100, 100, 120] },
  chaines: [chan(), chan(), chan(), chan(), chan()], zapping: [{ statut: 200, demarrageMs: 900 }, { statut: 200, demarrageMs: 1000 }],
  films: [{ premierOctetMs: 300, mbps: 200 }], ...o
});
const word = (g, id) => g.criteres.find((c) => c.id === id).mot;

test('a server without fault is excellent; one channel freezing 11 s in 150 caps it at good, 11 s in 100 is frequent', () => {
  assert.equal(grade(base()).titre, 'Excellent serveur');
  const c30 = (o) => chan({ dureeS: 30, ...o });
  const g = grade(base({ chaines: [c30(), c30(), c30(), c30({ coupures: 2, secondesCoupees: 10.7 }), c30()] }));
  assert.equal(word(g, 'fluidite'), 'Moyen');
  assert.equal(g.titre, 'Bon serveur');
  assert.equal(word(grade(base({ chaines: [chan(), chan(), chan(), chan({ coupures: 2, secondesCoupees: 10.7 }), chan()] })), 'fluidite'), 'Faible');
});

test('a server that misses answers is never better than average, however fast its films', () => {
  const g = grade(base({ api: { echecs: 1, authentificationMs: 42, ficheFilmMs: [900, 68200, 500] } }));
  assert.equal(word(g, 'fiabilite'), 'Faible');
  assert.ok(['Serveur moyen', 'Serveur à éviter'].includes(g.titre), g.titre);
});

test('zapping refused, compressed picture, slow films read as plain words', () => {
  const g = grade(base({ zapping: [{ statut: 403, demarrageMs: null }, { statut: 403, demarrageMs: null }],
    chaines: [chan({ mbps: 2.1 }), chan({ mbps: 3 }), chan({ mbps: 1.5 })], films: [{ premierOctetMs: 3800, mbps: 50 }] }));
  assert.deepEqual([word(g, 'zapping'), word(g, 'image'), word(g, 'films')], ['Faible', 'Moyen', 'Moyen']);
});

test('a stop is told, not scored; the hour says peak or off-peak', () => {
  assert.equal(grade({ date: '2026-12-05T14:00:00Z', refus: 'pc' }).refus, 'pc');
  const evening = new Date(2026, 11, 5, 21).toISOString();
  assert.equal(grade(base({ date: evening })).moment, 'pointe');
  assert.equal(grade(base({ date: new Date(2026, 11, 5, 15).toISOString() })).moment, 'creuse');
});

test('a channel that does not open is named under Démarrage, not counted as frozen picture', () => {
  const g = grade(base({ chaines: [chan(), chan(), chan(), chan({ nom: 'BFM TV', demarrageMs: null, mbps: 0 }), chan({ nom: 'FRANCE 2' })] }));
  assert.equal(word(g, 'fluidite'), 'Excellent');
  assert.equal(word(g, 'demarrage'), 'Moyen');
  assert.equal(g.criteres.find((c) => c.id === 'demarrage').phrase, '1 chaîne sur 5 ne s’est pas ouverte : BFM TV.');
});
