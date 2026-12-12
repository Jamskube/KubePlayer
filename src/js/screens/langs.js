// First launch, step 2 of 3: which languages to keep (FR-15). arg.rows comes from the worker's languages().
KP.screens.langs = function (arg) {
  'use strict';
  var A = KP.app, esc = A.esc;
  var MAIN = ['fr', 'en', 'multi', ''];
  var rows = arg.rows || [];
  var saved = A.settings().langs;
  var on = {};
  (Array.isArray(saved) ? saved : ['fr']).forEach(function (c) { on[c] = true; });

  var el = document.createElement('div');
  el.className = 'scr langs';
  var html = '';
  rows.forEach(function (r, i) {
    if (i > 0 && MAIN.indexOf(r.code) < 0 && MAIN.indexOf(rows[i - 1].code) >= 0) html += '<span class="c3 grp">Autres langues</span>';
    html += '<button class="opt" role="checkbox"><span class="box"></span><span class="lab"><span class="ln">' + esc(r.label) +
      '</span><span class="ls">' + ((r.code === 'multi' || !r.code) && r.ex && r.ex.length ? 'Par exemple : ' + esc(r.ex.join(', ')) :
      'Catégories : ' + r.cats.live + ' de chaînes · ' + r.cats.vod + ' de films · ' + r.cats.series + ' de séries') + '</span></span></button>';
  });
  el.innerHTML =
    '<div class="halo1" aria-hidden="true"></div><div class="halo2" aria-hidden="true"></div><div class="layer vignette" aria-hidden="true"></div>' +
    '<section class="head"><span class="c3 step">Première configuration · étape 2 sur 3</span>' +
    '<h1>Quelles langues garder ?</h1>' +
    '<p class="c2">Seules ces langues seront téléchargées : la synchronisation est plus rapide et les listes plus claires. Vous pourrez changer d’avis dans Réglages.</p></section>' +
    '<div class="optview" role="group" aria-label="Langues"><div class="optlist">' + html + '</div></div>' +
    '<aside class="glass sel" aria-label="Votre sélection"><span class="c3">Votre sélection</span>' +
    '<span class="big n-live"></span><span class="big n-vod"></span><span class="big n-series"></span>' +
    '<div class="rule"></div><p class="c2 small">Les catégories sans langue indiquée sont lues aussi : on y garde les titres dans vos langues, et les films et séries qui n’en indiquent aucune.</p>' +
    '<button class="btn go">Continuer' + KP.icons.arrow + '</button></aside>';

  var opts = el.querySelectorAll('.opt'), list = el.querySelector('.optlist'), go = el.querySelector('.go');
  var cur = 0, side = false;

  function count(type, word) {
    var n = 0;
    rows.forEach(function (r) { if (on[r.code]) n += r.cats[type]; });
    return n + ' <span class="c2 unit">' + word + '</span>';
  }
  function paint() {
    rows.forEach(function (r, i) {
      opts[i].classList.toggle('on', !!on[r.code]);
      opts[i].setAttribute('aria-checked', on[r.code] ? 'true' : 'false');
      opts[i].firstChild.innerHTML = on[r.code] ? KP.icons.check : '';
    });
    A.focus(opts, side ? -1 : cur);
    go.classList.toggle('focus', side);
    el.querySelector('.n-live').innerHTML = count('live', 'catégories de chaînes');
    el.querySelector('.n-vod').innerHTML = count('vod', 'catégories de films');
    el.querySelector('.n-series').innerHTML = count('series', 'catégories de séries');
    // Keeps the focused row in view: the list scrolls by whole rows, never by measuring the layout.
    var shift = Math.max(0, cur - 4) * 104;
    list.style.transform = 'translateY(' + -shift + 'px)';
  }

  function chosen() { return rows.filter(function (r) { return on[r.code]; }).map(function (r) { return r.code; }); }

  return {
    el: el,
    enter: paint,
    key: function (act) {
      if (act === 'back') return false;
      if (side) {
        if (act === 'left') side = false;
        else if (act === 'enter') {
          var langs = chosen();
          if (!langs.length) { A.toast('Choisissez au moins une langue.', { title: 'Aucune langue cochée' }); return true; }
          A.push('sync', { langs: langs });
          return true;
        }
      } else if (act === 'up') cur = Math.max(0, cur - 1);
      else if (act === 'down') cur = Math.min(rows.length - 1, cur + 1);
      else if (act === 'right') side = true;
      else if (act === 'enter' && rows[cur]) on[rows[cur].code] = !on[rows[cur].code];
      paint();
      return true;
    }
  };
};

// Step 3 of 3: the sync itself, with its progress (categories then titles, for each type: 6 steps for the three).
// arg.types (the rail's « Films » or « Séries »): only these types are downloaded again.
KP.screens.sync = function (arg) {
  'use strict';
  var A = KP.app;
  var WORD = { live: 'chaînes', vod: 'films', series: 'séries' }, types = arg.types || ['live', 'vod', 'series'];
  var el = document.createElement('div');
  el.className = 'scr syncing';
  el.innerHTML =
    '<div class="halo1" aria-hidden="true"></div><div class="layer vignette" aria-hidden="true"></div>' +
    '<section class="head glass"><span class="c3 step">' + (arg.again ? 'Retour : annuler, le catalogue actuel est gardé' : 'Première configuration · étape 3 sur 3') + '</span>' +
    '<h1>Synchronisation ' + (arg.types ? 'des ' + types.map(function (t) { return WORD[t]; }).join(' et des ') : 'du catalogue') + '</h1>' +
    '<p class="c2 what">Connexion…</p>' +
    '<span class="kp-prog bar"><i></i></span>' +
    '<p class="c3 err" role="alert"></p>' +
    '<button class="btn retry" hidden>Réessayer</button></section>';
  var what = el.querySelector('.what'), bar = el.querySelector('.bar'), err = el.querySelector('.err'), retry = el.querySelector('.retry');
  var worker = null, t0 = 0;

  function run() {
    err.textContent = '';
    retry.hidden = true;
    retry.classList.remove('focus');
    KP.ui.prog(bar, 0);
    var a = A.load('account');
    t0 = Date.now();
    worker = new Worker('js/sync-worker.js');
    worker.onmessage = function (e) {
      var m = e.data || {};
      if (m.type === 'progress') {
        if (m.wait) { what.textContent = m.label + ', reprise dans ' + m.wait + ' s…'; return; }
        what.textContent = m.label + (m.parts ? ' · ' + m.part + ' sur ' + m.parts : '') + '…';
        // Capped: with no catalogue to keep, the worker downloads the three types whatever was asked.
        var done = (m.step - 1 + (m.parts ? m.part / m.parts : 0)) / (2 * types.length);
        KP.ui.prog(bar, Math.min(1, done));
        return;
      }
      worker.terminate();
      worker = null;
      if (m.type === 'done') {
        A.setSetting('langs', arg.langs);
        A.toast(types.map(function (t) { return m.counts[t] + ' ' + WORD[t]; }).join(', ') + ' en ' + Math.round((Date.now() - t0) / 1000) + ' s');
        A.resetCatalog();
        A.show('home', { checkSeries: types.indexOf('series') >= 0 });
        return;
      }
      what.textContent = 'La synchronisation a échoué.';
      err.textContent = m.message || '';
      retry.hidden = false;
      retry.classList.add('focus');
    };
    worker.postMessage({ account: { server: a.resolved || a.server, user: a.user, pass: a.pass }, langs: arg.langs, countries: A.liveCountries(), types: arg.types });
  }

  return {
    el: el,
    enter: run,
    leave: function () { if (worker) { worker.terminate(); worker = null; } },
    key: function (act) {
      if (act === 'back') return false;
      if (act === 'enter' && !retry.hidden) run();
      return true;
    }
  };
};
