// Measures an Xtream server as the TV uses it, to compare providers before subscribing: API answer times, the start
// and steadiness of the same French channels, a film's download speed. Prints a summary; writes the redacted
// details as mesure-<date>.json next to the account file.
// Usage: node tools/xtream-bench.mjs <compte.txt> [seconds per stream, default 20]
// The provider allows one connection: a stream is opened only while the account shows none active, one at a time.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readAccount, redactor } from './xtream-probe.mjs';

const CHANNELS = ['TF1', 'FRANCE 2', 'M6', 'BFM TV', 'CANAL+', 'RTL TVI', 'LA UNE'];
// Variants left out when a plain one exists: they say more about the variant than the server.
const QUALITY_ONLY = /^( (HD|FHD|UHD|4K|8K|SD|RAW|HEVC|H265|VIP|60FPS|FR|LIVE))*$/;
const VARIANT = /(^| )(4K|UHD|8K|HEVC|H265|FHD|RAW|60FPS|BACKUP|SD|PLUS 1|\+1)( |$)/;
// The TV starts playing once this much is buffered, and starts again after a stall once it has it back.
const START_S = 2;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const median = (l) => { const s = l.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const plainName = (n) => String(n || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
  .replace(/^\s*\|?\s*[A-Z]{2,4}\s*[|:\-★✪◉❖]\s*/, '').replace(/[^A-Z0-9+]+/g, ' ').trim();

// The PCR clock of an MPEG-TS stream: media seconds received, whatever the bitrate. null for another format.
function pcrClock() {
  let rest = Buffer.alloc(0), pid = -1, first = null, last = null, offset = 0;
  return {
    feed(chunk) {
      let b = Buffer.concat([rest, chunk]), i = 0;
      while (i < b.length && b[i] !== 0x47) i++;
      for (; i + 188 <= b.length; i += 188) {
        if (b[i] !== 0x47) { while (i < b.length && b[i] !== 0x47) i++; i -= 188; continue; }
        const p = (b[i + 1] & 0x1f) * 256 + b[i + 2], afc = (b[i + 3] >> 4) & 3;
        if (!(afc & 2) || b[i + 4] < 7 || !(b[i + 5] & 0x10)) continue;
        if (pid < 0) pid = p;
        if (p !== pid) continue;
        const t = (b[i + 6] * 33554432 + b[i + 7] * 131072 + b[i + 8] * 512 + b[i + 9] * 2 + (b[i + 10] >> 7)) / 90000;
        if (first == null) first = t;
        // A jump (new segment, wrap) keeps the media time running instead of counting the jump.
        else if (t < last || t - last > 5) offset += last - t;
        last = t;
      }
      rest = b.subarray(i);
    },
    media() { return first == null ? null : last + offset - first; }
  };
}

async function api(acc, params) {
  const q = new URLSearchParams({ username: acc.user, password: acc.pass, ...params });
  const t0 = performance.now();
  const r = await fetch(`${acc.server}/player_api.php?${q}`, { signal: AbortSignal.timeout(params.action ? 120000 : 30000) });
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { ms: Math.round(performance.now() - t0), status: r.status, json, bytes: text.length };
}

async function waitIdle(acc, ms) {
  for (const t0 = Date.now(), end = t0 + ms; ;) {
    const a = await api(acc, {}).catch(() => null);
    const n = a ? Number(a.json && a.json.user_info && a.json.user_info.active_cons) : 1;
    if (!n) return Date.now() - t0 + 1;
    if (Date.now() > end) return false;
    await sleep(1500);
  }
}

// Reads a stream for `secs`: time to first byte, speed, and for live the stalls a player buffering START_S would have.
async function stream(url, secs, live) {
  const ctl = new AbortController(), t0 = performance.now(), clock = pcrClock();
  const out = { dureeS: secs, statut: 0, premierOctetMs: null, mbps: 0, demarrageMs: null, coupures: 0, secondesCoupees: 0, reserveMinS: null, silenceMaxMs: 0 };
  const sec = () => (performance.now() - t0) / 1000;
  // The player: started once START_S is buffered; pos is the media time shown, frozen while stalled.
  let bytes = 0, media = 0, started = false, playing = false, pos = 0, lastT = 0, stallFrom = 0, lastByte = null;
  function advance(now) {
    if (playing) {
      pos += now - lastT;
      if (pos > media) { playing = false; out.coupures++; stallFrom = now - (pos - media); pos = media; }
    }
    if (started && !playing && media - pos >= START_S) { playing = true; out.secondesCoupees += now - stallFrom; }
    if (playing && now > START_S + out.demarrageMs / 1000) out.reserveMinS = out.reserveMinS == null ? media - pos : Math.min(out.reserveMinS, media - pos);
    lastT = now;
  }
  // Stops at `secs` even when the server sends nothing more: that silence is a stall the TV would show.
  const timer = setTimeout(() => ctl.abort(), secs * 1000);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    out.statut = r.status;
    if (!r.ok || !r.body) return out;
    const reader = r.body.getReader();
    for (;;) {
      const { value, done } = await reader.read();
      const now = sec();
      if (done) break;
      if (out.premierOctetMs == null) out.premierOctetMs = Math.round(now * 1000);
      if (lastByte != null) out.silenceMaxMs = Math.max(out.silenceMaxMs, Math.round((now - lastByte) * 1000));
      lastByte = now;
      bytes += value.length;
      if (live) {
        clock.feed(Buffer.from(value));
        if (clock.media() != null) media = clock.media();
        if (!started && media >= START_S) { started = playing = true; lastT = now; out.demarrageMs = Math.round(now * 1000); }
        else if (started) advance(now);
      }
      if (now >= secs) break;
    }
  } catch (e) {
    if (e.name !== 'AbortError') out.erreur = String(e.cause && e.cause.code || e.message);
  } finally {
    clearTimeout(timer);
    ctl.abort();
  }
  const end = Math.min(sec(), secs);
  if (lastByte != null) out.silenceMaxMs = Math.max(out.silenceMaxMs, Math.round((end - lastByte) * 1000));
  if (started) { advance(end); if (!playing) out.secondesCoupees += end - stallFrom; }
  if (live && out.premierOctetMs != null && clock.media() == null) out.format = 'pas du MPEG-TS';
  if (live && out.premierOctetMs != null && out.demarrageMs == null) { out.coupures = 1; out.secondesCoupees = end; }
  // Live: the channel's own bitrate (picture quality); film: the download speed (above the file's bitrate, no wait).
  const span = live ? media : end - (out.premierOctetMs || 0) / 1000;
  out.mbps = span > 0 ? Math.round((bytes * 8) / span / 1e5) / 10 : 0;
  out.secondesCoupees = Math.round(out.secondesCoupees * 10) / 10;
  if (out.reserveMinS != null) out.reserveMinS = Math.round(out.reserveMinS * 10) / 10;
  return out;
}

function pickChannels(cats, list) {
  const france = new Set(cats.filter((c) => /(^|[^A-Z])(FR|FRANCE|BE|BELGIQUE|BELGIUM)([^A-Z]|$)/.test(String(c.category_name).toUpperCase())).map((c) => String(c.category_id)));
  const fr = list.filter((c) => france.has(String(c.category_id)) || /^\s*\|?\s*(FR|BE)\s*[|:\-★✪◉❖]/i.test(c.name));
  return CHANNELS.map((want) => {
    // The channel itself, not « TF1 Séries Films » nor a Canadian « Canal+ » feed: after its name, quality words only.
    const hits = fr.filter((c) => { const n = plainName(c.name); return n === want || (n.startsWith(want + ' ') && QUALITY_ONLY.test(n.slice(want.length))); });
    return hits.find((c) => !VARIANT.test(plainName(c.name))) || hits[0];
  }).filter(Boolean);
}

// step({ phase, i, n }) follows the progress: 'api', 'chaine', 'zapping', 'film'.
export async function bench(acc, secs, say = () => {}, step = () => {}) {
  const res = { date: new Date().toISOString(), api: {}, chaines: [], films: [] };
  const auth = [];
  // A server that sometimes does not answer is a finding, not a stop: failures are counted.
  step({ phase: 'api' });
  for (let i = 0; i < 5; i++) auth.push(await api(acc, {}).catch((e) => ({ ms: 30000, echec: true, code: String(e.cause && e.cause.code || e.name) })));
  const ok = auth.find((a) => a.json && a.json.user_info), info = ok && ok.json.user_info;
  res.api.echecs = auth.filter((a) => a.echec || a.status >= 500).length;
  if (!info) {
    // A reset on every request: the panel lets only TV boxes in (one panel did, 2026-12-05).
    res.refus = auth.every((a) => a.code === 'ECONNRESET') ? 'pc' : auth.some((a) => a.status === 401 || a.status === 403) ? 'identifiants' : 'muet';
    return res;
  }
  if (Number(info.auth) !== 1) { res.refus = 'identifiants'; return res; }
  res.api.authentificationMs = median(auth.filter((a) => !a.echec).map((a) => a.ms));
  res.compte = { statut: info.status, connexionsMax: info.max_connections, expire: info.exp_date ? new Date(info.exp_date * 1000).toISOString().slice(0, 10) : '' };
  say(`Réponse du serveur : ${res.api.authentificationMs} ms (médiane) · sans réponse : ${res.api.echecs} sur 5`);

  const none = { ms: 120000, json: [] };
  const lc = await api(acc, { action: 'get_live_categories' }).catch(() => none), ls = await api(acc, { action: 'get_live_streams' }).catch(() => none);
  res.api.listeChainesMs = ls.ms;
  const vc = await api(acc, { action: 'get_vod_categories' }).catch(() => none);
  const vcat = (vc.json || []).find((c) => /NOUVEAU|LATEST|AJOUT|NEW/i.test(c.category_name)) || (vc.json || [])[0];
  const vs = vcat ? await api(acc, { action: 'get_vod_streams', category_id: vcat.category_id }).catch(() => none) : none;
  const films = (Array.isArray(vs.json) ? vs.json : []).filter((f) => !/4K|UHD|8K/i.test(f.name) && /^(mp4|mkv)$/i.test(f.container_extension || ''))
    .sort((a, b) => Number(b.added || 0) - Number(a.added || 0)).slice(0, 3);
  const infos = [];
  for (const f of films) infos.push(await api(acc, { action: 'get_vod_info', vod_id: f.stream_id }).then((a) => a.ms, () => 120000));
  res.api.ficheFilmMs = infos;
  say(`Ouverture d'une fiche : ${infos.map((ms) => (ms / 1000).toFixed(1) + ' s').join(', ')} · liste des chaînes : ${(ls.ms / 1000).toFixed(1)} s`);

  if (!(await waitIdle(acc, 0))) { res.refus = 'occupe'; return res; }
  const base = `${acc.server}`, u = encodeURIComponent(acc.user), p = encodeURIComponent(acc.pass);
  const picked = pickChannels(Array.isArray(lc.json) ? lc.json : [], Array.isArray(ls.json) ? ls.json : []);
  if (!picked.length) res.refus = 'sans-chaines';
  const liveUrl = (c) => `${base}/live/${u}/${p}/${c.stream_id}.ts`;
  for (const [i, c] of picked.entries()) {
    step({ phase: 'chaine', i, n: picked.length });
    const m = { nom: plainName(c.name), ...(await stream(liveUrl(c), secs, true)) };
    res.chaines.push(m);
    say(`  ${m.nom.padEnd(22)} démarrage ${m.demarrageMs == null ? '—' : (m.demarrageMs / 1000).toFixed(1) + ' s'} · coupures ${m.coupures} (${m.secondesCoupees} s) · silence max ${(m.silenceMaxMs / 1000).toFixed(1)} s · réserve min ${m.reserveMinS == null ? '—' : m.reserveMinS + ' s'} · chaîne ${m.mbps} Mb/s${m.erreur ? ' · ' + m.erreur : ''}${m.statut && m.statut !== 200 ? ' · HTTP ' + m.statut : ''}`);
    m.liberationMs = (await waitIdle(acc, 30000)) || null;
    if (!m.liberationMs) break;
  }
  // Zapping as with the remote: each channel opened as soon as the previous one closes, without waiting for the
  // account to be free again. The first one only opens the series.
  const zap = picked.filter((c, i) => res.chaines[i] && res.chaines[i].demarrageMs != null).slice(0, 3);
  if (zap.length >= 2) {
    const seq = zap.concat([zap[0]]);
    res.zapping = [];
    for (const [i, c] of seq.entries()) {
      step({ phase: 'zapping', i, n: seq.length });
      const m = await stream(liveUrl(c), 4, true);
      if (i > 0) res.zapping.push({ statut: m.statut, demarrageMs: m.demarrageMs });
    }
    say('  Zapping : ' + res.zapping.map((z) => (z.demarrageMs == null ? 'refusé (HTTP ' + z.statut + ')' : (z.demarrageMs / 1000).toFixed(1) + ' s')).join(', '));
    await waitIdle(acc, 30000);
  }
  for (const [i, f] of films.slice(0, 2).entries()) {
    step({ phase: 'film', i, n: Math.min(2, films.length) });
    const m = { nom: plainName(f.name).slice(0, 30), ...(await stream(`${base}/movie/${u}/${p}/${f.stream_id}.${f.container_extension}`, Math.min(secs, 15), false)) };
    res.films.push(m);
    say(`  Film ${m.nom.padEnd(30)} premier octet ${m.premierOctetMs == null ? '—' : m.premierOctetMs + ' ms'} · ${m.mbps} Mb/s${m.erreur ? ' · ' + m.erreur : ''}${m.statut && m.statut !== 200 && m.statut !== 206 ? ' · HTTP ' + m.statut : ''}`);
    if (!(await waitIdle(acc, 20000))) break;
  }
  return res;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
const file = process.argv[2];
if (!file) { console.error('Usage : node tools/xtream-bench.mjs <compte.txt> [secondes par flux]'); process.exit(1); }
const acc = readAccount(fs.readFileSync(path.resolve(file), 'utf8'));
acc.server = (/^https?:\/\//i.test(acc.server) ? acc.server : 'http://' + acc.server).replace(/\/+$/, '');
const redact = redactor(acc);
const say = (s) => console.log(redact(s));
try {
  const res = await bench(acc, Number(process.argv[3]) || 20, say);
  if (res.refus) say('Arrêt : ' + res.refus);
  const out = path.join(path.dirname(path.resolve(file)), `mesure-${res.date.slice(0, 16).replace(/[:T]/g, '-')}.json`);
  fs.writeFileSync(out, redact(JSON.stringify(res, null, 2)));
  console.log('Détail : ' + out);
} catch (e) {
  console.error(redact(e.stack || e));
  process.exit(1);
}
}
