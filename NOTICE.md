# NOTICE

Third-party code copied or adapted into KubePlayer. Only MIT-licensed sources (architecture D6). Each file below also carries a one-line header pointing here.

## APL-TV
- URL: https://github.com/Knikt/APL-TV
- License: MIT
- Copyright (c) 2026 Knikt (Gero Corp.)
- Used in: `src/js/xtream.js`: server clock offset (`time_now` read as UTC minus `timestamp_now`, rounded to 15 min; `app/js/data.js`) and the timeshift stamp in server time with the TV's offset as fallback (`app/js/live.js`).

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
