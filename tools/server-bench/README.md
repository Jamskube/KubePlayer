# tools/server-bench

## Purpose
« Bench serveurs »: a Windows app (Tauri 2) to compare Xtream servers before subscribing, in the macOS 27 style of
`G:/DesignKit`. It runs technical tests and shows only plain verdicts (Excellent, Bon, Moyen, Faible) per criterion,
an overall score out of 100 and a ranking of every server tested.

## Files
| File | Purpose |
|---|---|
| `README.md` | This file |
| `package.json` | The Tauri CLI; `npm run build` makes the installer |
| `ui/index.html` | The window: drawn macOS chrome (traffic lights, drag bar), form, progress ring, verdict, ranking |
| `ui/app.js` | Pastes the vendor's message into the fields, calls the Rust commands, shows progress and results |
| `ui/grade.mjs` | Measures to verdicts: seven criteria (fluidity, reliability, channel start with unopened channels named, zapping, picture quality, films, app speed), weights, the caps that keep frozen pictures or a silent server from hiding behind the rest, peak or off-peak hour. Graded at each display, so a threshold change applies to past tests. Tested by `test/bench-grade.test.mjs` |
| `src-tauri/src/bench.rs` | The measures: API times with failures counted, 7 French and Belgian channels for 20 s (stalls of a simulated 2 s player buffer on the stream's PCR clock), a zapping series opened back to back, how long the account takes to free, 2 films for 15 s. One stream at a time, only while the account shows no open connection. Tells why a test stops (TV-only panel, refused credentials, silent server, account in use). Unit tests, and `real_server` on demand |
| `src-tauri/src/main.rs` | Commands `history`, `remove`, `run_bench` (progress through a channel); history and the accounts to test again in `~/.kubeplayer/bench/`, outside the repo |
| `src-tauri/tauri.conf.json`, `capabilities/`, `icons/` | Window without system frame, strict CSP (no `style=""` attributes: styles go through the CSSOM), NSIS installer for the current user; `icons/icon.svg` is the source of the others (`npx tauri icon`) |

## Commands
From this folder:
- Installer: `npm install`, then `npm run build` → `src-tauri/target/release/bundle/nsis/Bench serveurs_<version>_arm64-setup.exe` (this PC is ARM64; NSIS comes cached in `%LOCALAPPDATA%\tauri`)
- Rust tests: `cargo test --release` in `src-tauri/`
- A real server without the window: `BENCH_COMPTE=<file outside the repo> cargo test --release real_server -- --ignored --nocapture` (lines `serveur=`, `utilisateur=`, `mot_de_passe=`; user and password redacted in the output)

## Dependencies
- External: Tauri 2, reqwest (native TLS), regex, unicode-normalization, chrono, uuid, url; Node only to build
