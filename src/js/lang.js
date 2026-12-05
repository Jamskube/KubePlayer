// Guesses the language of a catalogue entry from the tags panels put in category names ("VOD - DRAME [FR]",
// "|UK| SPORTS", "|EU| FRANCE INFO") and title prefixes ("EN - Holes (2003)"). '' means not stated.
var KP = self.KP || (self.KP = {});
KP.lang = (function () {
  'use strict';

  // [code, label, language words, country words]. A language word beats a country word: "|NA| CANADA FR" is French.
  var TABLE = [
    ['fr', 'Français', 'FR FRA FRE FRENCH FRANCAIS FRANÇAIS VF VFF VFQ VOSTFR QC CAFR', 'FRANCE QUEBEC QUÉBEC'],
    ['en', 'Anglais', 'EN ENG ENGLISH', 'UK GB US USA IE IRELAND AU AUSTRALIA NZ CA CANADA'],
    ['multi', 'Multilingue (MULTISUB)', 'MULTISUB MULTI', ''],
    ['ar', 'Arabe', 'AR ARA ARABIC', 'LY'],
    ['de', 'Allemand', 'DE GER GERMAN DEUTSCH', 'GERMANY DEUTSCHLAND AT AUSTRIA'],
    ['es', 'Espagnol', 'ES ESP SPA SPANISH ESPANOL ESPAÑOL LAT LATINO', 'SPAIN ESPAÑA ESPANA MX MEXICO'],
    ['it', 'Italien', 'IT ITA ITALIAN ITALIANO', 'ITALY ITALIA'],
    ['nl', 'Néerlandais', 'NL DUTCH', 'NEDERLAND NETHERLANDS'],
    ['pl', 'Polonais', 'PL POLISH POLSKI POLSKIE', 'POLAND POLSKA'],
    ['pt', 'Portugais', 'PT POR PORTUGUESE', 'PORTUGAL BR BRAZIL BRASIL'],
    ['ru', 'Russe', 'RU RUS RUSSIAN', 'RUSSIA'],
    ['el', 'Grec', 'GR GREEK', 'GREECE'],
    ['tr', 'Turc', 'TR TURKISH', 'TURKEY TURKIYE'],
    ['ro', 'Roumain', 'RO ROMANIAN', 'ROMANIA'],
    ['bg', 'Bulgare', 'BG BULGARIAN', 'BULGARIA'],
    ['hu', 'Hongrois', 'HU HUNGARIAN', 'HUNGARY HUNGARIA'],
    ['da', 'Danois', 'DK DA DANISH', 'DENMARK'],
    ['sv', 'Suédois', 'SE SV SWEDISH', 'SWEDEN'],
    ['no', 'Norvégien', 'NORWEGIAN', 'NORWAY'],
    ['fi', 'Finnois', 'FI FINNISH', 'FINLAND'],
    ['is', 'Islandais', 'IS ICELANDIC', 'ICELAND'],
    ['sq', 'Albanais', 'AL ALB ALBANIAN', 'ALBANIA KOSOVO'],
    ['yu', 'Ex-Yougoslavie', 'EX EXYU SERBIAN CROATIAN BOSNIAN', 'RS HR BA SI MK MNG BLN SERBIA CROATIA BOSNIA SLOVENIA MACEDONIA MONTENEGRO'],
    ['hi', 'Langues de l’Inde', 'HINDI TAMIL TELUGU MALAYALAM PUNJABI', 'IN PB INDIA'],
    ['ur', 'Ourdou', 'URDU', 'PK PAK PAKISTAN'],
    ['fa', 'Persan', 'FARSI PERSIAN', 'IR IRAN'],
    ['so', 'Somali', 'SOM SOMALI', 'SOMALIA'],
    ['af', 'Afrique', '', 'AF AFRICA AFRIQUE AFRICAN'],
    ['ja', 'Japonais', 'JP JAPANESE', 'JAPAN'],
    ['th', 'Thaï', 'TH THAI', 'THAILAND THAILANDE']
  ];
  // Short codes are trusted only inside a tag or as a title prefix, except these, which panels also write as bare words.
  var BARE = { FR: 1, EN: 1, ENG: 1, VF: 1, VOSTFR: 1, USA: 1 };
  var LANG = {}, COUNTRY = {}, LABEL = { '': 'Langue non indiquée' };
  TABLE.forEach(function (row) {
    LABEL[row[0]] = row[1];
    row[2].split(' ').forEach(function (w) { if (w) LANG[w] = row[0]; });
    row[3].split(' ').forEach(function (w) { if (w) COUNTRY[w] = row[0]; });
  });
  var ARABIC_SCRIPT = /[؀-ۿ]/;
  // The code ends at a dash, colon or bar ("FR - …"), or at a symbol (the owner's second panel, 2026-12-05: "FR ★ …").
  // Codes may chain, the language among them: "4K-FR-HDR - …".
  var TITLE_PREFIX = /^\s*(?:\|([^|]{1,8})\||\[([^\]]{1,8})\]|([A-Z0-9+]{2,5}(?:-[A-Z0-9+]{2,5})*)(?:\s*[-:|]|\s+[★☆✪◉❖●•]))/;

  function lookup(token) { return LANG[token] || COUNTRY[token] || ''; }

  function ofCategory(name) {
    var s = String(name == null ? '' : name).toUpperCase();
    var best = '', rank = 9;
    function offer(code, r) { if (code && r < rank) { best = code; rank = r; } }
    var tag, tags = /[\[|]\s*([^\]|]{1,10}?)\s*[\]|]/g;
    while ((tag = tags.exec(s))) { offer(LANG[tag[1]], 0); offer(COUNTRY[tag[1]], 1); }
    var lead = /^([A-Z]{2,5})\s+-\s/.exec(s);
    if (lead) offer(lookup(lead[1]), 2);
    s.split(/[^A-Z0-9+ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜÑ]+/).forEach(function (w) {
      if (w.length < 4 && !BARE[w]) return;
      offer(LANG[w], 3);
      offer(COUNTRY[w], 4);
    });
    if (ARABIC_SCRIPT.test(s)) offer('ar', 5);
    return best;
  }

  // The title prefix wins ("FR - …" inside an English category); a prefix that is not a language ("4K - …",
  // "NF - …") falls back to the category.
  function ofTitle(title, catLang) {
    var s = String(title == null ? '' : title);
    var m = TITLE_PREFIX.exec(s);
    var code = '';
    if (m) (m[1] || m[2] || m[3]).trim().toUpperCase().split('-').some(function (t) { return (code = lookup(t)); });
    else if (ARABIC_SCRIPT.test(s)) code = 'ar';
    return code || catLang || '';
  }

  function label(code) { return LABEL[code] || code; }

  // Audio and subtitle tracks carry ISO 639-2 codes (both the B and T forms occur): 'fre', 'fra', 'eng'…
  var ISO3 = { fre: 'fr', fra: 'fr', eng: 'en', ger: 'de', deu: 'de', spa: 'es', ita: 'it', ara: 'ar', por: 'pt', dut: 'nl', nld: 'nl',
    tur: 'tr', pol: 'pl', rus: 'ru', gre: 'el', ell: 'el', rum: 'ro', ron: 'ro', bul: 'bg', hun: 'hu', dan: 'da', swe: 'sv', nor: 'no',
    fin: 'fi', ice: 'is', isl: 'is', alb: 'sq', sqi: 'sq' };
  function ofTrack(code) {
    var c = String(code || '').toLowerCase().split(/[-_]/)[0];
    if (c === 'und' || !c) return '';
    c = ISO3[c] || c;
    return LABEL[c] || c.toUpperCase();
  }

  return { ofCategory: ofCategory, ofTitle: ofTitle, label: label, ofTrack: ofTrack };
})();
