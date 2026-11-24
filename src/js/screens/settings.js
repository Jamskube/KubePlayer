// Réglages: account card and sections on the left, the chosen section's controls on the right.
// Each section is a list of rows; a row holds the buttons moved through with ◀ ▶, ▲ ▼ go from row to row.
KP.screens.settings = function () {
  'use strict';
  var A = KP.app, esc = A.esc;
  var FITS = [['auto', 'Automatique'], ['bars', 'Bandes noires'], ['fill', 'Plein écran étiré']];
  var SECTIONS = ['Compte', 'Accueil', 'Lecture', 'Sous-titres', 'Direct et guide', 'Catégories masquées', 'Langues', 'Système', 'À propos'];
  var YES_NO = [[true, 'Oui'], [false, 'Non']];
  var SUB_DEF = { size: 'M', bg: 'box', pos: 'bottom' };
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

  function account() { return A.load('account') || {}; }
  function dateFr(ms) {
    var d = new Date(ms), M = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    return d.getDate() + ' ' + M[d.getMonth()] + ' ' + d.getFullYear();
  }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }
  function dayMonth(ms) { var d = new Date(ms); return ('0' + d.getDate()).slice(-2) + '/' + ('0' + (d.getMonth() + 1)).slice(-2) + ' ' + hhmm(ms); }

  function side() {
    var a = account(), m = meta || {}, acc = m.account || {};
    $('.avatar').textContent = (a.user || '?').charAt(0).toUpperCase();
    $('.user').textContent = a.user || '';
    $('.state').innerHTML = acc.exp ? '<span class="dot"></span>' + (acc.exp > Date.now() ? 'Actif · expire le ' : 'Expiré le ') + dateFr(acc.exp) : '';
    $('.synced').textContent = [acc.maxConn ? acc.maxConn + (acc.maxConn > 1 ? ' connexions' : ' connexion') : '', m.at ? 'synchronisé le ' + dateFr(m.at) + ' à ' + hhmm(m.at) : ''].filter(Boolean).join(' · ');
  }

  // A swallowed localStorage failure must not look saved.
  function set(k, v) {
    if (!A.setSetting(k, v)) A.toast('Réglage non enregistré : la mémoire du téléviseur est pleine.');
    paint(true);
  }
  // A segmented choice bound to setting k; def is the value when the setting is missing.
  function choice(label, sub, k, opts, def) {
    var s = A.settings(), cur = s[k] == null ? def : s[k];
    return { label: label, sub: sub, items: opts.map(function (o) {
      return { text: o[1], on: o[0] === cur, run: function () { set(k, o[0]); } };
    }) };
  }
  function subChoice(label, field, opts) {
    var st = A.settings().subStyle || {}, cur = st[field] || SUB_DEF[field];
    return { label: label, items: opts.map(function (o) {
      return { text: o[1], on: o[0] === cur, run: function () {
        var next = {}, old = A.settings().subStyle || {};
        Object.keys(SUB_DEF).forEach(function (f) { next[f] = old[f] || SUB_DEF[f]; });
        next[field] = o[0];
        set('subStyle', next);
      } };
    }) };
  }
  function offsetText(min) {
    if (!min) return 'Aucun';
    var h = Math.floor(Math.abs(min) / 60), m = Math.abs(min) % 60;
    return (min > 0 ? '+' : '−') + (h ? h + ' h' : '') + (m ? (h ? ' ' : '') + m + ' min' : '');
  }

  // Row shapes: { label, sub, items: [{ text, on, run }] } (one item = an action line, several = a choice);
  // { label, value } a read-only line; { cats: true, items } a grid of chips filled once the categories are read.
  function build() {
    var s = A.settings(), a = account(), m = meta || {}, list = [];
    if (sIdx === 0) {
      list.push({ label: 'Serveur', value: String(a.resolved || a.server || '').replace(/^https?:\/\//, '') });
      list.push({ label: 'Utilisateur', value: a.user });
      list.push({ items: [{ text: 'Changer de compte', run: function () { A.push('login'); } }] });
    } else if (sIdx === 1) {
      var home = s.home || {}, type = home.type === 'series' ? 'series' : 'vod';
      list.push({ label: 'Catégorie à la une', items: [['vod', 'Films'], ['series', 'Séries']].map(function (t) {
        return { text: t[1], on: t[0] === type, run: function () { A.setSetting('home', { type: t[0] }); paint(true); } };
      }) });
      var catRow = { cats: true, items: [] };
      list.push(catRow);
      list.push({ label: 'Défilement automatique de la une', items: [{ text: s.rotate === false ? 'Non' : 'Oui', on: s.rotate !== false, run: function () {
        A.setSetting('rotate', A.settings().rotate === false); paint(true);
      } }] });
      list.push(choice('Au démarrage', 'Proposer de reprendre la dernière chaîne regardée.', 'startLast', [['ask', 'Proposer'], ['never', 'Ne rien proposer']], 'ask'));
      KP.db.getCats(type).then(function (cats) {
        if (rows.indexOf(catRow) < 0) return;
        var cur = home.cat || ((cats || []).filter(function (c) { return /nouveaut/i.test(c.name); })[0] || {}).id;
        catRow.items = (cats || []).map(function (c) {
          return { text: c.name, on: c.id === cur, run: function () { A.setSetting('home', { type: type, cat: c.id }); paint(true); } };
        });
        render();
      });
    } else if (sIdx === 2) {
      list.push({ label: 'Format d’image par défaut', sub: 'Automatique respecte la forme du film ; il se change aussi pendant la lecture.', items: FITS.map(function (f) {
        return { text: f[1], on: (s.fit || 'auto') === f[0], run: function () { A.setSetting('fit', f[0]); KP.player.setFit(f[0]); paint(true); } };
      }) });
      list.push(choice('Langue audio préférée', 'Choisie au lancement quand le flux la propose.', 'audioLang', [['fr', 'Français'], ['en', 'Anglais'], ['', 'Celle du flux']], ''));
      list.push(choice('Épisode suivant automatique', '', 'autoNext', YES_NO, true));
      list.push(choice('Passer le générique', 'Début et récapitulatif des épisodes.', 'skipIntro', [['ask', 'Proposer'], ['auto', 'Toujours'], ['off', 'Jamais']], 'ask'));
      list.push(choice('Reconnexion automatique', 'Relance le flux coupé et reprend au même endroit.', 'reconnect', YES_NO, true));
      list.push(choice('Horloge pendant la lecture', '', 'clockOSD', YES_NO, false));
      if (KP.screens.services) list.push({ label: 'Lecture avancée et services', sub: 'Pause du direct, qualité, sous-titres en ligne, suivi Simkl.', items: [{ text: 'Ouvrir', run: function () { A.push('services'); } }] });
      list.push({ label: 'Clé TMDB', sub: s.tmdbKey ? 'Bandes-annonces officielles activées.' : 'Pour les bandes-annonces officielles. Gratuite sur themoviedb.org.', input: s.tmdbKey || '',
        items: [{ text: s.tmdbKey ? 'Modifier' : 'Saisir', run: function () { var k = $('.tkey'); if (k) k.focus(); } }] });
    } else if (sIdx === 3) {
      list.push({ label: 'Les sous-titres ne s’affichent que si le serveur en fournit pour ce contenu.', value: '' });
      list.push(subChoice('Taille', 'size', [['S', 'Petite'], ['M', 'Moyenne'], ['L', 'Grande']]));
      list.push(subChoice('Fond', 'bg', [['none', 'Aucun'], ['box', 'Encadré']]));
      list.push(subChoice('Position', 'pos', [['bottom', 'En bas'], ['raised', 'Relevés']]));
    } else if (sIdx === 4) {
      var off = Number(s.epgOffsetMin) || 0;
      list.push({ label: 'Décalage du guide', sub: 'Si les programmes affichés sont en avance ou en retard sur l’heure.', items: [
        { text: '−30 min', run: function () { set('epgOffsetMin', Math.max(-EPG_MAX, off - EPG_STEP)); } },
        { text: offsetText(off), on: true, run: function () { set('epgOffsetMin', 0); } },
        { text: '+30 min', run: function () { set('epgOffsetMin', Math.min(EPG_MAX, off + EPG_STEP)); } }
      ] });
    } else if (sIdx === 5) {
      list.push({ label: 'Masquer des catégories', sub: 'Les catégories cochées disparaissent des listes et de la recherche.', items: TYPES.map(function (t) {
        return { text: t[1], on: t[0] === hideType, run: function () { hideType = t[0]; paint(true); } };
      }) });
      var hidRow = { cats: true, items: [] }, htype = hideType;
      list.push(hidRow);
      KP.db.getCats(htype).then(function (cats) {
        if (rows.indexOf(hidRow) < 0) return;
        var hidden = (A.settings().hiddenCats || {})[htype] || [];
        hidRow.items = (cats || []).map(function (c) {
          var it = { text: (c.country ? c.country + ' · ' : '') + c.name, on: hidden.indexOf(c.id) >= 0, run: function () { toggleHidden(htype, c.id, it); } };
          return it;
        });
        if (!hidRow.items.length) list.push({ label: 'Aucune catégorie synchronisée.', value: '' });
        render();
      });
    } else if (sIdx === 6) {
      var langs = (m.langs || s.langs || []).map(function (c) { return KP.lang.label(c); }).join(', ');
      list.push({ label: 'Langues gardées', value: langs || 'Toutes' });
      list.push({ items: [{ text: 'Changer les langues', run: chooseLangs }] });
      list.push({ items: [{ text: 'Synchroniser maintenant', run: function () { A.push('sync', { langs: m.langs || s.langs || ['fr'] }); } }] });
    } else if (sIdx === 7) {
      list.push(choice('Écran de veille', 'Une horloge qui se déplace, après ce temps sans touche ni vidéo en cours.', 'screensaverMin', [[0, 'Jamais'], [5, '5 min'], [10, '10 min'], [20, '20 min']], 10));
      list.push({ label: 'Sauvegarde', sub: 'Réglages, favoris, reprises et listes, dans Téléchargements › ' + KP.backup.FILE + '.', items: [
        { text: 'Exporter', run: exportBackup }, { text: 'Restaurer', run: restoreBackup }
      ] });
    } else {
      var c = m.counts || {};
      list.push({ label: 'Catalogue', value: (c.live || 0) + ' chaînes · ' + (c.vod || 0) + ' films · ' + (c.series || 0) + ' séries' });
      var v = '';
      try { v = tizen.application.getCurrentApplication().appInfo.version; } catch (e) { /* Chrome */ }
      list.push({ label: 'KubePlayer', value: v ? 'version ' + v : 'version de développement' });
      list.push({ label: 'Touches de couleur', sub: 'Vert : Recherche · Jaune : Direct · Bleu : Réglages. Un écran peut garder une couleur pour lui (Direct : vert = favori).', value: '' });
      list.push({ label: 'Touche PRE-CH', value: 'Revient à la chaîne précédente' });
      // Attribution required by TMDB's API terms.
      list.push({ label: 'Distribution et bandes-annonces', sub: 'Ce produit utilise l’API TMDB sans être approuvé ni certifié par TMDB.', value: 'TMDB' });
      var errs = A.load('errors') || [];
      list.push({ label: 'Journal des erreurs', value: errs.length ? errs.length + (errs.length > 1 ? ' erreurs' : ' erreur') : 'Aucune erreur' });
      errs.slice(0, 5).forEach(function (e) { list.push({ label: dayMonth(e.at), value: e.msg, log: true }); });
      if (errs.length) list.push({ items: [{ text: 'Effacer le journal', run: function () {
        if (!A.save('errors', [])) A.toast('Effacement impossible.');
        paint(true);
      } }] });
    }
    return list;
  }

  function toggleHidden(type, id, it) {
    var all = A.settings().hiddenCats || {}, next = {}, cur;
    Object.keys(all).forEach(function (k) { next[k] = (all[k] || []).slice(); });
    cur = next[type] || (next[type] = []);
    var i = cur.indexOf(id);
    if (i >= 0) cur.splice(i, 1); else cur.push(id);
    if (!A.setSetting('hiddenCats', next)) { A.toast('Réglage non enregistré : la mémoire du téléviseur est pleine.'); return; }
    it.on = i < 0;
    render();
  }

  function exportBackup() {
    A.ask('Inclure les secrets ?', 'Le mot de passe Xtream et la clé TMDB restent hors du fichier, sauf si vous le demandez. Le fichier est lisible par quiconque y accède.',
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
        }, function (e) { A.ask('Sauvegarde impossible', e.message || String(e), ['Fermer']); });
      });
  }

  function restoreBackup() {
    KP.backup.readFile().then(function (text) {
      var b;
      try { b = JSON.parse(text); } catch (e) { throw new Error('Ce fichier n’est pas une sauvegarde lisible.'); }
      var u = KP.backup.unpack(b, { settings: A.settings() }), resync = KP.backup.accountChanges(u, account());
      A.ask('Restaurer la sauvegarde' + (u.at ? ' du ' + dateFr(u.at) : '') + ' ?',
        'Les réglages, favoris et reprises actuels seront remplacés' + (u.account ? ', le compte Xtream aussi.' : '.'), ['Annuler', 'Restaurer'], function (i) {
          if (i !== 1) return;
          KP.backup.apply(u).then(function () {
            KP.player.setFit(A.settings().fit || 'auto');
            paint(true);
            if (!resync) { A.toast('Sauvegarde restaurée'); return; }
            A.ask('Sauvegarde restaurée', 'Le compte Xtream a changé : le catalogue doit être synchronisé avant de regarder.', ['Plus tard', 'Synchroniser'], function (j) {
              if (j === 1) A.push('sync', { langs: u.settings.langs || ['fr'] });
            });
          }, function (e) { A.toast(e.message || 'Restauration impossible.'); });
        });
    }).catch(function (e) { A.toast(e.message || 'Restauration impossible.'); });
  }

  function chooseLangs() {
    var a = account();
    A.toast('Lecture des langues…');
    if (worker) worker.terminate();
    worker = new Worker('js/sync-worker.js');
    worker.onmessage = function (e) {
      var msg = e.data || {};
      if (msg.type === 'progress') return;
      worker.terminate();
      worker = null;
      if (msg.type !== 'langs') { A.toast(msg.message || 'Connexion impossible.'); return; }
      A.push('langs', { rows: msg.langs });
    };
    worker.postMessage({ account: { server: a.resolved || a.server, user: a.user, pass: a.pass }, ask: 'langs' });
  }

  function lab(r) { return '<span class="lab"><span>' + esc(r.label) + '</span>' + (r.sub ? '<span class="c3 small">' + esc(r.sub) + '</span>' : '') + '</span>'; }
  function render() {
    pane.innerHTML = '<h2>' + SECTIONS[sIdx] + '</h2>' + rows.map(function (r) {
      if (r.cats) return '<div class="cats">' + r.items.map(function (it) { return '<button class="cat' + (it.on ? ' on' : '') + '">' + esc(it.text) + '</button>'; }).join('') + '</div>';
      if (r.input != null) return '<div class="set choice">' + lab(r) +
        '<input class="tkey" autocomplete="off" spellcheck="false" placeholder="Aucune" value="' + esc(r.input) + '"><span class="segs"><button class="seg">' + esc(r.items[0].text) + '</button></span></div>';
      if (!r.items) return '<div class="set' + (r.log ? ' log' : '') + '">' + lab(r) + '<span class="val">' + esc(r.value) + '</span></div>';
      if (!r.label) return '<div class="set act"><button class="btn">' + esc(r.items[0].text) + '</button></div>';
      return '<div class="set choice">' + lab(r) +
        '<span class="segs">' + r.items.map(function (it) { return '<button class="seg' + (it.on ? ' on' : '') + '">' + esc(it.text) + '</button>'; }).join('') + '</span></div>';
    }).join('');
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
      var box = rowEl(r), btns = box ? box.querySelectorAll('button') : [];
      if (zone === 'pane' && lr[row] === r) col = Math.min(col, btns.length - 1);
      A.focus(btns, zone === 'pane' && lr[row] === r ? col : -1);
    });
    reveal();
  }
  // Scrolls the pane, and a chip grid inside it, so the focused button stays in view.
  function reveal() {
    var b = zone === 'pane' && pane.querySelector('button.focus');
    if (!b) { pane.scrollTop = 0; return; }
    var grid = b.parentNode.classList.contains('cats') ? b.parentNode : null;
    if (grid) {
      if (b.offsetTop < grid.scrollTop) grid.scrollTop = b.offsetTop;
      else if (b.offsetTop + b.offsetHeight > grid.scrollTop + grid.clientHeight) grid.scrollTop = b.offsetTop + b.offsetHeight - grid.clientHeight;
    }
    var box = grid || b.closest('.set'), top = box.offsetTop, bottom = top + box.offsetHeight;
    if (top - 80 < pane.scrollTop) pane.scrollTop = Math.max(0, top - 80);
    else if (bottom + 40 > pane.scrollTop + pane.clientHeight) pane.scrollTop = bottom + 40 - pane.clientHeight;
  }
  // ▲ ▼ inside a chip grid: the chip of the line above or below nearest to the current one; null past the edge.
  function gridMove(r, dir) {
    var btns = rowEl(r).querySelectorAll('button'), cur = btns[col], best = -1, bestTop = null, bestDx = 0;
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

  function key(act) {
    if (act === 'back') { if (zone === 'pane') { zone = 'nav'; focusPane(); return true; } return false; }
    if (zone === 'nav') {
      if (act === 'up' && sIdx > 0) { sIdx--; paint(); }
      else if (act === 'down' && sIdx < SECTIONS.length - 1) { sIdx++; paint(); }
      else if ((act === 'right' || act === 'enter') && live().length) { zone = 'pane'; row = 0; col = 0; }
    } else {
      var lr = live(), r = lr[row], g = r && r.cats && (act === 'up' || act === 'down') ? gridMove(r, act === 'down' ? 1 : -1) : null;
      if (!r) zone = 'nav';
      else if (g !== null) col = g;
      else if (act === 'left') { if (col > 0) col--; else zone = 'nav'; }
      else if (act === 'right') col = Math.min(r.items.length - 1, col + 1);
      else if (act === 'up' && row > 0) { row--; col = 0; }
      else if (act === 'down' && row < lr.length - 1) { row++; col = 0; }
      else if (act === 'enter') { r.items[col].run(); return true; }
    }
    focusPane();
    return true;
  }

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      KP.db.getMeta().then(function (m) { meta = m || null; paint(true); });
      paint(true);
    },
    leave: function () { if (stopClock) stopClock(); if (worker) { worker.terminate(); worker = null; } },
    // The TMDB key field, when the on-screen keyboard closes. An empty field removes the key.
    typed: function (input, ok) {
      var k = input.value.trim();
      if (!ok || k === (A.settings().tmdbKey || '')) { paint(true); return; }
      if (!k) { A.setSetting('tmdbKey', ''); A.toast('Clé TMDB retirée'); paint(true); return; }
      A.toast('Vérification de la clé…');
      KP.tmdb.testKey(k).then(function (good) {
        if (good) A.setSetting('tmdbKey', k);
        A.toast(good ? 'Clé TMDB enregistrée' : 'TMDB refuse cette clé. Vérifiez-la sur themoviedb.org.');
        paint(true);
      });
    },
    key: key
  };
};
