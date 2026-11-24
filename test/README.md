# test

## Purpose
`node:test` suite for the non-visual core in `src/js` (architecture D7, §7). Run from the repo root: `node --test "test/*.test.mjs"`.
Never run a bare `node --test` at the root: its default glob also matches the third-party tests under `research/clones/`.

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `load.mjs` | Loads classic scripts into a fresh `node:vm` context whose global is `self`; `plain()` copies vm-realm values for deep equality |
| `xtream.test.mjs` | URL encoding (`p@ss/word#1`), API extension, server candidates, account parsing and `tzOff`, timeshift across midnight, base64 guide text, slim shapes |
| `search.test.mjs` | Normalisation ("ete" finds "Été", "ca" finds "Ça"), ranking, limit, short queries |
| `player.test.mjs` | Fake avplay: 10 rapid zaps open only the last and never 2 streams, stale callbacks ignored, watchdog reopens once then errors, suspend rule, tracks, picture format (auto by default, live change, letterbox fallback) |
| `db.test.mjs` | Resume rule (2 min / 95 %); Node has no IndexedDB, so the store itself is not tested here |
| `sync.test.mjs` | Integration against `tools/mock-xtream.mjs` on a random port: full sync, https to http fallback, auth/expired/unreachable errors, failed write; language choice (only wanted categories requested, kept titles equal the expected set, same-name categories merged), panel ignoring `category_id`, a failing category request stopping the pool, the language offer; db is a recording fake |
| `names.test.mjs` | Category display names on the owner's real names: films/series merge across languages (`Action [FR]` = `Action [EN]`), live keeps the country apart, acronyms and brands keep their case, non-Latin names untouched |
| `lang.test.mjs` | Language guess on real category names and titles: tags, country words, bare FR/EN codes, Arabic script, title prefix over category, non-language prefixes (`4K`, `NF`, `SP`) |
| `probe.test.mjs` | `tools/xtream-probe.mjs`: account file parsing, redaction of raw/encoded/escaped forms, full probe of the mock panel with no user, password or host left in the output |
| `trailer.test.mjs` | Trailer order (French trailer, French teaser, English trailer, official first; clips and other sites out), TMDB ids before the panel's, no key or a TMDB failure leaves the panel's id |
| `tmdb.test.mjs` | Cast of a film (credits, 15 at most) and a series (aggregate_credits, first role), answers kept in memory, an actor's titles once each and newest first, TMDB id kept on items and in the search index |
| `syntax.test.mjs` | Guard: no `?.`, `??`, `import`/`export` in `src/js`, with witnesses for the scanner |

## Dependencies
- Internal: `src/js/*.js`, `tools/mock-xtream.mjs`
- External: Node 22 (`node:test`, `node:vm`, global `fetch`)
