var KP = self.KP || (self.KP = {});
// Stroke icons from the designs (docs/design/maquettes), 24×24 grid, colored by currentColor.
KP.icons = (function () {
  'use strict';
  function ico(d, size) {
    return '<svg class="ico" width="' + (size || 30) + '" height="' + (size || 30) + '" viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
  }
  return {
    logo: '<img src="img/logo.png" width="52" height="52" alt="">',
    eye: ico('<path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z"></path><circle cx="12" cy="12" r="2.8"></circle>', 28),
    eyeOff: ico('<path d="M3 3l18 18M9.6 5.9A10 10 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5s-.9 1.7-2.7 3.4M6.3 7.7A18 18 0 0 0 2.5 12s3.5 6.5 9.5 6.5c1.9 0 3.4-.5 4.7-1.3M9.5 10.1a3 3 0 0 0 4.3 4.3"></path>', 44),
    lock: ico('<rect x="5" y="10.5" width="14" height="9.5" rx="2.5"></rect><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"></path>', 22),
    check: '<svg class="ico" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" style="stroke-width:2.4"><path d="M5 12.5l4.2 4.2L19 7"></path></svg>',
    arrow: ico('<path d="M5 12h14M13 6l6 6-6 6"></path>', 26),
    star: '<svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z" fill="currentColor"></path></svg>',
    play: '<svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path></svg>',
    pause: '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><rect x="6.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"></rect><rect x="13.5" y="5" width="4" height="14" rx="1.3" fill="currentColor"></rect></svg>',
    bigPlay: '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"></path></svg>',
    rew: ico('<path d="M11.5 6.5 6 12l5.5 5.5M18 6.5 12.5 12l5.5 5.5"></path>', 30),
    fwd: ico('<path d="M12.5 6.5 18 12l-5.5 5.5M6 6.5l5.5 5.5L6 17.5"></path>', 30),
    subs: ico('<rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M10.5 10a2.5 2.5 0 1 0 0 4M17.5 10a2.5 2.5 0 1 0 0 4"></path>', 28),
    tracks: ico('<rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="M7 12h4M13 12h4M7 15.5h7"></path>', 28),
    restart: ico('<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"></path><path d="M4.5 4.5v4.2h4.2"></path>', 26),
    trailer: ico('<rect x="3" y="5.5" width="18" height="13" rx="2.5"></rect><path d="M10 9.3v5.4l4.6-2.7z"></path>', 26),
    erase: ico('<path d="M9 5h10.5A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5H9l-6-7z"></path><path d="M12.5 9.5l5 5M17.5 9.5l-5 5"></path>', 28),
    list: ico('<path d="M4 6h16M4 12h16M4 18h10"></path>', 26),
    heart: ico('<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"></path>', 28),
    fav: ico('<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"></path>'),
    search: ico('<circle cx="11" cy="11" r="6.5"></circle><path d="M20 20l-4.2-4.2"></path>'),
    home: ico('<path d="M4 10.8 12 4.5l8 6.3V19a1 1 0 0 1-1 1h-4.2v-5.2H9.2V20H5a1 1 0 0 1-1-1z"></path>'),
    discover: ico('<circle cx="12" cy="12" r="8.5"></circle><path d="M15.6 8.4l-2.2 5-5 2.2 2.2-5z"></path>'),
    live: ico('<rect x="3" y="7.5" width="18" height="12" rx="2.5"></rect><path d="M8.5 3.5 12 7l3.5-3.5"></path>'),
    films: ico('<rect x="4" y="4" width="16" height="16" rx="2.5"></rect><path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"></path>'),
    series: ico('<rect x="3" y="9" width="18" height="11" rx="2.5"></rect><path d="M6.5 6h11M9.5 3h5"></path>'),
    sync: ico('<path d="M19.5 12a7.5 7.5 0 0 1-13 5.1M4.5 12a7.5 7.5 0 0 1 13-5.1"></path><path d="M17.8 3.2v3.9h-3.9M6.2 20.8v-3.9h3.9"></path>'),
    settings: ico('<path d="M4 8h9M19 8h1M4 16h1M11 16h9"></path><circle cx="16" cy="8" r="2.5"></circle><circle cx="8" cy="16" r="2.5"></circle>')
  };
})();
