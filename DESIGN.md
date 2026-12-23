---
name: KubePlayer
description: Le catalogue Xtream du foyer, présenté comme un service de streaming, à 3 m de l'écran.
colors:
  progress-blue: "#aac7ff"
  stage-black: "#08090c"
  screen-black: "#0b0c10"
  focus-ink: "#0d0e12"
  projector-white: "#f4f4f8"
  title-white: "#f6f6fa"
  body-ink: "#e6e6ec"
  ink-secondary: "#c4c6d0"
  ink-tertiary: "#9a9ca8"
  ink-on-focus-muted: "#55575f"
  poster-slate: "#2c3c46"
  live-red: "#ff6b6b"
  error-rose: "#ffb4a9"
typography:
  display:
    fontFamily: "'Roboto Flex', 'SamsungOne', system-ui, sans-serif"
    fontSize: "84px"
    fontWeight: 300
    lineHeight: "92px"
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "'Roboto Flex', 'SamsungOne', system-ui, sans-serif"
    fontSize: "64px"
    fontWeight: 300
    lineHeight: "72px"
    letterSpacing: "-0.03em"
  title:
    fontFamily: "'Roboto Flex', 'SamsungOne', system-ui, sans-serif"
    fontSize: "44px"
    fontWeight: 400
    lineHeight: "52px"
    letterSpacing: "-0.02em"
  body:
    fontFamily: "'Roboto Flex', 'SamsungOne', system-ui, sans-serif"
    fontSize: "28px"
    fontWeight: 400
    lineHeight: "40px"
  label:
    fontFamily: "'Roboto Flex', 'SamsungOne', system-ui, sans-serif"
    fontSize: "24px"
    fontWeight: 500
    lineHeight: "32px"
    letterSpacing: "0.02em"
rounded:
  poster: "14px"
  poster-large: "16px"
  card: "20px"
  row: "22px"
  field: "24px"
  chip: "28px"
  button: "36px"
  sheet: "44px"
spacing:
  safe: "40px"
  player-edge: "96px"
  content-edge: "192px"
components:
  button:
    backgroundColor: "#ffffff1a"
    textColor: "{colors.body-ink}"
    typography: "{typography.body}"
    rounded: "{rounded.button}"
    padding: "0 36px"
    height: "72px"
  button-focus:
    backgroundColor: "{colors.projector-white}"
    textColor: "{colors.focus-ink}"
    rounded: "{rounded.button}"
    height: "72px"
  chip:
    backgroundColor: "#ffffff0d"
    textColor: "#a3a5b0"
    rounded: "{rounded.chip}"
    padding: "0 26px"
    height: "56px"
  chip-on:
    backgroundColor: "#ffffff29"
    textColor: "#ffffff"
    rounded: "{rounded.chip}"
    height: "56px"
  chip-focus:
    backgroundColor: "{colors.projector-white}"
    textColor: "{colors.focus-ink}"
    rounded: "{rounded.chip}"
    height: "56px"
  poster:
    backgroundColor: "{colors.poster-slate}"
    rounded: "{rounded.poster-large}"
    width: "209px"
    height: "314px"
  field:
    backgroundColor: "#ffffff0f"
    textColor: "{colors.title-white}"
    rounded: "{rounded.field}"
    padding: "0 20px 0 28px"
    height: "96px"
  list-row-focus:
    backgroundColor: "{colors.projector-white}"
    textColor: "{colors.focus-ink}"
    rounded: "{rounded.row}"
    height: "88px"
---

# Design System: KubePlayer

## 1. Overview

**Creative North Star: "La salle avant la séance"**

KubePlayer est une salle de cinéma presque noire. La seule lumière vient de l'écran, c'est-à-dire des affiches, des fonds et de la vidéo, et de ce que la télécommande désigne. Au repos, tout ce qui appartient à l'interface est feutré : surfaces à peine plus claires que le noir, texte gris clair, aucune couleur décorative. Au focus, l'élément s'allume : il devient blanc, grandit un peu et se détache par une ombre profonde. Le spectateur, à 3 m, sait toujours où il est parce qu'une seule chose brille.

La mise en page est fixe, en 1920×1080, pensée pour un écran de salon et jamais pour une fenêtre redimensionnable. Le contenu s'aligne sur un bord gauche à 192 px ; la zone sûre est de 40 px ; le lecteur s'étend jusqu'à 96 px des bords. L'image d'un titre se fond dans le noir de tous les côtés, sans bord visible, et ses couleurs éclairent tout l'écran. La densité reste basse : une rangée d'affiches, une ligne de chaînes, un panneau à la fois.

Le système refuse ce que `PRODUCT.md` nomme : les lecteurs IPTV classiques (tuiles colorées, menus chargés, logos partout, look des années 2015), les box opérateur (grilles denses, bandeaux bleus, typographie petite et serrée) et les tableaux de bord (chiffres, compteurs et statistiques mis en avant).

Le moteur impose sa loi : Chromium M85 au minimum (Tizen 6.5). Pas de `inset`, pas de `aspect-ratio`, pas de `linear()`, pas de filtre SVG ; on n'anime que `transform` et `opacity` ; `backdrop-filter` sur deux éléments fixes au plus, jamais au-dessus de la vidéo. L'arrière-plan de la page reste transparent pendant la lecture, parce que `avplay` dessine sous toute la page.

**Key Characteristics:**
- Scène presque noire (`#08090c` à `#0b0c10`), vignette sombre aux coins.
- Le focus est une lumière : inversion blanche, échelle 1,03 à 1,08, ombre profonde, halo discret.
- La couleur vient des images ; l'accent bleu ne sert qu'à la progression.
- Grands titres fins (graisse 300, tracking −0,03 em), texte jamais sous 24 px.
- Capsules et coins généreux (14 à 44 px), aucun angle vif.
- Mouvements courts sur `transform` et `opacity` uniquement.

## 2. Colors

Une palette retenue à l'extrême : des noirs, une gamme de blancs gris, et une seule couleur, réservée à la progression.

### Primary
- **Bleu de projection** (`progress-blue`) : l'unique accent. Il remplit les barres de progression des affiches, des épisodes et de « Reprendre ». Il n'apparaît nulle part ailleurs, ni sur un bouton, ni sur un titre, ni sur un fond.

### Neutral
- **Noir de salle** (`stage-black`) : le fond du `body` et de l'écran de connexion, la couche la plus profonde.
- **Noir d'écran** (`screen-black`) : le fond de chaque écran, juste au-dessus du noir de salle.
- **Encre de focus** (`focus-ink`) : le texte et les icônes posés sur un élément focalisé blanc.
- **Blanc projecteur** (`projector-white`) : le fond des éléments focalisés, les liserés de focus de 4 px autour des images, le remplissage de la barre de lecture.
- **Blanc de titre** (`title-white`) : les grands titres et les valeurs saisies.
- **Encre de lecture** (`body-ink`) : le texte courant par défaut.
- **Encre secondaire** (`ink-secondary`) : les résumés, les métadonnées, les icônes au repos.
- **Encre tertiaire** (`ink-tertiary`) : les libellés et les horaires. C'est le gris le plus clair qu'on s'autorise, environ 7:1 sur le noir d'écran ; ne jamais descendre en dessous.
- **Encre atténuée au focus** (`ink-on-focus-muted`) : les détails secondaires d'une ligne focalisée (numéro, programme), environ 6:1 sur le blanc.
- **Ardoise d'affiche** (`poster-slate`) : le dégradé radial qui remplace une affiche absente (`#6f8a96` → `#2c3c46` → `#0f161b`).

### Signal
- **Rouge direct** (`live-red`) : le point qui marque la chaîne en cours de lecture dans le Direct.
- **Rose d'erreur** (`error-rose`) : les messages d'erreur de la connexion.

### Named Rules
**The Single Light Rule.** L'accent bleu ne sert qu'à la progression, sur moins de 2 % de l'écran. Sa rareté est le système : s'il apparaît sur un bouton, c'est une erreur.

**The Images Bring the Color Rule.** Aucune surface de l'interface n'est teintée. Les halos d'ambiance (bleu `rgba(150,170,230,.16)`, ambre `rgba(200,150,120,.1)`) sont des lumières diffuses derrière le contenu, jamais des aplats. La lumière de l'écran vient de l'image du titre, réduite à quelques points flous et étirée derrière le contenu ; elle est plafonnée (`#969696`). Ce plafond ne couvre ni l'image nette ni les rangées soulevées : elles ont leurs voiles (`.shade-l`, `.shade-b`, `.backdrop::after`). Vérifier tout changement en mesurant les pixels derrière chaque texte avec des images toutes blanches : 4,5:1 au moins.

## 3. Typography

**Display Font:** Roboto Flex (avec SamsungOne, puis la police système)
**Body Font:** Roboto Flex (avec SamsungOne, puis la police système)

**Character:** une seule famille, en plusieurs graisses. Les titres sont grands et fins (300), comme le générique d'un film. Le texte courant est droit et lisible, et les libellés passent en 500 pour tenir à distance. Sur la TV, Roboto Flex n'est pas embarquée : c'est SamsungOne, la police du téléviseur, qui s'affiche.

### Hierarchy
- **Display** (300, 84/92 px, −0,03 em) : le titre de la une sur l'accueil et sur les fiches. Deux lignes au plus.
- **Headline** (300, 64/72 px, −0,03 em) : le titre des écrans de configuration (langues, synchronisation, réglages).
- **Title** (400, 44/52 px, −0,02 em) : le titre dans le lecteur, le titre de la carte de connexion. Une seule ligne, coupée par des points de suspension.
- **Body** (400, 28/40 px) : les résumés, les boutons, les lignes de réglage. Résumé limité à 760 px de large et à 3 lignes.
- **Label** (500, 24/32 px, +0,02 em) : les surtitres (« Bande-annonce », étape 2 sur 3), les métadonnées, les horaires. C'est le plancher de taille.

### Named Rules
**The 24 px Floor Rule.** Rien sous 24 px, nulle part (NFR-11 du PRD). Une pastille d'ancienneté, une étiquette d'affiche ou un point d'état n'y font pas exception.

**The Tabular Time Rule.** L'horloge, les durées et les horaires utilisent `font-variant-numeric: tabular-nums`, pour que les chiffres ne bougent pas pendant qu'ils changent.

## 4. Elevation

Le système est sombre et plat au repos, et il s'élève par la lumière. Les surfaces au repos se séparent par le ton (blanc à 4,5 à 10 %) et par un liseré intérieur d'un pixel, jamais par une ombre. L'ombre profonde apparaît avec le focus : elle accompagne l'élément qui s'allume et grandit. Le vrai verre flouté est réservé à des éléments fixes, deux au plus par écran : la carte de connexion sur son écran, le rail de navigation et la capsule de l'horloge ailleurs.

### Shadow Vocabulary
- **Reflet de repos** (`box-shadow: inset 0 1px 0 rgba(255,255,255,.18), inset 0 0 0 1px rgba(255,255,255,.06)`) : le bord haut qui accroche la lumière sur les boutons et les champs au repos.
- **Élévation de focus** (`box-shadow: 0 0 0 1px rgba(255,255,255,.65), 0 18px 40px rgba(0,0,0,.5), 0 0 56px rgba(255,255,255,.16)`) : un bouton, une ligne ou une puce focalisés. Le halo blanc à 16 % est la lumière du projecteur.
- **Liseré d'image** (`box-shadow: 0 0 0 4px #f4f4f8, 0 28px 56px rgba(0,0,0,.6)`) : une affiche ou une vignette d'épisode focalisée.
- **Verre** (`backdrop-filter: blur(28px) saturate(180%)` sur `rgba(24,26,33,.5)`, reflet `inset 0 1px 0 rgba(255,255,255,.3)`, ombre `0 30px 70px rgba(0,0,0,.55)`) : carte de connexion, rail, horloge.
- **Panneau opaque** (fond `rgba(38,39,46,.985)` : à 94 %, les textes placés derrière se lisaient au travers ; même règle pour le rail ouvert, ombre `0 30px 80px rgba(0,0,0,.6)`) : le panneau d'options du lecteur, posé au-dessus de la vidéo sans flou.

### Named Rules
**The Lit by Focus Rule.** Une surface au repos n'a pas d'ombre portée. L'ombre profonde et le halo arrivent avec le focus et repartent avec lui.

**The No Glass over Video Rule.** Rien ne floute la vidéo. Au-dessus de la lecture, les commandes sont des surfaces sombres translucides ou opaques.

## 5. Components

### Buttons
Feutrés au repos, éclatants au focus.
- **Shape :** capsule, 72 px de haut (rayon 36 px) ; carré de 72 px pour un bouton icône.
- **Repos :** aplat blanc à 10 %, texte encre de lecture, reflet de repos, texte 28 px en 500.
- **Focus :** fond blanc projecteur (dégradé `#fff` → `#e4e5ee`), texte encre de focus, échelle 1,03, élévation de focus. Transition `transform` en 150 ms.
- **Principal :** déjà blanc au repos (Lire, Se connecter) ; au focus, il gagne un anneau blanc de 4 px à 35 % et un halo plus large.
- **Désactivé :** opacité 50 %.

### Chips
- **Style :** capsule de 56 px (rayon 28 px), aplat blanc à 5 %, liseré intérieur à 5 %, texte 24 px en 500 et gris `#a3a5b0`.
- **État :** sélectionnée, aplat à 16 % et texte blanc ; focalisée, fond blanc projecteur, encre de focus et échelle 1,05.

### Cards / Containers
- **Affiches :** format 2:3, 209×314 px dans les catalogues (rayon 16 px) et 184×276 px dans les rangées (rayon 16 px). Liseré intérieur d'un pixel à 6 %. Au focus : échelle 1,06 à 1,08 et liseré d'image.
- **Reprendre :** 16:9, 405×228 px, rayon 18 px, image paysage du titre avec son nom, le temps restant et la progression posés sur un dégradé. Échelle 1,04 au focus.
- **Vignettes d'épisode :** 16:9, 400×225 px, rayon 20 px, échelle 1,05 au focus. Le résumé n'apparaît que sous l'épisode focalisé.
- **Progression :** piste de 4 px en blanc à 18 %, remplissage en bleu de projection, à l'intérieur de la carte.
- **Remplaçant :** ardoise d'affiche en dégradé radial, avec le titre dessus.

### Inputs / Fields
- **Style :** bloc de 96 px, rayon 24 px, aplat blanc à 6 %, libellé intégré de 24 px en encre tertiaire au-dessus d'une valeur de 28 px en 500.
- **Focus :** anneau plein de 3 px en blanc projecteur, aplat qui passe à 12 %, ombre `0 16px 36px rgba(0,0,0,.45)`.
- **Erreur :** message en rose d'erreur sous le formulaire, centré, 24 px.

### Navigation
- **Rail :** capsule de verre verticale de 88 px de large (rayon 44 px), à 40 px du bord gauche, avec des icônes rondes de 64 px. La destination active est un disque gris en dégradé (`#5d606a` → `#43464e`) ; au focus, elle passe en blanc projecteur à l'échelle 1,08.
- **Horloge :** capsule de 56 px en haut à droite (à 40 px des bords), chiffres tabulaires de 28 px.
- **Lignes de liste :** 88 à 96 px de haut, rayon 22 à 28 px. Au focus, toute la ligne s'inverse en blanc ; ses détails passent en encre atténuée au focus.

### Lecteur
- **Barre de lecture :** piste de 6 px en blanc à 22 %, remplissage blanc projecteur animé par `scaleX`, curseur rond de 24 px qui passe à 32 px avec un anneau à 25 % au focus.
- **Commandes :** Reculer, Pause, Avancer au centre ; « Depuis le début » à gauche ; « Audio et sous-titres » à droite. Elles disparaissent 5 s après la dernière action.
- **Panneau d'options :** panneau opaque de 640×1000 px à droite (rayon 36 px), lignes de 80 px. Le choix courant est marqué d'un point plein.

### La une (composant signature)
L'image du titre occupe tout l'écran sous un voile, et sa lumière descend jusqu'aux rangées. Le titre porte son vrai logo quand TMDB en a un clair en français (ou en anglais si le titre est le même) ; sinon il est en Display. Une ligne de métadonnées, trois lignes de résumé, puis Regarder (focalisé), Détails et favori. La une change toutes les 8 s par un fondu d'opacité de 400 ms, et ses lignes montent en place l'une après l'autre (18 px, 420 ms, 60 ms d'écart). « Reprendre » passe en premier ; quand le focus descend aux derniers arrivés, ils prennent sa place.

## 6. Do's and Don'ts

### Do:
- **Do** garder un seul focus fort par écran : inversion blanche, ou liseré blanc de 4 px pour une image, plus une échelle de 1,03 à 1,08.
- **Do** réserver le bleu de projection (`#aac7ff`) aux barres de progression.
- **Do** aligner le contenu sur le bord gauche à 192 px, avec titre à gauche et horloge à droite sur la même ligne (haut 40 px, hauteur 56 px).
- **Do** animer uniquement `transform` et `opacity`, en 120 à 250 ms pour le focus et les déplacements, et en 400 ms pour les fondus de la une. Courbe retenue par la direction E : `cubic-bezier(.2,0,0,1)`.
- **Do** laisser l'image du titre porter la couleur : fond pleine largeur, fondu par des voiles, jamais encadré.
- **Do** doubler toute information portée par la couleur d'un mot ou d'une icône : le point rouge du direct accompagne une chaîne déjà nommée.

### Don't:
- **Don't** ressembler aux lecteurs IPTV classiques (IPTV Smarters, IBO Player, Smart IPTV) : tuiles colorées, menus chargés, logos partout, look des années 2015.
- **Don't** ressembler à une box opérateur : grilles denses, bandeaux bleus, typographie petite et serrée.
- **Don't** ressembler à un tableau de bord : chiffres, compteurs et statistiques mis en avant. Les comptes du catalogue restent dans Réglages > À propos.
- **Don't** écrire un texte sous 24 px, ni un gris plus sombre que `#9a9ca8` sur le noir.
- **Don't** mettre de flou au-dessus de la vidéo, ni plus de deux `backdrop-filter` par écran.
- **Don't** utiliser `inset`, `aspect-ratio`, `linear()` ni de filtre SVG : le plancher est Chromium M85.
- **Don't** animer `box-shadow`, `width`, `height` ou `top` : si une ombre doit apparaître, on anime l'opacité d'un calque.
- **Don't** réutiliser un nom de classe CSS d'un autre écran (`.bar`, `.sel`, `.head`, `.big`) : les classes sont globales et les collisions ont déjà cassé le lecteur.
- **Don't** teinter une surface d'interface. Si un écran a l'air d'une app Android de 2015, c'est qu'il y a de la couleur ailleurs que dans les images.
