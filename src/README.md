# src

## Purpose
Source of the Tizen TV web app, packaged as-is into the `.wgt`. Every file in `js/` is a classic ES2017 script exposing `KP.<name>` (architecture D1), loadable in the page, in a worker (`importScripts`) and in Node tests (`node:vm`).

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `config.xml` | Tizen manifest: app id `KubPlay001.KubePlayer`, TV privileges (internet, avplay, productinfo, inputdevice), CSP (architecture §6) |
| `index.html`, `icon.png` | M0 test bench page and app icon; the page is replaced by the real app after M0 |
| `js/m0.js` | `KP.m0`, throwaway M0 bench (architecture §8): device facts, fr+en sync timing, live `.ts`/`.m3u8` and film playback, picture format, redacted report POSTed to the PC's mock server; "Test réseau" tries page/worker × fetch/XHR |
| `js/m0-net-worker.js` | Worker half of the M0 network test |
| `js/xtream.js` | `KP.xtream`, pure: server candidates, API/stream/timeshift URLs, account parsing (`tzOff`), base64 guide text, slim catalog shapes |
| `js/search.js` | `KP.search`, pure: accent/case-free normalisation, search index rows, ranked substring search |
| `js/lang.js` | `KP.lang`, pure: language of a title from its category name and title prefix, French labels (FR-15); used by the sync |
| `js/names.js` | `KP.names`, pure: display name of a panel category (`{name, country}`): type prefix and language tags dropped, genres translated, country kept apart for live (FR-17); the sync stores the cleaned names |
| `js/db.js` | `KP.db`: IndexedDB `kubeplayer` v1 (meta, cats, items, index, favs, resume), atomic catalog write, orphan pruning, resume rule |
| `js/sync-worker.js` | Classic worker (`KP.sync`): auth with https/http fallback; `languages()` offers the languages found in the category lists; `run(account, env, langs)` downloads the chosen languages category by category (2 at a time, whole lists when no language is given or the panel ignores `category_id`), keeps titles by prefix then category, merges same-name categories, writes in one transaction |
| `js/player.js` | `KP.player`: single avplay instance (HTML5 `<video>` off-TV), generation token, 300 ms zap debounce, suspend/restore, stall watchdog, tracks, picture format (`setFit`: auto / bars / fill) |
| `js/keys.js` | `KP.keys`: Tizen key codes, `registerKey`, keyboard stand-ins for Chrome |

## Dependencies
- Internal: `sync-worker.js` loads `xtream.js`, `search.js`, `db.js`, `lang.js`, `names.js`
- External: Tizen TV Web APIs (`webapis.avplay`, `tizen.tvinputdevice`)
