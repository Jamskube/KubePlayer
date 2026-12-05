// The app's own categories for films and series (the owner's choice, 2026-12-05): genres, streaming platforms,
// Nouveautés and Autres, the same whatever the panel. A title's tags come from the names of its panel categories, in
// any language ("FR - HORREUR & THRILLER", "EN ✪ SCI-FI [4K]", "NETFLIX DOCU-MOVIES"), and for series from the genre
// field of the list ("Action & Adventure, Drame"). Quality words (4K, Dolby, HEVC) make no category.
var KP = self.KP || (self.KP = {});
KP.genres = (function () {
  'use strict';

  // [id, label, words in the cleaned name (upper case, no accents, punctuation as spaces), TMDB movie and tv genres].
  var GENRES = [
    ['action', 'Action', 'ACTION', '28', '10759'],
    ['animation', 'Animation', 'ANIMATIONS?|ANIMES?|ANIMEES?|ANIMI|MANGAS?|CARTOONS?|DESSINS? ANIMES?', '16', '16'],
    ['aventure', 'Aventure', 'AVENTURES?|ADVENTURES?', '12', '10759'],
    ['comedie', 'Comédie', 'COMEDIES?|COMEDY|SITCOMS?', '35', '35'],
    ['documentaire', 'Documentaires', 'DOCUMENTAIRES?|DOCUMENTAIRS|DOCUMENTARY|DOCUMENTARIES|DOCUMENTAL|DOCUS?|DOCU MOVIES|DOCU SERIES|NAT GEO', '99', '99'],
    ['drame', 'Drame', 'DRAMES?|DRAMAS?', '18', '18'],
    ['enfants', 'Enfants et famille', 'KIDS|ENFANTS?|FAMILLES?|FAMILY|JEUNESSE|CHILDREN', '10751', '10762'],
    ['fantastique', 'Fantastique', 'FANTASTIQUES?|FANTASY', '14', '10765'],
    ['guerre', 'Guerre', 'GUERRES?|WARS?', '10752', '10768'],
    ['histoire', 'Histoire', 'HISTOIRE|HISTORY|HISTORIQUES?|HISTORICAL|BIOPICS?', '36', ''],
    ['horreur', 'Horreur', 'HORREUR|HORROR', '27', ''],
    ['musique', 'Musique', 'MUSIQUES?|MUSIC|MUSICALS?|CONCERTS?', '10402', ''],
    ['noel', 'Noël', 'NOEL|CHRISTMAS|XMAS', '', ''],
    ['policier', 'Policier', 'CRIMES?|POLICIERS?|POLAR|MAFIA|GANGSTERS?|MYSTERES?|MYSTERY', '80', '80|9648'],
    ['romance', 'Romance', 'ROMANCES?|ROMANTIQUES?|ROMANTIC', '10749', ''],
    ['sf', 'Science-fiction', 'SCIENCE FICTION|SCI FI|SCI FICTION|SF', '878', '10765'],
    ['spectacle', 'Spectacles et humour', 'STAND UP|SPECTACLES?|THEATRE|HUMOUR|HUMOR', '', ''],
    ['sport', 'Sport', 'SPORTS?|FOOTBALL|SOCCER|UFC|BOXING|BOXE|WWE|FIGHTS?|RUGBY|BASKETBALL|NBA|FORMULA 1', '', ''],
    ['telerealite', 'Téléréalité', 'REALITY|TELE REALITE|TELEREALITE|TV SHOWS?', '', '10764'],
    ['thriller', 'Thriller', 'THRILLERS?|SUSPENSE', '53', ''],
    ['western', 'Western', 'WESTERNS?', '37', '37']
  ];
  var PLATFORMS = [
    ['netflix', 'Netflix', 'NETFLIX'],
    ['prime', 'Prime Video', 'AMAZON|PRIME VIDEO|PRIME'],
    ['disney', 'Disney+', 'DISNEY'],
    ['hbo', 'HBO Max', 'HBO|MAX'],
    ['apple', 'Apple TV+', 'APPLE'],
    ['paramount', 'Paramount+', 'PARAMOUNT'],
    ['canal', 'Canal+', 'CANAL'],
    ['hulu', 'Hulu', 'HULU'],
    ['peacock', 'Peacock', 'PEACOCK'],
    ['starz', 'Starz', 'STARZ|STARZPLAY'],
    ['showtime', 'Showtime', 'SHOWTIME']
  ];
  // The newest titles, as panels name them ("LE DRENIER AJOUTEE" sic).
  var LATEST = re('LATEST|NEW RELEASES?|NEW ADDED|RECENTLY ADDED|NOUVEAUTES?|D(?:ER|RE)NIERS? AJOUT[A-Z]*|RECEMMENT AJOUT[A-Z]*|EXCLUSIVITES?');

  function re(words) { return new RegExp(' (?:' + words + ') '); }
  GENRES.forEach(function (g) { g.push(re(g[2])); });
  PLATFORMS.forEach(function (p) { p.push(re(p[2])); });

  var SUPERSCRIPT = /[ʰ-˿ᴬ-ᵪᶛ-ᶿ⁰-₟ⱽ]+/g;
  function clean(name) {
    var s = String(name == null ? '' : name).replace(SUPERSCRIPT, function (m) { return m.normalize('NFKC').toUpperCase(); });
    return ' ' + s.normalize('NFKC').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim() + ' ';
  }

  // Category ids of the app's categories a name points to: 'g-horreur', 'p-netflix', 'new'.
  function tags(name) {
    var s = clean(name), out = [];
    if (s.length < 3) return out;
    if (LATEST.test(s)) out.push('new');
    GENRES.forEach(function (g) { if (g[5].test(s)) out.push('g-' + g[0]); });
    PLATFORMS.forEach(function (p) { if (p[3].test(s)) out.push('p-' + p[0]); });
    return out;
  }

  // Adult films, kept apart from everything else (the owner's request, 2026-12-05): a panel category named so
  // (« FOR ADULTS », « XXX », « 18+ », « ADULTES »; not « ADULT SWIM », a cartoon brand) or a title starting with
  // XXX then a separator, in capitals (« XXX - … », « XXX-GAY - … »: all 2 557 adult films of one panel, no other film
  // there; « xXx » is Vin Diesel).
  var ADULT_ID = 'x-porno', ADULT_NAME = 'Porno';
  var ADULT_CAT = re('FOR ADULTS?|ADULTS?|ADULTES?|XXX|18|PORN[A-Z]*|EROTI[A-Z]*'), ADULT_TITLE = /^\s*\|?\s*XXX(?:-[A-Z]+)?\s*[-|:]/;
  function adultCat(name) { var s = clean(name); return ADULT_CAT.test(s) && s.indexOf(' ADULT SWIM ') < 0; }
  function adultTitle(name) { return ADULT_TITLE.test(String(name == null ? '' : name)); }

  // Every app category in display order: Nouveautés, the genres, the platforms (Autres is added by the sync).
  function all() {
    return [{ id: 'new', name: 'Nouveautés' }]
      .concat(GENRES.map(function (g) { return { id: 'g-' + g[0], name: g[1] }; }))
      .concat(PLATFORMS.map(function (p) { return { id: 'p-' + p[0], name: p[1] }; }));
  }

  // The TMDB discover query of a genre category ('' for none): its titles found in the other categories join it.
  function tmdbQuery(type, catId) {
    var id = String(catId || '').replace(/^g-/, ''), g = GENRES.filter(function (x) { return x[0] === id; })[0];
    var q = g && (type === 'series' ? g[4] : g[3]);
    return q ? 'with_genres=' + q.replace('|', '%7C') : '';
  }

  return { tags: tags, all: all, tmdbQuery: tmdbQuery, adultCat: adultCat, adultTitle: adultTitle, ADULT_ID: ADULT_ID, ADULT_NAME: ADULT_NAME };
})();
