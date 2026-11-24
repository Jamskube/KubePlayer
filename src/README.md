# src

## Purpose
Source of the Tizen TV web app, packaged as-is into the `.wgt`. Every file in `js/` is a classic ES2017 script exposing `KP.<name>` (architecture D1), loadable in the page, in a worker (`importScripts`) and in Node tests (`node:vm`).

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `config.xml` | Tizen manifest: app id `KubPlay001.KubePlayer`, TV privileges (internet, avplay, productinfo, inputdevice), CSP (architecture §6) |
| `index.html`, `icon.png` | The app's single page and its icon |
| `css/app.css` | Style E from `docs/design/maquettes`, 1920×1080, within the Tizen 6.5 CSS floor |
| `js/app.js` | `KP.app`: screen stack (only the top screen is in the DOM), remote keys and on-screen keyboard, toast, stored account and settings, API calls |
| `js/icons.js` | `KP.icons`: the designs' stroke icons as SVG strings |
| `js/screens/login.js` | Connexion: server, user, password; checks the account and reads the languages on offer |
| `js/screens/langs.js` | Langues (FR-15) and the sync screen with its progress |
| `js/screens/home.js` | Accueil (FR-18): newest title of the home category in large, rotating every 8 s, "Derniers arrivés", "Reprendre", side rail |
| `js/screens/watch.js` | Full-screen playback after the Lecteur designs: VOD/episode (bar ◀ ▶ 30 s, buttons Depuis le début / −10 s / pause / +10 s, options panel: picture format kept per title, audio, subtitles; Back saves the position) and live (CH+/CH− or ▲ ▼ zap, the Direct preview goes full screen without reopening) |
| `js/screens/settings.js` | Réglages: account card; Compte, Accueil (home category, rotation), Lecture (picture format, TMDB key checked before it is kept), Langues (change, resync), À propos (with the TMDB notice) |
| `js/screens/catalog.js` | Films / Séries: category chips, virtual 7-column poster grid, peek of the focused title |
| `js/screens/film.js` | Film sheet: plot, cast, Regarder / Reprendre, Bande-annonce, favourite; ▼ reaches the Distribution row |
| `js/screens/serie.js` | Series sheet: season chips, episode row, Reprendre the last episode; ▼ from the episodes reaches the Distribution row |
| `js/screens/actor.js` | Page acteur (FR-16): the actor's films and series that are on the subscription (TMDB ids saved at sync), newest first; OK opens the sheet |
| `js/screens/live.js` | Direct (FR-6): category chips, virtual channel list, preview window, guide of the focused channel |
| `js/screens/trailer.js` | Bande-annonce in the app: YouTube embed player in an iframe, OK pause, ◀ ▶ 10 s; a refused video gives way to the next candidate, after the last OK opens the YouTube app |
| `js/screens/search.js` | Recherche: on-screen keyboard (remote digits too), results by type with the match in bold |
| `js/fmt.js` | `KP.fmt`, pure: title without language prefix and year, durations, clock, rating, "arrivé il y a" |
| `js/trailer.js` | `KP.trailer`: trailer candidates, TMDB's first in APL-TV's order (MIT) then the panel's; hand-over to TizenTube or the YouTube app, the fallback of `screens/trailer.js` |
| `js/tmdb.js` | `KP.tmdb`: TMDB with the owner's key (Réglages > Lecture): videos, cast, an actor's titles; answers kept in memory |
| `js/cast.js` | `KP.cast`: the Distribution row shared by the film and series sheets; hidden without a key or a TMDB id |
| `m0.html` | M0 test bench page, kept for measurements on the TV |
| `js/m0.js` | `KP.m0`, throwaway M0 bench (architecture §8): device facts, fr+en sync timing, live `.ts`/`.m3u8` and film playback, picture format, redacted report POSTed to the PC's mock server; "Test réseau" tries page/worker × fetch/XHR |
| `js/m0-net-worker.js` | Worker half of the M0 network test |
| `js/xtream.js` | `KP.xtream`, pure: server candidates, API/stream/timeshift URLs, account parsing (`tzOff`), base64 guide text, slim catalog shapes |
| `js/search.js` | `KP.search`, pure: accent/case-free normalisation, search index rows, ranked substring search |
| `js/lang.js` | `KP.lang`, pure: language of a title from its category name and title prefix, French labels (FR-15); used by the sync and Réglages |
| `js/names.js` | `KP.names`, pure: display name of a panel category (`{name, country}`): type prefix and language tags dropped, genres translated, country kept apart for live (FR-17); the sync stores the cleaned names |
| `js/db.js` | `KP.db`: IndexedDB `kubeplayer` v1 (meta, cats, items, index, favs, resume), atomic catalog write, orphan pruning, resume rule |
| `js/sync-worker.js` | Classic worker (`KP.sync`): auth with https/http fallback; `languages()` offers the languages found in the category lists; `run(account, env, langs)` downloads the chosen languages category by category (2 at a time, whole lists when no language is given or the panel ignores `category_id`), keeps titles by prefix then category, merges same-name categories, writes in one transaction |
| `js/player.js` | `KP.player`: single avplay instance (HTML5 `<video>` off-TV), generation token, 300 ms zap debounce, suspend/restore, stall watchdog, tracks, picture format (`setFit`: auto / bars / fill) |
| `js/keys.js` | `KP.keys`: Tizen key codes, `registerKey`, keyboard stand-ins for Chrome |

## Dependencies
- Internal: `sync-worker.js` loads `xtream.js`, `search.js`, `db.js`, `lang.js`, `names.js`
- External: Tizen TV Web APIs (`webapis.avplay`, `tizen.tvinputdevice`)
