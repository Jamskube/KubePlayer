// Recherche: an on-screen keyboard (the remote has no letters) and results by type. Accents and case are ignored.
KP.screens.search = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, S = KP.search, esc = A.esc;
  var COLS = 6, PER_ROW = 6, CH_ROWS = 4, DEBOUNCE_MS = 300;
  var KEYS = 'abcdefghijklmnopqrstuvwxyz1234567890'.split('').concat(['Espace', 'Effacer']);
  var TYPES = [{ type: 'vod', title: 'Films' }, { type: 'series', title: 'Séries' }, { type: 'live', title: 'Chaînes' }];
  var rail = A.rail('search');

  var el = document.createElement('div');
  el.className = 'scr search';
  el.innerHTML =
    '<h1 class="page">Recherche</h1><div class="clock glass"></div>' +
    '<div class="field"><span class="q"></span><span class="c3 cnt"></span></div>' +
    '<div class="keys">' + KEYS.map(function (k) {
      return '<button class="key' + (k.length > 1 ? ' wide' : '') + '">' + (k === 'Effacer' ? I.erase + 'Effacer' : k) + '</button>';
    }).join('') + '</div>' +
    '<p class="c3 tip">Films, séries et chaînes. Les accents et les majuscules sont ignorés. Les chiffres de la télécommande s’écrivent aussi.</p>' +
    '<section class="results"></section>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  var keys = el.querySelectorAll('.key');
  var query = '', kIdx = 0, zone = 'keys', sec = 0, pos = 0, found = [], timer = null, gen = 0, stopClock = null;
  var indexes = {}, itemsByCat = {};

  function index(type) { return indexes[type] || (indexes[type] = KP.db.getIndex(type)); }
  function items(type, catId) {
    var k = type + ':' + catId;
    return itemsByCat[k] || (itemsByCat[k] = KP.db.getItems(type, catId));
  }

  // The visible name with the matched part in bold; the match is found on the accent-free form, same length.
  function highlight(name) {
    var q = S.normalize(query), n = S.normalize(name), i = n.indexOf(q);
    if (i < 0 || n.length !== name.length) return esc(name);
    return esc(name.slice(0, i)) + '<span class="hl">' + esc(name.slice(i, i + q.length)) + '</span>' + esc(name.slice(i + q.length));
  }

  function run() {
    var my = ++gen;
    if (S.normalize(query).length < 2) { found = []; render(); return; }
    Promise.all(TYPES.map(function (t) {
      return index(t.type).then(function (rows) {
        var ids = S.find(rows, query, 50), byId = {};
        rows.forEach(function (r) { byId[r[1]] = r[2]; });
        var shown = ids.slice(0, t.type === 'live' ? CH_ROWS : PER_ROW);
        return Promise.all(shown.map(function (id) {
          return items(t.type, byId[id]).then(function (list) {
            return (list || []).filter(function (x) { return x.id === id; })[0];
          });
        })).then(function (list) { return { type: t.type, title: t.title, total: ids.length, list: list.filter(Boolean) }; });
      });
    })).then(function (res) {
      if (my !== gen) return;
      found = res.filter(function (r) { return r.list.length; });
      render();
    });
  }

  function render() {
    $('.q').textContent = query || ' ';
    var total = found.reduce(function (n, r) { return n + r.total; }, 0);
    $('.cnt').textContent = S.normalize(query).length >= 2 && !total ? 'Aucun résultat' : '';
    $('.results').innerHTML = '<div class="resin">' + found.map(function (r) {
      var html = '<h2 class="sec">' + r.title + ' <span>' + r.total + '</span></h2>';
      if (r.type === 'live') {
        return html + '<div class="hits col">' + r.list.map(function (ch) {
          return '<button class="ch hit"><span class="logo">' + (ch.icon ? '<img src="' + esc(ch.icon) + '" alt="">' : '') + '</span>' +
            '<span class="txt"><span class="name">' + highlight(F.title(ch.name).title) + '</span></span></button>';
        }).join('') + '</div>';
      }
      return html + '<div class="hits">' + r.list.map(function (it) {
        return '<div class="hit item"><span class="poster"><span class="pt">' + esc(F.title(it.name).title) + '</span>' +
          (it.icon ? '<img src="' + esc(it.icon) + '" alt="">' : '') + '</span><span class="rt">' + highlight(F.title(it.name).title) + '</span></div>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    sec = Math.min(sec, Math.max(0, found.length - 1));
    if (!found.length && zone === 'results') zone = 'keys';
    paint();
  }

  function paint() {
    rail.paint(el, zone === 'rail');
    A.focus(keys, zone === 'keys' ? kIdx : -1);
    var groups = el.querySelectorAll('.hits');
    for (var g = 0; g < groups.length; g++) A.focus(groups[g].children, zone === 'results' && g === sec ? pos : -1);
    // Slides the results up just enough for the focused group to show in full.
    var inner = $('.resin'), grp = groups[zone === 'results' ? sec : 0];
    if (inner) inner.style.transform = 'translateY(' + -(grp ? Math.max(0, grp.offsetTop + grp.offsetHeight - 920) : 0) + 'px)';
  }

  function type(k) {
    if (k === 'Effacer') query = query.slice(0, -1);
    else if (k === 'Espace') { if (query && query.slice(-1) !== ' ') query += ' '; }
    else if (query.length < 40) query += k;
    $('.q').textContent = query || ' ';
    clearTimeout(timer);
    timer = setTimeout(run, DEBOUNCE_MS);
  }

  function open() {
    var r = found[sec], it = r && r.list[pos];
    if (!it) return;
    if (r.type === 'vod') A.push('film', it);
    else if (r.type === 'series') A.push('serie', it);
    else A.push('watch', { kind: 'live', list: r.list, index: pos });
  }

  // Key grid: 6 columns, the last row holds two wide keys of 3 columns each.
  function keyMove(act) {
    var letters = KEYS.length - 2, row = Math.floor(kIdx / COLS), col = kIdx % COLS;
    if (kIdx >= letters) { row = letters / COLS; col = kIdx === letters ? 0 : 3; }
    if (act === 'left') { if (col === 0) zone = 'rail'; else kIdx = kIdx >= letters ? letters : kIdx - 1; }
    else if (act === 'right') {
      if (kIdx === letters) kIdx++;
      else if (col === COLS - 1 || kIdx === letters + 1) { if (found.length) { zone = 'results'; sec = 0; pos = 0; } }
      else kIdx++;
    } else if (act === 'up') { if (row > 0) kIdx = kIdx >= letters ? (row - 1) * COLS + col : kIdx - COLS; }
    else if (act === 'down') { if (kIdx < letters) kIdx = row + 1 < letters / COLS ? kIdx + COLS : (col < 3 ? letters : letters + 1); }
  }

  function key(act) {
    if (/^\d$/.test(act)) { type(act); return true; }
    if (zone === 'rail') {
      if (rail.key(act) === 'leave') zone = 'keys';
      if (act === 'back') zone = 'keys';
    } else if (zone === 'keys') {
      if (act === 'enter') { type(KEYS[kIdx]); return true; }
      if (act === 'back') { if (query) { type('Effacer'); return true; } return false; }
      keyMove(act);
    } else {
      var r = found[sec], n = r ? r.list.length : 0, live = r && r.type === 'live';
      if (act === 'enter') { open(); return true; }
      if (act === 'back') zone = 'keys';
      else if (live ? act === 'up' && pos > 0 : false) pos--;
      else if (live ? act === 'down' && pos < n - 1 : false) pos++;
      else if (act === 'left') { if (pos === 0 || live) zone = 'keys'; else pos--; }
      else if (act === 'right' && !live) pos = Math.min(n - 1, pos + 1);
      else if (act === 'up' && sec > 0) { sec--; pos = found[sec].type === 'live' ? found[sec].list.length - 1 : Math.min(pos, found[sec].list.length - 1); }
      else if (act === 'down' && sec < found.length - 1) { sec++; pos = found[sec].type === 'live' ? 0 : Math.min(pos, found[sec].list.length - 1); }
    }
    paint();
    return true;
  }

  return {
    el: el,
    enter: function () { stopClock = A.clock(el); render(); },
    leave: function () { if (stopClock) stopClock(); clearTimeout(timer); },
    key: key
  };
};
