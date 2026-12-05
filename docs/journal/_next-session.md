# Next session pointer
_Updated: 2026-12-05 16:40_

## Where I left off
The owner is choosing a new IPTV provider: their old panel account ends about 2026-12-10, and the provider's new server (« NS » below) does not suit them. On 2026-12-05 the app was generalised for other panels (app-owned film/series categories, live by country, title matching without TMDB ids, throttling waits, manual « Synchroniser ») and « Bench serveurs » was built: a Tauri app installed on the PC (Start menu), source in `tools/server-bench/`.

**Nothing of 2026-12-05 is on the owner's TV.** The TV (QE55QN86DBTXXN, 192.168.0.191) was off from mid-afternoon; it still runs `8cc79aa`. After installing, the owner must run « Synchroniser » (rail): the new categories need a sync. `origin/main` is at `8cc79aa`: today's 11 commits are local, not pushed.

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run` can hang: skip it, or start it with a 20 s timeout.

Mother's TV (QE55QN77FATXXN, 192.168.0.46 on her Wi-Fi) runs the `src/` of `8cc79aa` and cannot play on her line: since 2026-11-29 the panel answers her public address with an nginx « 403 Forbidden »; the same account works over 4G and at the owner's home (LES-20261128-002). The owner considers a CyberGhost VPN (needs a VPN router; test first with the VPN app on the laptop on her Wi-Fi). The owner refused a relay through their Mac: do not offer it again. A new provider may change this.

## Open work
- Branch: `main`, 1 uncommitted file before the wrap commit (this pointer, folded in). Not pushed. The remote is PUBLIC: before any push, scan `git log -p origin/main..` for server URLs, credentials (VIP, VIP+, NS accounts were pasted in the session) and `C:\Users\<name>` paths. Push from PowerShell, only when asked.
- Open PRs: none.
- To check on the owner's TV once installed: app categories and one card per work; « Pays des chaînes » with Belgian channels present; the « Synchroniser » rail entry; the 429/503 countdown; the 65 MB whole-list parse of VIP+ on the TV (never measured).
- Subtitles (open since the NS switch): constant offset and fewer OpenSubtitles results than on the old panel. Waiting for the owner: a film title, and permission to use their OpenSubtitles key from `~/.kubeplayer/cles.txt` (search only). Possible lead: OpenSubtitles moviehash (needs the stream before playback; one connection).
- Bench: evening re-test of VIP+ (20 h–23 h) with « Refaire le test »; VIP and NS cannot be measured from the PC. Rebuild the installer with `npm run build` in `tools/server-bench` (ARM64; an x64 PC needs `--target x86_64-pc-windows-msvc`).
- Generalisation left: top/decade rows and TMDB genre widening for panels without list `tmdb`; busy-wait in browsing requests (`A.info`, EPG); a clear message for odd auth statuses (NS 520).
- Older items still unchecked on the TV (from 2026-11-29): favourites and Reprendre after the two-DUID certificate install; the film jerks after a long pause (`5eec55e`).

## Active Autopilot
- Goal: none
- Status: —
- Next action: —

## Next concrete step
Install `main` on the owner's TV when it is on, run « Synchroniser », and check the new categories and the Belgian channels with the owner.
