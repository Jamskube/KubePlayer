# Next session pointer
_Updated: 2026-11-23 22:10_

## Where I left off
The real app is built: every screen plus the trailer relay. It was then reworked after `/impeccable critique` (23/40, snapshot in `.impeccable/critique/`), and every critique item is done:
- featured title that stops on a key;
- next episode (FR-4);
- rail labels;
- "Reprendre" under the featured title;
- poster backdrop fade;
- exit confirmation;
- chips that open while browsing;
- channel number typing;
- visible favourite key;
- EPG timeline;
- 5-step type scale;
- fewer counts and badges;
- viewer-friendly errors.

All of it was checked in the browser against the mock panel only. The TV still runs the `kp-debug` diagnostic build. Nothing has been committed since `0e36ae5`. 51 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22).

## Open work
- Branch: main (about 30 uncommitted paths: the whole app, PRODUCT.md, DESIGN.md, `.impeccable/`, `tools/trailer-relay/`, plus the `src/index.html` → `src/m0.html` rename)
- Open PRs: none (no remote)
- Open questions to the owner:
  - TMDB fallback for trailers refused with error 150;
  - add the trailer requirement to the PRD.
- To check on the TV:
  - the CSS `blur(8px)` on the poster backdrop: if the home screen stutters, keep the mask only;
  - whether the provider's channel `num` is global, since typed numbers search every category;
  - the next-episode card;
  - the « Quitter » dialog.

## Active Autopilot
- Goal: none

## Next concrete step
Rebuild `kp-build` from `src/` (minus READMEs), package it with the `kubeplayer` profile, install it on QE55QN86DBTXXN over the `kp-debug` build (deploy steps in AGENTS.md) and check the points above. Then commit, after asking.
