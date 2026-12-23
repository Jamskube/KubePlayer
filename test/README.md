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
| `player.test.mjs` | Fake avplay: 10 rapid zaps open only the last and never 2 streams, stale callbacks ignored, watchdog and refill timing during credits, one deferred local report per film with repeated refills, stale clocks, single-stream recovery at the last playable position, reconnections that stop after about 5 min, refusals (403, 511, 513) never retried at opening, three tries at 2, 5 and 10 s after a picture then the rest of the account, an account refused by the API, OK held, a TV that misreports its network, suspend rule (also while opening or waiting), tracks, picture format (auto by default, live change, letterbox fallback) |
| `home.test.mjs` | Accueil on fakes: focus never left on something that is gone (empty category, last Reprendre card removed or finished), the page still when the rail opens from the rows, the featured title painted again on the way back |
| `watch-resume.test.mjs` | Watch screen with a simulated film, periodic position saves, limited AVPlay calls after 95% and watched status on completion; a loading hint for films after 400 ms only, controls and subtitles untouched across refills, pause, reconnect and timer cleanup; ▲ ▼ in a live list of one channel; a refused channel opened again with OK; OK and the media keys held |
| `db.test.mjs` | Resume rule (2 min / 95 %), same film, atomic full and partial writes under a simulated quota, cache-only eviction and rebuild, preservation of old data on failure |
| `series-progress.test.mjs` | Unique numbered episodes, first unseen episode, baseline and notifications, bounded sequential checks, filtering and cancellation |
| `panel-guard.test.mjs` | Checks 403 request reference filtering, JSON request options, the shared queue, account changes, HTTP refusals, the growing rest after repeated failures (busy, unreadable and network ones), OK after a failed preview, manual recovery, caching and synchronization steps with a simulated clock and no provider access |
| `panel-persistence.test.mjs` | Restart, per-account cooldown and manual recovery, storage failures, a slow XMLTV answer that does not hold the queue, overlapping sync attempts and the rolling count of foreground and worker API requests before a refusal |
| `panel-budget.test.mjs` | Rolling API budget, guide lookups as background and Replay as OK, action priority, sync handoff, diagnostic privacy and persistent preview reuse with a simulated clock |
| `preview-pace.test.mjs` | Rapid navigation requests only the first and settled titles, OK bypasses the extra preview delay and other actions remain available |
| `sync.test.mjs` | Local mock integration covers authentication, language selection, partial sync and failed requests or writes. Compares filtered and complete lists at 4, 5, 24, 25 and 74 selected categories, including multiple category IDs, 8K, adult content, live groups and a late HTTP 403. |
| `genres.test.mjs` | Genre and platform labels, adult markers and the separate Mangas & animés category for series. Sync and catalogue tests cover other language versions, category order, duplicate IDs, origin checks, TMDB matches and hidden rows. |
| `names.test.mjs` | Category display names on the owner's real names: films/series merge across languages (`Action [FR]` = `Action [EN]`), live keeps the country apart, acronyms and brands keep their case, non-Latin names untouched |
| `lang.test.mjs` | Language guess on real category names and titles: tags, country words, bare FR/EN codes, Arabic script, title prefix over category, non-language prefixes (`4K`, `NF`, `SP`) |
| `probe.test.mjs` | `tools/xtream-probe.mjs`: account file parsing, redaction of raw/encoded/escaped forms, full probe of the mock panel with no user, password or host left in the output |
| `xtream-relay.test.mjs` | `tools/xtream-relay.mjs`: panel paths only (http when no scheme), a mock answer forwarded with the CORS header, any other path refused |
| `trailer-hd.test.mjs` | Fixed 1080p and 720p selection, French audio, URL and size checks, MediaSource ranges, pacing while paused and after seeking, timeouts, retries of the same block, completion and cancellation |
| `trailer.test.mjs` | French-first candidates, Full HD priority over a fixed 720p fallback, anonymous lookup, bounded silent restart across multiple candidates, decoder errors before the first picture, shared playback shimmer and its visibility, explicit refusals, decoded dimensions before and during playback, fixed-quality buffering, retry at the last position, cancellation, remote controls and consent for the desktop embed |
| `tmdb.test.mjs` | Cast of a film (credits, 15 at most) and a series (aggregate_credits, first role), answers kept in memory, an actor's titles once each and newest first, the language of a title's logo, TMDB id kept on items and in the search index, the IMDb id from details or external_ids |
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
| `xmltv.test.mjs` | XMLTV split across bytes, offsets, variants and +1 exclusions, truncated feeds, storage limits, shared local schedules, account changes, refresh cadence, stale selections, HTTP 500 backoff and replay |
| `live-custom.test.mjs` | Channel order with groups, pinned, hidden and renamed channels |
| `live-reminders.test.mjs` | Reminder scheduling, toast and OK, 50-reminder limit, failed save |
| `player-logic.test.mjs` | End time, sleep timer, `recentLive`, subtitle offset storage, replay URL and seek, previous/next episode, versions, intro segments, audio track choice |
| `profiles.test.mjs` | SHA-256 against node:crypto, migration, per-profile favourites, series notifications and resume, PIN hash and lockout, leaving a child profile needs the PIN, `allowed()` on the exact watch arguments, backups with and without secrets |
| `svc-os.test.mjs` | OpenSubtitles query building, search, download, French errors, SRT to VTT, saving on Tizen |
| `backdrop.test.mjs` | Backdrop load order, HD failure, stale decode protection, transfer to the matching sheet, a title without a picture never keeping the previous one, and shared panel response before the TMDB match |
| `scroll.test.mjs` | Held-arrow paint coalescing, backdrop scheduling, focus at release or OK, direction changes, missing keyup, screen exit and the session-only frame meter |
| `ui.test.mjs` | `KP.ui`: playback shimmer, static messages and escaping, segments on a detached element, slider positions and fill from zero, marquee overflow decision, hold armed by the full fill and run on the OK release, never on a lost release, busy until the OK release, cancel; `app.js` on fakes: OK repeats of a hold never reach the screen nor answer a question twice, a hold dies with its screen, toast escaping, display time and clock hand-over |
| `catalog.test.mjs` | Films and Séries, the bar at the top: ◀ ▶ cross the languages and the sorts without choosing, OK chooses one and keeps the other, a choice made just before leaving shows on return |
| `catalog-glass.test.mjs` | A title's logo in place of its name (light, dark, broken, tainted, too late, failing once in place, title left behind), `.kp-prog` markup, sort list behind the segmented control, rating chips from the real OMDb and TMDB labels |
| `sys-glass.test.mjs` | Réglages row controls: segments only when flagged, thumb on the saved value or hidden, state after OK for a segment and a switch, hold markup on every hold button |
| `svc-simkl.test.mjs` | Simkl PIN polling and cancel, scrobble throttling, history fallback, French errors, nothing sent on a child profile |

## Dependencies
- Internal: `src/js/*.js`, `tools/mock-xtream.mjs`
- External: Node 22 (`node:test`, `node:vm`, global `fetch`)
