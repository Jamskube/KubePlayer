// Réglages: account card and sections on the left, the chosen section's controls on the right.
// Each section is a list of rows; a row holds the buttons moved through with ◀ ▶, ▲ ▼ go from row to row.
KP.screens.settings = function () {
  'use strict';
  var A = KP.app, esc = A.esc;
  var FITS = [['auto', 'Automatique'], ['bars', 'Bandes noires'], ['fill', 'Plein écran étiré']];
  var SECTIONS = ['Compte', 'Accueil', 'Lecture', 'Langues', 'À propos'];

  var el = document.createElement('div');
  el.className = 'scr settings';
  el.innerHTML =
    '<div class="halo1" aria-hidden="true"></div><h1 class="page">Réglages</h1><div class="clock glass"></div>' +
    '<aside class="side"><div class="acct"><span class="avatar"></span><span class="col"><span class="c3 small">Compte Xtream</span><span class="user"></span></span></div>' +
    '<span class="c2 small state"></span><span class="c3 small synced"></span>' +
    '<div class="navs">' + SECTIONS.map(function (s) { return '<button class="nav">' + s + '</button>'; }).join('') + '</div></aside>' +
    '<section class="pane"></section>';
  var $ = function (s) { return el.querySelector(s); };
  var navs = el.querySelectorAll('.nav');
  var meta = null, sIdx = 0, zone = 'nav', row = 0, col = 0, rows = [], worker = null, stopClock = null;

  function account() { return A.load('account') || {}; }
  function dateFr(ms) {
    var d = new Date(ms), M = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
    return d.getDate() + ' ' + M[d.getMonth()] + ' ' + d.getFullYear();
  }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  function side() {
    var a = account(), m = meta || {}, acc = m.account || {};
    $('.avatar').textContent = (a.user || '?').charAt(0).toUpperCase();
    $('.user').textContent = a.user || '';
    $('.state').innerHTML = acc.exp ? '<span class="dot"></span>' + (acc.exp > Date.now() ? 'Actif · expire le ' : 'Expiré le ') + dateFr(acc.exp) : '';
    $('.synced').textContent = [acc.maxConn ? acc.maxConn + (acc.maxConn > 1 ? ' connexions' : ' connexion') : '', m.at ? 'synchronisé le ' + dateFr(m.at) + ' à ' + hhmm(m.at) : ''].filter(Boolean).join(' · ');
  }

  // Row shapes: { label, sub, items: [{ text, on, run }] } (one item = an action line, several = a choice).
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
      list.push({ cats: true, items: [] });
      list.push({ label: 'Défilement automatique de la une', items: [{ text: s.rotate === false ? 'Non' : 'Oui', on: s.rotate !== false, run: function () {
        A.setSetting('rotate', A.settings().rotate === false); paint(true);
      } }] });
      KP.db.getCats(type).then(function (cats) {
        var r = rows[1];
        if (!r || !r.cats) return;
        var cur = home.cat || ((cats || []).filter(function (c) { return /nouveaut/i.test(c.name); })[0] || {}).id;
        r.items = (cats || []).map(function (c) {
          return { text: c.name, on: c.id === cur, run: function () { A.setSetting('home', { type: type, cat: c.id }); paint(true); } };
        });
        render();
      });
    } else if (sIdx === 2) {
      list.push({ label: 'Format d’image par défaut', sub: 'Automatique respecte la forme du film ; il se change aussi pendant la lecture.', items: FITS.map(function (f) {
        return { text: f[1], on: (s.fit || 'auto') === f[0], run: function () { A.setSetting('fit', f[0]); KP.player.setFit(f[0]); paint(true); } };
      }) });
      list.push({ label: 'Clé TMDB', sub: s.tmdbKey ? 'Bandes-annonces officielles activées.' : 'Pour les bandes-annonces officielles. Gratuite sur themoviedb.org.', input: s.tmdbKey || '',
        items: [{ text: s.tmdbKey ? 'Modifier' : 'Saisir', run: function () { var k = $('.tkey'); if (k) k.focus(); } }] });
    } else if (sIdx === 3) {
      var langs = (m.langs || s.langs || []).map(function (c) { return KP.lang.label(c); }).join(', ');
      list.push({ label: 'Langues gardées', value: langs || 'Toutes' });
      list.push({ items: [{ text: 'Changer les langues', run: chooseLangs }] });
      list.push({ items: [{ text: 'Synchroniser maintenant', run: function () { A.push('sync', { langs: m.langs || s.langs || ['fr'] }); } }] });
    } else {
      var c = m.counts || {};
      list.push({ label: 'Catalogue', value: (c.live || 0) + ' chaînes · ' + (c.vod || 0) + ' films · ' + (c.series || 0) + ' séries' });
      var v = '';
      try { v = tizen.application.getCurrentApplication().appInfo.version; } catch (e) { /* Chrome */ }
      list.push({ label: 'KubePlayer', value: v ? 'version ' + v : 'version de développement' });
      // Attribution required by TMDB's API terms.
      list.push({ label: 'Distribution et bandes-annonces', sub: 'Ce produit utilise l’API TMDB sans être approuvé ni certifié par TMDB.', value: 'TMDB' });
    }
    return list;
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

  function render() {
    $('.pane').innerHTML = '<h2>' + SECTIONS[sIdx] + '</h2>' + rows.map(function (r) {
      if (r.cats) return '<div class="cats">' + r.items.map(function (it) { return '<button class="cat' + (it.on ? ' on' : '') + '">' + esc(it.text) + '</button>'; }).join('') + '</div>';
      if (r.input != null) return '<div class="set choice"><span class="lab"><span>' + esc(r.label) + '</span><span class="c3 small">' + esc(r.sub) + '</span></span>' +
        '<input class="tkey" autocomplete="off" spellcheck="false" placeholder="Aucune" value="' + esc(r.input) + '"><span class="segs"><button class="seg">' + esc(r.items[0].text) + '</button></span></div>';
      if (!r.items) return '<div class="set"><span class="lab"><span>' + esc(r.label) + '</span>' + (r.sub ? '<span class="c3 small">' + esc(r.sub) + '</span>' : '') + '</span><span class="val">' + esc(r.value) + '</span></div>';
      if (!r.label) return '<div class="set act"><button class="btn">' + esc(r.items[0].text) + '</button></div>';
      return '<div class="set choice"><span class="lab"><span>' + esc(r.label) + '</span>' + (r.sub ? '<span class="c3 small">' + esc(r.sub) + '</span>' : '') + '</span>' +
        '<span class="segs">' + r.items.map(function (it) { return '<button class="seg' + (it.on ? ' on' : '') + '">' + esc(it.text) + '</button>'; }).join('') + '</span></div>';
    }).join('');
    focusPane();
  }

  // Only rows with buttons take the focus.
  function live() { return rows.filter(function (r) { return r.items && r.items.length; }); }
  function focusPane() {
    A.focus(navs, zone === 'nav' ? sIdx : -1);
    for (var i = 0; i < navs.length; i++) navs[i].classList.toggle('on', i === sIdx);
    var lr = live(), all = $('.pane').querySelectorAll('.set, .cats');
    rows.forEach(function (r, i) {
      var btns = all[i] ? all[i].querySelectorAll('button') : [];
      A.focus(btns, zone === 'pane' && lr[row] === r ? col : -1);
    });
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
      var lr = live(), r = lr[row];
      if (act === 'left') { if (col > 0) col--; else zone = 'nav'; }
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
