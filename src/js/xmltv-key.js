// Same rules in the catalogue worker and when looking up a live row after a sync.
var KP = self.KP || (self.KP = {});
KP.xmlKey = (function () {
  'use strict';

  function name(s) {
    var text = String(s || '').slice(0, 160).normalize('NFKC').toUpperCase().trim();
    // Only pool the provider's French variants. Keep other prefixes, regional
    // names, numbers, time shifts and words like "Séries Films" intact.
    return text.replace(/^(?:FR|VIP)\s*[:|]\s*/, '')
      .replace(/(?:\s+(?:HEVC|H\.?26[45]|RAW|FHD|FULL HD|UHD|HD|SD|4K|1080P|720P))+$/, '')
      .replace(/\s+/g, ' ').trim();
  }
  function id(s) { return String(s || '').trim().slice(0, 128).toLowerCase(); }
  function shifted(s) { return /\+\s*\d+\b/.test(s); }

  return { name: name, id: id, shifted: shifted };
})();
