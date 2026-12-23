// Réglages: account card and sections on the left, the chosen section's controls on the right.
// Each section is a list of rows; a row holds the buttons moved through with ◀ ▶, ▲ ▼ go from row to row.
KP.screens.settings = function () {
  'use strict';
  var A = KP.app, esc = A.esc, S = KP.sysControls;
  var FITS = [['auto', 'Automatique'], ['bars', 'Bandes noires'], ['fill', 'Plein écran étiré']];
  // Country names as names.js writes them.
  var COUNTRIES = ['France', 'Belgique', 'Suisse', 'Canada', 'États-Unis', 'Royaume-Uni'];
  var SECTIONS = ['Compte', 'Profils', 'Accueil', 'Lecture', 'Sous-titres', 'Direct et guide', 'Catégories masquées', 'Langues', 'Système', 'À propos'];
  var YES_NO = [[true, 'Oui'], [false, 'Non']];
  var TYPES = [['live', 'Direct'], ['vod', 'Films'], ['series', 'Séries']];
  var EPG_STEP = 30, EPG_MAX = 720;

  var el = document.createElement('div');
  el.className = 'scr settings';
  el.innerHTML =
    '<div class="halo1" aria-hidden="true"></div><h1 class="page">Réglages</h1><div class="clock glass"></div>' +
    '<aside class="side"><div class="acct"><span class="avatar"></span><span class="col"><span class="c3 small">Compte Xtream</span><span class="user"></span></span></div>' +
    '<span class="c2 small state"></span><span class="c3 small synced"></span>' +
    '<div class="navs">' + SECTIONS.map(function (s) { return '<button class="nav">' + s + '</button>'; }).join('') + '</div></aside>' +
    '<section class="pane"></section>';
  var $ = function (s) { return el.querySelector(s); };
  var navs = el.querySelectorAll('.nav'), pane = $('.pane');
  var meta = null, sIdx = 0, zone = 'nav', row = 0, col = 0, rows = [], worker = null, stopClock = null, hideType = 'live';
  var P = KP.profiles, editId = null, lockType = 'live';
  // Row label -> the control's state before the key that changed it, for one render (settle).
  var was = {}, diagnostic = false, savedRow = 0;
  // A new visit to Réglages asks for the parental code again.
  if (P) P.relock();

  function account() { return A.load('account') || {}; }
  function dateFr(ms) {
    var d = new Date(ms), M = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    return d.getDate() + ' ' + M[d.getMonth()] + ' ' + d.getFullYear();
  }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  function dayMonth(ms) { var d = new Date(ms); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ' + hhmm(ms); }

  function side() {
    var a = account(), m = meta || {}, acc = m.account || {};
    if (diagnostic) {
      $('.avatar').textContent = 'K';
      $('.user').textContent = 'Compte actuel';
      $('.state').textContent = 'Statistiques locales';
      $('.synced').textContent = 'Aucun test envoyé au serveur';
      return;
    }
    $('.avatar').textContent = (a.user || '?').charAt(0).toUpperCase();
    $('.user').textContent = a.user || '';
    $('.state').innerHTML = acc.exp ? '<span class="dot"></span>' + (acc.exp > Date.now() ? 'Actif · expire le ' : 'Expiré le ') + dateFr(acc.exp) : '';
    $('.synced').textContent = [acc.maxConn ? acc.maxConn + (acc.maxConn > 1 ? ' connexions' : ' connexion') : '', m.at ? 'synchronisé le ' + dateFr(m.at) + ' à ' + hhmm(m.at) : ''].filter(Boolean).join(' · ');
  }

  // A swallowed localStorage failure must not look saved.
  function set(k, v) {
    if (!A.setSetting(k, v)) full();
    paint(true);
  }
  function full() { A.toast('La mémoire du téléviseur est pleine.', { title: 'Réglage non enregistré' }); }
  // A yes/no row shows a switch: one item, OK flips it.
  function toggle(label, sub, on, run) { return { label: label, sub: sub, sw: true, items: [{ on: on, run: run }] }; }
  // A segmented choice bound to setting k; def is the value when the setting is missing.
  function choice(label, sub, k, opts, def) {
    var s = A.settings(), cur = s[k] == null ? def : s[k];
    if (opts === YES_NO) return toggle(label, sub, !!cur, function () { set(k, !cur); });
    return { label: label, sub: sub, seg: true, items: opts.map(function (o) {
      return { text: o[1], on: o[0] === cur, run: function () { set(k, o[0]); } };
    }) };
  }
  // One field of the subtitle look (KP.subStyle.FIELDS entry); a font the TV lacks is not offered.
  function subChoice(f) {
    var SS = KP.subStyle, st = SS.norm(A.settings().subStyle), opts = f[0] === 'font' ? SS.fonts() : f[2];
    return { label: f[1], seg: true, items: opts.map(function (o) {
      return { text: o[1], on: o[0] === st[f[0]], run: function () { st[f[0]] = o[0]; set('subStyle', st); } };
    }) };
  }
  // The height of the subtitles: a graduated slider, ◀ ▶ save each step at once (key).
  function subSlider(f) {
    var st = KP.subStyle.norm(A.settings().subStyle);
    return { label: f[1], sub: 'Plus à gauche, plus bas sur l’image.', slider: true, items: f[2].map(function (o) {
      return { text: o[1], on: o[0] === st.pos, run: function () { st.pos = o[0]; set('subStyle', st); } };
    }) };
  }
  function offsetText(min) {
    if (!min) return 'Aucun';
    var h = Math.floor(Math.abs(min) / 60), m = Math.abs(min) % 60;
    return (min > 0 ? '+' : '−') + (h ? h + ' h' : '') + (m ? (h ? ' ' : '') + m + ' min' : '');
  }

  // Row shapes: { label, sub, items: [{ text, on, run }] } (one item = an action line, several = a choice);
  // { label, value } a read-only line; { cats: true, items } a grid of chips filled once the categories are read.
  function serverRows() {
    var d = A.serverStats(), m = meta || {};
    var list = [{ items: [{ text: 'Actualiser les mesures', run: function () { paint(true); } }] }];
    if (!d) return list.concat({ label: 'Compte', value: 'Aucun compte actif' });
    var state = d.status ? 'Pause HTTP ' + d.status : d.wait ? 'Limite locale' :
      d.recent >= d.background ? 'Aperçus limités' : 'Aucune pause';
    if (d.wait) state += ' · ' + d.wait + ' s';
    else if (d.rest && !d.status) state = 'Pause après échecs · ' + d.rest + ' s';
    var count = d.hits + d.misses;
    list.push({ label: 'Demandes API', value: state, sub: d.status && d.status !== 429 ? 'Reprise par synchronisation manuelle' : 'Hors vidéo et images' });
    list.push({ label: 'Dernières 60 secondes', value: d.recent + ' / ' + d.limit + ' · ' + d.queued + ' en attente' });
    list.push({ label: 'Depuis le démarrage', value: d.total + (d.total > 1 ? ' envois' : ' envoi') + ' · ' + d.skipped + (d.skipped > 1 ? ' évités' : ' évité') });
    list.push({ label: 'Fiches en cache', sub: 'Mémoire et stockage local', value: count ? Math.round(100 * d.hits / count) + ' % · ' + d.hits + ' sur ' + count : 'Aucune consultation' });
    list.push({ label: 'Dernier succès API', value: d.lastOK ? dayMonth(d.lastOK) : 'Aucun cette session' });
    list.push({ label: 'Dernière synchronisation', value: m.at ? dayMonth(m.at) : 'Inconnue' });
    list.push({ label: 'Dernier refus', log: true, value: d.incident ? dayMonth(d.incident.at) + ' · ' + d.incident.msg : 'Aucun refus enregistré pour ce compte' });
    return list;
  }
  function build() {
    if (diagnostic) return serverRows();
    var sec = SECTIONS[sIdx], s = A.settings(), a = account(), m = meta || {}, list = [];
    if (sec === 'Compte') {
      list.push({ label: 'Serveur', value: String(a.resolved || a.server || '').replace(/^https?:\/\//, '') });
      list.push({ label: 'Utilisateur', value: a.user });
      list.push({ items: [{ text: 'Changer de compte', run: function () { A.push('login'); } }] });
      var saved = savedAccounts(a);
      if (saved.length > 1) list.push({ items: [{ text: 'Comptes enregistrés (' + saved.length + ')', run: function () { chooseAccount(saved, a); } }] });
    } else if (sec === 'Profils') {
      if (P) profileRows(list);
    } else if (sec === 'Accueil') {
      var home = s.home || {}, type = home.type === 'series' ? 'series' : 'vod';
      list.push({ label: 'Catégorie à la une', seg: true, items: [['vod', 'Films'], ['series', 'Séries']].map(function (t) {
        return { text: t[1], on: t[0] === type, run: function () { A.setSetting('home', { type: t[0] }); paint(true); } };
      }) });
      var catRow = { cats: true, items: [] };
      list.push(catRow);
      list.push(toggle('Défilement automatique de la une', '', s.rotate !== false, function () {
        A.setSetting('rotate', A.settings().rotate === false); paint(true);
      }));
      list.push(choice('Au démarrage', 'Proposer de reprendre la dernière chaîne regardée.', 'startLast', [['ask', 'Proposer'], ['never', 'Ne rien proposer']], 'ask'));
      KP.db.getCats(type).then(function (cats) {
        if (rows.indexOf(catRow) < 0) return;
        var cur = home.cat || ((cats || []).filter(function (c) { return /nouveaut/i.test(c.name); })[0] || {}).id;
        catRow.items = (cats || []).map(function (c) {
          return { text: c.name, on: c.id === cur, run: function () { A.setSetting('home', { type: type, cat: c.id }); paint(true); } };
        });
        fill(catRow);
      });
    } else if (sec === 'Lecture') {
      list.push({ label: 'Format d’image par défaut', sub: 'Automatique respecte la forme du film ; il se change aussi pendant la lecture.', seg: true, items: FITS.map(function (f) {
        return { text: f[1], on: (s.fit || 'auto') === f[0], run: function () { A.setSetting('fit', f[0]); KP.player.setFit(f[0]); paint(true); } };
      }) });
      list.push(choice('Langue audio préférée', 'Choisie au lancement quand le flux la propose.', 'audioLang', [['fr', 'Français'], ['en', 'Anglais'], ['', 'Celle du flux']], ''));
      list.push(choice('Proposer l’épisode suivant', 'Une minute avant la fin : OK le lance, toute autre touche l’écarte.', 'autoNext', YES_NO, true));
      list.push(choice('Éviter les spoilers', 'Masquer les images, titres et résumés des épisodes non vus.', 'hideSpoilers', YES_NO, false));
      list.push(choice('Passer le générique', 'Début et récapitulatif des épisodes.', 'skipIntro', [['ask', 'Proposer'], ['auto', 'Toujours'], ['off', 'Jamais']], 'ask'));
      list.push(choice('Reconnexion automatique', 'Relance le flux coupé et reprend au même endroit, pendant environ 5 min. Ensuite, OK réessaie.', 'reconnect', YES_NO, true));
      list.push(choice('Réserve des films et séries', 'Grande : démarre un peu plus lentement, s’arrête moins souvent.', 'vodBuffer', [['normal', 'Normale'], ['large', 'Grande']], 'normal'));
      list.push(choice('Horloge pendant la lecture', '', 'clockOSD', YES_NO, false));
      if (KP.screens.services) list.push({ label: 'Lecture avancée et services', sub: 'Pause du direct, qualité, sous-titres en ligne, suivi Simkl.', items: [{ text: 'Ouvrir', run: function () { A.push('services'); } }] });
      list.push({ label: 'Clé TMDB', sub: s.tmdbKey ? 'Bandes-annonces officielles activées.' : 'Pour les bandes-annonces officielles. Gratuite sur themoviedb.org.', input: s.tmdbKey || '',
        items: [{ text: s.tmdbKey ? 'Modifier' : 'Saisir', run: function () { var k = $('.tkey'); if (k) k.focus(); } }] });
      list.push({ label: 'Clé OMDb', cls: 'tkey okey', input: s.omdbKey || '',
        sub: s.omdbKey ? 'Notes IMDb, Rotten Tomatoes et Metacritic activées sur les fiches.' : 'Pour les notes IMDb, Rotten Tomatoes et Metacritic sur les fiches. Gratuite sur omdbapi.com.',
        items: [{ text: s.omdbKey ? 'Modifier' : 'Saisir', run: function () { var k = $('.okey'); if (k) k.focus(); } }] });
    } else if (sec === 'Sous-titres') {
      var sst = KP.subStyle.norm(s.subStyle);
      list.push({ label: 'Pendant la lecture, le bouton Audio et sous-titres règle aussi tout ceci, avec l’aperçu sur l’image.', value: '' });
      list.push({ subPreview: sst });
      KP.subStyle.FIELDS.forEach(function (f) {
        if (f[0] === 'bgA' && sst.bg === 'none') return;
        if (f[0] === 'pos') list.push(subSlider(f));
        else if ((f[0] === 'font' ? KP.subStyle.fonts() : f[2]).length > 1) list.push(subChoice(f));
      });
    } else if (sec === 'Direct et guide') {
      var off = Number(s.epgOffsetMin) || 0;
      if (KP.xmltv) list.push({ label: 'Guide XMLTV', sub: KP.xmltv.status(), items: [
        { text: 'Actualiser', run: function () {
          A.toast('Actualisation du guide en arrière-plan…');
          KP.xmltv.refresh().then(function (ok) {
            if (!el.isConnected) return;
            paint(true);
            A.toast(ok ? 'Guide TV mis à jour' : KP.xmltv.status());
          });
        } }
      ] });
      list.push({ label: 'Décalage du guide', sub: 'Si les programmes affichés sont en avance ou en retard sur l’heure.', items: [
        { text: '−30 min', run: function () { set('epgOffsetMin', Math.max(-EPG_MAX, off - EPG_STEP)); } },
        { text: offsetText(off), on: true, run: function () { set('epgOffsetMin', 0); } },
        { text: '+30 min', run: function () { set('epgOffsetMin', Math.min(EPG_MAX, off + EPG_STEP)); } }
      ] });
    } else if (sec === 'Catégories masquées') {
      // Porno (genres.js): hidden unless shown here; never in the home rows nor the suggestions; a child profile
      // never sees it nor this switch.
      if (!(P && P.restricted())) list.push(toggle('Afficher la catégorie Porno', 'Films pour adultes, à part : jamais dans l’accueil ni dans Découvrir.', !!s.showAdult, function () { set('showAdult', !s.showAdult); }));
      list.push({ label: 'Masquer des catégories', sub: 'Les catégories cochées disparaissent des listes et de la recherche.', seg: true, items: TYPES.map(function (t) {
        return { text: t[1], on: t[0] === hideType, run: function () { hideType = t[0]; paint(true); } };
      }) });
      var hidRow = { cats: true, items: [] }, htype = hideType;
      list.push(hidRow);
      KP.db.getCats(htype).then(function (cats) {
        if (rows.indexOf(hidRow) < 0) return;
        // The stored list, not the child profile's view that adds the locked categories; those are not listed.
        var hidden = ((A.load('settings') || {}).hiddenCats || {})[htype] || [];
        var lockedIds = P && P.restricted() ? P.locked(htype).map(String) : [];
        hidRow.items = KP.catlib.orderCats(htype, KP.genres.withManga(htype, cats || [])).filter(function (c) { return lockedIds.indexOf(String(c.id)) < 0 && c.id !== KP.catlib.ADULT; }).map(function (c) {
          var it = { text: (c.country ? c.country + ' · ' : '') + c.name, on: hidden.indexOf(c.id) >= 0, run: function () { toggleHidden(htype, c.id, it); } };
          return it;
        });
        if (!hidRow.items.length) { list.push({ label: 'Aucune catégorie synchronisée.', value: '' }); render(); } else fill(hidRow);
      });
    } else if (sec === 'Langues') {
      var langs = (m.langs || s.langs || []).map(function (c) { return KP.lang.label(c); }).join(', ');
      list.push({ label: 'Langues gardées', value: langs || 'Toutes' });
      list.push({ items: [{ text: 'Changer les langues', run: chooseLangs }] });
      // Live is kept by country, not by language (sync-worker group()): Belgian channel names state no language.
      var countries = A.liveCountries().slice(), cRow = { label: 'Pays des chaînes', sub: 'Appliqué à la prochaine synchronisation.', value: countries.join(', ') };
      list.push(cRow);
      list.push({ cats: true, items: COUNTRIES.map(function (name) {
        var it = { text: name, on: countries.indexOf(name) >= 0, run: function () {
          var i = countries.indexOf(name);
          if (i >= 0 && countries.length === 1) { A.toast('Gardez au moins un pays.'); return; }
          if (i >= 0) countries.splice(i, 1); else countries.push(name);
          if (!A.setSetting('countries', countries.slice())) { full(); return; }
          it.on = i < 0;
          cRow.value = countries.join(', ');
          render();
        } };
        return it;
      }) });
      list.push({ items: [{ text: 'Synchroniser maintenant', run: function () { A.push('sync', { again: true, langs: m.langs || s.langs || ['fr'] }); } }] });
    } else if (sec === 'Système') {
      list.push({ items: [{ text: 'État du serveur', run: function () {
        savedRow = row;
        diagnostic = true;
        paint();
      } }] });
      list.push({ label: 'Sauvegarde', sub: 'Réglages, favoris, reprises et listes, dans Téléchargements › ' + KP.backup.FILE + '. Restaurer : maintenez OK.', items: [
        { text: 'Exporter', run: exportBackup }, { text: 'Restaurer', hold: true, run: restoreBackup }
      ] });
      list.push(toggle('Mesurer le défilement', 'Affiche les performances de navigation pendant cette session.', KP.scroll.enabled(), function () {
        KP.scroll.enable(!KP.scroll.enabled());
        paint(true);
      }));
    } else {
      var c = m.counts || {};
      list.push({ label: 'Catalogue', value: [[c.live, ' chaînes'], [c.vod, ' films'], [c.series, ' séries']].map(function (x) { return (x[0] || 0).toLocaleString('fr-FR') + x[1]; }).join(' · ') });
      var v = '';
      try { v = tizen.application.getCurrentApplication().appInfo.version; } catch (e) { /* Chrome */ }
      list.push({ label: 'KubePlayer', value: v ? 'version ' + v : 'version de développement' });
      // How this screen draws the 1920 px page: a density of 2 means pictures need twice the pixels (catlib.thumb).
      list.push({ label: 'Écran', value: screen.width + ' × ' + screen.height + ' · densité ' + (Math.round((self.devicePixelRatio || 1) * 100) / 100) });
      list.push({ label: 'Touches de couleur', sub: 'Vert : Recherche · Jaune : Direct · Bleu : Réglages. Un écran peut garder une couleur pour lui (Direct : vert = favori).', value: '' });
      list.push({ label: 'Touche PRE-CH', value: 'Revient à la chaîne précédente' });
      // Attribution required by TMDB's API terms.
      list.push({ label: 'Distribution et bandes-annonces', sub: 'Ce produit utilise l’API TMDB sans être approuvé ni certifié par TMDB.', value: 'TMDB' });
      list.push({ label: 'Notes IMDb, Rotten Tomatoes et Metacritic', sub: 'Fournies par l’API OMDb (omdbapi.com).', value: 'OMDb' });
      var errs = A.load('errors') || [];
      list.push({ label: 'Journal des erreurs', value: errs.length ? errs.length + (errs.length > 1 ? ' erreurs' : ' erreur') : 'Aucune erreur' });
      // The button before the lines, held: the focus lands on it, and ▼ then scrolls the lines (key).
      if (errs.length) list.push({ items: [{ text: 'Maintenir OK pour effacer le journal', hold: true, run: function () {
        if (!A.save('errors', [])) A.toast('La mémoire du téléviseur est pleine.', { title: 'Effacement impossible' });
        paint(true);
      } }] });
      errs.forEach(function (e) { list.push({ label: dayMonth(e.at), value: e.msg, log: true }); });
    }
    return list;
  }

  // Réglages > Profils. Every change asks for the parental code once it exists (profiles.js requirePin).
  function guard(fn) { return function () { P.requirePin(fn); }; }
  // In a child profile every Réglages action asks for the code (settings, hidden categories, account, backup,
  // services: all shared or able to undo its limits), except going to another profile (`free`, which asks itself).
  function run(it) {
    if (P && P.isChild() && !it.free) P.requirePin(it.run); else it.run();
  }
  function saved(ok) {
    if (!ok) A.toast('La mémoire du téléviseur est pleine.', { title: 'Non enregistré' });
    paint(true);
  }
  function profileRows(list) {
    var cur = P.active(), all = P.list(), pin = P.hasPin();
    var e = all.filter(function (p) { return p.id === editId; })[0];
    if (e) { editRows(list, e, cur, pin); return; }
    editId = null;
    list.push({ label: 'Profil en cours', value: cur.name + (cur.child ? ' · Enfant' : '') });
    if (all.length > 1) list.push({ items: [{ text: 'Changer de profil', free: true, run: function () { A.push('profiles'); } }] });
    all.forEach(function (p) {
      list.push({ label: p.name, sub: (p.child ? 'Enfant' : 'Adulte') + (p.lock && pin ? ' · code à l’ouverture' : ''),
        items: [{ text: 'Modifier', run: guard(function () { editId = p.id; paint(); }) }] });
    });
    if (all.length < P.MAX) list.push({ items: [{ text: 'Ajouter un profil', run: guard(function () {
      var p = P.create();
      if (!p) { saved(false); return; }
      editId = p.id;
      paint();
    }) }] });
    list.push({ label: 'Code parental', sub: pin ? 'Demandé pour gérer les profils et ouvrir un profil protégé.' : 'Quatre chiffres, pour verrouiller des catégories et protéger les profils.',
      items: pin ? [{ text: 'Changer', run: guard(newPin) }, { text: 'Retirer', run: guard(dropPin) }] : [{ text: 'Définir', run: newPin }] });
    // Locks can exist without a code (restored from a backup): they are listed so they can be seen and freed.
    var anyLock = TYPES.some(function (t) { return P.locked(t[0]).length > 0; });
    if (!pin && !anyLock) return;
    list.push({ label: 'Catégories verrouillées', sub: pin ? 'Invisibles dans les profils Enfant, avec chaque titre qu’elles contiennent.' :
      'Invisibles dans les profils Enfant. Définissez un code pour les protéger : sans code, tout le monde peut les libérer.', seg: true, items: TYPES.map(function (t) {
      return { text: t[1], on: t[0] === lockType, run: function () { lockType = t[0]; paint(true); } };
    }) });
    var lockRow = { cats: true, items: [] }, ltype = lockType;
    list.push(lockRow);
    KP.db.getCats(ltype).then(function (cats) {
      if (rows.indexOf(lockRow) < 0) return;
      var on = P.locked(ltype).map(String);
      lockRow.items = KP.catlib.orderCats(ltype, cats || []).map(function (c) {
        var it = { text: (c.country ? c.country + ' · ' : '') + c.name, on: on.indexOf(String(c.id)) >= 0, run: guard(function () {
          if (!P.toggleLock(ltype, c.id)) { saved(false); return; }
          it.on = !it.on;
          fill(lockRow);
        }) };
        return it;
      });
      fill(lockRow);
    });
  }
  function editRows(list, e, cur, pin) {
    list.push({ label: 'Nom', input: e.name, cls: 'prf-name', items: [{ text: 'Renommer', run: function () { var k = $('.prf-name'); if (k) k.focus(); } }] });
    list.push({ label: 'Couleur', items: P.COLORS.map(function (c, i) {
      return { text: c[1], on: e.color === i, run: function () { saved(P.update(e.id, { color: i })); } };
    }) });
    list.push({ label: 'Image du profil', sub: 'Choisie ci-dessous ; « Initiale » garde la lettre sur la couleur.', value: '' });
    list.push({ cats: true, items: [{ text: 'Initiale', on: !e.avatar, run: function () { saved(P.update(e.id, { avatar: '' })); } }].concat(P.AVATARS.map(function (a) {
      return { text: a, img: P.avatarUrl(a), on: e.avatar === a, run: function () { saved(P.update(e.id, { avatar: a })); } };
    })) });
    list.push({ label: 'Type de profil', sub: 'Un profil Enfant ne voit pas les catégories verrouillées.', seg: true, items: [[false, 'Adulte'], [true, 'Enfant']].map(function (o) {
      return { text: o[1], on: e.child === o[0], run: function () { saved(P.update(e.id, { child: o[0], lock: o[0] ? false : e.lock })); } };
    }) });
    if (pin && !e.child) list.push(toggle('Code à l’ouverture', 'Demandé quand ce profil est choisi.', !!e.lock, function () { saved(P.update(e.id, { lock: !e.lock })); }));
    if (e.child && !pin) list.push({ label: 'Sans code parental, rien ne verrouille ce profil.', value: '' });
    // Held 1.2 s (KP.ui.hold): a short press only fills and rolls back.
    if (e.id !== 1 && e.id !== cur.id) list.push({ label: 'Supprimer ce profil', sub: 'Maintenez OK. Ses favoris, reprises, chaînes récentes et listes sont effacés.', items: [{ text: 'Supprimer', hold: true, run: function () {
      if (!P.remove(e.id)) { saved(false); return; }
      editId = null;
      A.toast('Profil ' + e.name + ' supprimé');
      paint();
    } }] });
    list.push({ items: [{ text: 'Terminé', run: function () { editId = null; paint(); } }] });
  }
  function newPin() {
    A.push('pin', { title: 'Nouveau code parental', sub: 'Quatre chiffres, à retenir.', done: function (a) {
      A.push('pin', { title: 'Confirmez le code', sub: 'Les mêmes quatre chiffres.', done: function (b) {
        if (a !== b) { A.toast('Les deux codes diffèrent : rien n’a changé.', { title: 'Code parental', icon: 'lock' }); return; }
        if (!P.setPin(a)) { saved(false); return; }
        A.toast('Code parental enregistré');
        paint(true);
      } });
    } });
  }
  function dropPin() {
    A.ask('Retirer le code parental ?', 'Les catégories verrouillées sont libérées et les profils ne sont plus protégés.', ['Annuler', 'Retirer'], function (i) {
      if (i !== 1) return;
      if (!P.clearPin()) { saved(false); return; }
      A.toast('Code parental retiré');
      paint(true);
    });
  }

  function toggleHidden(type, id, it) {
    var all = (A.load('settings') || {}).hiddenCats || {}, next = {}, cur;
    Object.keys(all).forEach(function (k) { next[k] = (all[k] || []).slice(); });
    cur = next[type] || (next[type] = []);
    var i = cur.indexOf(id);
    if (i >= 0) cur.splice(i, 1); else cur.push(id);
    if (!A.setSetting('hiddenCats', next)) { full(); return; }
    it.on = i < 0;
    render();
  }

  function exportBackup() {
    A.ask('Inclure les secrets ?', 'Le mot de passe Xtream, les clés des services et le code parental restent hors du fichier, sauf si vous le demandez. Le fichier est lisible par quiconque y accède.',
      ['Sans les secrets', 'Les inclure'], function (i) {
        if (i < 0) return;
        var text = '';
        KP.backup.collect().then(function (st) {
          text = JSON.stringify(KP.backup.pack(st, i === 1, Date.now()));
          return KP.backup.writeFile(text);
        }).then(function (where) {
          if (where === 'tizen') A.toast('Sauvegarde écrite dans Téléchargements › ' + KP.backup.FILE);
          else if (where === 'download') A.toast('Sauvegarde téléchargée : ' + KP.backup.FILE);
          else A.ask('Copiez cette sauvegarde (▲ ▼ pour faire défiler)', text, ['Fermer']);
        }, function (e) { A.toast(e.message || String(e), { title: 'Sauvegarde impossible' }); });
      });
  }

  function restoreBackup() {
    KP.backup.readFile().then(function (text) {
      var b;
      try { b = JSON.parse(text); } catch (e) { throw new Error('Ce fichier n’est pas une sauvegarde lisible.'); }
      // The stored settings and profiles: a file without secrets keeps the keys and the parental code on the TV.
      var u = KP.backup.unpack(b, { settings: A.load('settings', true) || {}, profiles: A.load('profiles', true) }), resync = KP.backup.accountChanges(u, account());
      var others = !u.profiles && P && P.list().length > 1 ? ' Sauvegarde d’avant les profils : seul le profil ' + P.list()[0].name + ' est restauré, les autres restent tels quels.' : '';
      A.ask('Restaurer la sauvegarde' + (u.at ? ' du ' + dateFr(u.at) : '') + ' ?',
        'Les réglages, favoris et reprises actuels seront remplacés' + (u.account ? ', le compte Xtream aussi.' : '.') + others, ['Annuler', 'Restaurer'], function (i) {
          if (i !== 1) return;
          KP.backup.apply(u).then(function () {
            KP.player.setFit(A.settings().fit || 'auto');
            paint(true);
            if (!resync) { A.toast('Sauvegarde restaurée'); return; }
            A.ask('Sauvegarde restaurée', 'Le compte Xtream a changé : le catalogue doit être synchronisé avant de regarder.', ['Plus tard', 'Synchroniser'], function (j) {
              if (j === 1) A.push('sync', { langs: u.settings.langs || ['fr'] });
            });
          }, restoreFailed);
        });
    }).catch(restoreFailed);
  }
  function restoreFailed(e) { A.toast(e.message || 'Le fichier n’a pas pu être lu.', { title: 'Restauration impossible' }); }

  function chooseLangs() {
    var a = account();
    A.toast('Lecture des langues…');
    if (worker) return;
    worker = A.panelJob({ account: { server: a.resolved || a.server, user: a.user, pass: a.pass }, ask: 'langs' }, function (msg) {
      if (msg.type === 'progress') { if (msg.local) A.toast(msg.label + ' · ' + msg.wait + ' s'); return; }
      worker = null;
      if (msg.type !== 'langs') { A.toast(msg.message || 'Le serveur ne répond pas.', { title: 'Connexion impossible' }); return; }
      A.push('langs', { rows: msg.langs });
    });
  }

  function lab(r) { return '<span class="lab"><span>' + esc(r.label) + '</span>' + (r.sub ? '<span class="c3 small">' + esc(r.sub) + '</span>' : '') + '</span>'; }
  // An item with `img` is a round picture (profile avatars); its text names it for screen readers.
  function chips(r) {
    return r.items.map(function (it) {
      return it.img ? '<button class="cat pav' + (it.on ? ' on' : '') + '" aria-label="' + esc(it.text) + '"><img src="' + esc(it.img) + '" alt=""></button>' :
        '<button class="cat' + (it.on ? ' on' : '') + '">' + esc(it.text) + '</button>';
    }).join('');
  }
  // A chip grid read or changed after the render: only that row is redrawn, so a segment thumb still sliding keeps going.
  function fill(r) {
    var box = rowEl(r);
    if (!box) { render(); return; }
    box.innerHTML = chips(r);
    focusPane();
  }
  function render() {
    pane.innerHTML = '<h2>' + (diagnostic ? 'État du serveur' : SECTIONS[sIdx]) + '</h2>' + rows.map(function (r) {
      if (r.cats) return '<div class="cats">' + chips(r) + '</div>';
      if (r.subPreview) return '<div class="set subprev"><div class="' + KP.subStyle.classes(r.subPreview) + '" style="--kp-sub-bg:' + KP.subStyle.boxColor(r.subPreview) + '"><span>Aperçu de vos sous-titres</span></div></div>';
      if (r.input != null) return '<div class="set choice">' + lab(r) +
        '<input class="' + (r.cls || 'tkey') + '" autocomplete="off" spellcheck="false" placeholder="Aucune" value="' + esc(r.input) + '"><span class="segs"><button class="seg">' + esc(r.items[0].text) + '</button></span></div>';
      if (!r.items) return '<div class="set' + (r.log ? ' log' : '') + '">' + lab(r) + '<span class="val">' + esc(r.value) + '</span></div>';
      if (!r.label) return '<div class="set act">' + S.button('btn', r.items[0], esc) + '</div>';
      return '<div class="set choice' + (r.sw ? ' sw' : '') + '">' + lab(r) + S.controlHtml(r, esc) + '</div>';
    }).join('');
    S.settle(pane.querySelectorAll('.set, .cats'), rows, was);
    was = {};
    focusPane();
  }

  // Only rows with buttons take the focus.
  function live() { return rows.filter(function (r) { return r.items && r.items.length; }); }
  function rowEl(r) { return pane.querySelectorAll('.set, .cats')[rows.indexOf(r)]; }
  function focusPane() {
    A.focus(navs, zone === 'nav' ? sIdx : -1);
    for (var i = 0; i < navs.length; i++) navs[i].classList.toggle('on', i === sIdx);
    var lr = live();
    if (row >= lr.length) { row = Math.max(0, lr.length - 1); col = 0; }
    rows.forEach(function (r) {
      var box = rowEl(r), btns = box ? box.querySelectorAll(S.FOCUSABLE) : [], on = zone === 'pane' && lr[row] === r;
      if (on) col = Math.min(col, btns.length - 1);
      A.focus(btns, on ? col : -1);
      // A switch row lights up whole, the switch at its end.
      if (r.sw && box) box.classList.toggle('focus', on);
    });
    reveal();
  }
  // Scrolls the pane, and a chip grid inside it, so the focused button stays in view.
  function reveal() {
    var b = zone === 'pane' && pane.querySelector('button.focus, .kp-seg-item.focus');
    if (!b) { pane.scrollTop = 0; return; }
    var grid = b.parentNode.classList.contains('cats') ? b.parentNode : null;
    if (grid) {
      if (b.offsetTop - 12 < grid.scrollTop) grid.scrollTop = b.offsetTop - 12;
      else if (b.offsetTop + b.offsetHeight + 12 > grid.scrollTop + grid.clientHeight) grid.scrollTop = b.offsetTop + b.offsetHeight + 12 - grid.clientHeight;
    }
    var box = grid || b.closest('.set'), top = box.offsetTop, bottom = top + box.offsetHeight;
    if (top - 80 < pane.scrollTop) pane.scrollTop = Math.max(0, top - 80);
    else if (bottom + 40 > pane.scrollTop + pane.clientHeight) pane.scrollTop = bottom + 40 - pane.clientHeight;
  }
  // ▲ ▼ inside a chip grid: the chip of the line above or below nearest to the current one; null past the edge.
  function gridMove(r, dir) {
    var btns = rowEl(r).querySelectorAll(S.FOCUSABLE), cur = btns[col], best = -1, bestTop = null, bestDx = 0;
    if (!cur) return null;
    for (var i = 0; i < btns.length; i++) {
      var t = btns[i].offsetTop;
      if (dir > 0 ? t <= cur.offsetTop : t >= cur.offsetTop) continue;
      var dx = Math.abs(btns[i].offsetLeft - cur.offsetLeft);
      if (bestTop === null || (dir > 0 ? t < bestTop : t > bestTop) || (t === bestTop && dx < bestDx)) { best = i; bestTop = t; bestDx = dx; }
    }
    return best < 0 ? null : best;
  }

  function paint(keepFocus) {
    side();
    rows = build();
    if (!keepFocus) { row = 0; col = 0; }
    render();
  }

  // OK on a button or a segment item: a hold button fills first (KP.ui.hold acts on the release); a switch or a
  // segment remembers its state so the new one slides in (settle). One action per press: OK held repeats keydown
  // until its keyup (release), and the repeats would flip a switch back and forth or add profiles.
  var okDown = false;
  function press(r, it, e) {
    if (it.hold) { KP.ui.hold(rowEl(r).querySelectorAll(S.FOCUSABLE)[col], S.HOLD_MS, function () { run(it); }); return; }
    if (okDown || (e && e.repeat)) return;
    okDown = true;
    if (r.sw) was[r.label] = it.on;
    else if (r.seg) was[r.label] = S.onIndex(r.items);
    run(it);
  }

  // Leaving the Profils section closes the profile being edited and asks for the code again next time.
  function leaveSection() { editId = null; if (P) P.relock(); }

  // The accounts that worked (login.js), the current one included even when it predates the list. A chosen one
  // opens Connexion filled in: OK on « Se connecter » and the languages follow as for a new account.
  function savedAccounts(a) {
    var list = (A.load('accounts', true) || []).filter(Boolean);
    if (a && a.user && !list.some(function (x) { return x.server === a.server && x.user === a.user; })) list.unshift(a);
    return list;
  }
  var picker = null;
  function chooseAccount(saved, a) {
    var rows = saved.map(function (x) {
      return { label: String(x.resolved || x.server || '').replace(/^https?:\/\//, ''), sub: x.user, now: 'actuel', acc: x,
        current: !!a && x.server === a.server && x.user === a.user };
    });
    picker = KP.synopsis.pick(el, 'Comptes enregistrés', 'Changer de serveur', rows, function (r) { A.push('login', { account: r.acc }); });
  }

  function key(act, e) {
    if (picker) { if (!picker.key(act)) picker = null; return true; }
    // Any other key drops a hold in progress: it never completes on a button the focus has left.
    if (act !== 'enter') KP.ui.cancel();
    if (diagnostic && (act === 'left' || act === 'back')) {
      diagnostic = false;
      row = savedRow;
      paint(true);
      return true;
    }
    if (act === 'back') {
      // Back in a profile being edited returns to the list of profiles.
      if (zone === 'pane' && editId != null) { editId = null; paint(); return true; }
      if (zone === 'pane') { zone = 'nav'; focusPane(); return true; }
      return false;
    }
    if (zone === 'nav') {
      if (act === 'up' && sIdx > 0) { sIdx--; leaveSection(); paint(); }
      else if (act === 'down' && sIdx < SECTIONS.length - 1) { sIdx++; leaveSection(); paint(); }
      else if ((act === 'right' || act === 'enter') && live().length) { zone = 'pane'; row = 0; col = 0; }
    } else {
      var lr = live(), r = lr[row], g = r && r.cats && (act === 'up' || act === 'down') ? gridMove(r, act === 'down' ? 1 : -1) : null;
      if (!r) zone = 'nav';
      else if (g !== null) col = g;
      else if (r.slider && (act === 'left' || act === 'right') && S.onIndex(r.items) + (act === 'right' ? 1 : -1) in r.items) {
        r.items[S.onIndex(r.items) + (act === 'right' ? 1 : -1)].run();
        return true;
      }
      else if (act === 'left') { if (col > 0) col--; else zone = 'nav'; }
      else if (act === 'right') col = Math.min(r.items.length - 1, col + 1);
      // Lines without buttons below the last one (the error journal): ▼ scrolls them, ▲ scrolls back first.
      else if (act === 'down' && row === lr.length - 1 && pane.scrollHeight - pane.clientHeight > readTop() + 1) { pane.scrollTop += READ_STEP; return true; }
      else if (act === 'up' && row === lr.length - 1 && pane.scrollTop > readTop() + 1) { pane.scrollTop = Math.max(readTop(), pane.scrollTop - READ_STEP); return true; }
      else if (act === 'up' && row > 0) { row--; col = 0; }
      else if (act === 'down' && row < lr.length - 1) { row++; col = 0; }
      else if (act === 'enter') { press(r, r.items[col], e); return true; }
    }
    focusPane();
    return true;
  }
  function release(act) { if (act === 'enter') okDown = false; }
  var READ_STEP = 320;
  // Where ▲ stops scrolling back: the last button shown at the bottom, as reveal() leaves it.
  function readTop() {
    var b = pane.querySelector('button.focus, .kp-seg-item.focus'), box = b && b.closest('.set');
    return box ? Math.max(0, box.offsetTop + box.offsetHeight + 40 - pane.clientHeight) : 0;
  }

  return {
    el: el,
    enter: function () {
      okDown = false;
      stopClock = A.clock(el);
      if (KP.xmltv) KP.xmltv.ready().then(function () { if (el.isConnected) paint(true); });
      KP.db.getMeta().then(function (m) { meta = m || null; paint(true); });
      paint(true);
    },
    leave: function () { if (stopClock) stopClock(); if (worker) { worker.terminate(); worker = null; } if (picker) { picker.close(); picker = null; } },
    // A text field, when the on-screen keyboard closes: a profile's name, or the TMDB or OMDb key (empty removes it).
    typed: function (input, ok) {
      var k = input.value.trim();
      if (input.classList.contains('prf-name')) {
        if (ok && k && editId != null) saved(P.update(editId, { name: k })); else paint(true);
        return;
      }
      // check(k) resolves { keep, msg }.
      var svc = input.classList.contains('okey') ? { set: 'omdbKey', name: 'OMDb', check: function (key) {
        return KP.omdb.testKey(key).then(function (res) {
          return { ok: { keep: true, msg: 'Clé OMDb enregistrée' },
            quota: { keep: true, msg: 'Quota OMDb du jour atteint : clé gardée sans vérification, les notes reviendront demain.' },
            key: { keep: false, msg: 'OMDb refuse cette clé. Vérifiez-la sur omdbapi.com.' } }[res] ||
            { keep: false, msg: 'Connexion impossible à OMDb.' };
        });
      } } : { set: 'tmdbKey', name: 'TMDB', check: function (key) {
        return KP.tmdb.testKey(key).then(function (good) {
          return { keep: good, msg: good ? 'Clé TMDB enregistrée' : 'TMDB refuse cette clé. Vérifiez-la sur themoviedb.org.' };
        });
      } };
      if (!ok || k === (A.settings()[svc.set] || '')) { paint(true); return; }
      if (!k) { A.setSetting(svc.set, ''); A.toast('Clé ' + svc.name + ' retirée'); paint(true); return; }
      A.toast('Vérification de la clé…');
      svc.check(k).then(function (res) {
        if (res.keep && !A.setSetting(svc.set, k)) { full(); paint(true); return; }
        A.toast(res.msg, res.keep ? null : { title: 'Clé ' + svc.name + ' non enregistrée' });
        paint(true);
      });
    },
    key: key,
    release: release
  };
};
