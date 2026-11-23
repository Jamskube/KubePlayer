# src

## Purpose
Source of the Tizen TV web app, packaged as-is into the `.wgt`. Every file in `js/` is a classic ES2017 script exposing `KP.<name>` (architecture D1), loadable in the page, in a worker (`importScripts`) and in Node tests (`node:vm`).

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `js/xtream.js` | `KP.xtream`, pure: server candidates, API/stream/timeshift URLs, account parsing (`tzOff`), base64 guide text, slim catalog shapes |
| `js/search.js` | `KP.search`, pure: accent/case-free normalisation, search index rows, ranked substring search |
| `js/lang.js` | `KP.lang`, pure: language of a title from its category name and title prefix, French labels (FR-15); not wired into the sync yet |
| `js/names.js` | `KP.names`, pure: display name of a panel category (`{name, country}`): type prefix and language tags dropped, genres translated, country kept apart for live (FR-17); not wired into the UI yet |
| `js/db.js` | `KP.db`: IndexedDB `kubeplayer` v1 (meta, cats, items, index, favs, resume), atomic catalog write, orphan pruning, resume rule |
| `js/sync-worker.js` | Classic worker (`KP.sync`): auth with https/http fallback, the 6 list downloads, grouping by category, one-transaction write |
| `js/player.js` | `KP.player`: single avplay instance (HTML5 `<video>` off-TV), generation token, 300 ms zap debounce, suspend/restore, stall watchdog, tracks, picture format (`setFit`: auto / bars / fill) |
| `js/keys.js` | `KP.keys`: Tizen key codes, `registerKey`, keyboard stand-ins for Chrome |

## Dependencies
- Internal: `sync-worker.js` loads `xtream.js`, `search.js`, `db.js`
- External: Tizen TV Web APIs (`webapis.avplay`, `tizen.tvinputdevice`)
