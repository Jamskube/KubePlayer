# trailer-relay

A one-page relay that lets KubePlayer play YouTube trailers inside the app.

## Why
On the TV, KubePlayer runs from `file://` and sends no HTTP referrer. Since 2025, YouTube's embed player refuses to play without one and answers error 153. This was measured on the owner's TV on 2026-11-23: the same video id played in Chrome and returned 153 in the Tizen app.

This page is published over https. KubePlayer shows it in an iframe; the page embeds the official YouTube player, so the page's address becomes the referrer. It passes `postMessage` both ways: player events go up to the app, and play, pause and seek commands go down to the player. The page makes no other request, keeps no data and loads no script of its own.

| File | Purpose |
|---|---|
| `README.md` | This file |
| `index.html` | The relay: `index.html?v=<YouTube id>` |

## Publish
1. Create a public GitHub repository, for example `kp-trailer`, holding `index.html` only.
2. In the repository's Settings > Pages, choose the `main` branch, root folder.
3. The address becomes `https://<account>.github.io/kp-trailer/`. Put it in `RELAY` in `src/js/screens/trailer.js`, then rebuild the app.

Any static https host works, as long as its domain is allowed in `src/config.xml` (`tizen:allow-navigation` and CSP `frame-src`).
