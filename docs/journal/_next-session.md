# Next session pointer
_Updated: 2026-11-26 09:00_

## Where I left off
The TV (QE55QN86DBTXXN) runs `14b0821`, installed on 2026-11-25 at 22:25. On 2026-11-26 the owner reported that the evening went smooth, with no cuts and no bugs. That is a report of what they saw, not a count. The build since the last pointer adds:
- avplay buffers (5 s to start; 10 s for live and 15 s for a film after a stall);
- a watchdog that leaves avplay's refills alone;
- reconnects at 2, 5, then 10 s, 6 tries for live and 3 for a film;
- films that follow the panel's redirect;
- « Réserve des films et séries » in Réglages › Lecture;
- a cut journal (Réglages › Journal) and « Coupures » in « Infos du flux ».

210 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22).

## Open work
- Branch: main, tracking `origin/main`
- Remote: https://github.com/Jamskube/KubePlayer (PUBLIC; first push 2026-11-26). Before every push, scan the added lines for server URLs, credentials, keys and personal paths; the first push's history had none.
- Open PRs: none
- To read on the TV when convenient: Réglages › Journal.
  - Do lines say « redirigé » (the provider redirects films)?
  - Do any show an HTTP status?
  - In « Infos du flux », how many « Coupures » are counted over a film?
- Waiting for the journal: a TS / HLS choice for live. It is only worth building if cuts return on Direct.
- Questions still open:
  - `serie.js` shows « Info : marquer comme vu », but the remote has no Info key (LES-20261125-003);
  - remove the hero kicker « arrivé aujourd'hui »?
  - put the fake 10/10 titles after the real ratings in the Note sort?
- User knowledge store: `LES-20261120-001` and `-002` sit in `needs-review` from another session's stale curation (its own note counts 37 and 38 words, under 40). The user has not yet said whether to put them back to `active`.

## Active Autopilot
- Goal: none

## Next concrete step
Ask the user what they want next. The Info-key question for « marquer comme vu » is the oldest open one.
