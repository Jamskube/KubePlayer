# Orchestration: feature parity with AquaPlay and APL-TV

Base commit: `be7b305` on `main`, plus the scaffold commit that adds this contract, the zone CSS files and the zone markers in `src/index.html`.
Owner's request (2026-11-24): implement every missing feature from the AquaPlay/APL-TV gap list, the PRD's unbuilt FR-5/10/11/13/14, and the v2 items when they are feasible on Tizen.

## Goal
Each feature below works in Chrome against `tools/mock-xtream.mjs`, with remote keys only, French UI text, within the AGENTS.md constraints. Anything that turns out infeasible on Tizen is reported with the reason instead of being faked.

## Non-goals
- M3U/Stalker/Plex/Jellyfin/Stremio, multiple playlists, multi-view (one connection only), auto-update or any remote code (NFR-8), phone QR pairing, Alexa, the sports tab.
- Bypassing YouTube ads or extracting raw video streams.
- Testing on the TV (the owner has no access today): browser proof only, TV checks listed for later.

## Wave 1 builders and zones
Zones are disjoint. A builder edits ONLY its allowed paths; everything else is FORBIDDEN, including `src/css/app.css`, `src/README.md`, `NOTICE.md`, `test/README.md`, `docs/`. Each builder:
- writes its CSS in its own zone file, which may override `app.css` rules;
- adds its new `<script>` tags only between its own markers in `src/index.html`;
- lists the README/NOTICE rows it wants added in its evidence bundle.

| Builder | Allowed paths | Features |
|---|---|---|
| player | `src/js/screens/watch.js`, `src/js/player.js`, new `src/js/player-*.js`, `src/css/player.css`, its zone in `src/index.html`, new `test/player-*.test.mjs`, `test/player.test.mjs` | 1 sleep timer + "still watching?"; 4 end time in the bar; 5 previous episode; 6 obey `autoNext`; 7 apply `audioLang` at start; 10 clock while watching (`clockOSD`); 11 stream info; 14 audio boost (or infeasible); 15 auto-reconnect with resume at position (`reconnect`, supersedes FR-5's single retry); 17 skip intro/recap (TheIntroDB if a free public API exists, else a manual skip button); 18 subtitle style (`subStyle`) and per-title subtitle offset; 19 "also in VF/VO, switch at the same time?" through the TMDB id (index row cell 3); live `prevCh` while watching full screen; record `recentLive`; play `kind: 'replay'`; live "Recommencer" (start over) through `KP.xtream.timeshiftUrl` when the channel has archive |
| live | `src/js/screens/live.js`, `src/js/screens/search.js`, `src/js/xtream.js`, new `src/js/live-*.js`, new `src/js/screens/guide.js`, `src/css/live.css`, its zone in `src/index.html`, new `test/live-*.test.mjs`, `test/xtream.test.mjs` | 2 previous channel (`prevCh`) in the Direct list; FR-10 replay of past programmes (archive channels) by pushing `watch` with `kind: 'replay'`; 22 programme reminders (`KP.reminders.start()`, toast when it starts, OK opens the channel); 23 search in programmes too (current/next guide of loaded channels); 24 personal channel groups, pin, hide, rename a channel; guide time offset (`epgOffsetMin`); multi-day guide grid (v2) as a `guide` screen; 12 recent searches; FR-14 obey `hiddenCats.live` |
| catalog | `src/js/screens/catalog.js`, `src/js/screens/film.js`, `src/js/screens/serie.js`, `src/js/screens/home.js`, `src/js/screens/actor.js`, `src/js/cast.js`, `src/js/tmdb.js`, `src/js/db.js`, `src/js/fmt.js`, new `src/js/catalog-*.js`, `src/css/catalog.css`, its zone in `src/index.html`, new `test/catalog-*.test.mjs`, `test/db.test.mjs`, `test/tmdb.test.mjs`, `test/fmt.test.mjs` | 8 sort a category (récents, A-Z, année, note) + jump to a letter; 9 watched / unwatched marks (episode, up to here, season) with ticks; 13 remove a title from Reprendre; 3 "Chaînes récentes" home row read from `recentLive`; 20 similar titles and the saga, kept to the catalog; 21 home rows "Mieux notés" and by decade from Xtream ratings/years; 25 hide a title (`hiddenTitles`); 28 age rating from TMDB (release_dates / content_ratings, country BE then FR); TMDB vote shown where IMDb is not available; FR-16 version choice when a TMDB id has several catalog versions; FR-14 obey `hiddenCats.vod` / `hiddenCats.series` |
| system | `src/js/screens/settings.js`, `src/js/app.js`, `src/js/keys.js`, `src/js/screens/login.js`, `src/js/screens/langs.js`, `src/config.xml`, new `src/js/sys-*.js`, `src/css/system.css`, its zone in `src/index.html`, new `test/sys-*.test.mjs` | Réglages UI for every setting key below; FR-14 hide categories (Réglages > Accueil or a new section); FR-11 expiry alert (7 days before, toast at start); FR-13 offer the last channel at start ("Reprendre {chaîne} ?"); 26 screensaver after N idle minutes on a still screen; 27 backup and restore of settings, favourites, resume and the zone keys (to a file through the Tizen filesystem, plus a JSON shown for copying if the file API is missing); crash and error log in À propos; register `PreviousChannel` in `keys.js` mapped to action `prevCh`; call `KP.reminders && KP.reminders.start()` at boot; colour-button shortcuts (rouge = favoris, vert = recherche, jaune = Direct, bleu = Réglages) |

## Shared contract (keys every builder can rely on)
Settings, in `A.settings()` / `A.setSetting(k, v)` (the system builder exposes each in Réglages):
| Key | Type, default | Read by |
|---|---|---|
| `autoNext` | bool, true | player |
| `audioLang` | 'fr' / 'en' / '' (keep the stream's), '' | player |
| `clockOSD` | bool, false | player |
| `reconnect` | bool, true | player |
| `skipIntro` | 'ask' / 'auto' / 'off', 'ask' | player |
| `subStyle` | { size: 'S'/'M'/'L', bg: 'none'/'box', pos: 'bottom'/'raised' }, { M, box, bottom } | player |
| `audioBoost` | bool, false | player |
| `epgOffsetMin` | number, 0 | live |
| `hiddenCats` | { live: [ids], vod: [ids], series: [ids] }, {} | live, catalog |
| `startLast` | 'ask' / 'never', 'ask' | system |
| `screensaverMin` | 0 / 5 / 10 / 20, 10 | system |
| `tmdbKey` | string (exists) | catalog, player |

Local data, in `A.load(k)` / `A.save(k, v)` (localStorage `kp.<k>`; keep each small):
| Key | Shape | Writer → readers |
|---|---|---|
| `recentLive` | [{ id, name, icon, num, at }] newest first, 12 max | player → catalog (home row), live |
| `prevLive` | channel id before the current one | player, live |
| `reminders` | [{ chId, chName, title, start (ms), end }] | live |
| `liveCustom` | { groups: [{ name, ids }], pinned: [ids], hidden: [ids], names: { id: name } } | live |
| `recentSearches` | [string] newest first, 8 max | live (search screen) |
| `hiddenTitles` | { vod: [ids], series: [ids] } | catalog |
| `watched` | { 'episode:<id>': 1, 'vod:<id>': 1 } | catalog, player may set on finish |
| `subOffset` | { '<kind>:<id>': ms } | player |
| `errors` | [{ at, msg }] 30 max | system |

Watch screen arg for replay: `{ kind: 'replay', id: <stream id>, name, icon, startMs: <programme start, ms>, durMin, title }`. The URL comes from `KP.xtream.timeshiftUrl(A.account(), id, startMs, durMin, account tz offset)`.
Remote action added by system: `prevCh` (Samsung `PreviousChannel`, desktop stand-in: key `p`).
Colour keys (added during wave 1): when a screen does not use them, vert opens Recherche, jaune opens Direct, bleu opens Réglages. A screen that uses a colour key itself declares it on its screen object: `colors: ['green', 'yellow']`. Without that declaration app.js takes the key, even if `key()` returned true. `watch`, `trailer`, `login`, `langs` and `sync` keep every colour; Direct keeps red and green.
Shared dialog added by system: `KP.app.ask(title, subtitle, labels, done)`, where `done(i)` receives the index of the chosen button, or -1 on Retour.

## Acceptance
- Every feature reachable with arrow keys, OK, Back and colour keys; visible focus; French text.
- `node --test "test/*.test.mjs"` passes, with at least one new test per non-trivial piece of logic.
- ES2017 only, classic scripts exposing `KP.<name>`, no `import`; CSS floor M85 (no `inset`, `aspect-ratio`, `linear()` easing, SVG filters); animate transform/opacity only.
- One stream at a time (single `player` module).
- No secret, server URL or credential written to the repo.

## Evidence required per builder
Branch name and commit list; `git diff main..<branch> --stat`; the test run output; Playwright screenshots of each new screen or panel (isolated context, own port); the setting and data keys actually used; README/NOTICE rows to add; what was NOT done and why; TV checks to run later; `lesson_candidates`.

## Applicable knowledge
- LES-20260827-004: content with backticks, backslashes or `$(` goes through a `.mjs` script written with Write, never a bash heredoc or `node -e`.
- LES-20260921-001: after Write, check the file does not end with a stray `</content>` line.
- LES-20261123-007: each builder drives Playwright in its own isolated context (`isolatedContext: <builder>`), marks its tab and checks the mark before keys and screenshots.
- LES-20261123-008: `text-overflow: ellipsis` on a block element, not on a flex container.
- LES-20260924-002: memoise the promise, not a boolean, for async loads.

## Merge order
system (keys, settings, boot hooks) → catalog (db.js, home) → live → player. Tests run between each merge.

## Wave 2 (after wave 1 is merged)
profiles ("Qui regarde ?") and parental PIN; OpenSubtitles; DVB subtitles; pause of live TV; data saver / quality cap and delay warning; Simkl. Each first checked for Tizen feasibility.

## Risks
- Four builders share one Playwright server: isolated contexts are mandatory.
- `watch.js` carries many features in one builder: largest diff, review it hardest.
- Features read keys other builders write: each must work when the key is missing.

## Wave 1 post-mortem (2026-11-24)
| Builder | First review | Fix rounds | Merged |
|---|---|---|---|
| system | 6/10, 7 fixes | 1 | f7adc3a |
| player | 6/10, 11 fixes | 1 | 6e8f952 |
| catalog | 8/10, 8 minor fixes | 1 | cccc660 |
| live | 6/10, 9 fixes | 1 | bc18c74 |

Final main: 112 tests pass; Chrome smoke over every screen showed no script error. No merge conflict: each zone had its own CSS file and its own block of script tags in index.html.
- Worked: disjoint zones, merge simulation before each merge, corrections sent back to the same builder (each was fixed in a single round).
- Drift: the shared Playwright browser switched tabs between calls. One builder wrote an account into another builder's tab, and the live builder moved to its own headless Chromium. Next time each builder gets its own browser from the start, not just a named context.
- Too vague: the colour-key rule ("rouge = favoris") was not settled before dispatch; it was added mid-wave (`colors: [...]`).
- Infeasible or left aside:
  - audio boost (avplay has no gain control; tvaudiocontrol stops at 100);
  - IMDb rating (needs an OMDb key);
  - saga for series (TMDB has no TV collections);
  - ticks on series posters (they would need every episode list).
- TV checks to run: see each builder's list in the session report: PreviousChannel 10190, colour keys, Info key, timeshift seek, setSubtitlePosition on embedded tracks, getCurrentStreamInfo, the backup file privilege, first home-row scan on 24,000 films.

## Wave 2 contract (2026-11-24)
Base: main after the wave 1 post-mortem. Feasibility, from the study of Samsung avplay docs and the services' API docs:
- Pause of live TV: avplay has no local pause buffer. For channels with archive, a pause closes the stream; resuming opens `/timeshift/` from the pause time. Other channels: pause = stop, resume = reopen live, with a toast saying so.
- Quality cap: `setStreamingProperty('ADAPTIVE_INFO', 'BITRATES=…|STARTBITRATE=…')` works on HLS/DASH only, so `.m3u8` only. It does nothing on `.ts`.
- DVB subtitles: undocumented. `onsubtitlechange` type 1 (image) must not print garbage; TV test later.
- OpenSubtitles (api.opensubtitles.com/api/v1): `Api-Key` header, the key comes from the owner's consumer account; search by tmdb_id or parent_tmdb_id + season/episode + languages, `POST /download`. avplay `setExternalSubtitlePath` takes a local absolute path in IDLE before prepare: the file is downloaded first (`tizen.download` to `wgt-private-tmp`). Ask for SRT. Chrome: `<track>` after a conversion to VTT.
- Simkl (api.simkl.com): `client_id` from the owner's app registration; PIN flow `/oauth/pin`; scrobble start/pause/stop; history by tmdb id. Limits 1 POST/s, and the same user and title within 20 s gives a 400.
- Profiles and parental PIN: local only.
Features needing a key stay invisible until the owner enters it. Nobody creates accounts for the owner.

| Builder | Allowed paths | Features |
|---|---|---|
| profiles | `src/js/app.js`, `src/js/db.js`, `src/js/sys-backup.js`, `src/js/sys-boot.js`, `src/js/screens/settings.js`, `src/js/screens/home.js`, `src/js/screens/catalog.js`, `src/js/screens/live.js`, `src/js/screens/search.js`, `src/js/screens/login.js`, new `src/js/profiles*.js`, new `src/js/screens/profiles.js`, `src/css/profiles.css`, zone `profiles` in index.html, new `test/profiles*.test.mjs`, `test/db.test.mjs`, `test/sys-system.test.mjs` | "Qui regarde ?" at start when there are ≥2 profiles (name, colour/avatar, at most 5). The profile scopes favourites, resume, `watched`, `recentLive`, `prevLive`, `hiddenTitles`, `liveCustom`, `recentSearches`, `subOffset` and settings.lastLive (choose which keys and say so). A parental PIN (4 digits, entered with the remote digits, stored hashed): locked categories per type and a "Enfant" profile that only sees unlocked categories. Locked content is hidden from home, grid, live list, search, guide entry and the start-up offer. `KP.profiles.allowed(kind, item)` is the guard other code calls. Manage it in Réglages > Profils. Backup includes profiles, but the PIN hash only with secrets. Migration: existing data becomes the first profile's data, nothing lost. |
| services | `src/js/screens/watch.js`, `src/js/player.js`, `src/js/player-logic.js`, new `src/js/svc-*.js`, new `src/js/screens/services.js`, `src/css/services.css`, `src/config.xml` (privileges only), zone `services` in index.html, new `test/svc-*.test.mjs`, `test/player.test.mjs`, `test/player-logic.test.mjs` | Pause of live (feasibility above); quality cap setting for `.m3u8` (Auto / max 720p / max 1080p) plus a "flux en retard" warning when buffering repeats on live; DVB/image subtitle events handled cleanly; OpenSubtitles: key entry, search for the current film/episode in the preferred language, choose from a list in the options panel, load it, the per-title offset still applies; Simkl: client_id entry, PIN pairing screen (code shown, polling), scrobble start/pause/stop for films and episodes by TMDB id, mark watched at the end, unpair. All of it on the `services` screen reached from Réglages > Lecture ("Lecture avancée et services"). In watch.js, before opening a stream, call `KP.profiles && KP.profiles.allowed && !KP.profiles.allowed(kind, item)` → refuse with a toast. |

Shared keys added in wave 2: settings `qualityCap` ('auto'/'720'/'1080'), `osKey` (string), `osLang` ('fr'/'en'), `simklClient` (string), `simklToken` (string, treated as a secret in backups — the profiles builder adds it to the secret list); data `profiles` (owned by profiles).
Each builder runs its own headless Chromium (playwright-core from the npx cache, like the wave 1 live builder), NOT the shared Playwright MCP browser.
Merge order: profiles → services.

## Wave 2 post-mortem (2026-11-24)
| Builder | First review | Fix rounds | Merged |
|---|---|---|---|
| profiles | 7/10, 1 major (child could leave its profile without the PIN) | 1 | ff88db8 |
| services | 6/10, 1 major (OpenSubtitles reopen reset the chosen audio track) | 1 | 02b0d49 |

Final main: 142 tests pass. A Chrome smoke over every screen (profiles and services included) showed no script error.
- Worked:
  - each builder ran its own headless Chromium, so no tab collisions this time;
  - the reviewer of one branch was asked to read the other branch's call site, which proved the `allowed()` contract on both sides before merging.
- Drift: a contract detail (the shape of the `allowed()` item) reached the profiles builder after its first report. Settle cross-builder call shapes in the contract before dispatch.
- Coordinator fixes after merge: service keys masked in the error log (Bearer, Api-Key, client_id, and the saved values).
- Not done:
  - the quality cap has no effect on today's streams (live opens as `.ts`);
  - Simkl has no revoke endpoint, so unpairing only deletes the local token;
  - DVB subtitles can only be proven on the TV;
  - the services code stays inside watch.js (893 lines).
- Owner actions: an OpenSubtitles API key and a Simkl client_id are needed for those features; nobody created accounts.
