# Next session pointer
_Updated: 2026-11-29 14:49_

## Where I left off
The owner's TV (QE55QN86DBTXXN, 192.168.0.191) runs `8cc79aa`, installed on 2026-11-29. `origin/main` is at `8cc79aa` too (pushed on 2026-11-29 after a secret scan). 229 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22, measured at `8cc79aa`).

Three fixes of 2026-11-29:
- genre chips under the EN filter (`3b446e0`): confirmed by the owner on the TV;
- backdrops shown sooner (`8cc79aa`): the owner said « ok ça marche »;
- film moving by jerks after a pause (`5eec55e`): **not confirmed**. Test: pause a film over 5 minutes, resume; « Chargement… » for a few seconds, then smooth playback. If jerks return, the TV journal holds a « saccades » line (read it with the sink build, LES-20261127-001).

Mother's TV (QE55QN77FATXXN) runs `bc54167` and cannot play: her home line reaches no IPTV panel (hers or the owner's), while 4G does (LES-20261128-002). Same ISP as the owner. The owner will look on site: note her public address before and after a long box power-off, and check the box's firewall, parental control and security options. The owner refused a relay through their Mac (memory `mother-tv-install`): do not offer it again.

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN`

## Open work
- Branch: `main`, clean once the wrap is committed. The wrap commit is not pushed; count with `git rev-list --count origin/main..HEAD` after a `git fetch` from PowerShell.
  - The remote is PUBLIC: scan the added lines (`git log -p origin/main..`) for server URLs, credentials, keys and `C:\Users\<name>` paths. Push from PowerShell only when the owner asks.
- Open PRs: none.
- Not yet checked on the owner's TV:
  - favourites and Reprendre still there after the install signed with the new distributor certificate (the install itself went through);
  - moving along a 50-poster row (`235535b`);
  - the background sync toast « N nouveaux films » after 6 h (`7ae9aa0`);
  - whether The Mosquito Bowl EN shows.
- Mother's TV: every update there needs the laptop on her Wi-Fi (`-t QE55QN77FATXXN`). The password in `~/.kubeplayer/certificat.txt` is wrong (LES-20261128-001 gives the route without it).
- Browser checks: the automated browser's profile on `localhost:8781` is a mock account with a dead TMDB key (LES-20261129-001). Helper scripts were in the session scratchpad; rewrite them if needed.
- Possible further gains on backdrops, not asked: a shorter `INFO_MS`; keeping the series list's `backdrop_path` at sync.
- Offered, not asked yet:
  - a « Voir tout » card at the end of the top and decade rows;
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
Ask the owner whether a film resumed after a pause of over 5 minutes now plays smoothly, and whether favourites and Reprendre are still on their TV.
