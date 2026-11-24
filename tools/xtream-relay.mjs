// Lets the app run in a desktop browser against a real Xtream panel: the browser refuses to read the panel's answers
// from another page (CORS, the TV has no such rule), so this relay fetches them and adds the header.
// Usage: node tools/xtream-relay.mjs [--port 8790]
// In the app, type the server as http://localhost:8790/<panel address>, e.g. http://localhost:8790/http://host:8080.
// The panel address, user and password travel inside each request; nothing is stored or logged.
import http from 'node:http';
import { Readable } from 'node:stream';
import { pathToFileURL } from 'node:url';

// What the TV sends; some panels refuse Node's default user agent.
const UA = 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36';
// Only what the app asks a panel for: the API, the EPG and the stream paths. Anything else is refused, so the relay
// is not an open proxy for whatever runs on this PC.
const ALLOWED = /^\/(player_api\.php|xmltv\.php|(live|movie|series|timeshift)\/)/i;
const PASS = ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control'];

// '/http://host:8080/player_api.php?x=1' -> 'http://host:8080/player_api.php?x=1' (http when no scheme is typed);
// null when not a panel request.
export function target(reqUrl) {
  const m = /^\/(?:(https?):\/+)?([^/?#]+)(\/[^#]*)$/i.exec(String(reqUrl || ''));
  if (!m || !ALLOWED.test(m[3])) return null;
  return (m[1] || 'http').toLowerCase() + '://' + m[2] + m[3];
}

export function createRelay() {
  return http.createServer(async (req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range', 'Access-Control-Expose-Headers': 'Content-Range, Content-Length' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    const url = target(req.url);
    if (!url || (req.method !== 'GET' && req.method !== 'HEAD')) { res.writeHead(400, cors); res.end('adresse attendue : /http://serveur:port/player_api.php?...'); return; }
    // A stream the browser drops must free the provider's single connection at once.
    const ctl = new AbortController();
    res.on('close', () => ctl.abort());
    try {
      const headers = { 'User-Agent': UA };
      if (req.headers.range) headers.Range = req.headers.range;
      const up = await fetch(url, { method: req.method, headers, redirect: 'follow', signal: ctl.signal });
      const out = { ...cors };
      for (const h of PASS) { const v = up.headers.get(h); if (v) out[h] = v; }
      // fetch has already unzipped a compressed answer: its stated length is the zipped one.
      if (up.headers.get('content-encoding')) delete out['content-length'];
      res.writeHead(up.status, out);
      if (!up.body || req.method === 'HEAD') { res.end(); return; }
      Readable.fromWeb(up.body).on('error', () => res.destroy()).pipe(res);
    } catch (e) {
      if (ctl.signal.aborted) return;
      res.writeHead(502, cors);
      res.end('panneau injoignable : ' + (e.cause && e.cause.code || e.name));
    }
  });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--port');
  const port = Number(i > 0 ? process.argv[i + 1] : 8790);
  // Loopback only: nobody else on the network can use it.
  createRelay().listen(port, '127.0.0.1', () => console.log('xtream-relay: http://localhost:' + port + '/<adresse du panneau>'));
}
