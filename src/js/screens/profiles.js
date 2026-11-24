// "Qui regarde ?": one tile per profile, ◀ ▶ and OK. arg.start: at app start, arg.done runs once a profile is
// chosen; otherwise (Réglages) the app restarts on Accueil in the chosen profile.
KP.screens.profiles = function (arg) {
  'use strict';
  var A = KP.app, P = KP.profiles, esc = A.esc, opt = arg || {};
  var list = P.list(), cur = 0;
  list.forEach(function (p, i) { if (p.id === P.active().id) cur = i; });

  var el = document.createElement('div');
  el.className = 'scr prf-who';
  el.innerHTML = '<div class="halo1" aria-hidden="true"></div><h1 class="prf-h">Qui regarde ?</h1><div class="prf-tiles">' + list.map(function (p) {
    var face = p.avatar ? 'background-image:url(' + P.avatarUrl(p.avatar) + ')">' : 'background-color:' + P.color(p) + '">' + esc(p.name.charAt(0).toUpperCase());
    return '<button class="prf-tile"><span class="prf-av kp-sheen" style="' + face + '</span>' +
      '<span class="prf-name">' + esc(p.name) + '</span><span class="c3 prf-tag">' +
      (p.child ? 'Enfant' : P.needsPin(p.id, !!opt.start) ? KP.icons.lock + 'Code' : '') + '</span></button>';
  }).join('') + '</div><p class="c3 prf-hint">' + (opt.start ? 'Retour : quitter' : 'Retour : annuler') + '</p>';
  var tiles = el.querySelectorAll('.prf-tile');

  function paint() { A.focus(tiles, cur); }

  function enter(p) {
    if (!P.activate(p.id)) { A.toast('La mémoire du téléviseur est pleine.', { title: 'Profil non enregistré' }); return; }
    var go = opt.done || function () { A.show('home'); };
    P.prepare().then(go, go);
  }
  function choose() {
    var p = list[cur];
    if (!opt.start && p.id === P.active().id) { A.back(); return; }
    // profiles.js needsPin: at start the profile used last is no exception, or a child would only restart the app.
    if (P.needsPin(p.id, !!opt.start)) A.push('pin', { title: 'Code du profil ' + p.name, check: P.check, done: function () { enter(p); } });
    else enter(p);
  }

  return {
    el: el,
    // Nothing else opens before a profile is chosen.
    colors: ['red', 'green', 'yellow', 'blue'],
    enter: paint,
    key: function (act) {
      if (act === 'left') cur = Math.max(0, cur - 1);
      else if (act === 'right') cur = Math.min(list.length - 1, cur + 1);
      else if (act === 'enter') { choose(); return true; }
      else if (act === 'back') return false;
      paint();
      return true;
    }
  };
};

// The parental code: 4 digits from the remote's number keys, or from the pad with the arrows and OK.
// arg: { title, sub, check(pin) -> { ok, left, wait } (profiles.js check), done(pin), cancel() }. Without check
// any 4 digits are taken (a new code). The screen closes before done runs.
KP.screens.pin = function (arg) {
  'use strict';
  var A = KP.app, esc = A.esc, LEN = 4;
  var PAD = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'del', '0', 'cancel'];
  var digits = '', cur = 0, msg = arg.sub || '', waitTimer = null;

  var el = document.createElement('div');
  el.className = 'scr prf-pin';
  el.innerHTML = '<div class="halo1" aria-hidden="true"></div><div class="prf-box"><h1 class="prf-h">' + esc(arg.title || 'Code parental') + '</h1>' +
    '<p class="c2 prf-msg" role="status"></p><div class="kp-pin">' + new Array(LEN + 1).join('<span class="kp-pin-slot"></span>') + '</div>' +
    '<div class="prf-pad">' + PAD.map(function (k) {
      return '<button class="btn prf-key">' + (k === 'del' ? 'Effacer' : k === 'cancel' ? 'Annuler' : k) + '</button>';
    }).join('') + '</div><p class="c3 prf-hint">Chiffres de la télécommande, ou flèches et OK.</p></div>';
  var keys = el.querySelectorAll('.prf-key'), slots = el.querySelectorAll('.kp-pin-slot');

  function paint() {
    A.focus(keys, cur);
    for (var i = 0; i < slots.length; i++) {
      slots[i].classList.toggle('on', i < digits.length);
      slots[i].classList.toggle('cur', i === digits.length);
    }
    el.querySelector('.prf-msg').textContent = msg;
  }

  function close(pin) {
    clearTimeout(waitTimer);
    A.back();
    if (pin != null) { if (arg.done) arg.done(pin); } else if (arg.cancel) arg.cancel();
  }
  function submit() {
    var pin = digits;
    digits = '';
    if (!arg.check) { close(pin); return; }
    var r = arg.check(pin);
    if (r.ok) { close(pin); return; }
    msg = r.wait ? 'Trop d’essais. Réessayez dans ' + r.wait + ' s.' : 'Code incorrect. ' + r.left + (r.left > 1 ? ' essais restants.' : ' essai restant.');
    // The countdown clears itself so the next try is not met by a stale message.
    clearTimeout(waitTimer);
    if (r.wait) waitTimer = setTimeout(function () { msg = arg.sub || ''; paint(); }, r.wait * 1000);
    paint();
  }
  function type(d) {
    if (digits.length >= LEN) return;
    digits += d;
    paint();
    if (digits.length === LEN) submit();
  }

  return {
    el: el,
    colors: ['red', 'green', 'yellow', 'blue'],
    enter: paint,
    leave: function () { clearTimeout(waitTimer); },
    key: function (act) {
      if (/^\d$/.test(act)) { type(act); return true; }
      if (act === 'back') {
        if (digits) { digits = digits.slice(0, -1); paint(); } else close(null);
        return true;
      }
      if (act === 'left' && cur % 3) cur--;
      else if (act === 'right' && cur % 3 < 2) cur++;
      else if (act === 'up' && cur >= 3) cur -= 3;
      else if (act === 'down' && cur < 9) cur += 3;
      else if (act === 'enter') {
        var k = PAD[cur];
        if (k === 'del') digits = digits.slice(0, -1);
        else if (k === 'cancel') { close(null); return true; }
        else { type(k); return true; }
      }
      paint();
      return true;
    }
  };
};
