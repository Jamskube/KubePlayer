# Orchestration: Liquid Glass polish (DesignKit macOS 27)

Base: `main` at the commit that adds this contract.
Owner's request (2026-11-24): a polish pass over the whole app with what is worth taking from `G:\DesignKit`, mainly the macOS 27 Liquid Glass. The owner validated every block of the comparison page (https://claude.ai/artifact/M4dpq4LfaTw9DZQH4RVKV2, local copy `docs/design/liquid-glass-reference.html`, open it in Chrome) and asked to go further. That page and the recipes below are the visual reference.

## Goal
Every screen uses the new glass recipes, controls and motion, checked in headless Chromium at 1920×1080 against `tools/mock-xtream.mjs`, with remote keys only, French UI text, inside the AGENTS.md constraints.

## Non-goals
- New features, settings or data keys (only presentation, plus the helpers below).
- SF Pro or any font file; light theme; mouse pointers; window chrome.
- SVG filters, refraction or any `backdrop-filter` beyond the rule below.
- Testing on the TV (owner away): browser proof only, TV checks listed for later.

## TV rules (from architecture §8bis, restated)
- `backdrop-filter` on at most 2 fixed elements per screen (the rail and the clock), never animated, never above video. Blur stays 28px.
- Animate `transform` and `opacity` only. Multi-layer `box-shadow` is never animated: a focus change may swap it, not transition it.
- Infinite animations (skeleton sweep, live dot, marquee) run only while visible and stop when the element leaves the screen.
- No `inset`, `aspect-ratio`, `linear()`, `:has()`, container queries or `gap` on non-flex/grid in `src/` CSS (floor Chromium M85).
- `prefers-reduced-motion` is not reported by Tizen; no need to handle it.

## Glass recipes (reference values, TV pixels)
- `.glass` (rail, clock, login card, notifications): background `linear-gradient(180deg,rgba(255,255,255,.10),rgba(255,255,255,.03)), rgba(28,29,36,.40)`; `backdrop-filter: blur(28px) saturate(1.6)`; shadows `inset 0 1px .5px rgba(255,255,255,.55), inset 0 -1px 1.5px -.5px rgba(255,255,255,.28), inset 0 8px 12px -8px rgba(255,255,255,.22), inset 0 -8px 12px -8px rgba(255,255,255,.14), inset 0 0 0 1px rgba(255,255,255,.07), 0 0 0 .5px rgba(0,0,0,.55), 0 18px 48px rgba(0,0,0,.45)`.
- `.glass-video` (anything above video): same rims, no blur, base `rgba(16,17,22,.55)`.
- `.glass-menu` (dialogs, menus, track pickers, panels): base `rgba(38,39,46,.94)`, rims `inset 0 1px .5px rgba(255,255,255,.45), inset 0 8px 16px -8px rgba(255,255,255,.16), inset 0 0 0 1px rgba(255,255,255,.10), 0 0 0 .5px rgba(0,0,0,.8), 0 24px 80px rgba(0,0,0,.55)`.
- Focus stays white with a glass lip: `linear-gradient(180deg,#fff,#e9eaf1)` plus `inset 0 -2px 3px rgba(0,0,0,.08), inset 0 1px 0 #fff`.

## Phase A: foundation (one builder, merged before phase B)
Allowed: `src/css/app.css` lines 1-28 (base, `.glass`, `.btn`, focus, `#toast`, `.quit*`) and the rail rules (`.rail`, `.rail-veil`, `.ri`, `.rl`); new `src/css/glass.css` (loaded right after `app.css`); `src/js/app.js` (toast, ask, rail, clock, show/push transitions, key release); `src/js/keys.js`; new `src/js/ui.js` (`KP.ui`); new `test/ui.test.mjs`; `src/index.html` (the two new tags only).

Deliverables, all in `glass.css` unless said:
1. Tokens on `:root`: `--ease: cubic-bezier(.2,0,0,1)`, `--spring: cubic-bezier(.3,1.25,.5,1)`, `--t-fast: .15s`, `--t-mid: .25s`. Phase B uses them.
2. `.glass`, `.glass-video`, `.glass-menu` and the new focus lip, applied to the rail, the clock, `.btn.focus`, `.opt.focus`, the `ask()` dialog (`.quit-box` becomes glass-menu).
3. Notification toast: `KP.app.toast(msg)` keeps working; `KP.app.toast(msg, { title, icon })` shows the macOS notification card (icon tile, bold title, « maintenant », message) top right in `.glass`, sliding in with transform. Without a title it shows the same card with the message only.
4. Screen enter: a pushed or shown screen fades in from `scale(.985)` / opacity 0 over `--t-mid`; Back plays the reverse on the leaving screen only if it costs no extra frame of work (otherwise skip it and say so).
5. Rail: a single focus puck (one element) slides between rail items with `transform` on `--spring`, instead of each item painting its own focus.
6. CSS primitives with a `KP.ui` helper when they need JS:
   - `.kp-switch` (+ `.on`): track 80×36, pill thumb 47×30, green `#30d158` when on.
   - `.kp-seg` > `.kp-seg-thumb` + `.kp-seg-item` (+ `.on`); `KP.ui.seg(el, index)` sizes the thumb once and moves it with `translateX`.
   - `.kp-prog` > `i`: pill track `rgba(255,255,255,.14)` with a `.5px` ring, fill scaled with `scaleX`; `KP.ui.prog(el, ratio)`.
   - `.kp-slider.center`: ticks, a centre mark, a glass knob; `KP.ui.slider(el, value, min, max)`.
   - `.kp-skel`: grey shape with a sweeping sheen.
   - `.kp-empty`: symbol in a glass circle, title, one line of help.
   - `.kp-marquee`: `KP.ui.marquee(el, on)` scrolls the text only when it overflows, after a 0.8 s pause, and stops when `on` is false.
   - `.kp-hold`: `KP.ui.hold(el, ms, done)` fills while OK is held, rolls back on release; needs key release from `keys.js`/`app.js` (a `release` action or equivalent; on Tizen, OK held sends repeated keydown then one keyup).
   - `.kp-pin` slots: round slots, current slot ringed, filled dot pops in.
   - `.kp-live`: « EN DIRECT » red dot breathing with opacity.
   - `.kp-sheen`: on `.focus`, a light band crosses the element once (pseudo-element, transform), for posters.
   - `.kp-edge`: soft top fade (gradient only) to lay under a page title over a scrolling grid.
7. Tests in `test/ui.test.mjs` for the pure parts of `KP.ui` (thumb geometry, slider maths, marquee overflow decision, hold progress and cancel).

## Phase B: three builders in parallel (after A is merged)
Each builder may override in its zone CSS file and edit only the `app.css` sections named for it. `glass.css`, `ui.js`, `app.js`, `keys.js` and the other sections are FORBIDDEN (ask the coordinator for a foundation change instead).

| Builder | Allowed paths | Work |
|---|---|---|
| catalog | `src/js/screens/{home,catalog,film,serie,actor,search}.js`, `src/js/cast.js`, `src/js/catalog-*.js`, `src/css/catalog.css`, `app.css` sections Accueil (except rail rules), Fiches film et série, Distribution, Films et Séries, Recherche; `test/catalog-*.test.mjs` | Poster focus: lift, soft shadow and `.kp-sheen`; resume bars as `.kp-prog`; `.kp-skel` while posters and rows load; `.kp-marquee` on the focused poster's long title; `.kp-edge` under titles of scrolling grids; `.kp-empty` for empty favourites, empty search, empty category; sort and filters as `.kp-seg` where 2 to 4 choices; ambient tint on the film and series sheets from the poster's colour (sample once in a tiny canvas; if the canvas is tainted or fails, keep today's halos; never block display); ratings (IMDb, Rotten Tomatoes, Metacritic) as small glass chips |
| playback | `src/js/screens/{watch,live,guide,trailer}.js`, `src/js/player*.js`, `src/js/live-*.js`, `src/css/player.css`, `src/css/live.css`, `app.css` sections Direct, Lecteur, Bande-annonce, Épisode suivant; `test/player-*.test.mjs`, `test/live-*.test.mjs` | OSD buttons and clock as `.glass-video`; seek bar as the 14px pill with glass knob; audio, subtitle and quality pickers and the side panel as `.glass-menu`; subtitle offset as `.kp-slider.center`; next-episode card in `.glass-menu` (opaque, as before); `.kp-live` on live channels and the guide's current programme; guide now-line and focused cell in glass; reminders through `toast(msg, { title: 'Rappel', icon })`; mini-guide over video in `.glass-video` |
| system | `src/js/screens/{settings,services,profiles,login,langs}.js`, `src/js/sys-*.js`, `src/js/profiles.js`, `src/css/{system,profiles,services}.css`, `app.css` sections Connexion, Langues synchro réglages, Réglages; `test/sys-*.test.mjs`, `test/profiles.test.mjs` | Yes/no settings as `.kp-switch`; settings with 2 to 4 choices as `.kp-seg`; PIN pad with `.kp-pin` slots; `.kp-hold` (1.2 s) for delete profile, forget account and restore backup; login card and sync screen in the new `.glass`; « Qui regarde ? » avatars with focus lift; expiry and error messages through the new toast |

## Acceptance
- Remote keys only (arrows, OK, Back, colour keys); visible focus everywhere; French text.
- `node --test "test/*.test.mjs"` passes; new pure logic has a test.
- ES2017 classic scripts; CSS floor M85; TV rules above.
- Each builder's screenshots before and after for every screen it touched, plus a list of TV checks (smoothness of the sheen, the puck and the skeletons; blur cost of the clock).

## Evidence required per builder
Branch and commits; `git diff main..<branch> --stat`; test output; screenshots (own headless Chromium through playwright-core, own static port, own mock port); what was not done and why; TV checks; README rows to add; `lesson_candidates`.

## Applicable knowledge
- LES-20260827-004: content with backticks, backslashes or `$(` goes through a `.mjs` script written with Write, never a bash heredoc or `node -e`.
- LES-20260921-001: after Write, check the file does not end with a stray `</content>` line.
- LES-20261123-008: `text-overflow: ellipsis` on a block element, not on a flex container.
- LES-20260924-002: memoise the promise, not a boolean, for async loads (poster colour sampling).

## Merge order
Phase A (foundation), then system → catalog → playback, tests between each merge.

## Post-mortem (2026-11-24)
Merged in this order: foundation (`7ee7787`), playback (`83c1877`), system (`24f1353`), catalog. Playback went first because its zone was disjoint and it was ready. 177 tests pass on main. One review round per branch, each fixed by the same builder in one pass.

What the reviews caught:
- Foundation: OK repeats leaking to the next screen after a hold; a hold that never completed on screens rebuilding their markup; a segmented thumb with zero width when set up while detached.
- System: arrows saved the setting, so leaving a row lost data (home category, profile code). Back to "arrows move, OK saves".
- Profile delete by hold: a lost keyup would have deleted on a single press. The coordinator changed `KP.ui.hold` so a full fill only arms the action and `done()` runs on the OK release; blur and visibilitychange disarm (`54408fa`).
- Playback: the reminder card shortened from 15 s to about 6 s (`toast(msg, { ms })` added), and it stayed over the channel after OK (`KP.app.hideToast()` added).
- Catalog: skeleton sweeps running below the fold, re-sort on every arrow, lifted rows over the top edge.

Decisions:
- The owner asked for a blurred notification: it keeps `.glass` and the clock hides while it shows, so a screen keeps at most 2 blurred elements. Over video it is opaque, without blur.
- Profile delete is a hold without dialog; restore keeps hold then `ask()` (it shows the backup date).
- « Oublier le compte » does not exist; not created (out of scope).

What to templatize:
- Phase B builders could not fix foundation APIs. Two foundation changes (`ms`, `hideToast`, hold fail-safe) were made by the coordinator on main between merges, and every builder merged main before its fix round. It worked; say it in the contract upfront next time.
- Evidence bundles should use `git diff main...branch` (three dots) once main moves.

Flaky under load (3 builders running mocks): `full sync against the mock panel` and the live-epg cache test « a stale failure does not evict the newer entry ». Both pass when rerun.

## TV checks (owner's QN86D, next session)
1. Smoothness of the rail puck spring, the `.kp-in` screen fade with blur on screen (fallback: opacity only), poster lift and sheen in the 7-column grid.
2. Blurred notification entering over the home hero while the clock hides (fallback: the opaque base used over video).
3. Hold OK on « Supprimer ce profil »: a short press deletes nothing; the deletion happens on release; the OK keyup reaches the app (Réglages also relies on it to accept the next OK).
4. Segment thumb and switch slide after OK in Réglages; subtitle offset slider in the player.
5. Skeleton sweeps on a slow panel (home, grid), and the live dot only while the OSD shows.
6. Poster tint: does the provider's poster host allow reading the image from the `.wgt`? If not, no tint and the sheet looks as before.
7. Seek bar knob gliding during playback; `.glass-video` rims readable over bright images.
8. Reminder card over avplay: opaque, 15 s, OK opens the channel and the card leaves.
9. Marquee speed (90 px/s) and the guide's « maintenant » line while scrolling.
