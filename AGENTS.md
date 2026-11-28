# AGENTS.md

Context for AI coding assistants. Read at the start of every session.

## Goal
KubePlayer: a Samsung Smart TV app (Tizen OS) that plays the user's Xtream Codes playlist: live channels, movies (VOD) and series.

## Stack
- Platform: Tizen TV Web Application (packaged as `.wgt`), target Tizen 6.5+; the owner's TV is a 2024 Samsung QN86D on Tizen 9.0 / Chromium 120 (measured at M0, architecture §8). Personal use via developer mode.
- Product contract: `docs/planning/PRD.md`; prior-art study: `research/README.md`
- Language: HTML / CSS / JavaScript (framework not chosen yet)
- Playback: Samsung `webapis.avplay` (to be confirmed against the target TV model)
- Data source: Xtream Codes API (`player_api.php`), user-supplied server + credentials
- Package manager / build: not chosen yet (Tizen Studio CLI expected)

## Setup commands
Tizen Studio 6.1 CLI lives in `C:\tizen-studio`; put `tools\ide\bin` and `tools` on PATH. Add Tizen packages from the GUI (`package-manager\package-manager.exe`) only: the CLI package manager updates the JDK it runs on and leaves the install broken.
- package: copy `src/` to a temp dir, then `tizen package -t wgt -s <certificate-profile> -- <dir>` (works with a throwaway Tizen certificate; the TV needs a Samsung certificate that holds its DUID)
- deploy (works on the owner's TV, QE55QN86DBTXXN, Tizen 9.0): `sdb connect <tv-ip>`, then `tizen install -n KubePlayer.wgt -t QE55QN86DBTXXN -- <dir>` and `tizen run -p KubPlay001.KubePlayer -t QE55QN86DBTXXN`. The mother's TV takes the same commands with `-t QE55QN77FATXXN` (laptop on her Wi-Fi). Signing profile `kubeplayer` (Samsung distributor certificate holding both TVs' DUIDs since 2026-11-28, same author certificate; adding a TV: LES-20261128-001), stored in `C:\tizen-studio-data.2\profile\profiles.xml`.
- test: `node --test "test/*.test.mjs"` from the repo root (Node 22 does not expand `node --test test/`; a bare `node --test` would also run `research/clones/` tests)
- dev: `node tools/mock-xtream.mjs --port 8780 --live 5000 --vod 30000 --series 3000 --user demo --pass demo` (fake Xtream panel; add `--expired` or `--video <url|file>`)
- probe the owner's real account: `node tools/xtream-probe.mjs` (reads `~/.kubeplayer/compte.txt`, writes a redacted `rapport.json` beside it; never read `compte.txt` itself)

## Conventions
- Comments on non-obvious code only (well-named identifiers do the rest)
- One README.md per folder, kept in sync with files
- UI text in French

## Architecture
| Folder | Purpose |
|---|---|
| `src/` | App source (Tizen web app) |
| `docs/` | Documentation, journal, archives |
| `research/` | Study of existing IPTV players; `clones/` and `samples/` hold third-party code and binaries, git-ignored, read-only, never executed |
| `graft/` | Tool cache, not project code |

## Patterns
- ALWAYS: design for the TV remote (arrow keys, Enter, Back key 10009): every screen navigable without a pointer, visible focus.
- ALWAYS: register remote keys through `tizen.tvinputdevice` before relying on them.
- NEVER: commit Xtream server URLs, usernames or passwords; they are entered on the TV and stored locally.
- NEVER: use syntax newer than ES2017 in `src/` (no `?.`, `??`, class fields), nor `import`/`export`: Tizen 5.5 runs Chromium M69, whose workers cannot load modules. Each file is a classic script exposing `KP.<name>`. See `docs/planning/architecture.md` D1.
- NEVER: in CSS, use `inset`, `aspect-ratio`, `linear()` or SVG filters; animate only `transform`/`opacity`. `backdrop-filter` only on 1-2 static elements, never over video (architecture §8bis). Target floor is Tizen 6.5 / Chromium M85, to confirm on the TV at M0.
- NEVER: open a second stream before closing the current one; the provider allows one connection (single `player` module).
- NEVER: load code from outside the `.wgt` (no CDN, no remote script, no OTA update). Sole exception, asked by the owner on 2026-11-23: trailers play in an `<iframe>` showing the owner's relay page (`tools/trailer-relay`, published at `https://jamskube.github.io/kp-trailer/`), which embeds YouTube's player; driven by `postMessage`, no remote code runs in the app's page. Remote frames also need `tizen:allow-navigation` in `config.xml`.
- NEVER: copy code from GPL or unlicensed repos in `research/clones/`; MIT code only, with attribution in `NOTICE.md`.
- NEVER: hardcode a stream format; Xtream serves live as `.ts`/`.m3u8` and VOD with the file's own extension (`container_extension`).

## Context & compaction
When compacting this session, always preserve: the list of modified files, the exact test/build commands, the current task and its next step.
If `.agent/autopilot/active.json` exists, also preserve its goal ID, status and exact `next_action`; never infer completion from context loss.

## Project knowledge

Detailed records: `docs/agent-knowledge/index.md`. Machine-level lessons: `~/.claude/knowledge/`.
Before non-trivial work, retrieve by task terms and affected paths (`/knowledge search`); load at most 5 records/800 tokens. Pass the capsule to subagents. Subagents never mutate the knowledge store; they return `lesson_candidates` to the coordinator.

### Active critical lessons
<!-- knowledge:generated:start -->
<!-- knowledge:generated:end -->
