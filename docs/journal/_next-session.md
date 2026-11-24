# Next session pointer
_Updated: 2026-11-25 00:10_

## Where I left off
On the evening of 2026-11-24, the user tested the app on the TV and asked for a series of fixes and features. All of it is committed on `main` and installed on the TV (QE55QN86DBTXXN):
- subtitle cues normalized for Tizen 9 (`\r\u0000`, `<br>`, empty lines);
- one « Audio et sous-titres » button with a look editor and a live preview;
- Options reduced to Lecture, Image and Minuterie;
- no subtitles on live;
- the skip intro button follows the banner;
- Replay day by day from Direct;
- punctuation, « Tout effacer » and actors in search;
- full synopsis windows and episode summaries (from TMDB in French, since the panel gives none).

192 tests pass (`node --test "test/*.test.mjs"`, Windows, Node 22). The user's last photos show the `4fa45f3` build on the TV, with its Sous-titres button. Nobody has reported on Replay (`5242303`) on the TV. `02097b8` (Audio et sous-titres), search (`bc8203b`) and synopses (`0e9043a`) were checked only in Playwright against the mock.

## Open work
- Branch: main (clean after the wrap commit)
- Open PRs: none (no remote; commit locally only)
- Question asked and not yet answered: `serie.js` still shows « Info : marquer comme vu », but the owner's remote has no Info key (LES-20261125-003). Should this action get a button on the fiche?
- Older open questions: remove the hero kicker « arrivé aujourd'hui »? Put the fake 10/10 titles after the real ratings in the Note sort?
- Still to check on the TV:
  - the fonts offered in Apparence (`KP.subStyle.fonts()` measures them on a canvas);
  - the audio track names;
  - one TMDB request per letter in the actor search;
  - the speed per screen after the reactivity pass.
- Dev servers from this session (static 8781, relay 8790, mock 8780 with `--video`) die with the session. The mock needs a restart to serve the new synopses.

## Active Autopilot
- Goal: none

## Next concrete step
Ask the user what they saw on the TV: the Audio et sous-titres panel, Replay from Direct, actor search, full synopses. Fix what they report, and give « marquer comme vu » a key the remote really has.
