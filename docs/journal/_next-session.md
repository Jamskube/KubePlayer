# Next session pointer
_Updated: 2026-12-08 00:15_

## Where I left off
On 2026-12-07 a second « Synchroniser » was refused at 100 % on the owner's TV (« enregistrement du catalogue impossible sur le téléviseur »). Cause measured on the TV: it grants the app 80 MiB of storage, the three-language catalogue weighs about 40, and the write needed room for the old and the new one together (`QuotaExceededError`). `KP.db.writeCatalog` now clears the old catalogue in a transaction of its own when that happens. The fix is installed on the owner's TV (QE55QN86DBTXXN, 192.168.0.191) and the owner saw it work. **It is not committed**: the TV runs the working tree, `HEAD` is `bbacc6f`.

The owner is still choosing a new IPTV provider (old panel account ends about 2026-12-10; VIP+ scored best in « Bench serveurs »).

The mini player was abandoned, measured slower (LES-20261205-003); local branch `mini-lecteur` (`9a7f22f`), never merged nor pushed. Do not offer it again without a new approach that avoids masking the page.

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN` through `Start-Process` with a 20 s limit (it can hang; it returned in time on all four launches of 2026-12-07).

Mother's TV (QE55QN77FATXXN, 192.168.0.46 on her Wi-Fi) runs the `src/` of `8cc79aa`, without this fix, and cannot play on her line: since 2026-11-29 the panel answers her public address with an nginx « 403 Forbidden » (LES-20261128-002). A new provider may change this. The owner refused a relay through their Mac: do not offer it again.

## Open work
- Branch: `main`, 11 uncommitted paths. Code: `src/js/db.js`, `src/js/sync-worker.js`, `test/db.test.mjs`, `test/sync.test.mjs`, `src/README.md`, `test/README.md`. Wrap: `docs/journal/2026-12-07.md`, `docs/journal/_next-session.md`, `docs/agent-knowledge/index.md`, `docs/agent-knowledge/records/LES-20261127-001.md`, `docs/agent-knowledge/records/LES-20261207-001.md`.
- `main` and `origin/main` are both at `bbacc6f` by the local refs; no `fetch` was run on 2026-12-07. The remote is PUBLIC: before any push, scan `git log -p origin/main..` and the commit messages for server hosts, credentials and personal paths or emails. Push from PowerShell, only when asked.
- Open PRs: none (`gh pr list` returned nothing).
- Tests: `node --test "test/*.test.mjs"` from the repo root, 269 pass on the working tree (Windows, Node 22).
- Storage ceiling (LES-20261207-001): a catalogue that exceeds 80 MiB on its own is still refused, and by then the old one is cleared. The id buckets are 15 MB of the 40: shrink them first if a catalogue comes close.
- Other write failures are still not written to the TV's error journal (`sync-worker.js` keeps only a sentence).
- Not yet seen on the TV by the owner: versions window, poster menus, ▶ channel window and ◀ previous channel, saved accounts, seek cursor pace (0.7 s rest, 30 s → 5 min ladder: ask whether it suits).
- Subtitles: the owner's constant offset is still open (waiting for a film title and permission to use their OpenSubtitles key, search only).
- Left from the review, on purpose (unproven): m3u8-only live, text guide times, a panel ignoring category filters.
- « Bench serveurs »: evening re-test of VIP+ (20 h-23 h) with « Refaire le test »; rebuild with `npm run build` in `tools/server-bench` (ARM64).
- Older items still unchecked on the TV (from 2026-11-29): favourites and Reprendre after the two-DUID certificate install; the film jerks after a long pause (`5eec55e`).

## Active Autopilot
- Goal: none
- Status: —
- Next action: —

## Next concrete step
Commit the catalogue-write fix and the wrap files (`/commit --local`), then measure search and Découvrir on the TV with a timing probe: the id buckets exist since the sync of 2026-12-06 (1 024 bucket keys counted on 2026-12-07) and their gain was never measured.
