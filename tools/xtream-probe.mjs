// Probes a real Xtream account through the app's own sync code, then writes a redacted report outside the repo.
// Usage: node tools/xtream-probe.mjs [compte.txt]   (default ~/.kubeplayer/compte.txt; rapport.json lands next to it)
// Never opens a stream: the provider allows one connection and the TV may be using it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { load } from '../test/load.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// What the TV sends; some panels refuse Node's default user agent.
const UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36';
const KEYS = { serveur: 'server', utilisateur: 'user', mot_de_passe: 'pass' };
const LISTS = {
  live: ['get_live_categories', 'get_live_streams', ['stream_type', 'tv_archive', 'tv_archive_duration']],
  vod: ['get_vod_categories', 'get_vod_streams', ['container_extension', 'stream_type']],
  series: ['get_series_categories', 'get_series', []]
};

export function readAccount(text) {
  const acc = {};
  for (const line of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*([a-z_]+)\s*=(.*)$/i.exec(line);
    if (m && KEYS[m[1].toLowerCase()]) acc[KEYS[m[1].toLowerCase()]] = m[2].trim();
  }
  const missing = Object.keys(KEYS).filter((k) => !acc[KEYS[k]]);
  if (missing.length) throw new Error(`à compléter dans le fichier : ${missing.join(', ')}`);
  return acc;
}

// Values under 4 characters are not replaced (they would shred ordinary text); the fields that carry them are dropped instead.
export function redactor(acc) {
  let host = '';
  try { host = new URL(/^https?:\/\//i.test(acc.server) ? acc.server : 'http://' + acc.server).hostname; } catch {}
  const pairs = [];
  for (const [v, label] of [[acc.pass, '«mot-de-passe»'], [acc.user, '«utilisateur»'], [host, '«serveur»']]) {
    if (!v || v.length < 4) continue;
    for (const form of new Set([v, encodeURIComponent(v), JSON.stringify(v).slice(1, -1)])) pairs.push([form, label]);
  }
  pairs.sort((a, b) => b[0].length - a[0].length);
  return (text) => pairs.reduce((t, [v, label]) => t.split(v).join(label), String(text));
}

function recorder(redact) {
  const log = [], raw = {};
  async function fetchJson(url, opts = {}) {
    const u = new URL(url);
    const action = u.searchParams.get('action') || 'authentification';
    const entry = { action, origine: u.protocol.replace(':', '') };
    log.push(entry);
    const t0 = Date.now();
    try {
      const r = await fetch(url, { signal: opts.signal, headers: { 'User-Agent': UA } });
      const text = await r.text();
      Object.assign(entry, { statut: r.status, octets: Buffer.byteLength(text), ms: Date.now() - t0 });
      let json;
      try { json = JSON.parse(text); } catch { entry.pasJson = redact(text.slice(0, 200)); }
      if (json !== undefined) raw[action] = json;
      return { ok: r.ok, status: r.status, json: () => (json === undefined ? Promise.reject(new SyntaxError('pas du JSON')) : Promise.resolve(json)) };
    } catch (e) {
      Object.assign(entry, { ms: Date.now() - t0, erreur: redact(e.cause?.code || e.cause?.message || e.name) });
      throw e;
    }
  }
  return { log, raw, fetch: fetchJson };
}

const isEmpty = (v) => v == null || v === '' || (typeof v === 'object' && Object.keys(v).length === 0);
const short = (v) => { const s = typeof v === 'string' ? v : JSON.stringify(v); return s.length > 80 ? s.slice(0, 80) + '…' : s; };
const filledKeys = (o) => (o && typeof o === 'object' ? Object.keys(o).filter((k) => !isEmpty(o[k])) : []);
const prefixOf = (name) => {
  const m = /^\s*(?:\|([^|]{1,8})\||\[([^\]]{1,8})\]|([A-Za-z0-9+]{2,5})\s*[-:|]\s)/.exec(name);
  return m ? (m[1] || m[2] || m[3]).trim().toUpperCase() : '(aucun)';
};
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return '(adresse invalide)'; } };

function clip(v) {
  if (typeof v === 'string') return v.length > 300 ? v.slice(0, 300) + '…' : v;
  if (Array.isArray(v)) return v.slice(0, 3).map(clip).concat(v.length > 3 ? [`… ${v.length - 3} de plus`] : []);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, clip(x)]));
  return v;
}

function top(values, n = 8) {
  const count = new Map();
  for (const v of values) { const k = isEmpty(v) ? '(vide)' : String(v); count.set(k, (count.get(k) || 0) + 1); }
  const sorted = [...count].sort((a, b) => b[1] - a[1]);
  const out = Object.fromEntries(sorted.slice(0, n));
  const rest = sorted.slice(n).reduce((s, [, c]) => s + c, 0);
  if (rest) out['(autres)'] = rest;
  return out;
}

function describe(items, keys) {
  const fields = {};
  for (const it of items) {
    if (!it || typeof it !== 'object') continue;
    for (const [k, v] of Object.entries(it)) {
      const f = fields[k] || (fields[k] = { filled: 0, types: new Set(), samples: new Set() });
      f.types.add(Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v);
      if (!isEmpty(v)) { f.filled++; if (f.samples.size < 3) f.samples.add(short(v)); }
    }
  }
  const images = items.flatMap((it) => [it.stream_icon, it.cover].concat(it.backdrop_path || [])).filter((s) => typeof s === 'string' && s);
  return {
    nombre: items.length,
    champs: Object.fromEntries(Object.entries(fields).map(([k, f]) => [k, { rempli: Math.round((100 * f.filled) / items.length), types: [...f.types], exemples: [...f.samples] }])),
    repartition: Object.fromEntries(keys.map((k) => [k, top(items.map((it) => it[k]))])),
    images: top(images.map(hostOf), 5),
    exemples: items.slice(0, 2).map(clip)
  };
}

const spread = (list, n) => (list.length <= n ? list.slice() : Array.from({ length: n }, (_, i) => list[Math.floor((i * (list.length - 1)) / (n - 1))]));
const omit = (o, keys) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => !keys.includes(k))) : o);

export async function probe(account) {
  const redact = redactor(account);
  const rec = recorder(redact);
  const KP = load(['xtream.js', 'search.js', 'lang.js', 'names.js', 'genres.js', 'sync-worker.js']);
  const X = KP.xtream;
  const written = [];
  const db = { writeCatalog: (c) => { written.push(c); }, pruneOrphans: () => 0 };
  const result = JSON.parse(JSON.stringify(await KP.sync.run(account, { fetch: rec.fetch, db, post: () => {} })));
  const report = { date: new Date().toISOString(), requetes: rec.log, synchro: result };
  const auth = rec.raw.authentification;
  if (auth) {
    report.compte = {
      user_info: omit(auth.user_info, ['username', 'password']),
      server_info: omit(auth.server_info, ['url', 'port', 'https_port', 'rtmp_port'])
    };
  }

  if (result.type === 'done') {
    const c = written[0];
    report.synchro.categories = Object.fromEntries(Object.entries(c.cats).map(([t, cats]) => [t, { nombre: cats.length, autres: (cats.find((k) => k.id === '__autres') || {}).count || 0 }]));
    report.listes = {};
    report.categories = {};
    report.langues = {};
    for (const [t, [catAction, listAction, keys]] of Object.entries(LISTS)) {
      const items = Array.isArray(rec.raw[listAction]) ? rec.raw[listAction] : [];
      report.listes[t] = describe(items, keys);
      const catName = new Map((Array.isArray(rec.raw[catAction]) ? rec.raw[catAction] : []).map((k) => [String(k.category_id).trim(), k.category_name]));
      const codes = items.map((it) => KP.lang.ofTitle(it.name, KP.lang.ofCategory(catName.get(String(it.category_id).trim()))));
      report.langues[t] = {
        titres: top(codes.map(KP.lang.label), 40),
        sansLangueParCategorie: top(items.filter((_, i) => !codes[i]).map((it) => catName.get(String(it.category_id).trim()) || '(catégorie inconnue)'), 10)
      };
      const byCat = new Map();
      for (const it of items) {
        const k = String(it && it.category_id != null ? it.category_id : '').trim();
        (byCat.get(k) || byCat.set(k, []).get(k)).push(String(it.name || ''));
      }
      // Raw panel names, not the synced ones (cleaned and merged): this report studies what the panel sends.
      // Leading tag of each title ("FR - x", "|4K| x", "[EN] x"): the only per-title language hint panels give.
      report.categories[t] = [...catName].map(([id, nom]) => {
        const names = byCat.get(id) || [];
        return { nom, nombre: names.length, prefixes: top(names.map(prefixOf), 5), exemples: names.slice(0, 2) };
      }).filter((k) => k.nombre > 0);
    }

    const acc = { server: result.server, user: account.user, pass: account.pass };
    const get = async (action, params) => {
      try { return await (await rec.fetch(X.apiUrl(acc, action, params), { signal: AbortSignal.timeout(60000) })).json(); }
      catch (e) { return { erreur: e.message }; }
    };
    const list = (a) => (Array.isArray(rec.raw[a]) ? rec.raw[a] : []);
    const live = list('get_live_streams');
    const d = (report.details = { films: [], series: [], epg: [] });
    for (const v of spread(list('get_vod_streams'), 3)) d.films.push({ nom: v.name, reponse: clip(await get('get_vod_info', { vod_id: v.stream_id })) });
    for (const s of spread(list('get_series'), 2)) d.series.push({ nom: s.name, reponse: clip(await get('get_series_info', { series_id: s.series_id })) });
    for (const ch of spread(live.filter((x) => !isEmpty(x.epg_channel_id)), 3)) {
      const r = await get('get_short_epg', { stream_id: ch.stream_id, limit: 4 });
      const rows = Array.isArray(r.epg_listings) ? r.epg_listings : [];
      d.epg.push({ nom: ch.name, entrees: rows.length, titres: rows.map((e) => X.decodeEpgText(e.title)), exemple: clip(rows[0] || r) });
    }
    const arch = live.find((x) => Number(x.tv_archive) === 1);
    if (arch) {
      const r = await get('get_simple_data_table', { stream_id: arch.stream_id });
      const rows = Array.isArray(r.epg_listings) ? r.epg_listings : [];
      const kept = rows.filter((e) => Number(e.has_archive) === 1);
      d.archive = { nom: arch.name, jours: arch.tv_archive_duration, entrees: rows.length, rejouables: kept.length, exemple: clip(kept[0] || r) };
    }
  }
  return { json: redact(JSON.stringify(report, null, 1)), summary: redact(summarize(report)) };
}

function summarize(r) {
  const L = [];
  const mo = (b) => (b / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
  const sec = (ms) => (ms / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' s';
  const pairs = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join(', ');
  L.push('Requêtes :');
  for (const q of r.requetes) {
    L.push(`  ${q.action} (${q.origine}) : ${q.erreur ? 'échec, ' + q.erreur : `HTTP ${q.statut}, ${mo(q.octets)}, ${sec(q.ms)}`}${q.pasJson ? ' ; pas du JSON : ' + q.pasJson.slice(0, 80) : ''}`);
  }
  if (r.compte) {
    const u = r.compte.user_info || {}, si = r.compte.server_info || {};
    const exp = Number(u.exp_date) ? new Date(Number(u.exp_date) * 1000).toLocaleDateString('fr-FR') : 'sans date';
    L.push(`Compte : ${u.status} · expire ${exp} · connexions ${u.active_cons}/${u.max_connections} · essai ${u.is_trial} · formats ${[].concat(u.allowed_output_formats || []).join(', ')}`);
    L.push(`Serveur : ${si.server_protocol} · fuseau ${si.timezone} · heure ${si.time_now}`);
  }
  const s = r.synchro;
  L.push(`Synchro de l'app : ${s.type === 'done' ? 'OK · ' + Object.entries(s.counts).map(([t, n]) => `${t} ${n} (${s.categories[t].nombre} catégories, « Autres » ${s.categories[t].autres})`).join(' · ') : `ÉCHEC ${s.reason} : ${s.message}`}`);
  for (const [t, d] of Object.entries(r.listes || {})) {
    L.push(`${t} : ${d.nombre}`);
    L.push('  champs remplis : ' + Object.entries(d.champs).map(([k, f]) => `${k} ${f.rempli} %`).join(', '));
    for (const [k, dist] of Object.entries(d.repartition)) L.push(`  ${k} : ${pairs(dist)}`);
    L.push(`  images : ${pairs(d.images)}`);
    if (r.langues) {
      L.push(`  langues : ${pairs(r.langues[t].titres)}`);
      L.push(`  sans langue, par catégorie : ${pairs(r.langues[t].sansLangueParCategorie)}`);
    }
    const cats = r.categories[t];
    L.push(`  catégories non vides (${cats.length}) : ${cats.slice(0, 25).map((k) => `${k.nom} ${k.nombre}`).join(' | ')}${cats.length > 25 ? ' | …' : ''}`);
  }
  if (r.details) {
    for (const f of r.details.films) L.push(`get_vod_info « ${f.nom} » : info = ${filledKeys(f.reponse.info).join(', ') || '(vide)'}${f.reponse.erreur ? ' ; ' + f.reponse.erreur : ''}`);
    for (const f of r.details.series) {
      const ep = f.reponse.episodes;
      L.push(`get_series_info « ${f.nom} » : ${[].concat(f.reponse.seasons || []).length} saisons, épisodes par saison ${ep && typeof ep === 'object' ? Object.keys(ep).join('/') : '(aucun)'} ; info = ${filledKeys(f.reponse.info).join(', ') || '(vide)'}`);
    }
    for (const e of r.details.epg) L.push(`get_short_epg « ${e.nom} » : ${e.entrees} entrées : ${e.titres.join(' / ')}`);
    if (r.details.archive) L.push(`replay « ${r.details.archive.nom} » : ${r.details.archive.jours} jours, ${r.details.archive.rejouables}/${r.details.archive.entrees} programmes rejouables`);
  }
  return L.join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const file = path.resolve(process.argv[2] || path.join(os.homedir(), '.kubeplayer', 'compte.txt'));
  const out = path.join(path.dirname(file), 'rapport.json');
  const rel = path.relative(REPO, file);
  // Another drive gives an absolute relative path on Windows: that is outside too.
  if (!rel.startsWith('..') && !path.isAbsolute(rel)) {
    console.error('Le fichier de compte doit rester hors du projet, pour ne jamais être commité.');
    process.exit(1);
  }
  let account;
  try { account = readAccount(fs.readFileSync(file, 'utf8')); } catch (e) {
    console.error(`Compte illisible (${file}) : ${e.code === 'ENOENT' ? 'fichier absent' : e.message}`);
    process.exit(1);
  }
  try {
    const { json, summary } = await probe(account);
    fs.writeFileSync(out, json);
    console.log(`${summary}\nRapport complet : ${out}`);
  } catch (e) {
    console.error(redactor(account)(e.stack || e));
    process.exit(1);
  }
}
