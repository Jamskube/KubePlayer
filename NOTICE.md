# NOTICE

Third-party code copied or adapted into KubePlayer. Only MIT-licensed sources (architecture D6). Each file below also carries a one-line header pointing here.

## APL-TV
- URL: https://github.com/Knikt/APL-TV
- License: MIT
- Copyright (c) 2026 Knikt (Gero Corp.)
- Used in: `src/js/xtream.js`: server clock offset (`time_now` read as UTC minus `timestamp_now`, rounded to 15 min; `app/js/data.js`) and the timeshift stamp in server time with the TV's offset as fallback (`app/js/live.js`). `src/js/trailer.js`: the order in which TMDB videos are tried: trailer in the viewer's language, then its teaser, then the English trailer, official first (`app/js/meta.js`).

## Experimental trailer playback
- [YouTube.js 18.3.0](https://github.com/LuanRT/YouTube.js), Copyright (c) 2021 LuanRT
- [TizenSmartTube 0.3.18](https://github.com/giilc/TizenSmartTube), Copyright (c) 2026 giilc and SmartTube Tizen contributors
- `src/js/trailer.js` uses the anonymous session layout and HLS client selection. No external player script or library is bundled. The interface is unofficial and may change or stop working.

MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

## OpenIPTV
- URL: https://github.com/shayanline/OpenIPTV
- License: MIT
- Copyright (c) 2026 Shayan Khaksar
- Used in: `src/js/xtream.js`: base64 guard before decoding guide text (alphabet/length check, strict UTF-8 decode, fall back to the input; `src/services/xtream.ts`). `src/js/player.js`: suspend only from READY/PLAYING/PAUSED, and the `<object type="application/avplayer">` surface created once as the body's first child (`src/services/player.ts`).

## chouette-tv
- URL: https://github.com/ipaifix/chouette-tv
- License: MIT
- Copyright (c) 2026 Chouette TV contributors
- Used in: `src/js/player.js`: playback generation token that wraps every avplay callback and drops those of an abandoned stream (`app/js/player.js`).

## TheIntroDB
- URL: https://api.theintrodb.org
- Licence: public API, free, no key (30 requests per 10 s)
- Used in: `src/js/screens/watch.js` and `src/js/player-logic.js`: intro and recap segments of an episode by TMDB id, season and episode. No code copied.

## OpenSubtitles
- URL: https://api.opensubtitles.com/api/v1
- Terms: the owner's own API key (consumer account on opensubtitles.com); daily download quota set by OpenSubtitles
- Used in: `src/js/svc-os.js`: subtitle search and download. Credited on the Lecture avancée et services screen. No code copied.

## Simkl
- URL: https://api.simkl.com
- Terms: the owner's own client_id (app registered on simkl.com); free
- Used in: `src/js/svc-simkl.js`: PIN pairing, scrobbling and watch history. Credited on the Lecture avancée et services screen. No code copied.

## OMDb
- URL: https://www.omdbapi.com
- Terms: the owner's own free API key (1,000 requests a day); data under CC BY-NC 4.0
- Used in: `src/js/omdb.js`: IMDb, Rotten Tomatoes and Metacritic ratings on the film and series sheets. Credited in Réglages > À propos. No code copied.
