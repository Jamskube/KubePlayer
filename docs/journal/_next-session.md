# Next session pointer
_Updated: 2026-11-27 21:05_

## Where I left off
The TV (QE55QN86DBTXXN, 192.168.0.191) runs `235535b`, installed on 2026-11-27 around 20:52. The owner checked on the TV:
- per-film subtitle language: confirmed;
- one Reprendre place per film: confirmed;
- weighted top rows: confirmed.

Not yet checked on the TV:
- moving along a 50-poster row (`235535b`);
- the background sync toast « N nouveaux films » after 6 h (`7ae9aa0`);
- whether The Mosquito Bowl EN now shows.

225 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22, measured at `235535b`). The owner's OpenSubtitles key (consumer `KubePlayerTV`, « Under dev », 100 downloads a day) is entered on the TV and kept in `~/.kubeplayer/cles.txt`.

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN`

## Open work
- Branch: `main`, clean (the wrap is committed). Pushed up to `f69202b` (push of 2026-11-27 ~20:40). `c4feee1`, `235535b` and the wrap commit are not pushed; count them with `git rev-list --count origin/main..HEAD` after a `git fetch` from PowerShell.
  - The remote is PUBLIC: scan the added lines (`git log -p origin/main..`) for server URLs, credentials, keys and `C:\Users\<name>` paths. Push from PowerShell only when the owner asks.
- Open PRs: none.
- Mother's TV, weekend of 2026-11-28/29 (memory `mother-tv-install`):
  1. developer mode on her TV;
  2. `sdb connect`, read her DUID and Tizen version;
  3. the owner makes a NEW distributor certificate with both DUIDs in Certificate Manager, with the SAME author certificate (password in `~/.kubeplayer/certificat.txt`, never shown in the conversation);
  4. repackage and install;
  5. she types her own Xtream credentials;
  6. the TMDB, OMDb and OpenSubtitles keys from `~/.kubeplayer/cles.txt` can be typed on her TV too.
- TV journal: the sink-build trick is in LES-20261127-001. Its helper scripts were in the session scratchpad; rewrite them if needed.
- Offered, not asked yet:
  - a « Voir tout » card at the end of the top and decade rows (the owner said « ça va comme ça pour l'instant »);
  - the weighted rule for the decade rows;
  - a still card during a live cut;
  - HLS for live;
  - a « Résumé indisponible » message;
  - a Chaînes row in Favoris;
  - a key hint on the live banner for the mother.
- Older open questions:
  - the hero kicker « arrivé aujourd'hui »;
  - fake 10/10 titles in the Note sort;
  - a LICENSE;
  - `LES-20261120-001` and `-002` back to `active`.

## Active Autopilot
- Goal: none

## Next concrete step
Ask the owner how the 50-poster rows and The Mosquito Bowl look on the TV, then prepare the mother's install for the weekend.
