# Architecture : KubePlayer

Date : 2026-11-23 · Statut : Draft · Contrat produit : `docs/planning/PRD.md` (v1.0) · Études : `research/README.md`

## 1. Contraintes qui décident de tout
- **Moteur web** : plancher Tizen 6.5 = Chromium M85 (cible révisée, voir §8bis ; à confirmer au M0). Le JS reste volontairement au niveau M69 par prudence :
  - modules ES natifs : oui ;
  - async/await : oui ;
  - optional chaining `?.` et opérateur `??` : non ;
  - champs de classe : non ;
  - workers de type module : non.
- **Catalogue énorme** : plus de 5 000 chaînes et plus de 30 000 films et séries. Rien de tout ça ne doit transiter en entier par le DOM ou par `localStorage`.
- **Une seule connexion fournisseur** (NFR-6) : un seul lecteur, qui ferme toujours avant d'ouvrir.
- **Tout le code est dans le `.wgt`** (NFR-8) : ni CDN, ni script distant, ni mise à jour à distance.

## 2. Décisions

| # | Décision | Alternative écartée | Pourquoi |
|---|---|---|---|
| D1 | JavaScript ES2017 sans framework ni étape de build ; **scripts classiques** sous un espace de noms global `KP` (un fichier = `KP.xxx`), pas de modules ES | React/Solid + TS + Vite (OpenIPTV, nyx) ; modules ES natifs | Moins de code et d'outillage. Sous M69, un worker ne peut pas importer de module (les workers de type module arrivent avec Chrome 80) : en scripts classiques, le même fichier se charge dans la page (`<script>`), dans le worker (`importScripts`) et dans les tests Node (`node:vm`). |
| D2 | Catalogue dans IndexedDB, découpé **par catégorie** ; `localStorage` réservé aux identifiants et réglages | Un seul gros enregistrement ; `localStorage` | Un démarrage en 3 s au plus (NFR-1) impose de ne lire que ce qu'on affiche. `localStorage` est limité à environ 5 Mo. |
| D3 | Synchronisation dans un Web Worker classique, qui écrit lui-même dans IndexedDB en **une transaction** | Parse sur le thread principal | La télécommande doit répondre en 200 ms au plus pendant la synchro (NFR-2). Une transaction unique rend la mise à jour atomique : un échec laisse l'ancien cache intact. |
| D4 | Un module `player` unique autour de `webapis.avplay`, avec un jeton de génération ; `<video>` hors TV pour le développement | Plusieurs instances, ou hls.js | NFR-6 (jamais deux flux). Le jeton ignore les rappels d'un flux déjà abandonné. hls.js ne lit ni `.ts` brut ni mkv. |
| D5 | Navigation par pile d'écrans + focus **par index** ; listes et grilles virtualisées (au plus 150 nœuds) | Navigation spatiale par `getBoundingClientRect` | Ce calcul force une mise en page à chaque touche et rame sur la TV (nyx-tv, mesuré). NFR-3. |
| D6 | Le code MIT (OpenIPTV, chouette-tv, nyx-tv, APL-TV) peut être copié, avec attribution dans `NOTICE.md` et un commentaire en tête de fichier ; le code GPL (opencream) n'est jamais copié | Tout réécrire | Ces apps ont déjà réglé les pièges d'`avplay`. La licence MIT l'autorise si l'attribution est faite. |
| D7 | Tests `node --test` sur les modules purs, plus un **serveur Xtream factice** `tools/mock-xtream.mjs` | Framework de test, ou tests uniquement sur la TV | Aucune dépendance (Node 22 est installé). Le serveur factice génère un catalogue de la taille cible pour développer dans Chrome et mesurer les NFR. |
| D8 | Tizen Studio CLI (`tizen`, `sdb`) et certificat Samsung ; seul `src/` est empaqueté | Paquet construit à la main | C'est la chaîne officielle. `tools/`, `test/` et `research/` restent hors du `.wgt`. |

## 3. Structure

```
src/                      empaqueté tel quel en .wgt
  config.xml              privilèges, CSP, Tizen 6.5
  index.html              un seul document ; l'<object> avplay vit ici
  css/app.css             thème 10-foot (texte ≥ 24 px, focus contrasté)
  img/icon.png
  js/
    main.js               démarrage, pile d'écrans, touches globales, visibilitychange
    keys.js               codes de touches + tizen.tvinputdevice.registerKey
    xtream.js             PUR : URL d'API et de flux, lecture du compte, décodage du guide, horodatage du replay
    db.js                 IndexedDB : lectures par catégorie, favoris, reprise
    sync-worker.js        worker classique : catégories → titres par catégorie et par langue → allègement → une transaction
    player.js             avplay : open/close, suspend/restore, pistes, surveillance du flux
    list.js               liste/grille virtualisée + focus par index
    search.js             PUR : normalisation (casse, accents) + recherche
    lang.js               PUR : langue d'un titre d'après sa catégorie et son préfixe (FR-15)
    names.js              PUR : nom affiché d'une catégorie, pays à part pour le direct (FR-17)
    screens/              login, home, live, vod, series, detail, player-ui, search-ui, settings
tools/mock-xtream.mjs     serveur Xtream factice (taille de catalogue paramétrable)
test/*.test.mjs           node --test
NOTICE.md                 attributions MIT
```

## 4. Données

**`localStorage`** (moins de 100 Ko, NFR-9) : `account` (serveur, identifiant, mot de passe), `settings` (dernière chaîne, option de démarrage, catégories masquées, langue de piste préférée).

**IndexedDB `kubeplayer` v1**

| Store | Clé | Valeur |
|---|---|---|
| `meta` | `"sync"` | `{ at, counts, account: { exp, maxConn, status }, tzOff }` |
| `cats` | `live` / `vod` / `series` | `[{ id, name, count }]` dans l'ordre du serveur |
| `items` | `live:<catId>` … | Liste allégée. Direct : `{ id, num, name, icon, epgId, arch, archDays }` ; Films : `{ id, name, icon, rating, ext }` ; Séries : `{ id, name, icon, rating }` |
| `index` | `live` / `vod` / `series` | `[[nomNormalisé, id, catId]]` pour la recherche, chargé au premier usage |
| `favs` | `<type>:<id>` | `{ type, id, name, icon, at }` |
| `resume` | `<type>:<id>` | `{ pos, dur, at, name, icon, seriesId }` |

À la fin de chaque synchronisation, les favoris et les positions de reprise dont l'identifiant a disparu de `index` sont supprimés (FR-7).

## 5. Flux principaux

**Synchronisation (FR-1)**
1. Au premier lancement, `main` demande au worker les langues (`{ask: 'langs'}`) : il ne lit que les 3 listes de catégories et renvoie, par langue, le nombre de catégories de chaînes, films et séries (FR-15). Ensuite `main` lance `sync-worker` avec les identifiants et les langues choisies.
2. Le worker appelle d'abord `player_api.php` pour vérifier le compte. Il en tire `tzOff`, l'écart entre l'heure du serveur et UTC : `server_info.time_now` lu comme UTC, moins `timestamp_now`, arrondi au quart d'heure (pattern APL-TV `data.js:124`).
3. Pour chaque type, il lit la liste des catégories, puis demande les titres catégorie par catégorie (`category_id=`, 2 requêtes à la fois, 60 s chacune) : catégories des langues choisies et catégories sans langue indiquée. Il garde un titre si son préfixe (« FR - ») ou, à défaut, sa catégorie est dans une langue choisie. Un panel qui ignore `category_id` renvoie la liste entière : cette réponse est alors utilisée telle quelle et les autres requêtes sont annulées. Sans choix de langue, il télécharge les listes entières (240 s chacune).
4. Il allège les données, nettoie les noms de catégories et fusionne celles qui se lisent pareil (FR-17), construit l'index de recherche, puis écrit tout en une seule transaction.
5. En cas d'échec, l'ancien cache reste intact et un message d'erreur s'affiche.

**Lecture (FR-2 à FR-5)**
1. `player.open(url)` incrémente le jeton de génération, puis appelle `stop()` et `close()` sur le flux en cours.
2. Il enchaîne `open`, `setDisplayRect`, `prepareAsync` et `play`.
3. Un rappel qui porte un ancien jeton est ignoré.
4. CH+/CH- sont filtrés pendant 300 ms : seule la dernière chaîne demandée s'ouvre.
5. Sur `visibilitychange` à l'état caché : sauvegarde de la position, puis `suspend()`. Au retour : `restore()` (pattern chouette `boot.js:372`).
6. Si la position ne bouge pas pendant 10 s en lecture, le lecteur relance le flux une fois, puis affiche une erreur.

**Guide (FR-6)** : `get_short_epg` est appelé sur la chaîne focalisée, 400 ms après le dernier déplacement. Les réponses sont gardées 30 min en mémoire. Les titres et descriptions sont en **base64 UTF-8**. Les horaires viennent de `start_timestamp` et `stop_timestamp`, jamais des chaînes date-heure, qui n'ont pas de fuseau.

**Replay (FR-10)** : `get_simple_data_table` fournit les programmes avec `has_archive`. L'URL est `/timeshift/{user}/{pass}/{minutes}/{AAAA-MM-JJ:HH-MM}/{id}.ts`, où l'heure de début est exprimée **à l'heure du serveur** (`start_timestamp` + `tzOff`).

## 6. Configuration Tizen (`src/config.xml`)
- `required_version="6.5"`, profil `tv-samsung`, `<access origin="*" subdomains="true"/>`.
- Privilèges : `tizen.org/privilege/internet`, `developer.samsung.com/privilege/network.public`, `developer.samsung.com/privilege/avplay`, `tizen.org/privilege/tv.inputdevice`.
- CSP, reprise de celle d'OpenIPTV, car déclarer une CSP fait ignorer `<access>` :
  `default-src 'self'; script-src 'self'; worker-src 'self'; style-src 'self' 'unsafe-inline'; img-src * data: blob:; media-src * blob:; connect-src *; object-src 'self'; frame-src 'none'`.
  `object-src 'self'` est obligatoire : sinon on a le son sans l'image.
- `index.html` charge `$WEBAPIS/webapis/webapis.js` pour `avplay`. OpenIPTV ne le fait pas : il faut trancher sur la TV au M0.

## 7. Vérifications
- `node --test` couvre :
  - les URL de flux et de replay (encodage des identifiants, extension issue de l'API) ;
  - `tzOff` et l'horodatage du replay ;
  - le décodage base64 UTF-8 du guide ;
  - la normalisation de recherche (« ete » trouve « Été ») ;
  - les règles de reprise (2 min / 95 %) ;
  - **une garde de syntaxe** : aucun `?.`, `??`, `import` ni `export` dans `src/js`, que M69 ou un worker classique ne comprendraient pas.
- Dans Chrome, `tools/mock-xtream.mjs --live 5000 --vod 30000` sert à mesurer NFR-2 et NFR-3 (comptage du DOM).
- Sur la TV : NFR-1, NFR-4 et NFR-5, mesurés selon le PRD §5.

## 8. Jalon M0, faisabilité (fait le 2026-11-23)

Relevés sur la TV du propriétaire (banc `src/js/m0.js`, compte réel, français + anglais) :
- **TV** : Samsung QE55QN86DBTXXN (2024), Tizen 9.0, firmware T-PTMDDEUC-0090-2130.0, Chromium 120, 1 774 Mo de mémoire au total, environ 300 Mo libres pour l'appli.
- **Plateforme** : `webapis` et `avplay` présents avec `$WEBAPIS/webapis/webapis.js` ; 23 touches enregistrées.
- **Synchro** : 33,8 s pour 8 267 chaînes, 24 038 films et 9 466 séries, avec 285 Mo encore libres à la fin.
- **Démarrage de la lecture** : direct `.ts` (TF1 HEVC) en 1,5 s, direct `.m3u8` en 1,0 s, film `.mkv` en 0,7 s. Le format auto donne une image correcte, vérifié à l'œil ; les modes bandes noires et étiré sont acceptés.
- **Le fournisseur ne répond qu'en `http`.** Une adresse saisie en `https` est essayée, puis l'app bascule en `http` (`normalizeServer`).
- **Les listes du direct contiennent des chaînes séparatrices** (« ##### GENERAL ##### ») qui ne se lisent jamais : l'app doit les masquer.
- **Pas encore mesuré** : le zapping CH+/CH− et l'avance de ±30 s en VOD. Ce seront les premiers contrôles sur l'app réelle.
- Le plancher ES2017 et CSS M85 reste en place : il ne coûte presque rien. Le relever est une décision à prendre, pas une contrainte.

Déroulé suivi :
1. Installer Tizen Studio, avec les extensions TV et Samsung Certificate (manuel, compte Samsung requis).
2. Activer le mode développeur sur la TV (Apps, puis `12345`, IP du PC), puis `sdb connect <ip-tv>`.
3. Créer un certificat Samsung qui inclut le DUID de chaque TV.
4. App « bonjour » dans `src/` : `config.xml` et `index.html` minimal qui lit avec `avplay` une URL saisie à l'écran (un direct `.ts`, puis un film). Aucun identifiant dans le dépôt.
5. Relever sur la TV : version de Chromium (`navigator.userAgent`), besoin ou non de `webapis.js`, formats lus ou refusés, `max_connections`.

Sortie du M0 : une vraie vidéo du fournisseur à l'écran de la TV, et ce document corrigé avec les relevés.

## 8bis. CSS sur la cible (Tizen 6.5+, Chromium M85)
**Cible révisée le 2026-11-23** : la TV du propriétaire est « probablement de 2023 » (Tizen 7.0, M94). Le plancher est fixé à **Tizen 6.5 (2022, M85)**, à confirmer au M0 par `navigator.userAgent`. Le JS reste en ES2017 et en scripts classiques (D1) : cela ne coûte rien et protège si la TV s'avère plus ancienne.

Source : tableau « Web Engine Specifications » de Samsung (5.5 = M69, 6.0 = M76, 6.5 = M85, 7.0 = M94, 8.0 = M108, 9.0 = M120), caniuse, et les clones dans `research/clones` (citations : `research/README.md`).

| Propriété | Sur M85 | Règle chez nous |
|---|---|---|
| `backdrop-filter` | Oui (depuis M76) | Autorisé sur **1 ou 2 éléments fixes** (barre de navigation), jamais animé, jamais au-dessus de la vidéo. nyx-tv et VexonTV l'évitent pour raisons de performance : à mesurer au M0. Repli : verre simulé (ci-dessous). |
| `gap` en flexbox | Oui (depuis M84) | Autorisé. Sur M69/M76, il serait ignoré en silence : c'est la première chose à vérifier si la TV s'avère plus ancienne. |
| `inset` (M87), `aspect-ratio` (M88), `clamp()` (M79 : OK) | `inset` et `aspect-ratio` : non | `top/right/bottom/left` ; tailles en px (l'écran fait toujours 1920×1080) |
| `filter: blur()` | Oui | Seulement sur un calque statique, jamais animé |
| `mask-image` | Préfixe `-webkit-` seulement | Écrire `-webkit-mask-image` |
| Animations | — | Transitions et keyframes CSS sur `transform` et `opacity` uniquement ; pas de `linear()` (M113) |
| Filtres SVG (déplacement, réfraction) | Rendu logiciel | Interdits |

**Verre simulé (repli si `backdrop-filter` rame au M0)** : à chaque changement d'image de fond, on dessine l'affiche une seule fois dans un petit canvas (environ 240×135), flouté ou simplement agrandi. On l'exporte en blob, puis on remet le canvas à 0×0. Chaque panneau prend ce blob comme `background-image` (`background-size:1920px 1080px`, position = moins le décalage du panneau). Par-dessus : une teinte, un reflet intérieur d'1 px (`inset 0 1px 0`) et un bruit léger. **Au-dessus de la vidéo, rien ne peut être flouté**, car la vidéo `avplay` est un plan matériel sous la page : on y met une teinte unie.

Budget (guide mémoire Samsung) : une image 1920×1080 décodée coûte environ 8,3 Mo, et chaque calque composité w×h×4 octets. Images redimensionnées à leur taille d'affichage, `will-change` posé seulement pendant une animation, sauf sur ce qui bouge à chaque touche (rangées `.strip`, `.cells`, `.eprow`) et sur les fonds qui se fondent (`.art`, `.proj`) : un calque stable y évite de redessiner le fond à chaque début et fin de transition (2026-11-25). Pas de grandes ombres floues.

## 9. Risques techniques
- **Mémoire au moment du parse de `get_vod_streams`** (plusieurs dizaines de Mo de JSON) : traité par la synchronisation par catégorie (voir §5). Mesure du 2026-11-23, français et anglais, depuis le PC : 227 requêtes, 24,2 Mo reçus au lieu de 79, réponse la plus grosse 3,9 Mo, pic du tas JavaScript 43 Mo, 24 s. Le panel respecte `category_id`. Reste à mesurer sur la TV.
  Mesure du 2026-11-23 sur le compte réel du propriétaire (`tools/xtream-probe.mjs`, depuis le PC) : 21 799 chaînes, 106 298 films, 25 486 séries, soit 3,5 à 8 fois le catalogue de test. JSON reçu : 7,1 Mo pour les chaînes, 41,8 Mo pour les films et 29,9 Mo pour les séries, en 15 s au total. La synchro de l'app passe sans erreur dans Node. Le catalogue mêle une vingtaine de langues : les catégories françaises ne font qu'environ 1 400 chaînes, 8 900 films et 4 700 séries. Une synchro limitée aux catégories choisies diviserait donc le volume par dix environ.
- **Écart réel entre M69 et la TV** : la garde de syntaxe couvre la syntaxe, pas les API ; tester tôt sur la TV.
- **`tzOff` faux chez certains panels** (`time_now` absent) : se rabattre sur le fuseau local de la TV, comme le fait APL-TV.
