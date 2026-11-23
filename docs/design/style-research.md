# Recherche de style (2026-11-23)

Deux directions demandées par le propriétaire : **Liquid Glass premium minimal** et **Material 3 premium**. Maquettes : https://claude.ai/artifact/2d55z3rD6NTqhGf11jEdBW (privé). Contraintes moteur : `docs/planning/architecture.md` §8bis.

**Direction retenue le 2026-11-23 : E**, c'est-à-dire le visuel de D avec les mouvements décrits sous D. A, B, C et D restent ci-dessous comme historique ; leurs maquettes ont été retirées du canevas, qui ne montre plus que les écrans en style E (voir « Écrans » en fin de fichier).

Les valeurs marquées [dérivé] sont des recommandations ou des conventions de la communauté, pas des valeurs publiées par Apple ou Google.

## A. Liquid Glass (Apple, WWDC25 / tvOS 26)
Sources : https://developer.apple.com/videos/play/wwdc2025/219/ · https://developer.apple.com/videos/play/wwdc2025/356/ · HIG Materials, Tab bars, Focus and selection, Layout, Typography · https://dev.to/devyatov/liquid-glass-on-the-web-6-ways-to-build-it-with-css-and-svg-3m07

- **Principe** : le matériau courbe la lumière (lentille sur les bords, reflets qui suivent la géométrie). Le verre est réservé à la **couche de navigation et de contrôle**, jamais au contenu ; pas de verre sur du verre. On ne teinte que l'action principale, la couleur vient des images. Les rayons sont concentriques (rayon intérieur = rayon parent − marge).
- **tvOS** : barre d'onglets en haut, 68 px de haut à 46 px du bord, translucide ; seul l'onglet sélectionné est opaque. Le focus se lit par l'élévation, la lumière et l'animation ; Apple ne donne pas de valeur d'échelle.

| Token | Valeur |
|---|---|
| Zone sûre | 60 px haut et bas, 80 px sur les côtés |
| Typo (Inter 4, opsz ; titres en Inter Display) | Title1 76/96 · Title2 57/66 · Title3 48/56 · Headline 38/46 · Body 29/36 · Caption 25/32 · minimum 23 ; tracking −0,02 em à partir de 48 px |
| Verre normal, sombre | `blur(24px) saturate(170%)`, fond `rgba(20,20,24,.55)` [dérivé] |
| Verre clair | `rgba(255,255,255,.06)` + voile noir à 35 % sur image claire (HIG) |
| Reflet | `inset 0 1px 0 rgba(255,255,255,.18)` + liseré `0 0 0 1px rgba(255,255,255,.08)` [dérivé] |
| Ombre repos / focus | `0 4px 12px rgba(0,0,0,.25)` / `0 24px 48px rgba(0,0,0,.45)` [dérivé] |
| Rayons | barre et boutons en capsule ; cartes 20 px [dérivé] |
| Focus | échelle 1,08 (affiches), 1,05 (boutons), liseré renforcé, ombre profonde ; pas de parallaxe [dérivé] |
| Mouvement | `cubic-bezier(.2,.8,.2,1)` 300 ms (`linear()` exige M113) |

À éviter : des cartes givrées partout, mélanger verre normal et verre clair, du texte gris sur du verre, les dégradés décoratifs, les franges arc-en-ciel, la réfraction SVG (trop coûteuse sur TV).

## B. Material 3 (Compose for TV, M3 Expressive, YouTube TV en principe)
Sources : https://developer.android.com/design/ui/tv/guides/styles/focus-system · https://developer.android.com/design/ui/tv/guides/styles/layouts · sources androidx `tv-material` (Card.kt, TypeScaleTokens.kt, ShapeTokens.kt) · https://raw.githubusercontent.com/material-foundation/material-color-utilities/main/typescript/dynamiccolor/color_spec_2021.ts · https://design.google/library/expressive-material-design-google-research

Unités : la TV est conçue en 960×540 dp, donc 1 dp = 2 px en 1080p. Toutes les valeurs ci-dessous sont déjà en px.

| Token | Valeur |
|---|---|
| Couleurs sombres (tons) | surface N6 · container-lowest N4 · low N10 · container N12 · high N17 · highest N22 · on-surface N90 · on-surface-variant NV80 · outline-variant NV30 · primary P80 / on-primary P20. À régénérer depuis une seule teinte de départ calme (Material Theme Builder). Maquette : `#111318 #191c20 #1d2024 #282a2f #33353a #e2e2e9 #c4c6d0 #44474f #aac7ff` (bleu, approximatif) |
| Typo (Google Sans Flex OFL, ou Roboto Flex) | display-sm 72/88 · headline-sm 48/64 · title-lg 44/56 · title-md 32/48 (500) · body-md 28/40 · label-lg 28/40 (500) · label-md 24/32 ; rien sous 24 px |
| Formes | xs 8 · sm 16 · md 24 · lg 32 · xl 56 · full ; cartes 16 px, boutons en capsule |
| Marges | 96 px sur les côtés (zone sûre TV) ; grille de 12 colonnes de 104 px, gouttières de 40 px |
| Focus | affiches : 1,06 à 1,1 + anneau on-surface de 4 à 6 px, décalé de 4 px ; boutons et puces : inversion (fond clair, texte sombre) + 1,05 ; grandes tuiles : 1,025 à 1,05. Un seul indicateur fort à la fois |
| Navigation | rail d'icônes replié qui s'ouvre au focus, 5 ou 6 destinations |
| Mouvement | focus 150 ms `cubic-bezier(0.2,0,0,1)` ; déplacement 250 ms ; héros 350 ms ; couleur et opacité 150 ms ; jamais `box-shadow` animé (on anime l'opacité d'un pseudo-élément) |
| Héros | image 16:9 calée en haut à droite sous un voile ; carrousel de 5 s, fondu de 100 ms |

Sobriété premium : 90 % de l'écran sur les surfaces ; la couleur primaire à **un seul endroit** (indicateur actif, progression) ; les calques se séparent par le ton, pas par des bordures. Un seul geste « Expressive » : morphing du rayon au focus (16 → 24 px) ou titre plus gras au focus.

## C. Fusion (étape intermédiaire, non retenue)
Demande du propriétaire : garder B (Material 3), qu'il aime déjà, et le rendre plus premium en s'inspirant d'Apple. Maquette : artboard « C · Fusion » du même canevas.

| Élément | Vient de B (Material 3) | Ajout inspiré d'Apple |
|---|---|---|
| Navigation | Rail d'icônes à gauche, 5 destinations + Réglages | Le rail devient une **capsule de verre flottante** (88 px de large, rayon 44, à 40 px du bord), seul élément en verre de l'écran : `backdrop-filter: blur(24px) saturate(170%)`, fond `rgba(40,43,50,.5)`, reflet `inset 0 1px 0 rgba(255,255,255,.22)`, liseré 1 px à 6 %. L'élément actif est un cercle en aplat `rgba(255,255,255,.16)` (pas de verre sur du verre). Rayons concentriques : 44 − 12 = 32. |
| Fond | Surfaces tonales `#111318`, texte `#e2e2e9` / `#c4c6d0` | L'image du contenu occupe toute la largeur et se fond dans la surface par des voiles, sans bord visible |
| Focus | Bouton inversé (fond clair `#f1f1f6`, texte sombre) | Élévation : bouton plus grand (76 px contre 72), ombre profonde `0 22px 48px rgba(0,0,0,.5)`, liseré clair |
| Bouton secondaire | Capsule | Aplat translucide `rgba(255,255,255,.1)` + reflet intérieur, sans flou |
| Typo | Roboto Flex, échelle M3 | Titre 80/88 en graisse 580, tracking −0,022 em ; chiffres tabulaires pour l'heure et les durées |
| Cartes | 16:9, barre de progression en couleur d'accent | Rayon 20 px, liseré intérieur 1 px à 6 %, barre de progression en capsule **à l'intérieur** de la carte (marge 14 px), titre + ligne de détail |
| Couleur | Accent `#aac7ff` | L'accent n'apparaît plus **que** sur la progression ; les points du carrousel sont neutres. La couleur vient des images. |
| Bords | — | La rangée se fond vers la droite (effet de bord) au lieu d'être coupée net |

Coût sur la TV : un seul `backdrop-filter`, sur un élément fixe. À mesurer au M0 ; repli prévu : verre simulé (architecture §8bis).

## D. Signature (base visuelle de E, retenue le 2026-11-23)
C, enrichie de ce que montrent les composants « verre » de https://uberdesigner.ai/library?kind=ui (72 fiches parcourues, 22 lues, 12 vues en image). On en retient des **principes**, réécrits pour la TV. Leurs prompts et leurs fichiers ne sont ni copiés ni versionnés (licence : usage personnel, pas de repartage), et leurs effets en WebGL ou en filtres SVG sont hors de portée du téléviseur.

| Principe observé | Vu dans | Traduction dans KubePlayer |
|---|---|---|
| Scène presque noire, la seule couleur est la lumière | gloamery, spotlight-tabs | Fond `#0d0e12` (plus profond que B), vignette aux coins ; la couleur vient de l'image et de l'accent, nulle part ailleurs |
| Le focus est une lumière, pas un cadre | spotlight-tabs, cloisten, beamfall | Halo doux derrière l'élément focalisé (`radial-gradient` blanc à 16 %), en plus de l'inversion et de l'ombre. Pas de faisceau : trop chargé sur un écran plein de contenu |
| Une lumière colorée derrière le verre le fait vivre | brumavel, flow-tab-bar | Lueur d'ambiance derrière le rail, de la teinte dominante de l'image (ici `rgba(96,124,178,.3)`) ; neutre si l'image n'est pas lisible (CORS) |
| L'élément actif est une fenêtre plus claire dans le verre | spine-menu, glass-menu | Destination active du rail : dégradé radial `rgba(255,255,255,.30 → .12)` + reflet, sans second flou |
| Liseré qui accroche la lumière en haut | day-strip, cloisten | Reflet haut à 28 %, bas à 7 %, dégradé blanc 12 % → 2 % en tête de capsule |
| Grain de film | spotlight-tabs, gloamery | Tuile PNG 128 px de bruit à très faible alpha, répétée et fixe. Masque aussi le « banding » des dégradés sombres sur une dalle TV. Coût nul |
| Grands caractères fins | day-strip, trail-glass, gloamery | Titre 92/96 en graisse 300, tracking −0,03 em (au lieu de 80 px en 580 dans C) |
| Les cartes sont des sources de lumière | gloamery | Vignettes en dégradé radial (clair en haut à gauche) en attendant les vraies images ; tête de progression lumineuse (`box-shadow` de la couleur d'accent) |
| Progression visible du carrousel | day-strip (ligne du temps) | Quatre segments ; le segment actif se remplit pendant les 5 s d'affichage |

Idées gardées pour d'autres écrans : horloge géante et fine derrière une frise horaire avec repère « maintenant » (day-strip) pour **Direct / guide** ; carte de verre dans un rai de lumière (cloisten) pour **Connexion** ; lentille qui glisse d'un élément à l'autre (glass-menu) pour le **rail ouvert** ; progression racontée par la lumière (laser-engrave) pour la **synchronisation**.

### Mouvements « liquides » (même site, 22 composants, recherche `liquid`)
Vus image par image (pas en continu) : liquid-translate, liquid-search, droplet-button, pour-menu, flow-tab-bar, energy-morph. Tous sont des shaders WebGL. Sur la TV on n'anime que `transform` et `opacity` : on garde le **mouvement**, pas l'optique.

| Mouvement | Vu dans | Sur la TV |
|---|---|---|
| Goutte qui s'étire en pilule, l'avant part d'abord, l'arrière suit, léger rebond | liquid-translate, liquid-search | Oui : `scaleX` + `translateX` en images clés, extrémités en deux temps |
| Lumière qui traverse le verre et remplace le texte ; trait de lumière qui fait le tour du liseré | liquid-translate, liquid-search | Oui : bande en dégradé qui glisse dans la capsule rognée, texte en fondu |
| Lentille qui glisse vers l'élément choisi et s'affine avec la vitesse | glass-menu, liquid-search | Oui : étirement proportionnel à la distance, puis retour à la forme ronde |
| Panneau qui sort du bouton et y retourne | liquid-search, pour-menu | Oui : `scale` depuis l'origine du bouton + fondu des lignes une à une |
| Forme qui change (cercle, capsule, jauge) | energy-morph | En partie : tailles par `transform`, pas de rayon animé |
| Perle qui plonge sous le verre et ressort plus loin | flow-tab-bar | Non à l'identique ; remplacé par la lentille qui glisse |
| Gouttes qui se détachent et fusionnent ; image déformée par le verre | droplet-button, trail-glass, pour-menu | Non : demande WebGL ou un filtre SVG. À n'essayer qu'après mesure au M0 |

Maquette animée : artboard « E · Mouvements » (boucle de 20 s, `transform` et `opacity` seulement). Technique retenue pour toute forme qui s'étire : **trois pièces** (deux embouts arrondis qu'on translate, un centre qu'on met à l'échelle en X), avec les mêmes images clés et les mêmes courbes sur les trois, pour que les arrondis ne se déforment jamais. L'avant part en premier et dépasse un peu, l'arrière rattrape. Les deux éléments en vrai verre (rail, horloge) restent immobiles : la partie qui s'étire est une surface opaque de même teinte posée par-dessus. Quand le rail s'ouvre, le contenu est poussé à droite au lieu d'être recouvert.

Emplois prévus : fenêtre active du rail qui glisse d'une destination à l'autre ; rail qui s'étire en panneau avec les libellés ; capsule de l'horloge qui s'allonge pour un message (« Ajouté aux favoris », numéro de chaîne) puis se referme ; passage de lumière sur le titre quand le carrousel change ; focus qui glisse d'un bouton à l'autre.

Rien sous 24 px (C avait une ligne à 23 px, corrigée ici). Deux `backdrop-filter`, tous deux sur des éléments fixes : le rail et l'horloge (capsule de 56 px en haut à droite, même verre que le rail, demandée par le propriétaire le 2026-11-23). C'est le maximum autorisé (AGENTS.md) : tout autre élément « verre » sera simulé sans flou.

**YouTube TV** (Cobalt, leanback) : on reprend les principes (rail replié, inversion au focus, surface neutre et calme, la vidéo d'abord, aperçu différé au focus). On ne copie **pas** son identité : rouge, logo, YouTube Sans, ordre et mise en page exacts.

## Écrans (style E, 2026-11-23, en attente de retours)
Maquettes fixes 1920×1080 du même canevas : Connexion, Accueil (animé), Films, Fiche film, Série, Direct, Lecteur, Recherche, Réglages. Règles communes : bord de contenu à x = 192 ; titre de page à gauche et horloge à droite sur la même ligne (haut 40, hauteur 56) ; un seul focus fort par écran (inversion blanche + halo, ou agrandissement + liseré blanc de 4 px pour les images) ; l'accent n'apparaît que sur les barres de progression ; rien sous 24 px.

| Écran | Choix |
|---|---|
| Connexion | Carte de verre (seul flou de l'écran) dans un rai de lumière ; trois champs à libellé intégré ; « Vos identifiants restent sur ce téléviseur. » |
| Films | Le haut de l'écran présente le film qui a le focus (image de fond, titre, résumé, badges techniques) ; catégories en puces avec un bouton « Catégories » pour la liste complète ; grille d'affiches 2:3 de 7 colonnes (209×314), agrandies à 1,08 au focus. Le catalogue Séries reprend la même mise en page |
| Fiche film | Rail masqué (retour par la touche Retour) ; badges tirés de `get_vod_info` (définition, codec, audio) quand le serveur les fournit ; « Reprendre » avec progression, « Depuis le début », favori ; rangée « Du même genre » qui dépasse en bas |
| Série | Puces de saisons ; épisodes en cartes 16:9 (400×225) ; épisode vu marqué d'une coche, épisode en cours avec progression ; le résumé ne s'affiche que sous l'épisode qui a le focus |
| Direct | Liste de chaînes (numéro, logo, programme en cours et progression), ligne focalisée inversée ; aperçu vidéo 960×540 à droite, qui sera une fenêtre transparente sur le lecteur `avplay`, coins arrondis dessinés par la page ; lueur ambiante autour de l'aperçu, de teinte fixe ou tirée de l'image du programme, car la page ne peut pas lire les pixels de la vidéo ; frise des programmes avec repère « maintenant » et icône de replay sur les programmes passés |
| Lecteur | Aucun flou ni grain au-dessus de la vidéo : l'horloge et les boutons y deviennent des surfaces sombres translucides ; barre de lecture blanche (partie chargée plus claire) ; Reculer, Pause, Avancer au centre ; « Depuis le début » à gauche, « Audio et sous-titres » à droite |
| Recherche | Clavier à l'écran de l'application (6 colonnes, chiffres, Espace, Effacer) plutôt que le clavier système ; résultats regroupés en Films, Séries, Chaînes, la partie qui correspond à la saisie en blanc et en gras |
| Réglages | Carte du compte (état, date d'expiration, connexions, dernière synchronisation) au-dessus de la liste des sections ; lignes de réglage de 96 px, avec valeur et chevron ou interrupteur |

| Langues (premier lancement) | Étape 2 sur 3 de la première configuration : cases à cocher par langue, avec le nombre de chaînes, films et séries ; « VO sous-titrée » et « Langue non indiquée » à part ; carte de verre qui résume la sélection et le volume à télécharger (FR-15) |
| Fiche film (révisée) | Badges techniques retirés : `get_vod_info` décrit parfois l'affiche au lieu de la vidéo. Seul « 4K » reste, quand le nom ou la catégorie le dit. Bouton de version VF · VO ; rangée « Distribution » en portraits ronds de 140 px (FR-16) |
| Acteur | Portrait, nom, ligne d'infos, biographie courte, puis « Sur votre abonnement » : films et séries mêlés, du plus récent au plus ancien, avec le rôle ; le titre d'où l'on vient est marqué de sa progression |
| Lecteur, options | Panneau opaque à droite (pas de flou au-dessus de la vidéo) : Format d'image (Automatique, Bandes noires, Plein écran étiré), Audio, Sous-titres. La vidéo d'exemple est en 2,39:1 avec ses bandes noires, comme Automatique l'affiche |
| Accueil (remplace la première version) | La une montre le dernier titre arrivé dans la catégorie choisie (FR-18) : image de fond, titre, résumé, Regarder (focus), Détails, favori. En dessous, « Derniers arrivés » : 12 affiches marquées de leur ancienneté (« Hier », « 2 j »), le titre à la une souligné ; la une passe au suivant toutes les 8 s. En bas, « Reprendre » en cartes compactes (vignette, temps restant, progression). La première version reste sur la planche comme référence d'animation |
| Réglages, Accueil | Films ou Séries, puis la catégorie en pastilles aux noms nettoyés (FR-17), Nouveautés par défaut ; durée du défilement ; afficher ou non « Reprendre » |

Écrans restant à dessiner : première synchronisation, messages d'erreur (abonnement expiré, serveur injoignable), saisie d'un numéro de chaîne.
