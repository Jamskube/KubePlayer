# Next session pointer
_Updated: 2026-11-24 21:40_

## Where I left off
The user found the app slow on the TV, so I did a reactivity pass (`5ca86df`):
- no `backdrop-filter` on `.glass`;
- no focus sheen;
- no masks on the big scrolling containers;
- hidden backdrop layers leave the render;
- `img.decode()` before a backdrop is shown;
- the home hero updates 200 ms after the last key;
- TMDB posters at `w342`/`w185`.

Next, the home rows under the hero drive the backdrop (`708adf0`). Checked in Chrome against the user's data; 183 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22). **None of this is measured on the TV yet.** The figures in the 2026-11-24 journal come from Playwright Chromium on the PC.

## Open work
- Branch: main (clean after the wrap commit)
- Open PRs: none (no remote; commit locally only)
- Open questions to the owner:
  - remove the hero kicker « arrivé aujourd'hui »?
  - put the fake 10/10 titles after the real ratings in the Note sort?
- Not applied until the TV is measured: the screens' entry animation (`.kp-in`) and the drop shadow under the focused poster.
- Still to check on the TV: the audio and subtitle language names, and the errlog.

## Active Autopilot
- Goal: none

## Next concrete step
Package `src/` with the `kubeplayer` profile and install it on QE55QN86DBTXXN (steps in AGENTS.md). Then ask the user where it is still slow, by screen: home, grid, a held arrow, opening a fiche.
