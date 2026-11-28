# Next session pointer
_Updated: 2026-11-28 15:30_

## Where I left off
**2026-11-28: KubePlayer is installed on the mother's TV** (QE55QN77FATXXN, Tizen 9.0, armv7, laptop on her Wi-Fi; build `bc54167`, same `src/` as `235535b`). Signing profile `kubeplayer` = same author certificate + a new distributor certificate holding both DUIDs (LES-20261128-001). Her keys (TMDB, OMDb, OpenSubtitles: the owner's) are typed in. **Her provider's panel was unreachable** (no answer in 20 s from her TV, « serveur injoignable » in another app, LES-20261128-002); the owner contacted the provider. When it is back: check a series fiche and a stream on her TV. The owner's own TV has NOT yet received an install signed with the new distributor certificate: check it at the next install there (backup of the old profile in the user's `SamsungCertificate\_sauvegarde-2026-11-28`). The password in `~/.kubeplayer/certificat.txt` is wrong.

From 2026-11-27: The TV (QE55QN86DBTXXN, 192.168.0.191) runs `235535b`, installed on 2026-11-27 around 20:52. The owner checked on the TV:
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
- Mother's TV: installed 2026-11-28 (memory `mother-tv-install`). Waiting on her provider; every update there needs the laptop on her Wi-Fi: `tizen install -n KubePlayer.wgt -t QE55QN77FATXXN -- <dir>`.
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
When the owner says her provider is back, confirm fiches and playback on the mother's TV; at the next install at home, confirm the owner's TV accepts the new distributor certificate. Otherwise: Ask the owner how the 50-poster rows and The Mosquito Bowl look on the TV, then prepare the mother's install for the weekend.
