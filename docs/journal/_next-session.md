# Next session pointer
_Updated: 2026-12-05 18:15_

## Where I left off
The owner is choosing a new IPTV provider (old panel account ends about 2026-12-10; the provider's new server « NS » does not suit them; VIP+ scored best in « Bench serveurs »). On 2026-12-05 the app was generalised for other panels and gained many remote shortcuts; everything is installed on the owner's TV (QE55QN86DBTXXN, 192.168.0.191) and pushed: `main` = `origin/main` = `abeaca6`, plus this wrap commit (local).

**The owner must run « Synchroniser » once** (rail): the id buckets that speed up search, versions and fiches only exist after a new sync; until then lookups fall back to reading a whole genre. Never measured on the TV after that sync.

The mini player (film in a corner while browsing) was abandoned, measured slower (LES-20261205-003); it sits on local branch `mini-lecteur` (`9a7f22f`), never merged nor pushed. Do not offer it again without a new approach that avoids masking the page.

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN` through `Start-Process` with a 20 s limit (it can hang).

Mother's TV (QE55QN77FATXXN, 192.168.0.46 on her Wi-Fi) runs the `src/` of `8cc79aa` and cannot play on her line: since 2026-11-29 the panel answers her public address with an nginx « 403 Forbidden »; the same account works over 4G and at the owner's home (LES-20261128-002). A new provider may change this. The owner refused a relay through their Mac: do not offer it again.

## Open work
- Branch: `main`, clean after the wrap commit; local branch `mini-lecteur` (abandoned). The remote is PUBLIC: before any push, scan `git log -p origin/main..` and the commit messages for server hosts, credentials (VIP, VIP+, NS accounts were pasted in the session) and personal paths or emails. Push from PowerShell, only when asked.
- Open PRs: none.
- Not yet seen on the TV by the owner: versions window, poster menus, ▶ channel window and ◀ previous channel, saved accounts (shown from two accounts), seek cursor pace (0.7 s rest, 30 s → 5 min ladder: ask whether it suits).
- Subtitles: OpenSubtitles now also searches by IMDb id or title + year; the owner's constant offset is still open (waiting for a film title and permission to use their OpenSubtitles key, search only).
- Left from the review, on purpose (unproven): m3u8-only live, text guide times, a panel ignoring category filters.
- « Bench serveurs »: evening re-test of VIP+ (20 h-23 h) with « Refaire le test »; rebuild with `npm run build` in `tools/server-bench` (ARM64).
- Older items still unchecked on the TV (from 2026-11-29): favourites and Reprendre after the two-DUID certificate install; the film jerks after a long pause (`5eec55e`).

## Active Autopilot
- Goal: none
- Status: —
- Next action: —

## Next concrete step
Have the owner run « Synchroniser », then measure search and Découvrir on the TV with the timing probe (scratchpad `bench-tv2.js` pattern) to confirm the bucket and memo gains.
