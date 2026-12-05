// « Bench serveurs »: a local page to compare Xtream servers before subscribing (the owner's request, 2026-12-05).
// The page cannot test a server itself (no CORS, no raw streams in a browser): this loopback server runs
// xtream-bench.mjs and streams its progress. Tests and the accounts to test again are kept in ~/.kubeplayer/bench/,
// outside the repo. Usage: node tools/server-bench/server.mjs (opens the browser), or « Lancer le bench.cmd ».
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { bench } from '../xtream-bench.mjs';
import { redactor } from '../xtream-probe.mjs';
import { grade } from './grade.mjs';

const PORT = 8791, HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(os.homedir(), '.kubeplayer', 'bench');
const HISTORY = path.join(DIR, 'historique.json'), ACCOUNTS = path.join(DIR, 'comptes.json');
const SECONDS = 20;
const ORIGINS = [`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`];

const readJson = (f, def) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return def; } };
function writeJson(f, v) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 2));
  fs.renameSync(f + '.tmp', f);
}
const history = () => readJson(HISTORY, []);

function account(b) {
  let server = String(b.serveur || '').trim(), user = String(b.utilisateur || '').trim(), pass = String(b.motDePasse || '').trim();
  if (!server || !user || !pass) return null;
  if (!/^https?:\/\//i.test(server)) server = 'http://' + server;
  // The panel's address only: a pasted M3U or API link carries a path and the credentials.
  const u = new URL(server);
  return { server: u.origin, user, pass };
}

let running = false;
async function runBench(req, res, body) {
  const saved = readJson(ACCOUNTS, {});
  const id = body.id && saved[body.id] ? body.id : crypto.randomUUID();
  let acc, nom;
  try {
    acc = body.id ? saved[body.id] && saved[body.id].acc : account(body);
    nom = String(body.nom || (saved[id] && saved[id].nom) || '').trim().slice(0, 40) || (acc && new URL(acc.server).hostname);
  } catch { acc = null; }
  if (!acc) return send(res, 400, { erreur: 'Adresse, utilisateur et mot de passe sont nécessaires.' });
  if (running) return send(res, 409, { erreur: 'Un test est déjà en cours.' });
  running = true;
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
  const line = (o) => res.write(JSON.stringify(o) + '\n');
  const redact = redactor(acc);
  try {
    const mesure = JSON.parse(redact(JSON.stringify(await bench(acc, SECONDS, () => {}, (s) => line({ type: 'etape', ...s })))));
    const entree = { id, nom, hote: new URL(acc.server).hostname, date: mesure.date, note: grade(mesure), mesure };
    // The account stays on this PC to test again at another hour, never in the history shown or the repo.
    saved[id] = { nom, acc };
    writeJson(ACCOUNTS, saved);
    writeJson(HISTORY, [entree].concat(history().filter((e) => e.id !== id || e.date !== entree.date)));
    line({ type: 'fin', entree });
  } catch (e) {
    line({ type: 'erreur', message: redact(e.message || String(e)) });
  } finally {
    running = false;
    res.end();
  }
}

function send(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer((req, res) => {
  // Loopback only, and only this page: another site open in the browser cannot start a test or read the history.
  if (!ORIGINS.includes('http://' + req.headers.host) || (req.headers.origin && !ORIGINS.includes(req.headers.origin))) return send(res, 403, { erreur: 'interdit' });
  const url = new URL(req.url, 'http://' + req.headers.host);
  if (req.method === 'GET' && url.pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return fs.createReadStream(path.join(HERE, 'index.html')).pipe(res);
  }
  // Graded again on every read: a change of thresholds applies to past tests too.
  if (req.method === 'GET' && url.pathname === '/api/historique') return send(res, 200, history().map(({ mesure, ...e }) => ({ ...e, note: grade(mesure) })));
  if (req.method === 'DELETE' && url.pathname.startsWith('/api/historique/')) {
    const [id, date] = decodeURIComponent(url.pathname.slice(16)).split('|');
    const left = history().filter((e) => !(e.id === id && e.date === date));
    writeJson(HISTORY, left);
    if (!left.some((e) => e.id === id)) { const saved = readJson(ACCOUNTS, {}); delete saved[id]; writeJson(ACCOUNTS, saved); }
    return send(res, 200, { ok: true });
  }
  if (req.method === 'POST' && url.pathname === '/api/bench') {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) return send(res, 415, { erreur: 'JSON attendu' });
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { let b; try { b = JSON.parse(data); } catch { return send(res, 400, { erreur: 'JSON illisible' }); } runBench(req, res, b); });
    return;
  }
  send(res, 404, { erreur: 'introuvable' });
});

const open = () => exec(process.platform === 'win32' ? `start "" "${ORIGINS[0]}/"` : `open "${ORIGINS[0]}/"`);
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') { console.log('Le bench tourne déjà : ouverture de la page.'); open(); return; }
  throw e;
});
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Bench serveurs : ${ORIGINS[0]}/  (fermez cette fenêtre pour l’arrêter)`);
  if (!process.argv.includes('--no-open')) open();
});
