# tools

## Purpose
Development tools that stay out of the `.wgt` (architecture D8).

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `mock-xtream.mjs` | Fake Xtream Codes panel: seeded catalogue of any size, all `player_api.php` actions the app uses, edge cases (accents, long names, missing icons, numbers as strings, ~5 % archive channels, mp4/mkv/avi, empty and unknown categories), category names in the real panel's style (`VOD - DRAME [FR]`, `|UK| NEWS`, some without language), a quarter of titles prefixed (`FR - `, `EN - `, `DE - `, `4K - `), `category_id=` filtering (option `ignoreCategory` answers with the whole list, as some panels do), server clock at UTC+01:00, TMDB ids on films and series (`tmdb` in the lists, `tmdb_id` in film info), a long two-paragraph synopsis on every other film and series, episode summaries long, short or missing (one in four) |
| `server-bench/` | « Bench serveurs », a Windows app (Tauri 2, macOS 27 style): tests a server as the TV uses it and shows plain verdicts and a ranking. See its README |
| `trailer-relay/` | https page published by the owner (`https://jamskube.github.io/kp-trailer/`) that embeds the YouTube player for trailers: the app has no web origin, so YouTube refuses a direct embed (error 153) |
| `xtream-relay.mjs` | Runs the app in a desktop browser against a real panel: the browser refuses cross-origin answers (CORS; the TV does not), so this loopback-only relay fetches the panel's API, EPG and stream paths and adds the header. Stores and logs nothing |
| `xtream-probe.mjs` | Probes a real account through the app's own sync code (`sync-worker.js`), then samples `get_vod_info`, `get_series_info`, `get_short_epg`, `get_simple_data_table`. Prints a summary and writes `rapport.json` (field fill rates, distributions, image hosts, category names, clipped samples) next to the account file. User, password and host are redacted; never opens a stream |

Bench app: build the installer with `npm run build` in `server-bench/` (see its README).


Probe: `node tools/xtream-probe.mjs [compte.txt]`. The account file defaults to `~/.kubeplayer/compte.txt`, three lines `serveur=`, `utilisateur=`, `mot_de_passe=`; the tool refuses a file inside the repo.

Run: `node tools/mock-xtream.mjs --port 8780 --live 5000 --vod 30000 --series 3000 --user demo --pass demo [--expired] [--video <url|file>] [--report <file>]`. With `--report`, a `POST /report` (sent by the M0 bench on the TV) is written to that file.
Stream paths (`/live`, `/movie`, `/series`, `/timeshift`) redirect to `--video` (URL) or serve it with Range support (local file); without `--video` they answer 404. Icons are SVGs served at `/img/`, some deliberately missing. Also importable: `createMockServer(opts)`, `buildCatalog(opts)`.

Relay: `node tools/xtream-relay.mjs [--port 8790]`, then serve `src/` over HTTP and, in the app, type the server as `http://localhost:8790/<panel address>` (e.g. `http://localhost:8790/http://host:8080`). Plays only what Chrome plays natively (mp4, some mkv; not `.ts` live), and uses the provider's single connection like the TV does.

## Dependencies
- Internal: none
- External: Node 22 standard library only (`server-bench/` has its own, see its README)
