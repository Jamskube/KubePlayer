// Lecture avancée et services, reached from Réglages > Lecture: quality cap, OpenSubtitles key and language,
// Simkl client_id, PIN pairing and unpairing. Rows as in Réglages: ▲ ▼ from row to row, ◀ ▶ inside a row.
KP.screens.services = function () {
  'use strict';
  var A = KP.app, esc = A.esc, S = KP.screens.settings;

  var el = document.createElement('div');
  el.className = 'scr svc';
  el.innerHTML = '<h1 class="page">Lecture avancée et services</h1><div class="clock glass"></div><section class="svc-list"></section>' +
    '<p class="c3 svc-credit">Sous-titres en ligne : OpenSubtitles.com · Suivi de visionnage : Simkl. Aucun compte n’est créé par l’application.</p>' +
    '<div class="svc-pair" hidden><div class="svc-box"><h2>Associer Simkl</h2><p class="c2 svc-how"></p><p class="svc-code"></p>' +
    '<p class="c3 svc-left"></p><p class="c3">Retour : annuler</p></div></div>';
  var $ = function (s) { return el.querySelector(s); };
  var list = $('.svc-list'), pairEl = $('.svc-pair');
  var rows = [], row = 0, col = 0, stopClock = null, pairing = null, leftTimer = null, was = {};

  function set(k, v) {
    if (!A.setSetting(k, v)) full();
    paint();
  }
  function full() { A.toast('La mémoire du téléviseur est pleine.', { title: 'Réglage non enregistré' }); }
  function choice(label, sub, k, opts, def) {
    var s = A.settings(), cur = s[k] == null ? def : s[k];
    return { label: label, sub: sub, items: opts.map(function (o) { return { text: o[1], on: o[0] === cur, run: function () { set(k, o[0]); } }; }) };
  }
  function field(label, sub, k) {
    var v = A.settings()[k] || '';
    return { label: label, sub: sub, input: k, value: v, items: [{ text: v ? 'Modifier' : 'Saisir', run: function () { var i = el.querySelector('input[data-k="' + k + '"]'); if (i) i.focus(); } }] };
  }

  function build() {
    var s = A.settings(), out = [];
    out.push(choice('Qualité maximale', 'Flux adaptatifs (.m3u8) seulement ; sans effet sur les flux .ts.', 'qualityCap', [['auto', 'Automatique'], ['720', '720p'], ['1080', '1080p']], 'auto'));
    out.push({ label: 'Pause du direct', sub: 'Chaîne avec replay : la reprise repart de l’instant de la pause. Autre chaîne : elle repart du direct.', value: '' });
    out.push(field('Clé OpenSubtitles', s.osKey ? 'Sous-titres en ligne dans les options du lecteur.' : 'Clé API d’un compte opensubtitles.com.', 'osKey'));
    if (s.osKey) out.push(choice('Langue des sous-titres en ligne', '', 'osLang', [['fr', 'Français'], ['en', 'Anglais']], 'fr'));
    out.push(field('Simkl : client_id', s.simklClient ? '' : 'Celui de votre application enregistrée sur simkl.com.', 'simklClient'));
    if (s.simklClient) {
      out.push(s.simklToken
        ? { label: 'Compte Simkl associé', sub: 'Films et épisodes regardés y sont notés.', items: [{ text: 'Dissocier', run: unpair }] }
        : { label: 'Compte Simkl', sub: 'Non associé.', items: [{ text: 'Associer avec un code', run: pair }] });
    }
    return out;
  }

  function lab(r) { return '<span class="lab"><span>' + esc(r.label) + '</span>' + (r.sub ? '<span class="c3 small">' + esc(r.sub) + '</span>' : '') + '</span>'; }
  function render() {
    list.innerHTML = rows.map(function (r) {
      if (!r.items) return '<div class="set">' + lab(r) + '</div>';
      return '<div class="set choice">' + lab(r) +
        (r.input ? '<input class="svc-in" data-k="' + esc(r.input) + '" autocomplete="off" spellcheck="false" placeholder="Aucune" value="' + esc(r.value) + '">' : '') +
        S.controlHtml(r, esc) + '</div>';
    }).join('');
    S.settle(list.querySelectorAll('.set'), rows, was);
    was = {};
    focusRow();
  }
  function live() { return rows.filter(function (r) { return r.items; }); }
  function focusRow() {
    var lr = live(), boxes = list.querySelectorAll('.set');
    row = Math.min(row, lr.length - 1);
    rows.forEach(function (r, i) {
      var btns = boxes[i].querySelectorAll(S.FOCUSABLE), on = lr[row] === r;
      if (on) col = Math.min(col, btns.length - 1);
      A.focus(btns, on && pairEl.hidden ? col : -1);
    });
  }
  function paint() { rows = build(); render(); }

  function pair() {
    var s = A.settings();
    $('.svc-how').textContent = 'Demande d’un code à Simkl…';
    $('.svc-code').textContent = '';
    $('.svc-left').textContent = '';
    pairEl.hidden = false;
    focusRow();
    var my = pairing = KP.simkl.pair(s.simklClient, function (c) {
      $('.svc-how').textContent = 'Sur un téléphone ou un ordinateur, ouvrez ' + c.url.replace(/^https?:\/\//, '') + ' et saisissez ce code :';
      $('.svc-code').textContent = c.code;
      clearInterval(leftTimer);
      leftTimer = setInterval(function () {
        var m = Math.max(0, Math.ceil((c.expiresAt - Date.now()) / 60000));
        $('.svc-left').textContent = 'Valable encore ' + m + ' min. La page se met à jour seule.';
      }, 1000);
    });
    my.done.then(function (token) {
      if (pairing !== my) return;
      closePair();
      if (!A.setSetting('simklToken', token)) { A.toast('La mémoire du téléviseur est pleine.', { title: 'Association non enregistrée' }); return; }
      A.toast('Compte Simkl associé.');
      paint();
    }, function (e) {
      if (pairing !== my) return;
      closePair();
      A.toast(e.message || 'Simkl ne répond pas.', { title: 'Association impossible' });
    });
  }
  function closePair() {
    if (pairing) pairing.cancel();
    pairing = null;
    clearInterval(leftTimer);
    pairEl.hidden = true;
    focusRow();
  }
  function unpair() {
    A.ask('Dissocier Simkl ?', 'Plus rien ne sera noté sur votre compte Simkl depuis ce téléviseur.', ['Annuler', 'Dissocier'], function (i) {
      if (i === 1) { set('simklToken', ''); A.toast('Compte Simkl dissocié.'); }
    });
  }

  function key(act) {
    if (!pairEl.hidden) { if (act === 'back') closePair(); return true; }
    if (act === 'back') return false;
    var lr = live(), r = lr[row], pick = r && S.isSeg(r) ? S.segPick(r.items, act) : null;
    // A choice row: ◀ ▶ select and save the neighbour, OK the next one round.
    if (pick !== null && pick >= 0) { was[r.label] = S.onIndex(r.items); r.items[pick].run(); return true; }
    if (act === 'up' && row > 0) { row--; col = 0; }
    else if (act === 'down' && row < lr.length - 1) { row++; col = 0; }
    else if (act === 'left') col = Math.max(0, col - 1);
    else if (act === 'right' && r) col = Math.min(r.items.length - 1, col + 1);
    else if (act === 'enter' && r) { r.items[col].run(); return true; }
    focusRow();
    return true;
  }

  return {
    el: el,
    enter: function () { stopClock = A.clock(el); paint(); },
    leave: function () { if (stopClock) stopClock(); closePair(); },
    // A key field, when the on-screen keyboard closes. An empty field removes the key (and, for Simkl, the pairing).
    typed: function (input, ok) {
      var k = input.getAttribute('data-k'), v = input.value.trim();
      if (!ok || v === (A.settings()[k] || '')) { paint(); return; }
      if (k === 'simklClient') A.setSetting('simklToken', '');
      set(k, v);
      A.toast(v ? 'Clé enregistrée.' : 'Clé retirée.');
    },
    key: key
  };
};
