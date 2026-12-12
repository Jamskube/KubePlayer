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
| `search.test.mjs` | Normalisation ("ete" finds "Été", "ca" finds "Ça"), ranking, limit, short queries, ordered word prefixes and spaced initials |
| `player.test.mjs` | Fake avplay: 10 rapid zaps open only the last and never 2 streams, stale callbacks ignored, watchdog and refill timing during credits, stale clocks, single-stream recovery at the last playable position, suspend rule, tracks, picture format (auto by default, live change, letterbox fallback) |
| `watch-resume.test.mjs` | Watch screen with a simulated film, periodic position saves, limited AVPlay calls after 95% and watched status on completion |
| `db.test.mjs` | Resume rule (2 min / 95 %), same film, atomic full and partial writes under a simulated quota, cache-only eviction and rebuild, preservation of old data on failure |
| `series-progress.test.mjs` | Unique numbered episodes, first unseen episode, baseline and notifications, bounded sequential checks, filtering and cancellation |
| `sync.test.mjs` | Integration against `tools/mock-xtream.mjs` on a random port: full sync, https to http fallback, auth/expired/unreachable errors, failed write; language choice (only wanted categories requested, kept titles equal the expected set, same-name categories merged), panel ignoring `category_id`, a failing category request stopping the pool, the language offer, a partial sync (films or series alone, the rest kept; a full one when no catalogue is stored); db is a recording fake |
| `names.test.mjs` | Category display names on the owner's real names: films/series merge across languages (`Action [FR]` = `Action [EN]`), live keeps the country apart, acronyms and brands keep their case, non-Latin names untouched |
| `lang.test.mjs` | Language guess on real category names and titles: tags, country words, bare FR/EN codes, Arabic script, title prefix over category, non-language prefixes (`4K`, `NF`, `SP`) |
| `probe.test.mjs` | `tools/xtream-probe.mjs`: account file parsing, redaction of raw/encoded/escaped forms, full probe of the mock panel with no user, password or host left in the output |
| `xtream-relay.test.mjs` | `tools/xtream-relay.mjs`: panel paths only (http when no scheme), a mock answer forwarded with the CORS header, any other path refused |
| `trailer-hd.test.mjs` | Strict 1080p selection, French audio, URL and size checks, MediaSource ranges, timeouts, retries of the same block, completion and cancellation |
| `trailer.test.mjs` | French-first candidates, anonymous lookup, decoded dimensions before and during playback, fixed-quality buffering, retry at the last position, cancellation, remote controls and consent for the desktop embed |
| `tmdb.test.mjs` | Cast of a film (credits, 15 at most) and a series (aggregate_credits, first role), answers kept in memory, an actor's titles once each and newest first, TMDB id kept on items and in the search index, the IMDb id from details or external_ids |
| `syntax.test.mjs` | Guard: no `?.`, `??`, `import`/`export` in `src/js`, with witnesses for the scanner |
| `sys-system.test.mjs` | Backup round trip with and without secrets, hostile backup file, error log masking (OMDb `apikey=` and key), expiry once a day, key mapping, colour shortcuts, start-up offer guards |
| `omdb.test.mjs` | OMDb parsing ("N/A", Ratings, Metascore), French labels, IMDb id order (panel, then TMDB's when the panel's has no rating), memory and stored caches (7 days, 300 ids, corrupt entries ignored), "not found" and "Incorrect IMDb ID" cached, key check outcomes (ok, refused, quota, network), quota stop until the next UTC day even with full storage, no call without a key |
| `catalog-lib.test.mjs` | Sort and letter jump, watched rules (up to here skips specials), hidden titles and categories, best rated and decade rows, versions by TMDB id, similar and saga kept to the catalogue, age rating BE then FR then US |
| `catalog-watched.test.mjs` | A resume saved at 95 % or more marks the film or episode watched (in-memory IndexedDB) |
| `synopsis.test.mjs` | Episode summaries and the standard remote picker, with up to nine buttons and selection preserved across repeated keys |
| `mini-guide.test.mjs` | Live picker with nine visible channels, cache limits, guide rollover, profile locks and late responses during scrolling and after dismissal |
| `poster-navigation.test.mjs` | A 5,000-item row, bounded rendering, selection by id and session positions scoped by profile and reset on sync |
| `quick-actions.test.mjs` | Rapid OK on a film, late actions, search edits and stale results |
| `serie-navigation.test.mjs` | Series playback while loading, cancellation, episode window, jump ranges, spoilers and held keys |
| `live-epg.test.mjs` | Guide offset, cache-only current programme, memoised requests and late failures, programme search ranking, grid slicing, replay arguments |
| `live-custom.test.mjs` | Channel order with groups, pinned, hidden and renamed channels |
| `live-reminders.test.mjs` | Reminder scheduling, toast and OK, 50-reminder limit, failed save |
| `player-logic.test.mjs` | End time, sleep timer, `recentLive`, subtitle offset storage, replay URL and seek, previous/next episode, versions, intro segments, audio track choice |
| `profiles.test.mjs` | SHA-256 against node:crypto, migration, per-profile favourites, series notifications and resume, PIN hash and lockout, leaving a child profile needs the PIN, `allowed()` on the exact watch arguments, backups with and without secrets |
| `svc-os.test.mjs` | OpenSubtitles query building, search, download, French errors, SRT to VTT, saving on Tizen |
| `backdrop.test.mjs` | Backdrop load order, HD failure, stale decode protection, transfer to the matching sheet and shared panel response before the TMDB match |
| `scroll.test.mjs` | Held-arrow paint coalescing, backdrop scheduling, focus at release or OK, direction changes, missing keyup, screen exit and the session-only frame meter |
| `ui.test.mjs` | `KP.ui`: segments on a detached element, slider positions and fill from zero, marquee overflow decision, hold armed by the full fill and run on the OK release, never on a lost release, busy until the OK release, cancel; `app.js` on fakes: OK repeats of a hold never reach the screen, a hold dies with its screen, toast escaping, display time and clock hand-over |
| `catalog-glass.test.mjs` | Poster tint maths (`tintOf`), memoised `posterTint` (CORS, no CORS, tainted canvas), `.kp-prog` markup, sort list behind the segmented control, rating chips from the real OMDb and TMDB labels |
| `sys-glass.test.mjs` | Réglages row controls: segments only when flagged, thumb on the saved value or hidden, state after OK for a segment and a switch |
| `svc-simkl.test.mjs` | Simkl PIN polling and cancel, scrobble throttling, history fallback, French errors, nothing sent on a child profile |

## Dependencies
- Internal: `src/js/*.js`, `tools/mock-xtream.mjs`
- External: Node 22 (`node:test`, `node:vm`, global `fetch`)
