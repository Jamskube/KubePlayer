# PRD : KubePlayer

Date : 2026-11-23 · Statut : Approved (validé par le propriétaire le 2026-11-23) · Version : 1.0

## 1. Vue d'ensemble
KubePlayer est une application pour TV Samsung (Tizen 5.5+, modèles 2020 et plus récents). Elle lit le compte Xtream Codes de son propriétaire : chaînes en direct avec guide des programmes et replay, films et séries avec reprise de lecture. Usage personnel : l'app est installée en mode développeur sur les TV du foyer. Il n'y a ni publication sur le Samsung Store, ni activation, ni paiement, ni publicité.

## 2. Problème
- Les lecteurs IPTV commerciaux pour Tizen (IBO Player, Smart IPTV, Smarters…) font payer une activation par TV ou un abonnement. Certains embarquent publicité, suivi analytique et mises à jour par des canaux non sécurisés. L'analyse statique de Smarters 3.1.5.1 contient AdMob, Facebook Audience Network, Firebase et un point de mise à jour `http://` sur IP brute (voir `research/README.md`).
- Les catalogues Xtream sont énormes : plus de 5 000 chaînes et plus de 30 000 films et séries. Une app qui recharge tout à chaque démarrage, ou qui affiche des listes non virtualisées, met longtemps à démarrer et rame à la télécommande.
- Les apps open source étudiées prouvent que c'est faisable sur Tizen avec `avplay` : OpenIPTV, chouette-tv, nyx-tv, sous licence MIT. Aucune ne correspond à nos choix : catalogue énorme, interface en français, pas de mise à jour à distance, pas de service annexe.

## 3. Utilisateurs cibles
| Persona | Qui | Objectif | Douleur actuelle |
|---|---|---|---|
| **Le propriétaire** | Détient le compte Xtream, installe et configure l'app | Tout son catalogue sur la TV, sans frais d'activation ni pub | Apps payantes par TV, lentes sur gros catalogue |
| **Le spectateur du foyer** | Membre de la famille, non technique, n'utilise que la télécommande | Allumer, trouver sa chaîne ou reprendre sa série en quelques touches | Menus confus, attentes, perte de la position de lecture |

## 4. Exigences fonctionnelles

### FR-1 : Connexion au compte Xtream et synchronisation du catalogue
Description : saisir serveur, identifiant et mot de passe, valider le compte, puis télécharger et mettre en cache le catalogue complet.
User story : en tant que propriétaire, je veux saisir mes identifiants Xtream une seule fois, pour que l'app fonctionne ensuite à chaque démarrage sans rien ressaisir.
Acceptation :
- Étant donné le premier lancement, quand je saisis une URL de serveur, un identifiant et un mot de passe valides puis valide, alors l'app appelle `player_api.php?username=…&password=…`. Elle vérifie `user_info.auth == 1` et `user_info.status == "Active"`, enregistre les identifiants sur la TV, puis lance la synchronisation.
- Étant donné une synchronisation en cours, alors l'app télécharge `get_live_categories`, `get_live_streams`, `get_vod_categories`, `get_vod_streams`, `get_series_categories` et `get_series`. Elle les stocke dans IndexedDB et affiche une progression par étape (6 étapes nommées). La télécommande reste réactive pendant tout ce temps.
- Étant donné un catalogue déjà en cache, quand l'app démarre, alors l'accueil s'affiche depuis le cache sans appel réseau bloquant. Une resynchronisation en arrière-plan se lance si le cache a plus de 24 h.
- Étant donné un serveur saisi sans schéma, alors l'app essaie `https://` puis, en cas d'échec de connexion, `http://`.
- Étant donné `auth == 0`, un compte expiré ou désactivé, quand je valide, alors un message en français nomme la cause (« identifiants refusés », « abonnement expiré le JJ/MM/AAAA », « compte désactivé ») et le formulaire reste rempli, sauf le mot de passe.
- Étant donné un serveur injoignable (délai de 15 s dépassé), alors un message « serveur injoignable » s'affiche avec un bouton Réessayer.
Priorité : P0

### FR-2 : Chaînes en direct
Description : parcourir les catégories et chaînes du direct, lancer une chaîne et zapper.
User story : en tant que spectateur, je veux choisir une catégorie puis une chaîne et zapper avec CH+/CH-, pour regarder la télé comme avec ma box.
Acceptation :
- Étant donné l'écran Direct, alors les catégories s'affichent dans l'ordre du serveur, avec le nombre de chaînes. Sélectionner une catégorie affiche ses chaînes (numéro, logo `stream_icon`, nom).
- Étant donné une chaîne sélectionnée, quand j'appuie sur OK, alors la lecture démarre en plein écran sur `{serveur}/live/{user}/{pass}/{stream_id}.ts`, identifiant et mot de passe encodés en URL.
- Étant donné une lecture en cours, quand j'appuie sur CH+ ou CH-, alors la chaîne suivante ou précédente de la catégorie courante démarre. Le flux précédent est fermé AVANT l'ouverture du suivant : jamais deux connexions simultanées au fournisseur.
- Étant donné une catégorie de plus de 1 000 chaînes, quand je la parcours, alors le défilement reste fluide (voir NFR-3).
- Étant donné une chaîne dont le flux échoue, alors un message « chaîne indisponible » s'affiche dans le lecteur. L'app retente une fois automatiquement après 3 s, puis laisse zapper.
Priorité : P0

### FR-3 : Films (VOD)
Description : parcourir les films par catégorie, voir la fiche et lancer la lecture.
User story : en tant que spectateur, je veux parcourir les films par catégorie et voir leur fiche, pour choisir quoi regarder.
Acceptation :
- Étant donné l'écran Films, alors les catégories s'affichent. Une catégorie affiche une grille d'affiches (`stream_icon`) avec titre et note, chargée progressivement.
- Étant donné un film sélectionné, quand j'appuie sur OK, alors la fiche s'affiche (`get_vod_info` : résumé, durée, genre, année, distribution) avec un bouton Lire.
- Étant donné Lire, alors la lecture démarre sur `{serveur}/movie/{user}/{pass}/{stream_id}.{container_extension}`, l'extension venant de l'API et non codée en dur.
- Étant donné une affiche absente ou en erreur, alors une vignette neutre portant le titre la remplace.
Priorité : P0

### FR-4 : Séries
Description : parcourir les séries, choisir saison et épisode, et lancer la lecture.
User story : en tant que spectateur, je veux ouvrir une série, choisir la saison et l'épisode, pour suivre mes séries.
Acceptation :
- Étant donné l'écran Séries, alors les catégories puis une grille d'affiches s'affichent, comme pour les films.
- Étant donné une série ouverte, alors `get_series_info` est appelé. L'app affiche les saisons, puis les épisodes de la saison choisie (numéro, titre, durée).
- Étant donné un épisode, quand j'appuie sur OK, alors la lecture démarre sur `{serveur}/series/{user}/{pass}/{episode_id}.{container_extension}`.
- Étant donné la fin d'un épisode, alors l'épisode suivant de la saison est proposé avec un compte à rebours de 10 s, annulable avec Retour.
- Étant donné une série sans épisode renvoyé, alors un message « aucun épisode disponible » s'affiche.
Priorité : P0

### FR-5 : Lecteur vidéo
Description : lecture plein écran par `webapis.avplay` avec contrôles à la télécommande.
User story : en tant que spectateur, je veux mettre en pause, avancer et reculer avec la télécommande, pour contrôler ma lecture.
Acceptation :
- Étant donné une lecture, alors Lecture/Pause, ◀◀/▶▶ (±10 s, ±60 s en appui long) et Retour (quitter le lecteur) fonctionnent. La barre de progression s'affiche 5 s après chaque action. En direct, seuls Pause (si le flux le permet) et Retour sont actifs.
- Étant donné que l'app passe en arrière-plan (touche Home, source), alors le lecteur est suspendu (`suspend`) et la position est sauvegardée. Au retour, il reprend (`restore`) à la même position en moins de 3 s.
- Étant donné un flux figé (position inchangée pendant 10 s en lecture), alors le lecteur relance le flux une fois, puis affiche une erreur.
- Étant donné un codec non supporté par la TV, alors un message nomme le problème (« format non supporté par ce téléviseur ») au lieu d'un écran noir.
Priorité : P0

### FR-6 : Guide des programmes (EPG)
Description : afficher le programme en cours et le suivant pour les chaînes du direct.
User story : en tant que spectateur, je veux voir ce qui passe maintenant et ensuite sur chaque chaîne, pour choisir sans zapper au hasard.
Acceptation :
- Étant donné une chaîne focalisée dans la liste, alors l'app affiche le programme en cours (titre, horaires, barre de progression) et le suivant, via `get_short_epg&stream_id=…&limit=2`, mis en cache 30 min par chaîne.
- Étant donné une lecture en direct, quand j'appuie sur Info, alors le bandeau affiche le programme en cours et le suivant.
- Étant donné une chaîne sans données de guide, alors « Pas d'information de programme » s'affiche, sans erreur.
- Étant donné les horaires, alors ils s'affichent à l'heure locale de la TV (format 24 h).
Priorité : P1

### FR-7 : Favoris
Description : marquer des chaînes, films et séries comme favoris et les retrouver dans une catégorie dédiée.
User story : en tant que spectateur, je veux ajouter mes chaînes préférées aux favoris, pour ne pas les chercher parmi 5 000.
Acceptation :
- Étant donné un élément focalisé, quand j'appuie sur la touche jaune, alors il est ajouté ou retiré des favoris, avec une confirmation visuelle de 2 s.
- Étant donné l'écran Direct, Films ou Séries, alors la catégorie « Favoris » apparaît en premier dès qu'elle contient au moins un élément.
- Étant donné une resynchronisation où un favori a disparu du catalogue, alors il est retiré silencieusement des favoris.
- Étant donné un redémarrage de la TV, alors les favoris sont conservés.
Priorité : P1

### FR-8 : Reprise de lecture
Description : mémoriser la position des films et épisodes et proposer de reprendre.
User story : en tant que spectateur, je veux reprendre un film ou un épisode là où je l'ai arrêté, pour ne pas chercher la position.
Acceptation :
- Étant donné un film ou un épisode quitté après plus de 2 min et avant 95 % de sa durée, alors la position est enregistrée (toutes les 15 s et à la sortie).
- Étant donné un contenu avec une position enregistrée, quand je le relance, alors l'app propose « Reprendre à HH:MM:SS » ou « Recommencer ».
- Étant donné l'accueil, alors une rangée « Continuer à regarder » liste les 20 derniers contenus commencés, du plus récent au plus ancien.
- Étant donné un contenu dépassant 95 %, alors il est marqué vu et retiré de « Continuer à regarder ».
Priorité : P1

### FR-9 : Recherche
Description : rechercher une chaîne, un film ou une série par son nom.
User story : en tant que spectateur, je veux taper quelques lettres, pour trouver un titre précis dans un catalogue énorme.
Acceptation :
- Étant donné l'écran Recherche, quand je saisis au moins 2 caractères (clavier de la TV), alors les résultats s'affichent groupés (Chaînes, Films, Séries) en moins de 500 ms sur le catalogue en cache, sans appel réseau.
- Étant donné la recherche, alors la comparaison ignore la casse et les accents (« ete » trouve « Été »).
- Étant donné aucun résultat, alors « Aucun résultat pour « … » » s'affiche.
Priorité : P1

### FR-10 : Replay (catch-up)
Description : revoir une émission passée sur les chaînes qui proposent l'archive.
User story : en tant que spectateur, je veux revoir une émission diffusée plus tôt, pour ne pas rater ce que j'ai manqué.
Acceptation :
- Étant donné une chaîne avec `tv_archive == 1`, alors une icône replay est affichée. Ouvrir son replay liste les programmes passés sur `tv_archive_duration` jours (EPG via `get_simple_data_table`).
- Étant donné un programme passé, quand j'appuie sur OK, alors la lecture démarre sur `{serveur}/timeshift/{user}/{pass}/{durée_min}/{AAAA-MM-JJ:HH-MM}/{stream_id}.ts`, avec avance et retour actifs.
- Étant donné une chaîne sans archive, alors aucune entrée replay n'est proposée.
- Étant donné une archive refusée par le serveur, alors « Replay indisponible pour ce programme » s'affiche.
Priorité : P1

### FR-11 : Compte et réglages
Description : voir l'état du compte, forcer une resynchronisation et se déconnecter.
User story : en tant que propriétaire, je veux voir la date d'expiration de mon abonnement et resynchroniser à la demande, pour garder le catalogue à jour.
Acceptation :
- Étant donné l'écran Réglages, alors s'affichent le serveur, l'identifiant (sans le mot de passe), le statut, la date d'expiration (`exp_date`), le nombre de connexions max (`max_connections`) et la date de dernière synchronisation.
- Étant donné « Resynchroniser », alors FR-1 (synchronisation) se relance avec sa progression.
- Étant donné « Se déconnecter », après confirmation, alors identifiants, cache, favoris et positions sont effacés et l'écran de connexion s'affiche.
- Étant donné un abonnement qui expire dans moins de 7 jours, alors un avertissement s'affiche une fois par jour à l'accueil.
Priorité : P1

### FR-12 : Pistes audio et sous-titres
Description : choisir la piste audio et les sous-titres disponibles dans le flux.
User story : en tant que spectateur, je veux choisir la langue audio et les sous-titres, pour regarder en VO ou en VF.
Acceptation :
- Étant donné une lecture, quand j'ouvre le menu des pistes, alors l'app liste les pistes audio et de sous-titres (`getTotalTrackInfo`) avec leur langue. La sélection s'applique (`setSelectTrack`) en moins de 2 s.
- Étant donné un flux sans piste alternative, alors le menu indique « Aucune autre piste ».
- Étant donné une langue choisie, alors ce choix est réappliqué automatiquement au contenu suivant si la langue y existe.
Priorité : P1

### FR-13 : Dernière chaîne au démarrage
Description : option pour relancer la dernière chaîne regardée à l'ouverture de l'app.
User story : en tant que spectateur, je veux que l'app reprenne ma dernière chaîne à l'allumage, pour regarder la télé sans naviguer.
Acceptation :
- Étant donné l'option activée et une dernière chaîne connue, quand l'app démarre, alors cette chaîne se lance en plein écran ; Retour mène à l'accueil.
- Étant donné l'option désactivée (par défaut), alors l'app démarre sur l'accueil.
Priorité : P2

### FR-14 : Masquer des catégories
Description : cacher les catégories inutiles (langues étrangères, contenus adultes) pour alléger la navigation.
User story : en tant que propriétaire, je veux masquer les catégories que personne ne regarde, pour que le foyer ne voie que l'utile.
Acceptation :
- Étant donné Réglages > Catégories, alors je peux cocher ou décocher chaque catégorie (direct, films, séries). Les catégories masquées disparaissent des listes et de la recherche.
- Étant donné une resynchronisation, alors les choix de masquage sont conservés, y compris pour les catégories renommées si leur `category_id` est inchangé.
Priorité : P2

## 5. Exigences non fonctionnelles

Référence de mesure : TV Samsung de 2020 ou plus récente (Tizen 5.5+), interface en 1920×1080, catalogue de test d'au moins 5 000 chaînes et 30 000 films et séries (réel ou serveur factice).

| # | Catégorie | Exigence | Cible mesurable | Mesure |
|---|---|---|---|---|
| NFR-1 | Performance | Démarrage avec catalogue en cache | Accueil utilisable ≤ 3 s après lancement | Chronomètre, 5 lancements, médiane |
| NFR-2 | Performance | Première synchronisation du catalogue énorme | ≤ 90 s sur une connexion de 50 Mb/s ; touches traitées en ≤ 200 ms pendant la synchro | Chronomètre + log d'horodatage des touches |
| NFR-3 | Performance | Navigation dans les listes | Déplacement du focus visible ≤ 100 ms ; listes virtualisées, ≤ 150 éléments dans le DOM quelle que soit la taille de la liste | DevTools (Tizen Studio) : profilage + comptage DOM |
| NFR-4 | Performance | Zapping | Première image ≤ 3 s après CH+/CH- (médiane sur 20 chaînes) | Log horodaté entre la touche et l'événement de lecture d'`avplay` |
| NFR-5 | Fiabilité | Stabilité longue durée | 4 h de lecture continue + 200 zaps sans plantage ni redémarrage de l'app | Session de test manuelle |
| NFR-6 | Fiabilité | Fournisseur limité à 1 connexion | Jamais 2 flux ouverts simultanément | Revue du code du lecteur + test de zapping rapide (10 CH+ en 5 s) |
| NFR-7 | Sécurité | Identifiants | Stockés seulement sur la TV ; jamais dans le dépôt git, les logs ou les messages affichés | Grep du dépôt et des logs ; revue |
| NFR-8 | Sécurité | Code exécuté | Tout le code est dans le paquet `.wgt` : aucun script distant, aucune mise à jour à distance, aucun CDN | Revue de `config.xml` (CSP) + grep des `<script src="http` |
| NFR-9 | Stockage | Cache | Catalogue dans IndexedDB ; `localStorage` réservé aux réglages (< 100 Ko) | Inspection du stockage dans DevTools |
| NFR-10 | Compatibilité | Plateforme | Tizen 5.5+, profil TV, 1920×1080 ; sans framework lourd | Installation sur la TV cible |
| NFR-11 | Accessibilité | Lisibilité à 3 m | Texte ≥ 24 px en 1080p ; focus avec contraste ≥ 3:1 et toujours visible ; aucune action ne nécessite un pointeur | Revue visuelle sur la TV |
| NFR-12 | Langue | Interface | 100 % des textes visibles en français | Revue des chaînes de texte |

## 6. Périmètre

**DANS la v1 (pourquoi)**
- Compte Xtream unique : c'est le besoin réel du propriétaire.
- Direct, films, séries et lecteur (P0) : le cœur du produit.
- Guide, favoris, reprise, recherche, replay, pistes (P1) : jugés indispensables par le propriétaire, livrés juste après le socle.
- Dernière chaîne et masquage de catégories (P2) : confort sur gros catalogue, faible coût.

**HORS v1 (reporté à)**
- Playlists M3U et portails Stalker/MAC : v2, si un second fournisseur le demande.
- Multi-comptes et profils : v2.
- Contrôle parental par code : v2 ; le masquage FR-14 couvre le besoin immédiat.
- Publication sur le Samsung Store, activation, paiement : non prévu (usage perso).
- Enrichissement TMDB, sous-titres OpenSubtitles : v2 ; on utilise les métadonnées Xtream.
- Grille EPG complète (plusieurs heures × plusieurs chaînes) et XMLTV complet : v2 ; la v1 affiche en cours et suivant.
- Multi-vue, enregistrement, appairage téléphone, mise à jour automatique à distance : non prévu.
- DRM : non nécessaire pour Xtream.

**Hypothèses (impact si fausses)**
- La TV accepte le mode développeur et un certificat Samsung. Sinon, aucune installation possible : bloquant, vérifié au jalon M0.
- `avplay` lit les flux du fournisseur (`.ts` en direct, mp4/mkv en VOD). Sinon, il faut un repli et le périmètre lecteur grossit ; vérifié au M0.
- Le fournisseur répond à `get_short_epg` et `get_simple_data_table`. Sinon, il faut parser `xmltv.php` (fichier potentiellement de plus de 100 Mo) : FR-6 et FR-10 deviennent plus coûteux.
- Le fournisseur tolère le téléchargement complet du catalogue toutes les 24 h. Sinon, synchronisation par catégorie à la demande.

## 7. Parcours utilisateur principal

| Étape | Action | Réponse du système | Cas limites |
|---|---|---|---|
| 1 | Premier lancement | Écran de connexion (serveur, identifiant, mot de passe) | — |
| 2 | Saisie et validation | Vérification du compte, puis synchronisation en 6 étapes avec progression | Identifiants refusés, compte expiré, serveur injoignable (FR-1) |
| 3 | Fin de synchro | Accueil : Direct, Films, Séries, Recherche, Réglages, « Continuer à regarder » | Catalogue vide : message explicite |
| 4 | Direct > catégorie > chaîne > OK | Lecture plein écran, bandeau avec programme en cours et suivant | Chaîne indisponible : 1 nouvel essai puis message |
| 5 | CH+/CH- | Fermeture du flux, ouverture de la chaîne voisine | Zapping rapide : seul le dernier flux demandé s'ouvre |
| 6 | Retour, Séries > série > saison > épisode | Lecture, avec proposition de reprise si position connue | Épisode sans fichier : message |
| 7 | Touche Home pendant la lecture | Lecteur suspendu, position enregistrée | Retour dans l'app : reprise ≤ 3 s |
| 8 | Lancements suivants | Accueil depuis le cache ≤ 3 s, resynchronisation en arrière-plan si cache > 24 h | Pas de réseau : catalogue en cache navigable, lecture impossible avec un message |

## 8. Indicateurs de succès

| Indicateur | Cible | Référence actuelle | Mesure |
|---|---|---|---|
| Adoption | KubePlayer seule app IPTV utilisée au foyer pendant 2 semaines consécutives | App actuelle (à préciser) | Déclaratif du propriétaire |
| Démarrage | ≤ 3 s (NFR-1) | À mesurer sur l'app actuelle | Chronomètre |
| Zapping | ≤ 3 s médiane (NFR-4) | À mesurer sur l'app actuelle | Log |
| Stabilité | 0 plantage sur 2 semaines d'usage | — | Déclaratif + logs |
| Autonomie du foyer | Le spectateur lance une chaîne et reprend une série sans aide | — | Observation |

## 9. Risques

| Risque | Probabilité | Impact | Atténuation |
|---|---|---|---|
| Installation sur la TV bloquée (certificat Samsung, mode développeur) | Moyenne | Bloquant | Jalon M0 : app « bonjour » installée sur la TV avant tout développement |
| Formats VOD non supportés par `avplay` (audio DTS, certains mkv) | Moyenne | Moyen | Message explicite (FR-5) ; relever les formats réels du fournisseur au M0 |
| Catalogue énorme qui sature mémoire ou CPU de la TV | Haute | Élevé | Synchro dans un Web Worker, IndexedDB, listes virtualisées (pattern nyx-tv) ; mesure NFR-2/3 dès M1 |
| Connexions simultanées qui font bannir le compte | Moyenne | Élevé | Une seule instance de lecteur, fermeture avant ouverture (NFR-6) |
| Fournisseur sans `get_short_epg` ni archive | Faible | Moyen | Détection à la synchro ; FR-6/FR-10 se désactivent proprement |
| Certificat développeur Samsung expiré | Moyenne | Moyen | Noter la date d'expiration ; procédure de réinstallation documentée |

## 10. Jalons

| Jalon | Contenu | Critère de sortie |
|---|---|---|
| M0 — Faisabilité | Toolchain Tizen, certificat, app « bonjour » sur la TV ; un flux direct et un film du fournisseur joués par `avplay` | Vidéo réelle à l'écran de la TV |
| M1 — Socle (P0) | FR-1 à FR-5 | Parcours §7 étapes 1 à 7 passent ; NFR-1 à NFR-4 mesurés |
| M2 — Confort (P1) | FR-6 à FR-12 | Critères d'acceptation P1 passent ; NFR-5 tenu |
| M3 — Finitions (P2) | FR-13, FR-14 | Critères P2 passent ; 2 semaines d'usage (§8) |

Pas de date imposée : chaque jalon démarre quand le précédent est sorti.

## 11. Questions ouvertes
1. Quelle app IPTV est utilisée aujourd'hui ? Elle sert de référence pour les indicateurs §8.
2. Que valent `max_connections` et les formats du fournisseur (codec audio des films) ? À relever au M0.
3. Le fournisseur propose-t-il le replay (`tv_archive`) sur les chaînes regardées ? Si non, FR-10 descend en P2.
4. Combien de TV au foyer ? Le certificat développeur doit lister chaque TV (DUID).
5. Copier du code MIT (OpenIPTV, chouette-tv) avec attribution, ou seulement s'en inspirer ? Décision à prendre dans `/architect-design`.
