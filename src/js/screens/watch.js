// Full-screen playback, after docs/design/maquettes Lecteur and LecteurOptions.
// arg: { kind: 'vod' | 'episode' | 'live', id, ext, name, icon, start (ms), seriesId }.
// Live also takes list + index (CH+/CH− zap through them) and keep: the preview rect of an already open stream,
// which goes full screen without reopening and returns there on Back.
// VOD: the bar (◀ ▶ 30 s), the buttons (Depuis le début, −10 s, pause, +10 s, Audio et sous-titres), Back saves the position.
KP.screens.watch = function (arg) {
  'use strict';
  var A = KP.app, P = KP.player, F = KP.fmt, I = KP.icons, esc = A.esc;
  var BAR_STEP = 30000, BTN_STEP = 10000, OSD_MS = 5000, BAR_W = 1728;
  var FULL = { x: 0, y: 0, w: 1920, h: 1080 };
  var PATH = { vod: 'movie', episode: 'series', live: 'live' };
  var FITS = [['auto', 'Automatique', 'forme d’origine'], ['bars', 'Bandes noires', 'image entière'], ['fill', 'Plein écran étiré', 'peut déformer']];
  var live = arg.kind === 'live';
  // The format chosen here is kept for this film, or for every episode of this series (architecture §5).
  var fitKey = arg.kind === 'episode' ? 'series:' + arg.seriesId : arg.kind + ':' + arg.id;

  var el = document.createElement('div');
  el.className = 'scr watch' + (live ? ' is-live' : '');
  el.innerHTML =
    '<div class="wait c2" hidden>Chargement…</div>' +
    '<div class="osd"><div class="shade top"></div><div class="shade bot"></div>' +
    '<div class="whead"><span class="c2 kick"></span><h1 class="ttl"></h1></div><div class="clock"></div>' +
    (live
      ? '<div class="epg"><div class="ep-now"><span class="c2 ep-t"></span><span class="ep-n"></span></div>' +
        '<div class="ep-bar"><span></span></div><div class="ep-next c2"></div><div class="c3 hint">CH+ CH− ou ▲ ▼ : chaîne · Retour : liste</div></div>'
      : '<div class="seek"><span class="bg"></span><span class="fill"></span><span class="knob"></span></div>' +
        '<span class="t-now"></span><span class="t-left c2"></span>' +
        '<div class="ctl"><button class="btn glassy b-start">' + I.restart + 'Depuis le début</button>' +
        '<div class="mid"><button class="btn glassy icon b-rew">' + I.rew + '</button><button class="pp"></button>' +
        '<button class="btn glassy icon b-fwd">' + I.fwd + '</button></div>' +
        '<button class="btn glassy b-opts">' + I.tracks + 'Audio et sous-titres</button></div>') +
    '</div><div class="subs"></div><aside class="panel" hidden><div class="pin"></div></aside>' +
    '<div class="upnext" hidden><span class="un-img"></span><div class="unx"><span class="c2 un-k"></span><span class="un-t"></span>' +
    '<button class="btn focus">' + I.play + 'Lancer maintenant</button></div></div>';
  var $ = function (s) { return el.querySelector(s); };
  var osd = $('.osd'), wait = $('.wait'), subs = $('.subs'), panel = $('.panel'), up = $('.upnext');
  var btns = live ? [] : [$('.b-start'), $('.b-rew'), $('.pp'), $('.b-fwd'), $('.b-opts')];
  var osdTimer = null, subTimer = null, offs = [], target = -1, ended = false, zone = 'ctl', bIdx = 2, rows = [], rIdx = 0, stopClock = null, epgGen = 0, epgFor = null, subsOn = false;
  // Next episode (FR-4): upState is '' until the card shows, 'on' while it counts down, 'off' once dismissed.
  var UP_S = 10, series = arg.kind === 'episode' && arg.seriesId != null, nextEp = null, upState = '', upLeft = 0, upTimer = null;

  function names() {
    if (live) {
      var ch = arg.list[arg.index];
      return { kick: 'Direct' + (ch.num ? ' · ' + ch.num : ''), title: F.title(ch.name).title };
    }
    if (arg.kind === 'episode') {
      // Episode names are "Series · S1 · É3" (serie.js), also when they come back from Reprendre.
      var parts = String(arg.name).split(' · ');
      return { kick: ['Série'].concat(parts.slice(1)).join(' · '), title: parts[0] };
    }
    var t = F.title(arg.name);
    return { kick: 'Film' + (t.year ? ' · ' + t.year : ''), title: t.title };
  }

  function head() {
    var n = names();
    $('.kick').textContent = n.kick + (P.state() === 'paused' ? ' · en pause' : '');
    $('.ttl').textContent = n.title;
  }

  function showOsd() {
    // The next-episode card holds the only focus while it counts down.
    if (upState === 'on') return;
    head();
    osd.classList.add('on');
    clearTimeout(osdTimer);
    // Stays while paused or while the options are open; otherwise fades after 5 s without a key.
    if (P.state() !== 'paused' && panel.hidden) osdTimer = setTimeout(function () { osd.classList.remove('on'); }, OSD_MS);
    if (live) guide();
    else paint();
  }

  function paint() {
    var pos = target >= 0 ? target : P.position(), dur = P.duration(), r = dur > 0 ? Math.min(1, pos / dur) : 0;
    $('.t-now').textContent = F.clock(pos);
    $('.t-left').textContent = dur > 0 ? '−' + F.clock(Math.max(0, dur - pos)) : '';
    $('.fill').style.transform = 'scaleX(' + r + ')';
    $('.knob').style.transform = 'translateX(' + Math.round(r * BAR_W) + 'px)';
    $('.pp').innerHTML = P.state() === 'paused' ? I.bigPlay : I.pause;
    $('.seek').classList.toggle('focus', zone === 'bar' && panel.hidden);
    A.focus(btns, zone === 'ctl' && panel.hidden ? bIdx : -1);
  }

  function url(id, ext) { return KP.xtream.streamUrl(A.account(), PATH[arg.kind], id, ext); }

  // Live banner: the programme on air with its progress, and the next one (FR-6, Info key).
  function guide() {
    var ch = arg.list[arg.index];
    if (ch.id === epgFor) return;
    epgFor = ch.id;
    var my = ++epgGen;
    $('.ep-t').textContent = '';
    $('.ep-n').textContent = '';
    $('.ep-next').textContent = '';
    $('.ep-bar').hidden = true;
    A.api('get_short_epg', { stream_id: ch.id, limit: 2 }).then(function (r) {
      if (my !== epgGen) return;
      // Shown once per channel: the banner comes back often (each key, each buffering) and the guide barely moves.
      var list = ((r && r.epg_listings) || []).map(KP.xtream.epgEntry).filter(function (e) { return e.end > Date.now(); });
      var cur = list[0], next = list[1];
      if (!cur) { $('.ep-n').textContent = 'Pas de programme annoncé'; return; }
      $('.ep-t').textContent = hhmm(cur.start) + ' – ' + hhmm(cur.end);
      $('.ep-n').textContent = cur.title;
      $('.ep-bar').hidden = false;
      $('.ep-bar span').style.transform = 'scaleX(' + Math.max(0, Math.min(1, (Date.now() - cur.start) / (cur.end - cur.start))) + ')';
      if (next) $('.ep-next').textContent = 'Ensuite · ' + hhmm(next.start) + '  ' + next.title;
    }, function () { epgFor = null; });
  }
  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  function zap(step) {
    arg.index = (arg.index + step + arg.list.length) % arg.list.length;
    var ch = arg.list[arg.index];
    A.setSetting('lastLive', ch.id);
    P.zap(url(ch.id, 'ts'), { rect: FULL });
    showOsd();
  }

  // Repeated presses add up from the last target, not from a position the player has not reached yet.
  function seekBy(ms) {
    var from = target >= 0 ? target : P.position(), dur = P.duration();
    target = Math.max(0, from + ms);
    if (dur > 0) target = Math.min(target, dur - 5000);
    P.seek(target);
  }
  function toggle() { if (P.state() === 'paused') P.resume(); else P.pause(); }

  function record(pos, dur) {
    return KP.db.resume.save(arg.kind, arg.id, { pos: pos, dur: dur, name: arg.name, icon: arg.icon, ext: arg.ext, seriesId: arg.seriesId, next: nextEp });
  }
  function saveResume() {
    if (live || ended) return;
    var pos = P.position(), dur = P.duration();
    if (pos > 0) record(pos, dur);
  }
  // Watched to the end (pos = dur counts as watched): it leaves Reprendre, and its series points at the next episode.
  function finish() {
    ended = true;
    record(1, 1);
  }

  function findNext() {
    nextEp = null;
    if (!series) return;
    var my = arg.id, show = names().title;
    A.info('series', arg.seriesId).then(function (r) {
      var e = my === arg.id && KP.xtream.nextEpisode(KP.xtream.seasons(r), arg.id);
      if (!e) return;
      var label = 'S' + e.season + ' · É' + e.episode_num;
      nextEp = { id: e.id, ext: e.container_extension, name: show + ' · ' + label, label: label, title: F.episodeTitle(e, show), img: (e.info || {}).movie_image };
    });
  }
  function showUpNext() {
    upState = 'on';
    upLeft = UP_S;
    $('.un-t').textContent = nextEp.label + (nextEp.title ? ' · ' + nextEp.title : '');
    $('.un-img').innerHTML = nextEp.img ? '<img src="' + esc(nextEp.img) + '" alt="">' : '';
    up.hidden = false;
    osd.classList.remove('on');
    clearInterval(upTimer);
    upTimer = setInterval(tick, 1000);
    tick();
  }
  function tick() {
    if (upLeft <= 0) { playNext(); return; }
    $('.un-k').textContent = 'Épisode suivant dans ' + upLeft + ' s';
    upLeft--;
  }
  function hideUpNext() {
    clearInterval(upTimer);
    up.hidden = true;
  }
  // Same screen, next stream: P.open closes the current one first (one connection).
  function playNext() {
    var e = nextEp;
    hideUpNext();
    if (!ended) finish();
    arg.id = e.id;
    arg.ext = e.ext;
    arg.name = e.name;
    arg.start = 0;
    ended = false;
    upState = '';
    target = -1;
    P.open(url(e.id, e.ext), { seekable: true, start: 0, rect: FULL });
    findNext();
    showOsd();
  }

  // Options panel: picture format, audio tracks, subtitles. Rows: { kind, value, text, sub, on }.
  function openPanel() {
    var tracks = P.getTracks(), fit = (A.load('fits') || {})[fitKey] || A.settings().fit || 'auto';
    var audio = tracks.filter(function (t) { return t.type === 'AUDIO'; }), text = tracks.filter(function (t) { return t.type === 'TEXT'; });
    rows = FITS.map(function (f) { return { kind: 'fit', value: f[0], text: f[1], sub: f[2], on: f[0] === fit }; });
    audio.forEach(function (t, i) {
      rows.push({ kind: 'AUDIO', value: t.index, text: KP.lang.ofTrack(t.lang) || 'Piste ' + (i + 1), sub: t.channels > 2 ? (t.channels === 6 ? '5.1' : t.channels + ' canaux') : t.channels ? 'stéréo' : '', on: t.on || audio.length === 1 });
    });
    if (text.length) {
      rows.push({ kind: 'TEXT', value: -1, text: 'Désactivés', on: !subsOn });
      text.forEach(function (t, i) { rows.push({ kind: 'TEXT', value: t.index, text: KP.lang.ofTrack(t.lang) || 'Sous-titres ' + (i + 1), on: subsOn && t.on }); });
    }
    var html = '<h2>Options</h2>', last = '';
    var HEAD = { fit: 'Format d’image', AUDIO: 'Audio', TEXT: 'Sous-titres' };
    rows.forEach(function (r) {
      if (r.kind !== last) {
        if (last === 'fit') html += '<p class="c3 pnote">Retenu pour ' + (arg.kind === 'episode' ? 'cette série' : 'ce film') + '. Par défaut : Réglages › Lecture.</p>';
        html += '<span class="sec">' + HEAD[r.kind] + '</span>';
        last = r.kind;
      }
      html += '<button class="row' + (r.on ? ' picked' : '') + '"><span class="dot"></span>' + esc(r.text) + (r.sub ? '<span class="sub">' + esc(r.sub) + '</span>' : '') + '</button>';
    });
    if (!audio.length && !text.length) html += '<p class="c3 pnote">Ce fichier n’annonce pas d’autre piste audio ni de sous-titres.</p>';
    $('.pin').innerHTML = html;
    rIdx = 0;
    rows.forEach(function (r, i) { if (r.on && r.kind === 'fit') rIdx = i; });
    panel.hidden = false;
    paintPanel();
    showOsd();
  }
  function paintPanel() {
    var list = $('.pin').querySelectorAll('.row');
    A.focus(list, rIdx);
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('picked', rows[i].on);
    // Keeps the focused row inside the panel (1000 px tall, 72 px of padding).
    var r = list[rIdx];
    $('.pin').style.transform = 'translateY(' + -(r ? Math.max(0, r.offsetTop + r.offsetHeight - 900) : 0) + 'px)';
  }
  function pick() {
    var r = rows[rIdx];
    if (r.kind === 'fit') {
      var fits = A.load('fits') || {};
      fits[fitKey] = r.value;
      A.save('fits', fits);
      P.setFit(r.value);
    } else if (r.kind === 'AUDIO') {
      if (!P.selectTrack('AUDIO', r.value)) { A.toast('Cette piste ne peut pas être choisie.'); return; }
    } else {
      subsOn = r.value >= 0;
      if (subsOn) P.selectTrack('TEXT', r.value);
      P.subtitles(subsOn);
      if (!subsOn) subs.textContent = '';
    }
    rows.forEach(function (o) { if (o.kind === r.kind) o.on = o === r; });
    paintPanel();
  }
  function key(act) {
    if (act === 'stop') { A.back(); return true; }
    // The card answers OK; any other key dismisses it and, while the episode still plays, acts as usual.
    if (upState === 'on') {
      if (act === 'enter') { playNext(); return true; }
      upState = 'off';
      hideUpNext();
      if (ended) { A.back(); return true; }
      if (act === 'back') return true;
    }
    if (!panel.hidden) {
      if (act === 'back' || act === 'left') { panel.hidden = true; showOsd(); }
      else if (act === 'up') { rIdx = Math.max(0, rIdx - 1); paintPanel(); }
      else if (act === 'down') { rIdx = Math.min(rows.length - 1, rIdx + 1); paintPanel(); }
      else if (act === 'enter') pick();
      return true;
    }
    if (act === 'back') { A.back(); return true; }
    if (live) {
      if (act === 'chUp' || act === 'up') zap(1);
      else if (act === 'chDown' || act === 'down') zap(-1);
      else showOsd();
      return true;
    }
    var shown = osd.classList.contains('on');
    if (act === 'playPause') toggle();
    else if (act === 'play') P.resume();
    else if (act === 'pause') P.pause();
    else if (act === 'rewind' || act === 'fastForward') seekBy(act === 'rewind' ? -BAR_STEP : BAR_STEP);
    // Hidden banner: ◀ ▶ seek at once on the bar, OK pauses; any other key only brings the banner back.
    else if (!shown) {
      if (act === 'left' || act === 'right') { zone = 'bar'; seekBy(act === 'left' ? -BAR_STEP : BAR_STEP); }
      else if (act === 'enter') { zone = 'ctl'; bIdx = 2; toggle(); }
    } else if (zone === 'bar') {
      if (act === 'left' || act === 'right') seekBy(act === 'left' ? -BAR_STEP : BAR_STEP);
      else if (act === 'down') zone = 'ctl';
      else if (act === 'enter') toggle();
    } else {
      if (act === 'left') bIdx = Math.max(0, bIdx - 1);
      else if (act === 'right') bIdx = Math.min(btns.length - 1, bIdx + 1);
      else if (act === 'up') zone = 'bar';
      else if (act === 'enter') {
        if (bIdx === 0) { target = 0; P.seek(0); }
        else if (bIdx === 1 || bIdx === 3) seekBy(bIdx === 1 ? -BTN_STEP : BTN_STEP);
        else if (bIdx === 2) toggle();
        else { openPanel(); return true; }
      }
    }
    showOsd();
    return true;
  }

  return {
    el: el,
    enter: function () {
      document.body.classList.add('video');
      stopClock = A.clock(el);
      offs.push(P.on('state', function (s) {
        wait.hidden = s !== 'opening' && s !== 'buffering';
        if (s === 'playing') { target = -1; P.subtitles(subsOn); }
        showOsd();
      }));
      offs.push(P.on('time', function (ms) {
        if (target >= 0 && Math.abs(ms - target) < 3000) target = -1;
        if (!live && osd.classList.contains('on')) paint();
        if (nextEp && upState === '' && KP.db.resumeDecision(ms, P.duration()) === 'remove') showUpNext();
      }));
      offs.push(P.on('subtitle', function (s) {
        if (!subsOn) return;
        subs.textContent = s.text.replace(/<[^>]+>/g, '');
        clearTimeout(subTimer);
        subTimer = setTimeout(function () { subs.textContent = ''; }, s.ms || 4000);
      }));
      offs.push(P.on('ended', function () {
        finish();
        // A card already counting carries on over the black screen; one never shown starts now.
        if (nextEp && upState !== 'off') { if (upState === '') showUpNext(); return; }
        A.back();
      }));
      offs.push(P.on('error', function (e) {
        A.toast(e.message);
        if (!live) A.back();
      }));
      if (arg.keep && P.state() !== 'idle') {
        P.setRect(FULL);
        wait.hidden = P.state() !== 'opening' && P.state() !== 'buffering';
      } else {
        P.setFit((A.load('fits') || {})[fitKey] || A.settings().fit || 'auto');
        var id = live ? arg.list[arg.index].id : arg.id;
        P.open(url(id, live ? 'ts' : arg.ext), { seekable: !live, start: arg.start || 0, rect: FULL });
      }
      findNext();
      showOsd();
    },
    leave: function () {
      saveResume();
      if (arg.keep) P.setRect(arg.keep); else P.stop();
      // The next stream takes the default format again unless it has its own.
      P.setFit(A.settings().fit || 'auto');
      offs.forEach(function (off) { off(); });
      clearTimeout(osdTimer);
      clearTimeout(subTimer);
      clearInterval(upTimer);
      if (stopClock) stopClock();
      document.body.classList.remove('video');
    },
    key: key
  };
};
