# Next session pointer
_Updated: 2026-11-26 22:10_

## Where I left off
The TV (QE55QN86DBTXXN, 192.168.0.191) runs `9b27cc4`, installed and launched on 2026-11-26 around 22:05 with the owner in front of it. Nothing installed that evening has been checked on the TV yet. Ask the owner what they saw:
- the Direct preview gesture (OK, OK for full screen, Back): does the picture fit the preview?
- the plainer live banner;
- the Favoris page;
- the profile avatar in the top-left corner (▲ from Recherche, two profiles or more);
- OK held on an episode, a channel, a Reprendre card;
- the next-episode card, which now waits for OK and never starts on its own;
- Réglages › Journal after watching: lines « rechargement », « réparé », « reconnexion » (the playback hardening `88a2b76`, first run on the real TV).

220 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22, measured at `9b27cc4`).

Install recipe (PowerShell):
1. `$env:PATH = "C:\tizen-studio\tools;C:\tizen-studio\tools\ide\bin;" + $env:PATH`
2. `sdb connect 192.168.0.191`
3. Copy `src` to `$env:TEMP\kp-build`.
4. `tizen package -t wgt -s kubeplayer -- <dir>`
5. `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>`
6. `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN`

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
Collect the owner's feedback on the `9b27cc4` install (list above) and fix what they report; then the mother's install at the weekend.
