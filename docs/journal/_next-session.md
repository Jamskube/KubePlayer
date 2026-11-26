# Next session pointer
_Updated: 2026-11-26 16:05_

## Where I left off
The TV (QE55QN86DBTXXN, 192.168.0.191) still runs `14b0821`. It did not answer all day on 2026-11-26, so none of that day's 11 code commits (`992ffe3` → `7e4fa9c`) is installed. The owner said they would be in front of the TV in the evening and say so.

Waiting on the TV:
- OK held instead of the Info key;
- the Direct preview fix;
- the playback hardening (`88a2b76`);
- the Favoris page;
- the plainer live banner;
- the profile avatar in the top-left corner;
- the guide-cache fix;
- no screensaver.

220 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22, measured at `7e4fa9c`).

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN`

After install, ask the owner to:
- repeat the preview gesture on Direct (OK, OK for full screen, Back) and check the picture fits the preview;
- read Réglages › Journal after watching.

## Open work
- Branch: main, clean. Nothing pushed since `760b656` (the local `origin/main` ref, 2026-11-26 10:24, not re-fetched); count with `git rev-list --count origin/main..HEAD`. The remote is PUBLIC: scan the added lines (`git log -p origin/main..`) for server URLs, credentials, keys and `C:\Users\<name>` paths, and push from PowerShell only when the owner asks.
- Open PRs: none.
- Mother's TV, weekend of 2026-11-28/29 (memory `mother-tv-install`):
  1. developer mode on her TV;
  2. `sdb connect`, read her DUID and Tizen version;
  3. the owner makes a NEW distributor certificate with both DUIDs in Certificate Manager, with the SAME author certificate (password in `~/.kubeplayer/certificat.txt`, never shown in the conversation);
  4. repackage and install;
  5. she types her own Xtream credentials.
- Browser dev view of the real account: it needs the relay `node tools/xtream-relay.mjs --port 8790` (LES-20261126-001), the static server (`scratchpad/serve.mjs` on 8781) and, for tests, the mock on 8780. All three die with the Claude Code session.
- Offered, not asked yet:
  - a « Résumé indisponible » message when a fiche's info fails;
  - a Chaînes row in Favoris;
  - a small key hint on the live banner for the mother.
- Older open questions:
  - remove the hero kicker « arrivé aujourd'hui »?
  - put the fake 10/10 titles after the real ratings in the Note sort?
  - add a LICENSE?
  - put `LES-20261120-001` and `-002` back to `active`?

## Active Autopilot
- Goal: none

## Next concrete step
When the owner says they are in front of the TV, `sdb connect 192.168.0.191` and install `7e4fa9c` (or later) with the recipe above.
