# research

## Purpose
Study of existing IPTV players before designing KubePlayer. `clones/` (open-source Tizen apps, shallow clones) and `samples/` (commercial packages) are git-ignored third-party material: read-only, never executed.

Survey date: 2026-11-23. Clones are `--depth 1` of the default branch on that date.

## Open-source Tizen apps (source: Apps2Samsung/tizen-community-packages, IPTV section)

| Repo | Stack | Playback | Live/VOD/Series | License | Verdict |
|---|---|---|---|---|---|
| OpenIPTV | React 19 + TS + Vite | avplay (hls.js off-TV) | Y/Y/Y + timeshift | MIT | Best engineering reference |
| chouette-tv | Vanilla ES5 | avplay (hls.js fallback) | Y/Y/Y | MIT | Closest to a vanilla stack, Tizen 2.3+ |
| APL-TV | Vanilla ES5 + helper service | avplay | Y/Y/Y + timeshift, xmltv | MIT | Rich, huge; study selectively |
| nyx-tv | SolidJS + TS, Web Worker | avplay | Y/Y/Y | MIT | Large catalogs + focus engine |
| opencream-tv | Vanilla ES5 | avplay | Y/Y/Y | GPL-3.0 | Small; read only, do not copy |
| xtivio-iptv, VortixTV, streamvault | various | mixed | Y/Y/Y | GPL/MIT | Too big or needs a backend |
| IPTV-Tizen-TV, TVapp, hackTV | vanilla | hls.js / avplay | partial | none | Skip (no license or obsolete) |
| en-tvplayer, VexonTV, sky-iptv-tizen | vanilla/Preact | avplay/shaka | live or M3U only | MIT | Skip |

No source in repo: floh-iptv, Lumio-IPTV, tizen-iptv-player. ottplay-foss loads remote JS over HTTP: do not study. dearbulut/tizen-xtream-iptv: 404.
aquaplay-samsung has no source but publishes its unencrypted `.wgt` in GitHub releases (freeware, all rights reserved: read only). v1.0.53 is unpacked in `samples/aquaplay-tizen/` (sha256 0daacb78...3e88). It has no trailer feature: no `trailer` or `youtube` string in its code (checked 2026-11-24).

### What to read, by topic
- Xtream client: `clones/OpenIPTV/src/services/xtream.ts` (stream URL with `encodeURIComponent` ~l.312, parallel category fetch ~l.291, `get_short_epg` ~l.563); `clones/chouette-tv/app/js/xtream.js` (all list actions ~l.325-380, `get_vod_info`/`get_series_info` ~l.458/483).
- avplay lifecycle: `clones/OpenIPTV/src/services/player.ts` (`<object type="application/avplayer">` ~l.227, open/prepare ~l.543-592, suspend/restore on hide ~l.754-787, frozen-stream watchdog ~l.178).
- Audio/subtitle tracks: `clones/chouette-tv/app/js/player.js` (~l.498, ~l.565); `clones/APL-TV/app/js/player.js` (~l.535).
- App hidden: `clones/chouette-tv/app/js/boot.js:372` (save resume position, flush storage, suspend).
- Large catalogs: `clones/nyx-tv/src/data/worker.ts` + `store.ts` (Web Worker + IndexedDB; localStorage is ~5 MB).
- Remote navigation: `clones/nyx-tv/src/app/focus.tsx` (index-based, no `getBoundingClientRect`); `clones/APL-TV/app/js/nav.js` (screen stack, key-repeat debounce).
- Demo mode: `clones/opencream-tv/app/js/xtream.js` ~l.340-410 (built-in mock Xtream server; GPL, idea only).

### Pitfalls seen handled in code
- Suspend (not pause) the decoder when the app is hidden, restore on show.
- avplay needs `<object type="application/avplayer">`; a CSP with `object-src 'none'` gives sound without picture (`clones/OpenIPTV/public/config.xml`).
- Declaring a CSP switches WARP to CSP mode: `<access origin="*">` stops governing the network, restate `connect-src`/`media-src`/`img-src`.
- Packaged apps are not subject to mixed-content blocking: HTTP Xtream servers work.
- `get_*_streams` payloads are huge: long timeouts, worker, IndexedDB, lazy per-category loading.
- Privileges declared by the best apps: `tizen.org/privilege/internet`, `developer.samsung.com/privilege/network.public`, `developer.samsung.com/privilege/avplay`, `tizen.org/privilege/tv.inputdevice`, `tizen.org/privilege/tv.audio`.

## Commercial packages (`samples/`)
All files start with `PK`; SHA-256 recorded at download (APKMirror hashes matched the published ones).

| App | Tizen version | Package | Source |
|---|---|---|---|
| Smart IPTV | Store + vendor USB package | `samples/smart-iptv-tizen/siptv_tizen.zip` (2019, contains a squashfs `.tmg`) + Android 1.9.3 | siptv.eu |
| IBO Player | Store | Android 230.2 | iboplayer.com |
| IBO Player Pro | Store | Android 4.7 | iboproapp.com |
| IPTV Smarters Pro | Store (server-configured) | Android 3.1.5.1 | APKMirror |
| Hot Player | Smart-TV versions | Android 2.2.6 | apk.hotplayer.app |
| Bay IPTV | Store | Android 1.1.30 | bayip.tv |
| TiviMate | none | Android 5.3.2 | APKMirror |
| OTT Navigator | none | Android 1.6.9.4 (2023) | APKMirror |

Not obtained: Flix IPTV (403), Duplex Play (404), Net IPTV / XCIPTV / Set IPTV (domains now sell IPTV subscriptions or unverified reseller), Purple Player (parked), SS IPTV (no link). Store `.wgt` files cannot be downloaded off-TV.

## Static analysis of commercial packages (2026-11-23)

Static only: nothing was executed. "Present" means a string exists in the package, not that the code path runs.

### Smart IPTV, Tizen package (`samples/smart-iptv-tizen/`)
- `siptv_tizen.zip` holds `userwidget/SmartIPTV.tmg`, a squashfs image, unpacked to `samples/smart-iptv-tizen/unpacked/` with `unsquashfs` (WSL).
- All code and pages (`*.spm`) are encrypted with Samsung widget encryption (high entropy, shared prefixes). Not decrypted: breaking that protection is out of scope.
- Plain-text observations: `config.xml` version 3.0.99, `required_version="2.3"`, `<access origin="*">`. It declares the avplay, tv.inputdevice, productinfo, filesystem, tv.channel, tv.window, billing and sso.partner privileges. The file names show jQuery, one HTML page per screen (channels, fullscreen, archive/catch-up, settings, payment, paymentwall) and the legacy Samsung SEF player (`sefPlayer.js`, `videoplayer_sef.js`). This is a 2019 Orsay-to-Tizen-era design.

### IPTV Smarters Pro 3.1.5.1, Android (`samples/iptv-smarters-pro-android/strings/`)
- JADX is not configured for REA, so I did not decompile. Printable strings from `classes*.dex` were dumped with `scratchpad/smarters_strings.py`.
- Xtream: `player_api.php` with `get_live_categories`, `get_live_streams`, `get_vod_categories`, `get_vod_streams`, `get_vod_info`, `get_series_categories`, `get_series`, `get_series_info`. It also uses `xmltv.php` for the EPG, the paths `/live/`, `/movie/`, `/series/` and `/timeshift/`, and the fields `container_extension`, `stream_icon`, `epg_channel_id`, `tv_archive`/`tv_archive_duration` and `direct_source`.
- Two playback engines are present: ExoPlayer and IJKPlayer (FFmpeg-based) as a fallback.
- It caches everything locally (Realm + SQLite tables): `iptv_live_streams`, `iptv_vod_streams`, `epg`, `iptv_favourites`, `iptv_resume_player`, `iptv_*_recent_watch`, `iptv_password_table` (parental lock) and `multi_user`. So the design is to download once, then browse offline.
- Vendor and third-party endpoints present: `api-android.whmcssmarters.com`, `users.iptvsmarters.com` (account/cart), TMDB API, AdMob, Facebook Audience Network (`assets/audience_network.dex`, a bundled dex loaded at runtime) and Firebase analytics.
- Red flags (presence only): `http://51.75.16.104/upgrade.php`, an update endpoint over plain HTTP on a raw IP. Bundled OpenVPN binaries.

## Rule
Read and learn from everything here; copy code only from MIT repos, with attribution. GPL, unlicensed and commercial code: ideas only.
