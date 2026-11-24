// Fake Xtream Codes panel for development and tests. Zero dependencies, deterministic (seeded) catalogue.
// Usage: node tools/mock-xtream.mjs --port 8780 --live 5000 --vod 30000 --series 3000 --user demo --pass demo [--expired] [--video <url|file>] [--report <file>]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const SERVER_TZ_MS = 3600000; // panel clock at UTC+01:00, so tzOff handling is exercised

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['Été', 'Ça', 'Cœur', 'Noël', 'Française', 'Crème', 'Sport', 'Info', 'Cinéma', 'Jeunesse', 'Découverte',
  'Musique', 'Nature', 'Histoire', 'Comédie', 'Drame', 'Action', 'Forêt', 'Océan', 'Château', 'Rêve', 'Nuit', 'Ville', 'Étoile'];
// Category names follow the real panel's conventions ($ = genre), so language and name cleaning are exercised:
// several categories read the same once cleaned, and the bare "$" / "TOP $" ones state no language.
const GENRES = ['ACTION', 'COMEDIE', 'DRAME', 'SPORTS', 'NEWS', 'KIDS', 'DOCUMENTARY', 'HORREUR'];
const CAT_NAMES = {
  live: ['|FR| $', '|UK| $', '|EU| FRANCE $', '|NA| USA $', '|AR| $', '|DE| $', '$'],
  vod: ['VOD - $ [FR]', 'VOD - $ [EN]', 'VOD - $ [MULTISUB]', 'VOD - $ [DE]', 'VOD - TOP $'],
  series: ['SRS - $ [FR]', 'SRS - $ [EN]', 'SRS - $ [MULTISUB]', 'SRS - $ [DE]', 'SRS - $']
};
// A quarter of titles carry a prefix; "4K" is not a language and defers to the category.
const TITLE_PREFIXES = ['FR - ', 'EN - ', 'DE - ', '4K - '];
const EXTS = ['mp4', 'mkv', 'avi'];
// A synopsis longer than a fiche shows, for the « lire tout le résumé » window (two paragraphs, accents).
const LONG_PLOT = 'Dans un village côtier battu par les vents, une archiviste découvre qu’un carnet oublié raconte, jour après jour, ' +
  'des événements qui ne se sont pas encore produits. D’abord incrédule, elle suit les indices jusqu’au phare désaffecté, ' +
  'où l’attend un inconnu qui prétend la connaître depuis toujours. Entre souvenirs qui se dérobent et promesses ' +
  'qu’elle n’a jamais faites, elle doit choisir : protéger ceux qu’elle aime ou laisser le carnet s’accomplir.\n' +
  'Une histoire de mémoire, de fidélité et de marées, portée par une galerie de personnages attachants, où chaque ' +
  'chapitre ajoute une pièce au puzzle et où la dernière page n’est peut-être pas celle que l’on croit. ' +
  'Le passé, ici, ne reste jamais tout à fait à sa place, et l’avenir a la fâcheuse habitude de frapper à la porte avant l’heure.';
// Episode summaries: long (cut under the card), short, or none (the app then asks TMDB's season).
const epPlot = (e) => (e % 4 === 0 ? '' : e % 3 === 1 ? LONG_PLOT.slice(0, 420) + '…' : `Épisode ${e}.`);

function pad2(n) { return String(n).padStart(2, '0'); }
function serverTime(ms) {
  const d = new Date(ms + SERVER_TZ_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');

export function buildCatalog({ live = 5000, vod = 30000, series = 3000, seed = 42 } = {}) {
  const r = rng(seed);
  const pick = (a) => a[Math.floor(r() * a.length)];
  // ~30 % of numeric fields arrive as strings, like on many real panels.
  const maybeStr = (n) => (r() < 0.3 ? String(n) : n);
  const title = (i) => {
    const prefix = r() < 0.25 ? pick(TITLE_PREFIXES) : '';
    if (r() < 0.01) return `${prefix}${pick(WORDS)} ${'très long titre '.repeat(12)}${i}`;
    return `${prefix}${pick(WORDS)} ${pick(WORDS)} ${i}`;
  };
  const icon = (kind, i) => {
    const x = r();
    if (x < 0.1) return '';
    if (x < 0.13) return null;
    if (x < 0.16) return `/img/missing-${kind}-${i}.png`;
    return `/img/${kind}-${i}.svg`;
  };

  function categories(type, n) {
    const cats = [];
    for (let i = 1; i <= n; i++) cats.push({ category_id: String(i), category_name: pick(CAT_NAMES[type]).replace('$', pick(GENRES)), parent_id: 0 });
    return cats;
  }
  // The last two categories stay empty; ~0.5 % of items point at a category the panel never listed.
  function catFor(n) {
    if (r() < 0.005) return r() < 0.5 ? '9999' : null;
    return String(1 + Math.floor(r() * Math.max(1, n - 2)));
  }

  // At least 8 categories so even a small catalogue mixes languages; capped near the real panel's 142 and 98.
  const liveCatN = Math.max(8, Math.ceil(live / 60));
  const vodCatN = Math.max(8, Math.min(150, Math.ceil(vod / 60)));
  const seriesCatN = Math.max(8, Math.min(100, Math.ceil(series / 12)));
  const c = {
    liveCats: categories('live', liveCatN),
    vodCats: categories('vod', vodCatN),
    seriesCats: categories('series', seriesCatN),
    live: [], vod: [], series: []
  };
  const now = Math.floor(Date.now() / 1000);
  for (let i = 1; i <= live; i++) {
    const arch = r() < 0.05;
    c.live.push({
      num: maybeStr(i), name: title(i), stream_type: 'live', stream_id: maybeStr(i), stream_icon: icon('live', i),
      epg_channel_id: r() < 0.8 ? `ch${i}.fr` : null, added: String(now - 86400 * 30), category_id: catFor(liveCatN),
      custom_sid: '', tv_archive: arch ? pick([1, '1']) : pick([0, '0']), direct_source: '',
      tv_archive_duration: arch ? maybeStr(1 + Math.floor(r() * 7)) : 0
    });
  }
  for (let i = 1; i <= vod; i++) {
    const rating = Math.round(r() * 100) / 10;
    c.vod.push({
      num: i, name: title(i), stream_type: 'movie', stream_id: maybeStr(100000 + i), stream_icon: icon('vod', i),
      rating: r() < 0.1 ? '' : maybeStr(rating), rating_5based: rating / 2, added: String(now - i * 60),
      category_id: catFor(vodCatN), container_extension: pick(EXTS), custom_sid: '', direct_source: '', tmdb: String(101000 + i)
    });
  }
  for (let i = 1; i <= series; i++) {
    c.series.push({
      num: i, name: title(i), series_id: maybeStr(i), cover: icon('series', i), plot: i % 2 ? LONG_PLOT : `Résumé de la série ${i}.`,
      cast: 'Acteur Un, Actrice Deux', director: 'Réalisateur', genre: pick(WORDS), releaseDate: '2020-01-01',
      last_modified: String(now - i * 120), rating: maybeStr(Math.round(r() * 100) / 10), rating_5based: 3,
      backdrop_path: [], youtube_trailer: '', episode_run_time: '42', category_id: catFor(seriesCatN), tmdb: String(500000 + i)
    });
  }
  return c;
}

function epgFor(ch, fromSec, toSec) {
  const id = Number(ch.stream_id);
  if (id % 10 === 7) return []; // some channels have no guide at all
  const slot = id % 2 ? 1800 : 3600;
  const out = [];
  const nowSec = Date.now() / 1000;
  for (let t = Math.floor(fromSec / slot) * slot; t < toSec; t += slot) {
    const n = t / slot;
    const name = `Émission ${n % 1000} — ${WORDS[n % WORDS.length]}`;
    out.push({
      id: String(id * 100000 + (n % 100000)), epg_id: String(id), lang: 'fr', channel_id: ch.epg_channel_id || '',
      // one title in fifty is sent in clear text, as some panels do
      title: n % 50 === 0 ? name : b64(name), description: b64(`Description de « ${name} ».`),
      start: serverTime(t * 1000), end: serverTime((t + slot) * 1000),
      start_timestamp: String(t), stop_timestamp: String(t + slot),
      now_playing: t <= nowSec && nowSec < t + slot ? 1 : 0,
      has_archive: Number(ch.tv_archive) === 1 && t + slot < nowSec ? 1 : 0
    });
  }
  return out;
}

function seriesInfo(s) {
  const id = Number(s.series_id);
  // Series 1, 11, 21… run 28 seasons, like a long-running show (the season chips slide).
  const seasons = id % 13 === 0 ? 0 : id % 10 === 1 ? 28 : 1 + (id % 4);
  const episodes = {};
  const seasonList = [];
  for (let sn = 1; sn <= seasons; sn++) {
    const count = 3 + ((id + sn) % 10);
    seasonList.push({ season_number: sn, name: `Saison ${sn}`, episode_count: String(count), cover: s.cover || '' });
    episodes[String(sn)] = [];
    for (let e = 1; e <= count; e++) {
      episodes[String(sn)].push({
        id: String(1000000 + id * 100 + sn * 20 + e), episode_num: e, season: sn, title: `${s.name} - S${pad2(sn)}E${pad2(e)}`,
        container_extension: EXTS[(id + sn + e) % 3],
        info: { duration_secs: 2520, duration: '00:42:00', plot: epPlot(e), movie_image: s.cover || '' }
      });
    }
  }
  return {
    seasons: seasonList,
    info: { name: s.name, cover: s.cover || '', plot: s.plot, cast: s.cast, director: s.director, genre: s.genre, releaseDate: s.releaseDate, rating: s.rating, episode_run_time: '42', category_id: s.category_id },
    // real panels send [] rather than {} when a series has no episode
    episodes: seasons ? episodes : []
  };
}

function svg(label, hue) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="100%" height="100%" fill="hsl(${hue},45%,35%)"/>` +
    `<text x="50%" y="50%" fill="#fff" font-size="36" font-family="sans-serif" text-anchor="middle">${label}</text></svg>`;
}

export function createMockServer(opts = {}) {
  // ignoreCategory: answer list requests with the whole list even when a category_id is given, as some panels do.
  const o = { user: 'demo', pass: 'demo', expired: false, video: null, ignoreCategory: false, ...opts };
  const cat = buildCatalog(o);
  const json = {};
  const cached = (k, fn) => json[k] || (json[k] = JSON.stringify(fn()));
  const liveById = new Map(cat.live.map((c) => [String(c.stream_id), c]));
  const vodById = new Map(cat.vod.map((v) => [String(v.stream_id), v]));
  const seriesById = new Map(cat.series.map((s) => [String(s.series_id), s]));
  const filterCat = (list, q) => (q.get('category_id') && !o.ignoreCategory ? list.filter((x) => x.category_id === q.get('category_id')) : list);

  function api(q, host) {
    if (q.get('username') !== o.user || q.get('password') !== o.pass) return JSON.stringify({ user_info: { auth: 0 } });
    const now = Date.now();
    switch (q.get('action')) {
      case null: case '':
        return JSON.stringify({
          user_info: {
            username: o.user, password: o.pass, message: '', auth: 1, status: o.expired ? 'Expired' : 'Active',
            exp_date: String(Math.floor(now / 1000) + (o.expired ? -86400 * 3 : 86400 * 200)), is_trial: '0', active_cons: '0',
            created_at: String(Math.floor(now / 1000) - 86400 * 365), max_connections: '1', allowed_output_formats: ['m3u8', 'ts']
          },
          server_info: {
            url: host.split(':')[0], port: host.split(':')[1] || '80', https_port: '', server_protocol: 'http', rtmp_port: '',
            timezone: 'Europe/Paris', timestamp_now: Math.floor(now / 1000), time_now: serverTime(now)
          }
        });
      case 'get_live_categories': return cached('lc', () => cat.liveCats);
      case 'get_vod_categories': return cached('vc', () => cat.vodCats);
      case 'get_series_categories': return cached('sc', () => cat.seriesCats);
      case 'get_live_streams': return q.get('category_id') ? JSON.stringify(filterCat(cat.live, q)) : cached('ls', () => cat.live);
      case 'get_vod_streams': return q.get('category_id') ? JSON.stringify(filterCat(cat.vod, q)) : cached('vs', () => cat.vod);
      case 'get_series': return q.get('category_id') ? JSON.stringify(filterCat(cat.series, q)) : cached('ss', () => cat.series);
      case 'get_vod_info': {
        const v = vodById.get(String(q.get('vod_id')));
        if (!v) return JSON.stringify({ info: [], movie_data: [] });
        return JSON.stringify({
          info: { name: v.name, movie_image: v.stream_icon || '', plot: v.stream_id % 2 ? LONG_PLOT : 'Un film de démonstration, avec des accents : été, ça, cœur.', duration_secs: 5400, duration: '01:30:00', genre: 'Drame', releasedate: '2021-06-21', cast: 'Acteur Un, Actrice Deux', director: 'Réalisatrice', rating: v.rating, youtube_trailer: v.stream_id % 2 ? 'M7lc1UVf-VE' : '', tmdb_id: String(1000 + Number(v.stream_id)) },
          movie_data: { stream_id: v.stream_id, name: v.name, container_extension: v.container_extension, category_id: v.category_id }
        });
      }
      case 'get_series_info': {
        const s = seriesById.get(String(q.get('series_id')));
        return JSON.stringify(s ? seriesInfo(s) : { seasons: [], info: [], episodes: [] });
      }
      case 'get_short_epg': {
        const ch = liveById.get(String(q.get('stream_id')));
        const limit = Number(q.get('limit')) || 4;
        const nowSec = Math.floor(now / 1000);
        return JSON.stringify({ epg_listings: ch ? epgFor(ch, nowSec - 3600, nowSec + 6 * 3600).filter((p) => Number(p.stop_timestamp) > nowSec).slice(0, limit) : [] });
      }
      case 'get_simple_data_table': {
        const ch = liveById.get(String(q.get('stream_id')));
        const days = ch ? Number(ch.tv_archive_duration) || 1 : 1;
        const nowSec = Math.floor(now / 1000);
        return JSON.stringify({ epg_listings: ch ? epgFor(ch, nowSec - days * 86400, nowSec + 86400) : [] });
      }
      default: return JSON.stringify([]);
    }
  }

  function serveVideo(req, res) {
    if (!o.video) { res.writeHead(404); res.end(); return; }
    if (/^https?:\/\//i.test(o.video)) { res.writeHead(302, { Location: o.video }); res.end(); return; }
    let size;
    try { size = fs.statSync(o.video).size; } catch { res.writeHead(404); res.end(); return; }
    const type = { '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.ts': 'video/mp2t', '.webm': 'video/webm' }[path.extname(o.video).toLowerCase()] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
      const start = m[1] ? Number(m[1]) : 0;
      const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(206, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
      fs.createReadStream(o.video, { start, end }).pipe(res);
    } else {
      res.writeHead(200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': size });
      fs.createReadStream(o.video).pipe(res);
    }
  }

  return http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    const u = new URL(req.url, 'http://x');
    if (req.method === 'POST' && u.pathname === '/report') {
      // M0 test bench on the TV posts its findings here (already redacted on the TV).
      let body = '';
      req.on('data', (c) => { body += c; if (body.length > 2e6) req.destroy(); });
      req.on('end', () => {
        if (o.report) fs.writeFileSync(o.report, body);
        console.log(`rapport reçu : ${body.length} octets${o.report ? ` → ${o.report}` : ''}`);
        res.writeHead(204);
        res.end();
      });
      return;
    }
    if (u.pathname === '/player_api.php') {
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      const host = req.headers.host || 'localhost';
      // icons are stored host-relative and made absolute here, so they load from Chrome or from the TV alike
      res.end(api(u.searchParams, host).split('"/img/').join('"http://' + host + '/img/'));
    } else if (/^\/(live|movie|series|timeshift)\//.test(u.pathname)) {
      serveVideo(req, res);
    } else if (/^\/img\/[a-z]+-\d+\.svg$/.test(u.pathname)) {
      const n = Number(u.pathname.match(/(\d+)/)[1]);
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      res.end(svg(String(n), (n * 47) % 360));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
}

function parseArgs(argv) {
  const a = { port: 8780, live: 5000, vod: 30000, series: 3000, user: 'demo', pass: 'demo', expired: false, video: null, seed: 42, report: null };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i].replace(/^--/, '');
    if (k === 'expired') a.expired = true;
    else if (k in a) { const v = argv[++i]; a[k] = typeof a[k] === 'number' ? Number(v) : v; }
    else throw new Error(`argument inconnu : ${argv[i]}`);
  }
  return a;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const a = parseArgs(process.argv.slice(2));
  const t0 = Date.now();
  const server = createMockServer(a);
  server.listen(a.port, () => {
    const port = server.address().port;
    console.log(`mock-xtream: http://localhost:${port}  user=${a.user} pass=${a.pass}${a.expired ? '  (compte expiré)' : ''}`);
    console.log(`  ${a.live} chaînes, ${a.vod} films, ${a.series} séries, généré en ${Date.now() - t0} ms; vidéo: ${a.video || 'aucune (404)'}`);
  });
}
