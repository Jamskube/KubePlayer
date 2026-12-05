// Turns xtream-bench's measures into plain verdicts: the owner reads « Excellent », « Bon », not milliseconds.
// Thresholds from the servers measured on 2026-12-05 (the old panel at its best answered a fiche in 51 ms and gave
// 2 to 6 Mb/s channels; VIP+ gave 15 Mb/s channels and 200 Mb/s films) and from what the TV needs (a 4K film
// streams at about 25 Mb/s, a 1080p channel looks clean from about 6 Mb/s).

export const WORDS = { 4: 'Excellent', 3: 'Bon', 2: 'Moyen', 1: 'Faible' };

// « FRANCE 2 » reads « France 2 », « BFM TV » stays.
const nice = (s) => String(s).split(' ').map((w) => (w.length <= 3 || /[0-9+]/.test(w) ? w : w.charAt(0) + w.slice(1).toLowerCase())).join(' ');
const median = (l) => { const s = l.filter((x) => x != null).sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };
const band = (v, limits) => (v == null ? null : limits.findIndex((l) => v < l) < 0 ? 1 : 4 - limits.findIndex((l) => v < l));
const bandUp = (v, limits) => (v == null ? null : limits.findIndex((l) => v >= l) < 0 ? 1 : 4 - limits.findIndex((l) => v >= l));

// Each criterion: what it means for the owner, its weight in the overall verdict, a sentence per level.
const CRITERIA = [
  ['fluidite', 'Fluidité des chaînes', 3, ['Coupures fréquentes : l’image se fige souvent.', 'Quelques coupures pendant le test.', 'Une micro-coupure, à peine visible.', 'Aucune coupure pendant le test.']],
  ['fiabilite', 'Fiabilité du serveur', 2, ['Le serveur ne répond pas toujours.', 'Le serveur a manqué une réponse.', 'Le serveur a répondu à chaque fois, parfois lentement.', 'Le serveur a répondu à chaque fois.']],
  ['demarrage', 'Démarrage des chaînes', 1.5, ['Les chaînes mettent longtemps à démarrer, ou ne s’ouvrent pas.', 'Il faut patienter quelques secondes.', 'Les chaînes démarrent rapidement.', 'Les chaînes démarrent instantanément.']],
  ['zapping', 'Changement de chaîne', 1, ['Zapper bloque : la chaîne suivante est refusée.', 'Zapper fonctionne, mais lentement.', 'Le zapping fonctionne bien.', 'Vous zappez sans attendre.']],
  ['image', 'Qualité d’image', 1, ['Image très compressée.', 'Image correcte, un peu compressée.', 'Bonne qualité d’image.', 'Image très détaillée.']],
  ['films', 'Films et séries', 1.5, ['Les films risquent de saccader.', 'Les films peuvent tarder à démarrer en haute qualité.', 'Les films démarrent vite.', 'Les films démarrent tout de suite, même en 4K.']],
  ['menus', 'Rapidité de l’app', 1, ['Les fiches des films sont lentes à s’ouvrir.', 'On attend un peu à l’ouverture des fiches.', 'Les fiches s’ouvrent vite.', 'Menus et fiches s’ouvrent instantanément.']]
];

function notes(res) {
  const ch = res.chaines || [], started = ch.filter((c) => c.demarrageMs != null), failed = ch.length - started.length;
  const n = {};

  // Seconds frozen over seconds watched, on the channels that started (the others count in Démarrage).
  const watched = started.reduce((t, c) => t + (c.dureeS || 30), 0), frozen = started.reduce((t, c) => t + (c.secondesCoupees || 0), 0);
  const stalls = started.reduce((t, c) => t + (c.coupures || 0), 0);
  if (ch.length) n.fluidite = !started.length ? 1 : !stalls ? 4 : frozen / watched < 0.03 ? 3 : frozen / watched < 0.1 ? 2 : 1;

  const fiches = (res.api && res.api.ficheFilmMs) || [];
  const misses = ((res.api && res.api.echecs) || 0) + fiches.filter((ms) => ms >= 10000).length;
  n.fiabilite = misses >= 2 ? 1 : misses === 1 ? 2 : fiches.some((ms) => ms >= 2000) ? 3 : 4;

  if (ch.length) n.demarrage = failed * 3 > ch.length ? 1 : Math.min(failed ? 2 : 4, band(median(started.map((c) => c.demarrageMs)), [1000, 2000, 4000]) || 1);
  // A channel that does not open is named: the owner can ask the vendor about it.
  if (failed) {
    const names = ch.filter((c) => c.demarrageMs == null).map((c) => nice(c.nom));
    n.phrases = { demarrage: (failed === 1 ? '1 chaîne sur ' + ch.length + ' ne s’est pas ouverte : ' : failed + ' chaînes sur ' + ch.length + ' ne se sont pas ouvertes : ') + names.join(', ') + '.' };
  }

  if (res.zapping && res.zapping.length) {
    const refused = res.zapping.filter((z) => z.demarrageMs == null).length;
    n.zapping = refused >= 2 ? 1 : refused === 1 ? 2 : median(res.zapping.map((z) => z.demarrageMs)) < 1500 ? 4 : 3;
  }

  if (started.length) n.image = bandUp(median(started.map((c) => c.mbps)), [8, 4, 2]);

  const films = (res.films || []).filter((f) => f.premierOctetMs != null);
  if (res.films && res.films.length) {
    n.films = films.length ? bandUp(median(films.map((f) => f.mbps)), [80, 30, 12]) : 1;
    if (films.some((f) => f.premierOctetMs > 3000)) n.films = Math.max(1, n.films - 1);
  }

  n.menus = band(median(fiches), [300, 800, 2000]) || band(res.api && res.api.authentificationMs, [300, 800, 2000]);
  return n;
}

// { titre, ton ('top' | 'ok' | 'bof' | 'ko'), score 0-100, criteres, moment, refus }
export function grade(res) {
  const date = new Date(res.date), hour = date.getHours();
  const moment = hour >= 18 && hour < 24 ? 'pointe' : 'creuse';
  if (res.refus && res.refus !== 'sans-chaines') return { refus: res.refus, moment, criteres: [] };
  const n = notes(res);
  const criteres = CRITERIA.filter(([id]) => n[id] != null).map(([id, titre, poids, phrases]) => ({ id, titre, poids, note: n[id], mot: WORDS[n[id]], phrase: (n.phrases && n.phrases[id]) || phrases[n[id] - 1] }));
  const weight = criteres.reduce((t, c) => t + c.poids, 0);
  let avg = criteres.reduce((t, c) => t + c.note * c.poids, 0) / (weight || 1);
  // Frozen pictures or a server that does not answer spoil the rest: the overall verdict never hides them.
  if (n.fluidite === 1 || n.fiabilite === 1) avg = Math.min(avg, 2.4);
  else if (n.fluidite === 2) avg = Math.min(avg, 3.2);
  const score = Math.round(((avg - 1) / 3) * 100);
  const [titre, ton] = avg >= 3.5 ? ['Excellent serveur', 'top'] : avg >= 2.8 ? ['Bon serveur', 'ok'] : avg >= 2 ? ['Serveur moyen', 'bof'] : ['Serveur à éviter', 'ko'];
  return { titre, ton, score, criteres, moment, sansChaines: res.refus === 'sans-chaines' };
}
