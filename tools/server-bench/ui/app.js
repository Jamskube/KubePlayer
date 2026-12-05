import { grade } from './grade.mjs';

const { invoke, Channel } = window.__TAURI__.core;
const win = window.__TAURI__.window.getCurrentWindow();
// Graded here at each display, so a change of thresholds applies to past tests too.
const graded = (t) => ({ ...t, note: grade(t.mesure) });
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ARC = 2 * Math.PI * 52;
const TONE_COLOR = { top: 'var(--green)', ok: 'var(--blue)', bof: 'var(--orange)', ko: 'var(--red)' };
const STOPS = {
  pc: ['🖥️', 'Ce serveur n’accepte que les téléviseurs', 'Il refuse toute connexion qui ne vient pas d’une télé ou d’un boîtier : impossible de le tester depuis l’ordinateur. Ce n’est pas un mauvais signe en soi.'],
  identifiants: ['🔑', 'Identifiants refusés', 'Vérifiez l’utilisateur et le mot de passe, ou demandez au vendeur si le compte d’essai est bien actif.'],
  muet: ['📡', 'Le serveur ne répond pas', 'Vérifiez l’adresse. Si elle est juste, le serveur est hors service ou saturé : mauvais signe.'],
  occupe: ['⏳', 'Le compte est déjà utilisé', 'Quelqu’un regarde avec ce compte en ce moment. Relancez le test quand il est libre.']
};
let tests = [], current = null;

function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) + ' à ' + d.getHours() + ' h ' + String(d.getMinutes()).padStart(2, '0');
}
function shortDate(iso) { const d = new Date(iso); return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ', ' + d.getHours() + ' h'; }
function ranked() { return tests.filter((t) => t.note && t.note.score != null).sort((a, b) => b.note.score - a.note.score).concat(tests.filter((t) => !t.note || t.note.score == null)); }
const key = (t) => t.id + '|' + t.date;

function show(view, title, sub) {
  for (const v of ['vForm', 'vRun', 'vResult']) $(v).classList.toggle('on', v === view);
  $('barTitle').textContent = title;
  $('barSub').textContent = sub || '';
}

function paintList() {
  const r = ranked();
  $('list').innerHTML = r.length ? r.map((t, i) => {
    const s = t.note && t.note.score != null;
    return '<button class="item' + (current && key(current) === key(t) ? ' on' : '') + '" data-k="' + esc(key(t)) + '">' +
      '<span class="rank">' + (s ? i + 1 : '–') + '</span><span class="who"><b>' + esc(t.nom) + '</b><span class="when">' + esc(shortDate(t.date)) + '</span></span>' +
      '<span class="score tnum t-' + (s ? t.note.ton : 'na') + '">' + (s ? t.note.score : '?') + '</span></button>';
  }).join('') : '<p class="empty-side">Aucun serveur testé pour l’instant. Les résultats s’afficheront ici, du meilleur au moins bon.</p>';
  for (const b of $('list').querySelectorAll('.item')) b.onclick = () => showResult(tests.find((t) => key(t) === b.dataset.k));
}

// The arc is painted by paintRing once in the page: Tauri's CSP blocks style="" attributes.
function ring(score) {
  return '<div class="ring"><svg viewBox="0 0 120 120"><circle class="bg" cx="60" cy="60" r="52"/><circle class="fg" cx="60" cy="60" r="52"/></svg>' +
    '<div class="mid"><b class="tnum">' + score + '</b><span>SUR 100</span></div></div>';
}
function paintRing(arc, score, tone) {
  arc.style.stroke = TONE_COLOR[tone];
  arc.style.strokeDasharray = ARC;
  arc.style.strokeDashoffset = ARC * (1 - score / 100);
}

function showResult(t) {
  current = t;
  paintList();
  const g = t.note || {};
  let html;
  if (g.refus) {
    const s = STOPS[g.refus] || STOPS.muet;
    html = '<div class="stop"><div class="big">' + s[0] + '</div><h1>' + s[1] + '</h1><p class="lead">' + s[2] + '</p></div>';
  } else {
    const r = ranked().filter((x) => x.note && x.note.score != null), pos = r.indexOf(t) + 1;
    const chips = ['<span class="chip">' + esc(fmtDate(t.date)) + '</span>',
      '<span class="chip">' + (g.moment === 'pointe' ? 'Heure de pointe' : 'Heure creuse') + '</span>'];
    if (r.length > 1) chips.push('<span class="chip' + (pos === 1 ? ' gold' : '') + '">' + (pos === 1 ? '🏆 Meilleur de vos tests' : pos + 'ᵉ sur ' + r.length) + '</span>');
    const advice = g.moment === 'creuse'
      ? 'Testé en heure creuse : un serveur peut saturer le soir. Refaites le test entre 20 h et 23 h, ou pendant un match, avant de vous décider.'
      : 'Testé en heure de pointe, le moment où les serveurs saturent : un bon résultat maintenant est un vrai bon signe.';
    html = '<div class="verdict">' + ring(g.score) + '<div><h1>' + esc(g.titre) + '</h1><p class="lead">' + esc(t.nom) + '</p><div class="chips">' + chips.join('') + '</div></div></div>' +
      '<div class="tip">' + advice + (g.sansChaines ? ' Aucune grande chaîne française ou belge n’a été trouvée sur ce serveur.' : '') + '</div>' +
      '<div class="grid">' + g.criteres.map((c) => '<div class="card crit"><div class="top"><h3>' + esc(c.titre) + '</h3><span class="pill n' + c.note + '">' + esc(c.mot) +
        '</span></div><div class="meter n' + c.note + 'm"><u></u><u></u><u></u><u></u></div><p>' + esc(c.phrase) + '</p></div>').join('') + '</div>';
  }
  html += '<div class="actions"><button class="go" id="again">Refaire le test</button><button class="ghost" id="del">Supprimer ce résultat</button></div>';
  $('vResult').innerHTML = html;
  const arc = $('vResult').querySelector('.verdict .fg');
  if (arc) paintRing(arc, g.score, g.ton);
  $('again').onclick = () => run({ id: t.id, nom: t.nom });
  $('del').onclick = async () => {
    await invoke('remove', { id: t.id, date: t.date });
    tests = tests.filter((x) => x !== t);
    current = null;
    paintList();
    showForm();
  };
  show('vResult', t.nom, g.titre || '');
}

// The vendor's message, in whatever shape: "Username: x Password: y URL: z", "Name= VIP, Username= …", or an M3U link.
function readPaste(text) {
  const out = {}, clean = (v) => (v || '').trim().replace(/[,;]+$/, '');
  const link = text.match(/https?:\/\/[^\s"'<>]+?\/(?:get|player_api)\.php\?[^\s"'<>]+/i);
  if (link) {
    try { const u = new URL(link[0]); out.serveur = u.origin; out.utilisateur = u.searchParams.get('username') || ''; out.motDePasse = u.searchParams.get('password') || ''; } catch (e) { /* not a link */ }
  }
  const field = (re) => { const m = text.match(re); return m ? clean(m[1]) : ''; };
  out.nom = field(/(?:^|[\s,;])(?:name|nom)\s*[:=]\s*([^,;\n]+)/i);
  out.utilisateur = out.utilisateur || field(/(?:user\s?name|username|user|utilisateur|login|identifiant)\s*[:=]\s*(\S+)/i);
  out.motDePasse = out.motDePasse || field(/(?:pass\s?word|password|pass|mot de passe|mdp)\s*[:=]\s*(\S+)/i);
  out.serveur = out.serveur || field(/(?:lien\s+url|url|host|serveur|server|dns|portal|lien)\s*[:=]\s*(\S+)/i) || clean((text.match(/https?:\/\/[^\s"'<>]+/i) || [''])[0]);
  return out;
}
$('paste').addEventListener('input', () => {
  const p = readPaste($('paste').value), set = [];
  for (const [k, id, label] of [['nom', 'fNom', 'nom'], ['serveur', 'fServeur', 'adresse'], ['utilisateur', 'fUser', 'utilisateur'], ['motDePasse', 'fPass', 'mot de passe']]) {
    if (p[k]) { $(id).value = p[k]; set.push(label); }
  }
  $('found').textContent = set.length ? '✓ Repéré : ' + set.join(', ') : '';
});

const PHASES = [['api', 'Connexion et rapidité du serveur'], ['chaine', 'Chaînes françaises et belges'], ['zapping', 'Zapping'], ['film', 'Films'], ['fin', 'Verdict']];
// Share of the test each phase takes (its streams last 20 s per channel, 4 s per zap, 15 s per film).
const SPAN = { api: [0, 6], chaine: [6, 72], zapping: [72, 82], film: [82, 98], fin: [98, 100] };
function progress(s) {
  const at = PHASES.findIndex((p) => p[0] === s.phase), span = SPAN[s.phase];
  const pct = Math.round(span[0] + (span[1] - span[0]) * (s.n ? s.i / s.n : 0));
  $('runArc').style.strokeDashoffset = ARC * (1 - pct / 100);
  $('runPct').textContent = pct + ' %';
  const left = Math.max(5, Math.round((100 - pct) / 100 * 190));
  $('runLeft').textContent = left > 60 ? 'environ ' + Math.round(left / 60) + ' min' : 'moins d’une minute';
  $('runNow').textContent = s.phase === 'chaine' ? 'Chaîne ' + (s.i + 1) + ' sur ' + s.n + ' : démarrage et coupures' :
    s.phase === 'zapping' ? 'On zappe d’une chaîne à l’autre…' : s.phase === 'film' ? 'Film ' + (s.i + 1) + ' sur ' + s.n + ' : vitesse de chargement' :
    s.phase === 'fin' ? 'Calcul du verdict…' : 'Connexion au serveur…';
  $('steps').innerHTML = PHASES.map((p, i) => '<div class="step' + (i < at ? ' done' : i === at ? ' cur' : '') + '"><i>' + (i < at ? '✓' : '') + '</i>' + p[1] + '</div>').join('');
}

async function run(body) {
  $('formErr').textContent = '';
  $('runArc').style.strokeDasharray = ARC;
  progress({ phase: 'api' });
  show('vRun', 'Test en cours', body.nom || '');
  $('new').disabled = true;
  try {
    const onStep = new Channel();
    onStep.onmessage = progress;
    const entry = graded(await invoke('run_bench', { form: body, onStep }));
    progress({ phase: 'fin' });
    tests.unshift(entry);
    showResult(entry);
  } catch (e) {
    showForm();
    $('formErr').textContent = typeof e === 'string' ? e : 'Le test s’est interrompu.';
  } finally {
    $('new').disabled = false;
  }
}

function showForm() {
  current = null;
  paintList();
  show('vForm', 'Nouveau test', 'Collez le message du vendeur');
}
$('new').onclick = showForm;
$('start').onclick = () => {
  const body = { nom: $('fNom').value, serveur: $('fServeur').value, utilisateur: $('fUser').value, motDePasse: $('fPass').value };
  if (!body.serveur.trim() || !body.utilisateur.trim() || !body.motDePasse.trim()) { $('formErr').textContent = 'Il manque l’adresse, l’utilisateur ou le mot de passe.'; return; }
  run(body);
};

$('tlClose').onclick = () => win.close();
$('tlMin').onclick = () => win.minimize();
$('tlMax').onclick = () => win.toggleMaximize();

invoke('history').then((h) => {
  tests = h.filter((t) => t.mesure).map(graded);
  const best = ranked()[0];
  if (best) showResult(best); else showForm();
}, () => showForm());
