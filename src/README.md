# src

## Purpose
Source of the Tizen TV web app, packaged as-is into the `.wgt`. Every file in `js/` is a classic ES2017 script exposing `KP.<name>` (architecture D1), loadable in the page, in a worker (`importScripts`) and in Node tests (`node:vm`).

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `config.xml` | Tizen manifest: app id `KubPlay001.KubePlayer`, TV privileges (internet, avplay, productinfo, inputdevice), CSP (architecture §6) |
| `index.html`, `icon.png` | The app's single page and its icon (512×512, the logo on its graphite tile, rendered from `docs/design/logo-relief.svg`) |
| `img/logo.png` | The logo on its own (silver ribbon around a play, transparent, 156×156 for 52 px at up to 3x); the login screen shows it. Rendered from `docs/design/logo-relief-transparent.svg` |
| `img/avatars/` | Profile pictures to pick from (256×256 JPEG); see its README |
| `css/app.css` | Style E from `docs/design/maquettes`, 1920×1080, within the Tizen 6.5 CSS floor |
| `css/glass.css` | Liquid Glass foundation, loaded right after `app.css`: motion tokens, `.glass` / `.glass-video` / `.glass-menu`, notification toast, rail puck, screen enter, and the `.kp-*` controls (switch, segments, progress, slider, skeleton, shimmer, empty state, marquee, hold, PIN slots, live dot, sheen, scroll edge) |
| `css/player.css`, `css/live.css`, `css/catalog.css`, `css/system.css` | Styles of each area added in the parity sprint (`docs/sprints/orchestration-parity.md`); they may override `app.css` |
| `css/replay.css` | Styles of the Replay screen (`rp-` classes) |
| `css/synopsis.css` | Cut synopsis and episode summary as focus stops, the whole-text window (`sread-` classes) |
| `css/profiles.css`, `css/services.css` | Styles of the wave 2 areas: profiles and PIN pad, Lecture avancée et services |
| `js/app.js` | `KP.app`: screen stack (only the top screen is in the DOM), remote keys and on-screen keyboard, toast, stored account and settings, API calls, 24 recent title detail requests cached until sync |
| `js/scroll.js` | `KP.scroll` preserves every move while coalescing held-arrow paints per frame. Keyup, a direction change, OK and Back flush the final selection. Backdrop requests start on entry or release of a held arrow. A 95 ms delay groups single taps. The optional session-only meter samples animation frames and input handlers during navigation, with no outbound data. |
| `js/ui.js` | `KP.ui`: helpers of the `glass.css` controls that need JS (`seg`, `prog`, `slider`, `marquee`, `hold`/`release`) and their pure maths; `busy`/`cancel`: a hold arms when full and runs on the OK release, blur disarms |
| `js/sys-controls.js` | `KP.sysControls`: row controls shared by Réglages and services (explicit `seg` rows, switches, hold buttons, the slide played after OK) |
| `js/icons.js` | `KP.icons`: the designs' stroke icons as SVG strings |
| `js/screens/login.js` | Connexion: server, user, password; checks the account and reads the languages on offer |
| `js/screens/langs.js` | Langues (FR-15) and the sync screen with its progress (`arg.types`: films or series alone, from the rail's « Synchroniser ») |
| `js/screens/home.js` | Accueil (FR-18): newest title of the home category in large, rotating every 8 s, "Derniers arrivés", up to 12 items in "Reprendre" (four visible), cached programme names for recent channels, favourite series updates after a series sync, side rail |
| `js/screens/watch.js` | Full-screen playback after the Lecteur designs: VOD/episode (bar ◀ ▶ 30 s, buttons Depuis le début / −10 s / pause / +10 s, options panel: picture format kept per title, audio, subtitles; periodic resume checks every 30 s even during credits, Back saves the position, retry or choose another available version after a failure) and live (CH+/CH− or ▲ ▼ zap, current and next programme, the Direct preview goes full screen without reopening) |
| `js/screens/settings.js` | Réglages: account card; Compte, Accueil (home category, rotation), Lecture (picture format, TMDB and OMDb keys checked before they are kept), Langues (change, resync), Système (backup, Mesurer le défilement), À propos (with the TMDB and OMDb notices) |
| `js/screens/catalog.js` | Films and Séries restore the category and selected id from the current profile's session after reapplying filters. The recycled seven-column grid prioritises the selection and prefetches at rest. |
| `js/screens/film.js` | Film sheet. A rapid OK waits for the local resume independently of the panel. Actions retain focus as trailer and versions appear. ▲ opens the plot and ▼ reaches Distribution. |
| `js/series-progress.js` | `KP.seriesProgress` counts unique numbered episodes, finds the first unseen one and checks up to eight favourite series sequentially after a series sync. The first observation establishes a baseline per profile. Opening the sheet clears the notification. |
| `js/screens/serie.js` | Series sheet with safe early playback, watched count, next unseen episode, optional spoiler protection and up to eight episode cards. Aller à l’épisode navigates by ranges on seasons of 11 episodes or more. OK held on a season or episode opens options. ▲ reaches the series summary and ▼ the episode summary, then Distribution. |
| `js/screens/favorites.js` | Favoris shows films then series, newest first. Each row formats at most 14 posters around the selection. Favoris and Découvrir restore the selected row and title by id. |
| `js/screens/discover.js` | Découvrir: the À voir list, then suggestions from what the profile watches (TMDB recommendations of its titles kept to the catalogue, best rated of its categories), the focused title on top with its reason |
| `js/screens/actor.js` | Page acteur (FR-16): the actor's films and series that are on the subscription (TMDB ids saved at sync), newest first; OK opens the sheet |
| `js/screens/live.js` | Direct (FR-6) restores the category and channel without autoplay. Virtual channel list, preview window and guide of the focused channel. |
| `js/screens/trailer.js` | TV trailers play only in 1920×1080 with a fixed track. OK pauses, arrows seek 10 s and Back exits. A failed transfer offers to retry the same clip at its position. The desktop preview retains an optional YouTube embed. |
| `js/screens/search.js` | Recherche clears stale hits immediately on each edit and restores the last selected query while it remains in profile history. On-screen keyboard, grouped titles, expanded channel and programme lists (up to 50), and TMDB actors. |
| `js/fmt.js` | `KP.fmt`, pure: title without language prefix and year, durations, clock, rating, "arrivé il y a" |
| `js/trailer-hd.js` | Picks a 1080p AVC track and AAC audio, preferring French. MediaSource fetches 1 MiB ranges with two retries for transient errors, up to 48 MiB of video and 8 MiB of audio. The adaptive quality setting applies only to other playback. |
| `js/trailer.js` | `KP.trailer` orders TMDB and panel candidates. Experimental direct lookup uses an undocumented interface. The TV can try up to three candidates when a public clip lacks a compatible pair. Anonymous JSON only, no cookies, credentials, saved session or player code. A sign-in request stops direct playback. |
| `js/synopsis.js` | `KP.synopsis` handles cut summaries, full-text reading, French TMDB season summaries and the virtual list picker. Five rows show normally, nine in the live mini-guide, with up to four spare buttons. |
| `js/tmdb.js` | `KP.tmdb`: TMDB with the owner's key (Réglages > Lecture): videos, cast, an actor's titles, actors by name, a sheet's details with its IMDb id; answers kept in memory |
| `js/cast.js` | `KP.cast`: the Distribution row shared by the film and series sheets; hidden without a key or a TMDB id |
| `m0.html` | M0 test bench page, kept for measurements on the TV |
| `js/m0.js` | `KP.m0`, throwaway M0 bench (architecture §8): device facts, fr+en sync timing, live `.ts`/`.m3u8` and film playback, picture format, redacted report POSTed to the PC's mock server; "Test réseau" tries page/worker × fetch/XHR |
| `js/m0-net-worker.js` | Worker half of the M0 network test |
| `js/xtream.js` | `KP.xtream`, pure: server candidates, API/stream/timeshift URLs, account parsing (`tzOff`), base64 guide text, slim catalog shapes |
| `js/search.js` | `KP.search`, pure: accent/case-free normalisation, search index rows, ranked substring search followed by ordered word prefixes and spaced initials |
| `js/lang.js` | `KP.lang`, pure: language of a title from its category name and title prefix, French labels (FR-15); used by the sync and Réglages |
| `js/names.js` | `KP.names`, pure: display name of a panel category (`{name, country}`): type prefix and language tags dropped, genres translated, country kept apart for live (FR-17); the sync stores the cleaned names |
| `js/db.js` | `KP.db`: IndexedDB `kubeplayer` v1 (meta, cats, items, index, favs, resume), atomic catalogue write for all or selected types (`c.types`). On quota failure only the affected `byid` cache is dropped before retrying. A failed retry keeps the previous catalogue. Category reads cover missing cache entries, orphan pruning, resume rule |
| `js/sync-worker.js` | Classic worker (`KP.sync`): auth with https/http fallback; `languages()` offers the languages found in the category lists; `run(account, env, langs)` downloads the chosen languages category by category (2 at a time, whole lists when no language is given or the panel ignores `category_id`), keeps titles by prefix then category, merges same-name categories, writes in one transaction; `types` downloads those types only and keeps the rest of the stored catalogue |
| `js/sub-style.js` | `KP.subStyle`: the subtitle look (size, font, weight, colour, letter edge, box and its opacity, position), its validation, the classes of the `.subs` layer, and the fonts the TV really has |
| `js/player.js` | `KP.player`: single active player (AVPlay or an HTML5 `<video>` for desktop and HD trailers), generation token, 300 ms zap debounce, suspend/restore, stall watchdog using time events and polling, film/episode repair after ≥4 refills in 20 s with ≥2 s lost, tracks, picture format (`setFit`: auto / bars / fill) |
| `js/keys.js` | `KP.keys`: Tizen key codes, `registerKey`, keyboard stand-ins for Chrome |
| `js/sys-errors.js` | `KP.errlog`: window errors and unhandled rejections kept in `errors` (30 at most), Xtream credentials and query strings masked; shown in Réglages > À propos |
| `js/sys-backup.js` | `KP.backup`: backup and restore as JSON (Tizen Téléchargements, Chrome download/upload), secrets left out unless confirmed, restored values checked against their expected types |
| `js/sys-boot.js` | `KP.sys`: at start, expiry warning (7 days, once a day) and "Reprendre {chaîne} ?" offer |
| `js/discover.js` | `KP.discover`, pure: seeds from what the profile watches, likes or saved, TMDB recommendations merged into one ranking, its favourite categories |
| `js/catalog-lib.js` | `KP.catlib` manages backdrops (preview first, HD after 220 ms, cancelled when the selection changes), category sort and letter jump, watched marks, the À voir list, hidden categories, home rows (best rated, decades), TMDB id to catalogue versions; poster colour sampling (`tintOf`, memoised `posterTint`), `.kp-prog` markup, `sorts` |
| `js/catalog-rows.js` | `KP.posterRow`, `KP.sheetRows`, `KP.sheetExtras`: poster rows under a sheet (similar titles, saga), TMDB extras of a sheet (age rating, vote) and its OMDb ratings (panel IMDb id first, else TMDB's), the Info menu `KP.catmenu`; `KP.glassCat`: poster skeletons, focused-name marquee, empty states, ambient tint, rating chips |
| `js/omdb.js` | `KP.omdb`: IMDb, Rotten Tomatoes and Metacritic ratings from OMDb with the owner's key; cached in memory and in `kp.omdb` (300 ids, 7 days), stops for the UTC day after a quota error |
| `js/live-epg.js` | `KP.liveEpg` shares guide data with Direct, the guide and Recherche. In full-screen live, ▶ shows progress and the selection's next programme. After scrolling, only visible rows request short guides, one at a time. The short cache holds at most 240 channels. |
| `js/live-custom.js` | `KP.liveCustom`: personal groups, pinned, hidden and renamed channels (`liveCustom`) |
| `js/live-reminders.js` | `KP.reminders`: programme reminders, a « Rappel » notification card shown 15 s when the programme starts, OK opens the channel while the card shows it |
| `js/screens/guide.js` | Guide TV grid: channels × hours over several days, replay of past programmes on archive channels, reminders on future ones |
| `js/screens/replay.js` | Replay of a live channel: its programmes day by day as far back as the archive keeps, reached from Direct with the arrows alone (▶ then ◀) or the channel options |
| `js/player-logic.js` | `KP.playerLogic`, pure: end time, sleep timer, `recentLive`, subtitle offset, timeshift replay, TMDB versions, intro segments (TheIntroDB), audio track by language |
| `js/profiles.js` | `KP.profiles`: up to 5 profiles, per-profile storage (profile 1 keeps the old names, so nothing migrates), parental PIN (salted SHA-256, 3 tries then 30 s), locked categories, child profiles, `allowed(kind, item)` guard, `needsPin`, `isChild` |
| `js/screens/profiles.js` | "Qui regarde ?" (shown from 2 profiles) and the PIN pad screen `pin` |
| `js/svc-os.js` | `KP.opensubs`: OpenSubtitles search by TMDB id (episodes by parent id, season, episode), download, SRT to VTT, saved to the TV for avplay; needs the owner's API key |
| `js/svc-simkl.js` | `KP.simkl`: Simkl PIN pairing, scrobble start/pause/stop by TMDB id (1 POST/s, 20 s per title), history fallback; nothing sent on a child profile |
| `js/screens/services.js` | Lecture avancée et services (from Réglages > Lecture): quality cap for `.m3u8`, OpenSubtitles key and language, Simkl client_id, pairing and unpairing |

## Dependencies
- Internal: `sync-worker.js` loads `xtream.js`, `search.js`, `db.js`, `lang.js`, `names.js`
- External: Tizen TV Web APIs (`webapis.avplay`, `tizen.tvinputdevice`)
