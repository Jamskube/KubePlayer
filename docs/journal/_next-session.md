# Next session pointer
_Updated: 2026-11-25 14:36_

## Where I left off
Everything from 2026-11-25 is committed on `main`, and none of it is installed on the TV (QE55QN86DBTXXN) yet. The user said they would install it later. In the build since the last install:
- the minimal player banner;
- sharper backdrops and episode pictures;
- the second reactivity pass;
- « À voir » and Découvrir;
- watched films stepping out of the lead;
- the new logo as icon and login logo;
- stable layers and a marquee that stops;
- channel logos without their name around them;
- « Changer de profil » on the rail, folded or not;
- the Découvrir empty state centred.

200 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22). The smoothness figures in `docs/journal/2026-11-25.md` are from desktop Chromium at CPU ×6, not from the TV.

## Open work
- Branch: main (clean after the wrap commit)
- Open PRs: none (no remote; commit locally only)
- To check on the TV after installing:
  - smoothness on Accueil, the grid and a fiche;
  - whether the launcher keeps the rounded graphite tile of `src/icon.png` or crops it;
  - Réglages › À propos › Écran, to read the screen size and density;
  - Découvrir with the user's real watch history.
- Questions still open from 2026-11-24:
  - `serie.js` shows « Info : marquer comme vu », but the remote has no Info key (LES-20261125-003);
  - remove the hero kicker « arrivé aujourd'hui »?
  - put the fake 10/10 titles after the real ratings in the Note sort?
- User knowledge store: another session's curation set `LES-20261120-001` and `-002` to `needs-review` for Rules it counted at 37 and 38 words, under the 40 limit. Both should go back to `active` once the user agrees.
- Dev servers from this session die with it: static 8781, relay 8790, mock 8780 with `--video`.

## Active Autopilot
- Goal: none

## Next concrete step
Package and install on the TV (AGENTS.md › Setup commands, profile `kubeplayer`). Then ask the user what they see on smoothness, the icon and the screen density.
