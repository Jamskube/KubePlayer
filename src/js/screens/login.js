// Connexion: server, user, password, then the language list read from the panel (FR-15).
// arg.account fills the fields (a saved account chosen in Réglages › Compte).
KP.screens.login = function (arg) {
  'use strict';
  var A = KP.app, esc = A.esc;
  var prev = (arg && arg.account) || A.load('account') || {};
  var el = document.createElement('div');
  el.className = 'scr login';
  el.innerHTML =
    '<div class="amb" aria-hidden="true"></div>' +
    '<section class="side"><div class="brand">' + KP.icons.logo + '<span>KubePlayer</span></div>' +
    '<p class="step">Première configuration · étape 1 sur 3</p>' +
    '<h1>Connectez<br>votre abonnement</h1>' +
    '<p class="lead">Saisissez l’adresse et les identifiants donnés par votre fournisseur.</p>' +
    '<p class="note">' + KP.icons.lock + 'Vos identifiants restent sur ce téléviseur.</p></section>' +
    '<div class="rule" aria-hidden="true"></div>' +
    '<form aria-label="Connexion à l’abonnement">' +
    '<div class="fields">' +
    '<label class="fld"><span class="lab"><span class="k">Adresse du serveur</span><input name="server" autocomplete="off" spellcheck="false" placeholder="http://exemple-iptv.tv:8080" value="' + esc(prev.server) + '"></span></label>' +
    '<label class="fld"><span class="lab"><span class="k">Nom d’utilisateur</span><input name="user" autocomplete="off" spellcheck="false" value="' + esc(prev.user) + '"></span></label>' +
    '<label class="fld"><span class="lab"><span class="k">Mot de passe</span><input name="pass" type="password" autocomplete="off" value="' + esc(prev.pass) + '"></span>' +
    '<button type="button" class="eye" aria-label="Afficher le mot de passe">' + KP.icons.eye + '</button></label>' +
    '</div>' +
    '<button type="submit" class="btn primary wide">Se connecter</button>' +
    '<p class="err" role="alert"></p>' +
    '</form>';

  var fields = el.querySelectorAll('.fld');
  var inputs = el.querySelectorAll('input');
  var eye = el.querySelector('.eye'), submit = el.querySelector('[type=submit]'), err = el.querySelector('.err');
  // Focus order: the three fields, the eye button (right of the password), Se connecter.
  var items = [fields[0], fields[1], fields[2], eye, submit];
  var cur = prev.user ? 4 : 0, worker = null;

  el.querySelector('form').addEventListener('submit', function (e) { e.preventDefault(); });

  function paint() { A.focus(items, cur); }

  // The accounts that worked, newest first, one per server and user, ACCOUNTS_MAX kept: the owner tries several
  // providers, and Réglages › Compte brings one back without the TV keyboard. Never in a backup (sys-backup keeps
  // its own list of keys).
  var ACCOUNTS_MAX = 6;
  function remember(acc) {
    var list = (A.load('accounts', true) || []).filter(function (x) { return x && !(x.server === acc.server && x.user === acc.user); });
    list.unshift({ server: acc.server, user: acc.user, pass: acc.pass, resolved: acc.resolved });
    A.save('accounts', list.slice(0, ACCOUNTS_MAX), true);
  }

  function connect() {
    var acc = { server: inputs[0].value.trim(), user: inputs[1].value.trim(), pass: inputs[2].value };
    if (!acc.server || !acc.user) { err.textContent = 'Renseignez l’adresse du serveur et le nom d’utilisateur.'; return; }
    err.textContent = 'Connexion…';
    submit.disabled = true;
    if (worker) worker.terminate();
    worker = new Worker('js/sync-worker.js');
    worker.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === 'progress') return;
      worker.terminate();
      worker = null;
      submit.disabled = false;
      if (m.type !== 'langs') { err.textContent = m.message || 'Connexion impossible.'; return; }
      acc.resolved = m.server;
      A.save('account', acc);
      remember(acc);
      err.textContent = '';
      A.push('langs', { rows: m.langs });
    };
    worker.onerror = function () { submit.disabled = false; err.textContent = 'Erreur inattendue.'; };
    worker.postMessage({ account: { server: acc.server, user: acc.user, pass: acc.pass }, ask: 'langs' });
  }

  return {
    el: el,
    enter: paint,
    leave: function () { if (worker) { worker.terminate(); worker = null; submit.disabled = false; } },
    // Called when the on-screen keyboard closes; ok = validated rather than cancelled.
    typed: function (input, ok) {
      if (ok) cur = Math.min(cur + (cur === 2 ? 2 : 1), 4);
      paint();
    },
    key: function (act) {
      if (act === 'up') cur = cur === 4 ? 2 : cur === 3 ? 2 : Math.max(0, cur - 1);
      else if (act === 'down') cur = cur === 3 ? 4 : Math.min(4, cur + (cur === 2 ? 2 : 1));
      else if (act === 'right' && cur === 2) cur = 3;
      else if (act === 'left' && cur === 3) cur = 2;
      else if (act === 'enter') {
        if (cur < 3) { inputs[cur].focus(); return true; }
        if (cur === 3) {
          inputs[2].type = inputs[2].type === 'password' ? 'text' : 'password';
          eye.setAttribute('aria-label', inputs[2].type === 'password' ? 'Afficher le mot de passe' : 'Masquer le mot de passe');
          return true;
        }
        connect();
        return true;
      } else return act !== 'back';
      paint();
      return true;
    }
  };
};
