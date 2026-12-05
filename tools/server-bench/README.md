# tools/server-bench

## Purpose
« Bench serveurs »: a local page, in the macOS 27 style of `G:/DesignKit`, to compare Xtream servers before
subscribing. It runs technical tests (`../xtream-bench.mjs`) and shows only plain verdicts (Excellent, Bon, Moyen,
Faible) per criterion, an overall score out of 100 and a ranking of every server tested.

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `Lancer le bench.cmd` | Double-click launcher: starts `server.mjs`, which opens the page |
| `server.mjs` | Loopback server on `127.0.0.1:8791`: serves the page, runs one test at a time and streams its progress (NDJSON), keeps the history in `~/.kubeplayer/bench/historique.json` and the accounts to test again in `comptes.json` beside it (outside the repo). Refuses other origins and hosts |
| `grade.mjs` | Measures to verdicts: seven criteria (fluidity, reliability, channel start with unopened channels named, zapping, picture quality, films, app speed), weights, the caps that keep frozen pictures or a silent server from hiding behind the rest, peak or off-peak hour. Graded again at each read, so a threshold change applies to past tests. Tested by `test/bench-grade.test.mjs` |
| `index.html` | The page: paste the vendor's message (fields found by themselves), progress ring, verdict, ranking |

Run: `node tools/server-bench/server.mjs` (add `--no-open` to skip the browser). A test takes about 3 minutes: 7 French
and Belgian channels for 20 s, a zapping series, 2 films for 15 s.

## Dependencies
- Internal: `../xtream-bench.mjs`, `../xtream-probe.mjs` (account redaction)
- External: Node 22 standard library only
