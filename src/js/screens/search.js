// Recherche: an on-screen keyboard (the remote has no letters) and results by type. Accents and case are ignored.
// Programmes are searched in the guide this session already loaded (Direct, guide grid): no request of their own.
// With a TMDB key, actors whose name matches come as a row of their own; OK opens their page (actor.js).
// With nothing typed, the last searches come back (data key recentSearches).
KP.screens.search = function () {
  'use strict';
  var A = KP.app, F = KP.fmt, I = KP.icons, S = KP.search, E = KP.liveEpg, C = KP.liveCustom, esc = A.esc;
  // HITS: every film or series S.find returns is shown; its row slides sideways with the focus (paint).
  var COLS = 6, HITS = 50, PREVIEW = 4, RECENT_MAX = 8, DEBOUNCE_MS = 300;
  var KEYS = "abcdefghijklmnopqrstuvwxyz1234567890.,'-&:!?+/()".split('').concat(['Espace', 'Effacer', 'Tout effacer']);
  var WIDE = 3, PEOPLE_MIN = 3;
  var TYPES = [{ type: 'vod', title: 'Films' }, { type: 'series', title: 'Séries' }, { type: 'live', title: 'Chaînes' }];
  var rail = A.rail('search');

  var el = document.createElement('div');
  el.className = 'scr search';
  el.innerHTML =
    '<h1 class="page">Recherche</h1>' +
    '<div class="field"><span class="q"></span></div>' +
    '<div class="keys">' + KEYS.map(function (k) {
      return '<button class="key' + (k.length > 1 ? ' wide' : '') + '">' + (k === 'Effacer' ? I.erase + 'Effacer' : esc(k)) + '</button>';
    }).join('') + '</div>' +
    '<p class="c3 tip">Films, séries, chaînes, ' + (KP.tmdb.enabled() ? 'acteurs, ' : '') + 'et programmes des chaînes déjà vues dans le Direct ou le guide. Tapez le début des mots. « se an » trouve « Le Seigneur des anneaux ».</p>' +
    '<section class="results"></section><div class="kp-edge" aria-hidden="true"></div><div class="clock glass"></div>' + rail.html;
  var $ = function (s) { return el.querySelector(s); };
  KP.glassCat.skel(el);
  var keys = el.querySelectorAll('.key');
  var saved = A.position('search'), query = saved.query && recent().indexOf(saved.query) >= 0 ? saved.query : '';
  var kIdx = query ? saved.kIdx : 0, zone = 'keys', sec = 0, pos = 0, found = [], timer = null, gen = 0, stopClock = null;
  var pending = !!query;
  var indexes = {}, itemsByCat = {}, pools = {}, picker = null;
  var lastItems = { vod: {}, series: {} };

  // Films and series share the catalogue's index memo (catlib); live stays here (its index is small).
  function index(type) { return indexes[type] || (indexes[type] = type === 'live' ? KP.db.getIndex(type) : KP.catlib.index(type)); }
  function items(type, catId) {
    var k = type + ':' + catId;
    return itemsByCat[k] || (itemsByCat[k] = KP.db.getItems(type, catId));
  }
  function isCol(r) { return r && r.type !== 'vod' && r.type !== 'series' && r.type !== 'people'; }

  function recent() { var l = A.load('recentSearches'); return Array.isArray(l) ? l : []; }
  function remember(q) {
    var t = q.trim();
    if (S.normalize(t).length < 2) return;
    A.save('recentSearches', [t].concat(recent().filter(function (x) { return S.normalize(x) !== S.normalize(t); })).slice(0, RECENT_MAX));
  }
  function recentGroup() {
    var l = recent();
    return l.length ? [{ type: 'recent', title: 'Recherches récentes', total: l.length, list: l }] : [];
  }

  // The visible name with the matched part in bold; the match is found on the accent-free form, same length.
  function highlight(name) {
    var q = S.normalize(query), n = S.normalize(name), i = n.indexOf(q);
    if (i < 0 || n.length !== name.length) return esc(name);
    return esc(name.slice(0, i)) + '<span class="hl">' + esc(name.slice(i, i + q.length)) + '</span>' + esc(name.slice(i + q.length));
  }

  // What a query is matched against, with each id's category: the same for every letter typed, so kept while the
  // hidden categories and channels and the renamed channels stay the same. A child profile filters again each time
  // (its locked ids may still be on their way); the main one asks restricted() once, not twice per row of the index.
  function pool(type, all, hid, cust) {
    var guard = !!(KP.profiles && KP.profiles.restricted()), off = (hid[type] || []).map(String);
    var sig = JSON.stringify([off, type === 'live' ? [cust.hidden, cust.names] : 0]), p = pools[type];
    if (p && p.all === all && p.sig === sig && !guard) return p;
    var rows = all.filter(function (r) {
      return off.indexOf(String(r[2])) < 0 && !(type === 'live' && C.has(cust.hidden, r[1])) &&
        (!guard || KP.profiles.allowed(type, { id: r[1], cat: r[2] }));
    });
    // A renamed channel is found by its own name too: its row goes first, find() keeps one hit per id.
    if (type === 'live') {
      rows = rows.filter(function (r) { return cust.names[r[1]]; }).map(function (r) { return [S.normalize(cust.names[r[1]]), r[1], r[2]]; }).concat(rows);
    }
    var byId = {};
    rows.forEach(function (r) { byId[r[1]] = r[2]; });
    p = { all: all, sig: sig, rows: rows, byId: byId };
    if (!guard) pools[type] = p;
    return p;
  }

  // The keyboard may be crossed before the debounce expires. Retire the old hits on the keystroke itself.
  function refresh(now) {
    gen++;
    clearTimeout(timer);
    if (S.normalize(query).length < 2) { present(recentGroup()); return; }
    if (zone === 'results') zone = 'waiting';
    found = [];
    $('.q').textContent = query;
    $('.results').innerHTML = '<div class="sempty c3">Recherche…</div>';
    pending = true;
    paint();
    if (now) run(); else timer = setTimeout(run, DEBOUNCE_MS);
  }

  function present(results) {
    pending = false;
    found = results;
    if (zone === 'waiting' || zone === 'results') { zone = 'results'; sec = 0; pos = 0; }
    render();
  }

  function run() {
    var my = gen;
    // FR-14: hidden categories and hidden channels stay out of the results.
    // catlib.hiddenCats: Réglages' list plus Porno unless shown.
    var CL = KP.catlib, hid = { vod: Object.keys(CL.hiddenCats('vod')), series: Object.keys(CL.hiddenCats('series')), live: Object.keys(CL.hiddenCats('live')) }, cust = C.norm(A.load('liveCustom'));
    // Asked at once, shown once the catalogue's own results are on screen: TMDB never holds them back.
    var peopleP = KP.tmdb.enabled() && S.normalize(query).length >= PEOPLE_MIN ? KP.tmdb.people(query.trim()).catch(function () { return []; }) : null;
    Promise.all(TYPES.map(function (t) {
      return index(t.type).then(function (all) {
        if (my !== gen) return;
        var p = pool(t.type, all, hid, cust), byId = p.byId;
        // One more than shown, to tell "50" from "more than 50".
        var ids = S.find(p.rows, query, HITS + 1);
        var shown = ids.slice(0, HITS), prev = lastItems[t.type], next = {};
        // A film or series comes from its id bucket (catlib.item), never from its whole genre.
        return Promise.all(shown.map(function (id) {
          if (t.type !== 'live') return (next[id] = prev[id] || KP.catlib.item(t.type, { id: id, cat: byId[id] }));
          return items(t.type, byId[id]).then(function (list) {
            return (list || []).filter(function (x) { return x.id === id; })[0];
          });
        })).then(function (list) {
          if (my !== gen) return;
          list = list.filter(Boolean);
          if (t.type !== 'live') {
            lastItems[t.type] = next;
            list = CL.onePerWork(list, A.settings().langs);
          }
          return { type: t.type, title: t.title, total: list.length, more: ids.length > HITS, list: t.type === 'live' ? C.view(list, cust, {}) : list };
        });
      });
    })).then(function (res) {
      if (my !== gen) return;
      var progs = E.find(E.pool().filter(function (p) { return !C.has(cust.hidden, p.ch.id) && (!KP.profiles || KP.profiles.allowed('live', p.ch)); }), query, Date.now(), HITS + 1);
      res.push({ type: 'prog', title: 'Programmes', total: Math.min(progs.length, HITS), more: progs.length > HITS, list: progs.slice(0, HITS) });
      present(res.filter(function (r) { return r.list.length; }));
      if (peopleP) peopleP.then(function (list) { if (my === gen && list.length) addPeople(list); });
    }, function () {
      if (my !== gen) return;
      indexes = {};
      itemsByCat = {};
      present([]);
      $('.results').innerHTML = '<div class="sempty c3">Recherche indisponible. Réessayez.</div>';
    });
  }

  // Actors go right after the films and series; a focus further down keeps its place.
  function addPeople(list) {
    var at = found.filter(function (r) { return r.type === 'vod' || r.type === 'series'; }).length;
    found.splice(at, 0, { type: 'people', title: 'Acteurs', total: list.length, list: list });
    if (zone === 'results' && sec >= at) sec++;
    render();
  }

  function initials(name) {
    return String(name).split(/[\s-]+/).filter(Boolean).slice(0, 2).map(function (w) { return w.charAt(0).toUpperCase(); }).join('');
  }

  function progLine(h) {
    var now = Date.now();
    var when = h.kind === 'live' ? 'En cours' : E.dayLabel(h.e.start, now) + ' ' + E.hhmm(h.e.start) + (h.kind === 'replay' ? ' · Replay' : '');
    return F.title(h.ch.name).title + ' · ' + when;
  }

  function expandable(r) { return r && (r.type === 'live' || r.type === 'prog') && r.list.length > PREVIEW; }
  function lengthOf(r) { return expandable(r) ? PREVIEW + 1 : r.list.length; }
  function moreButton(r) {
    if (!expandable(r)) return '';
    return '<button class="ch hit"><span class="name">Voir ' + (r.more ? 'les ' + HITS + ' premiers résultats' : 'les ' + r.total + ' ' + r.title.toLowerCase()) + '</span></button>';
  }
  function render() {
    $('.q').textContent = query || ' ';
    var typed = S.normalize(query).length >= 2;
    var total = typed ? found.reduce(function (n, r) { return n + r.total; }, 0) : 1;
    $('.results').innerHTML = !total ? '<div class="sempty">' + KP.glassCat.empty(I.search, 'Aucun résultat', 'Rien ne contient « ' + esc(query.trim()) + ' ». Essayez moins de lettres.') + '</div>' :
      '<div class="resin">' + found.map(function (r) {
      var html = '<h2 class="sec">' + r.title + (r.type === 'recent' ? '' : ' <span>' + r.total + (r.more ? '+' : '') + '</span>') + '</h2>';
      if (r.type === 'recent') {
        return html + '<div class="hits col">' + r.list.map(function (q) {
          return '<button class="ch hit rec"><span class="txt"><span class="name">' + esc(q) + '</span></span></button>';
        }).join('') + '</div>';
      }
      if (r.type === 'prog') {
        return html + '<div class="hits col">' + r.list.slice(0, PREVIEW).map(function (h) {
          return '<button class="ch hit phit"><span class="logo">' + (h.ch.icon ? '<img src="' + esc(h.ch.icon) + '" alt="">' : '') + '</span>' +
            '<span class="txt"><span class="name">' + highlight(h.e.title) + '</span><span class="prog">' + esc(progLine(h)) + '</span></span></button>';
        }).join('') + moreButton(r) + '</div>';
      }
      if (r.type === 'live') {
        return html + '<div class="hits col">' + r.list.slice(0, PREVIEW).map(function (ch) {
          return '<button class="ch hit"><span class="logo">' + (ch.icon ? '<img src="' + esc(ch.icon) + '" alt="">' : '') + '</span>' +
            '<span class="txt"><span class="name">' + highlight(F.title(ch.name).title) + '</span></span></button>';
        }).join('') + moreButton(r) + '</div>';
      }
      if (r.type === 'people') {
        return html + '<div class="hits">' + r.list.map(function (p) {
          return '<div class="hit item"><span class="poster face kp-sheen' + (p.photo ? ' kp-skel"><img src="' + esc(p.photo) + '" alt="" loading="lazy">' : '"><span class="pt initials">' + esc(initials(p.name)) + '</span>') +
            '</span><span class="rt">' + highlight(p.name) + '</span></div>';
        }).join('') + '</div>';
      }
      var w = KP.catlib.watched();
      return html + '<div class="hits">' + r.list.map(function (it) {
        var vu = r.type === 'vod' && KP.catlib.isWatched('vod', it.id, w);
        return '<div class="hit item"><span class="poster kp-sheen' + (it.icon ? ' kp-skel' : '') + '"><span class="pt">' + esc(F.title(it.name).title) + '</span>' +
          (it.icon ? '<img src="' + esc(KP.catlib.thumb(it.icon, 'w185')) + '" alt="" loading="lazy">' : '') + KP.catlib.langChip(it.name) + KP.catlib.rateChip(it.rating) + (vu ? KP.catlib.TICK : '') + '</span><span class="rt">' + highlight(F.title(it.name).title) + '</span></div>';
      }).join('') + '</div>';
    }).join('') + '</div>';
    sec = Math.min(sec, Math.max(0, found.length - 1));
    if (!found.length && zone === 'results') zone = 'keys';
    paint();
  }

  function paint() {
    rail.paint(el, zone === 'rail');
    A.focus(keys, zone === 'keys' || zone === 'waiting' ? kIdx : -1);
    var groups = el.querySelectorAll('.hits');
    for (var g = 0; g < groups.length; g++) {
      var on = zone === 'results' && g === sec;
      A.focus(groups[g].children, on ? pos : -1);
      // A poster row slides left just enough for the focused poster to clear the 10% fade on the right of .results.
      var it = on && !groups[g].classList.contains('col') && groups[g].children[pos];
      var dx = it ? Math.max(0, it.offsetLeft + it.offsetWidth + 112 - $('.results').clientWidth) : 0;
      groups[g].style.transform = dx ? 'translateX(' + -dx + 'px)' : '';
    }
    // Slides the results up just enough for the focused group to show in full.
    var inner = $('.resin'), grp = groups[zone === 'results' ? sec : 0], dy = grp ? Math.max(0, grp.offsetTop + grp.offsetHeight - 920) : 0;
    if (inner) inner.style.transform = 'translateY(' + -dy + 'px)';
    el.classList.toggle('scrolled', dy > 0);
  }

  function type(k) {
    var before = query;
    if (k === 'Effacer') query = query.slice(0, -1);
    else if (k === 'Tout effacer') query = '';
    else if (k === 'Espace') { if (query && query.slice(-1) !== ' ') query += ' '; }
    else if (query.length < 40) query += k;
    if (query !== before) refresh(false);
  }

  function openProg(h) {
    var kind = E.kind(h.ch, h.e, Date.now());
    if (kind === 'live') A.push('watch', { kind: 'live', list: [h.ch], index: 0 });
    else if (kind === 'replay') A.push('watch', E.replayArg(h.ch, h.e));
    else if (kind === 'remind') KP.reminders.toggle(h.ch, h.e);
    else A.toast('Ce programme est terminé.');
  }

  function open() {
    var r = found[sec], it = r && r.list[pos];
    if (!it) return;
    if (r.type === 'recent') { query = it; zone = 'keys'; refresh(true); return; }
    remember(query);
    if (expandable(r) && pos === PREVIEW) {
      picker = KP.synopsis.pick(el, 'Recherche', r.title + ' · ' + query.trim(), r.list, function (x, i) {
        if (r.type === 'prog') openProg(x);
        else A.push('watch', { kind: 'live', list: r.list, index: i });
      }, PREVIEW, function (x) {
        return r.type === 'prog' ? { label: x.e.title, sub: progLine(x) } : { label: F.title(x.name).title, sub: x.num ? 'Chaîne ' + x.num : '' };
      });
      return;
    }
    if (r.type === 'vod') A.push('film', it);
    else if (r.type === 'series') A.push('serie', it);
    else if (r.type === 'prog') openProg(it);
    else if (r.type === 'people') A.push('actor', { id: it.id, name: it.name, photo: it.photo, kicker: 'Filmographie' });
    else A.push('watch', { kind: 'live', list: r.list, index: pos });
  }

  // Key grid: 6 columns; the last row holds the WIDE keys (Espace, Effacer, Tout effacer), 2 columns each.
  function keyMove(act) {
    var letters = KEYS.length - WIDE, rows = letters / COLS, wide = kIdx >= letters, span = COLS / WIDE;
    var row = wide ? rows : Math.floor(kIdx / COLS), col = wide ? (kIdx - letters) * span : kIdx % COLS;
    if (act === 'left') { if (col === 0) zone = 'rail'; else kIdx--; }
    else if (act === 'right') {
      if (wide ? kIdx === KEYS.length - 1 : col === COLS - 1) {
        if (pending) zone = 'waiting';
        else if (found.length) { zone = 'results'; sec = 0; pos = 0; }
      } else kIdx++;
    } else if (act === 'up') { if (wide) kIdx = (rows - 1) * COLS + col; else if (row > 0) kIdx -= COLS; }
    else if (act === 'down') { if (!wide) kIdx = row + 1 < rows ? kIdx + COLS : letters + Math.floor(col / span); }
  }

  function key(act) {
    if (picker) { if (!picker.key(act)) picker = null; return true; }
    if (/^\d$/.test(act)) { type(act); return true; }
    // Right asked for results, so OK must neither type another letter nor open a title sight unseen.
    if (zone === 'waiting') {
      if (act === 'enter' || act === 'right') return true;
      zone = 'keys';
      if (act === 'left' || act === 'back') return true;
    }
    if (zone === 'rail') {
      if (rail.key(act) === 'leave') zone = 'keys';
      if (act === 'back') zone = 'keys';
    } else if (zone === 'keys') {
      if (act === 'enter') { type(KEYS[kIdx]); return true; }
      if (act === 'back') { if (query) { type('Effacer'); return true; } return false; }
      keyMove(act);
    } else {
      var r = found[sec], n = r ? lengthOf(r) : 0, col = isCol(r);
      if (act === 'enter') { open(); return true; }
      if (act === 'back') zone = 'keys';
      else if (col ? act === 'up' && pos > 0 : false) pos--;
      else if (col ? act === 'down' && pos < n - 1 : false) pos++;
      else if (act === 'left') { if (pos === 0 || col) zone = 'keys'; else pos--; }
      else if (act === 'right' && !col) pos = Math.min(n - 1, pos + 1);
      else if (act === 'up' && sec > 0) { sec--; pos = isCol(found[sec]) ? lengthOf(found[sec]) - 1 : Math.min(pos, lengthOf(found[sec]) - 1); }
      else if (act === 'down' && sec < found.length - 1) { sec++; pos = isCol(found[sec]) ? 0 : Math.min(pos, found[sec].list.length - 1); }
    }
    paint();
    return true;
  }

  return {
    el: el,
    enter: function () {
      stopClock = A.clock(el);
      if (pending) { refresh(true); return; }
      if (S.normalize(query).length < 2) found = recentGroup();
      render();
    },
    leave: function () {
      if (picker) { picker.close(); picker = null; }
      if (stopClock) stopClock();
      clearTimeout(timer);
      if (pending) gen++;
      saved.query = recent().indexOf(query.trim()) >= 0 ? query.trim() : '';
      saved.kIdx = kIdx;
    },
    key: key
  };
};
