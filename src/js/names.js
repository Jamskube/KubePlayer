// Display names for panel categories: "VOD - COMEDIE [FR]" -> Comédie, "|UK| NEWS" -> Info (country Royaume-Uni).
// Language tags go (the language is chosen once, FR-15); the country is returned apart for live channels.
var KP = self.KP || (self.KP = {});
KP.names = (function () {
  'use strict';

  function key(s) { return String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim(); }
  function table(text) {
    var out = {};
    text.split('|').forEach(function (pair) { var kv = pair.split('='); out[key(kv[0])] = kv[1]; });
    return out;
  }

  // Whole names, matched after the type prefix and the tags are gone.
  var PHRASES = table('NEW ADDED=Nouveautés|RÉCEMMENT AJOUTER=Nouveautés|RÉCEMMENT AJOUTÉS=Nouveautés|OTHERS=Autres|OTHER=Autres|' +
    'AUTRES=Autres|CHRISTMAS MOVIES=Films de Noël|ENGLISH SUB=Sous-titrés en anglais|TURKISH SERIES SUB=Séries turques sous-titrées|' +
    'QUEBEC SERIES=Séries québécoises|CRIME-THRILLER=Policier et thriller|REALITY SHOWS=Téléréalité|' +
    'FILMOGRAPHIE LOUIS DE FUNES=Louis de Funès|APPLE TV=Apple TV+|OTHER SPORTS=Autres sports|WORLD SPORTS=Sport international|' +
    '24/7 KIDS=Enfants 24/7|24/7=En continu 24/7|GENERAL=Généralistes|INFO=Info|NEWS=Info|' +
    'PPV EVENTS=Événements PPV|PPV LIVE EVENT=Événements PPV');
  // Single words: genres in their mid-sentence form (the first letter is raised at the end), brands as written.
  var WORDS = table('COMEDIE=comédie|DRAME=drame|HORREUR=horreur|ROMANCE=romance|ACTION=action|ANIME=animation|MANGA=manga|' +
    'SCIENCE-FICTION=science-fiction|DOCUMENTAIRE=documentaires|DOCUMENTAIRES=documentaires|DOCUMENTARY=documentaires|' +
    'KIDS=enfants|ENFANTS=enfants|SERIES=séries|MOVIES=films|FILMS=films|FILM=films|CINEMA=cinéma|MUSIQUE=musique|MUSIC=musique|' +
    'SPORT=sport|SPORTS=sport|SOCCER=football|FOOTBALL=football|ENTERTAINMENT=divertissement|REALITY=téléréalité|' +
    'CRIME=policier|MYSTERE=mystère|NOUVEAUTES=nouveautés|CLASSIQUES=classiques|CLASSICS=classiques|FAMILLE=famille|' +
    'FAMILY=famille|DRAMA=drame|COMEDY=comédie|HORROR=horreur|THRILLER=thriller|SCI-FI=science-fiction|FANTASTIQUE=fantastique|' +
    'FANTASY=fantastique|WESTERN=western|HISTOIRE=histoire|HISTORY=histoire|WAR=guerre|ANIMATION=animation|NOEL=Noël|CHRISTMAS=Noël|GUERRE=guerre|POLITIQUE=politique|EVENTS=événements|EVENT=événement|GENERAL=généralistes|' +
    'ASIA=Asie|INDIA=Inde|AFRICAN=Afrique|SCANDINAVIA=Scandinavie|CARRIBEAN=Caraïbes|CARIBBEAN=Caraïbes|FORMULA=Formule|' +
    'NETFLIX=Netflix|DISNEY+=Disney+|PRIME+=Prime Video|APPLE+=Apple TV+|APPLE=Apple|AMAZON=Amazon|PRIME=Prime|' +
    'HULU=Hulu|MAX=Max|PARAMOUNT+=Paramount+|CANAL+=Canal+|EUROSPORTS=Eurosport|EUROSPORT=Eurosport|L\'EQUIPE=L’Équipe|' +
    'LIGUE=Ligue|BEIN=beIN|SKY=Sky|DISCOVERY+=Discovery+|PEACOCK=Peacock|IMDB=IMDb|VL=flamand|WL=wallon');
  // Kept apart: "|UK| NEWS" and "|NA| USA NEWS" are different channels with the same genre.
  var COUNTRIES = table('FRANCE=France|FR=France|UK=Royaume-Uni|US=États-Unis|USA=États-Unis|CANADA=Canada|CA=Canada|' +
    'IRELAND=Irlande|IE=Irlande|AUSTRALIA=Australie|AU=Australie|NZ=Nouvelle-Zélande|NEW ZEALAND=Nouvelle-Zélande|' +
    'BELGIQUE=Belgique|BELGIUM=Belgique|BE=Belgique|SWISS=Suisse|SUISSE=Suisse');
  // Restates the chosen language: dropped, unless nothing else is left ("|NA| CANADA FR" -> Français, Canada).
  var LANGUAGES = { FR: 'Français', FRENCH: 'Français', VF: 'Français', EN: 'Anglais', ENG: 'Anglais', ENGLISH: 'Anglais',
    MULTI: 'VO sous-titrée', MULTISUB: 'VO sous-titrée', VOSTFR: 'VO sous-titrée' };
  // Function words and plain words short enough to pass for acronyms.
  var PLAIN = { LE: 1, LA: 1, LES: 1, DE: 1, DES: 1, DU: 1, ET: 1, EL: 1, THE: 1, OF: 1, AND: 1,
    LIVE: 1, PLAY: 1, FLEX: 1, MOTO: 1, TOP: 1, REP: 1, RICA: 1, PERU: 1, LIGA: 1 };
  var TYPE_PREFIX = /^\s*(?:VOD|SRS|SERIES|SÉRIES|FILMS?|MOVIES)\s*[-:|]\s*/i;
  var TAG = /[\[|]\s*([^\]|]{1,10}?)\s*[\]|]/g;
  var SUPERSCRIPT = /[ʰ-˿ᴬ-ᵪᶛ-ᶿ⁰-₟ⱽ]+/g;
  // The newest titles, as panels name them: "LATEST MOVIES", "NEW RELEASES", "DERNIER AJOUT", "LE DRENIER AJOUTEE" (sic).
  var LATEST = /^(?:(?:LES? )?D(?:ER|RE)NIERS? AJOUT(?:E|S|ES|EE|EES)?|LATEST(?: MOVIES| SERIES)?|NEW RELEASES?|NEW ADDED)$/;
  // Decoration between the language and the name on the second panel: "FR ✪ COMÉDIE", "FR ◉ NETFLIX", "FR ❖ SPORTS".
  var SYMBOLS = /[★☆✪◉❖●•]/g;

  function word(w) {
    var k = key(w);
    if (WORDS[k]) return WORDS[k];
    if (PLAIN[k]) return w.toLowerCase();
    // Acronyms and codes stay as written (HD, PPV, ESPN+, 4K, 24/7); other upper-case words are lowered.
    return /\d/.test(w) || w !== w.toUpperCase() || k.replace(/[^A-Z]/g, '').length <= 4 ? w : w.toLowerCase();
  }
  function isGenre(w) { var v = WORDS[key(w)]; return !!v && v === v.toLowerCase(); }

  function category(raw) {
    // Superscript letters some panels decorate with ("ᴰᴼᴸᴮʸ ⁴ᴷ", "ⱽᶦˢᶦᵒⁿ") read as plain capitals ("DOLBY 4K", "VISION").
    var s = String(raw == null ? '' : raw).replace(SUPERSCRIPT, function (m) {
      return m.normalize('NFKC').replace(/ɪ/g, 'I').toUpperCase();
    }).normalize('NFKC').trim();
    if (!/[A-Za-z]/.test(s)) return { name: s, country: '' };
    var country = '';
    // "|UK|" names a country; "[FR]" only a language, already chosen. "FR| PRIME" and "FR - DRAME" lead with the code.
    // A bracket tag that is no language code stays a word: "ACTION [4K]" is not "ACTION".
    s = s.replace(SYMBOLS, ' ').replace(TYPE_PREFIX, '').replace(/^([A-Z0-9]{2,3})\s*[|-]\s+/, '$1 ').replace(TAG, function (m, t) {
      if (!country && m.charAt(0) === '|') country = COUNTRIES[key(t)] || '';
      return m.charAt(0) === '[' && !LANGUAGES[key(t)] && !/^[A-Z]{2,3}$/.test(key(t)) ? ' ' + t + ' ' : ' ';
    }).replace(/\s+/g, ' ').trim();
    if (PHRASES[key(s)]) return { name: PHRASES[key(s)], country: country };

    // Lone punctuation goes, and a resolution beside its 4K ("4K 3840P") says nothing more.
    var words = s.split(' ').filter(function (w) { return !/^[-|:·•]+$/.test(w) && !/^\d{3,4}P$/i.test(w); });
    var lead = words.length > 1 && COUNTRIES[key(words[0] + ' ' + words[1])] ? 2 : (COUNTRIES[key(words[0])] ? 1 : 0);
    if (lead) { country = country || COUNTRIES[key(words.slice(0, lead).join(' '))]; words = words.slice(lead); }
    if (!words.length) return { name: country, country: '' };
    var kept = words.filter(function (w) { return !LANGUAGES[key(w)]; });
    if (!kept.length) return { name: LANGUAGES[key(words[0])], country: country };
    if (PHRASES[key(kept.join(' '))]) return { name: PHRASES[key(kept.join(' '))], country: country };
    if (LATEST.test(key(kept.join(' ')))) return { name: 'Nouveautés', country: country };

    // "CANAL+/TF1", "CRIME/MYSTERE": a slash between words reads "et"; "24/7" keeps its slash.
    var parts = kept.map(function (w) { return /[^\d\s]\/[^\d\s]/.test(w) ? w.split('/') : [w]; });
    // A genre reads as a sentence ("Netflix enfants"); a proper name capitalises each word ("Costa Rica").
    var genre = parts.some(function (p) { return p.some(isGenre); });
    var name = parts.map(function (p) {
      return p.map(function (w) { var out = word(w); return genre ? out : out.charAt(0).toUpperCase() + out.slice(1); }).join(' et ');
    }).join(' ');
    return { name: name.charAt(0).toUpperCase() + name.slice(1), country: country };
  }

  // The country a channel's name starts with ("FR| TF1", "|BE| RTL TVI", "USA - FOX NEWS"), '' when none.
  var LEAD_CODE = /^\s*\|?\s*([A-Za-z]{2,7})\s*[|:★✪◉❖-]/;
  function countryOf(name) { var m = LEAD_CODE.exec(String(name == null ? '' : name)); return m ? COUNTRIES[key(m[1])] || '' : ''; }

  return { category: category, countryOf: countryOf };
})();
