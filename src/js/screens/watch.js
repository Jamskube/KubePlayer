// Full-screen playback, after docs/design/maquettes Lecteur and LecteurOptions.
// arg: { kind: 'vod' | 'episode' | 'live' | 'replay', id, ext, name, icon, start (ms), seriesId }.
// Live also takes list + index (CH+/CH− zap through them) and keep: the preview rect of an already open stream,
// which goes full screen without reopening and returns there on Back.
// Replay (docs/sprints/orchestration-parity.md): { kind: 'replay', id, name, icon, startMs, durMin, title, fromLive }.
// VOD: the bar (◀ ▶ 30 s), the buttons (Depuis le début, −10 s, pause, +10 s, Options), Back saves the position.
KP.screens.watch = function (arg) {
  'use strict';
  var A = KP.app, P = KP.player, F = KP.fmt, I = KP.icons, L = KP.playerLogic, esc = A.esc;
  var BTN_STEP = 10000, OSD_MS = 5000, BAR_W = 1728, ASK_S = 60, KEY_P = 80, SUB_STEP = 500;
  var FULL = { x: 0, y: 0, w: 1920, h: 1080 };
  var PATH = { vod: 'movie', episode: 'series', live: 'live' };
  var FITS = [['auto', 'Automatique', 'forme d’origine'], ['bars', 'Bandes noires', 'image entière'], ['fill', 'Plein écran étiré', 'peut déformer']];
  var SLEEPS = [0, 30, 60, 90, 120];
  var INTRODB = 'https://api.theintrodb.org/v2/media';
  // Setting audioBoost is ignored: avplay has no gain control and tvaudiocontrol.setVolume caps at 100
  // (developer.samsung.com avplay-api and tvaudiocontrol-api references).
  var S = A.settings();
  var live = arg.kind === 'live', replay = arg.kind === 'replay', series = arg.kind === 'episode' && arg.seriesId != null;
  var REFILL_HINT_MS = 400, refillTimer = null, refilling = false;
  var SS = KP.subStyle, st = SS.norm(S.subStyle);
  // A banner control: an icon alone, its name shown under it only while it has the focus (player.css .blab).
  function cbtn(cls, icon, name) { return '<button class="btn icon glass-video ' + cls + '">' + icon + '<span class="blab">' + name + '</span></button>'; }

  var el = document.createElement('div');
  el.className = 'scr watch' + (live ? ' is-live' : '');
  el.innerHTML =
    '<div class="wait" hidden></div>' +
    '<div class="osd"><div class="shade top"></div><div class="shade bot"></div>' +
    '<div class="whead"><span class="c2 kick"></span><h1 class="ttl"></h1></div><div class="clock glass-video"></div>' +
    (live
      ? '<img class="wlogo" alt=""><div class="epg"><div class="ep-n"></div><div class="ep-now"><span class="kp-live">EN DIRECT</span>' +
        '<span class="c2 ep-t"></span><span class="kp-prog ep-bar"><i></i></span></div><div class="ep-next c2"></div></div>'
      : '<div class="seek"><span class="bg"><span class="fill"></span></span><span class="knob"></span></div>' +
        '<span class="t-now"></span><span class="t-left c2"></span>' +
        '<div class="ctl"><div class="lft">' + cbtn('b-start', I.restart, 'Depuis le début') + '</div>' +
        '<div class="mid">' + cbtn('b-rew', I.rew, '−10 s') + '<button class="pp glass-video"></button>' + cbtn('b-fwd', I.fwd, '+10 s') + '</div>' +
        '<div class="rgt">' + cbtn('b-subs', I.subs, 'Audio et sous-titres') + cbtn('b-opts', I.settings, 'Options') + '</div></div>') +
    '</div>' +
    '<div class="' + SS.classes(st) + '"></div>' +
    '<div class="aclock"' + (S.clockOSD ? '' : ' hidden') + '><div class="clock glass-video"></div></div>' +
    '<button class="skip btn glass-video" hidden></button>' +
    '<div class="sinfo glass-menu" hidden></div>' +
    '<aside class="panel glass-menu" hidden><div class="pin"></div></aside>' +
    '<div class="upnext glass-menu" hidden><span class="un-img"></span><div class="unx"><span class="c2 un-k"></span><span class="un-t"></span>' +
    '<button class="btn focus">' + I.play + 'Lancer maintenant</button></div></div>' +
    '<div class="ask glass-menu" hidden><h2>Toujours là ?</h2><p class="c2 ask-k"></p><button class="btn focus">Je suis là</button></div>';
  var $ = function (s) { return el.querySelector(s); };
  var osd = $('.osd'), wait = $('.wait'), subs = $('.subs'), panel = $('.panel'), up = $('.upnext'), skipEl = $('.skip'), ask = $('.ask'), sinfo = $('.sinfo');
  var btns = live ? [] : [$('.b-start'), $('.b-rew'), $('.pp'), $('.b-fwd'), $('.b-subs'), $('.b-opts')];
  subs.style.setProperty('--kp-sub-bg', SS.boxColor(st));
  var osdTimer = null, subTimer = null, offs = [], target = -1, ended = false, zone = 'ctl', bIdx = 2, rows = [], rIdx = 0, cat = null, stopClocks = [], epgGen = 0, epgFor = null, epgNow = null, subsOn = false;
  // Next episode (FR-4): upState is '' until the card shows, 'on' while it shows, 'off' once dismissed. The card is a
  // suggestion: only OK starts the next episode, nothing starts on its own.
  var nextEp = null, prevEp = null, curEp = null, upState = '';
  // Sleep timer { min, end, quit }: one object shared by the live screen and its Recommencer replay (arg.sleep).
  var sl = arg.sleep || (arg.sleep = { min: 0, end: 0, quit: false }), sleepTimer = null, askTimer = null, askLeft = 0;
  // left: the screen is gone; an async path must not open a stream behind it (one connection).
  // recTimer: a live channel counts as watched (recentLive, prevLive) after REC_MS of playback.
  var left = false, recTimer = null, REC_MS = 3000;
  // Replay: the stream starts rBase ms into the programme; a seek reopens it (see KP.playerLogic.replayAt).
  var rBase = 0, rTimer = null, tzOff;
  // Intro segments: undefined while unknown (no button), null when TheIntroDB has nothing (manual +85 s), else a list.
  var segs, skipSeg = null, skipped = {}, versions = [], infoTimer = null, langDone = false;
  var SKIP_ALONE_MS = 8000, skipKey = '', skipFrom = 0;
  // Services (wave 2). livePaused: when the live stream was closed for a pause (0 while playing); lateAt: live
  // buffering stamps for "Flux en retard"; idsP: the title's TMDB ids, memoised; extSub: the OpenSubtitles file
  // in use (path or blob URL) and osList its search state (null: not asked, 'busy', or the results).
  var livePaused = 0, lateAt = [], lateWarned = false, idsP = null, extSub = null, extSubId = null, osList = null, osLeft = null, imageToast = false;
  var osGen = 0, keptAudio = null, lost = false, canSwitch = false, guideRetryAt = 0;
  // Over the black of a reconnection. Not « n/6 »: the owner read the count as repeated failures, while the
  // provider was only holding the cut connection for about 20 s (journal of 2026-11-26, 22:25).
  var CUT_TEXT = 'Le flux a été coupé. La lecture reprend toute seule, il n’y a rien à faire.';
  function say(title, sub, still) {
    wait.innerHTML = KP.ui.waitMessage(title, sub, still);
  }
  say('Chargement');
  var simklOn = !!(S.simklClient && S.simklToken) && !live && !replay;

  function fitKey() { return arg.kind === 'episode' ? 'series:' + arg.seriesId : (replay ? 'live' : arg.kind) + ':' + arg.id; }
  function popts(o, u) {
    o.rect = FULL;
    // Otherwise the player's own count: 6 for live (about a minute), 3 for a film or an episode.
    // Unless reconnection is off, the stream is held on to for as long as the viewer stays (player.js SLOW_MS).
    if (S.reconnect === false) o.retries = 0; else o.persist = true;
    // Films and episodes: the larger reserve (Réglages › Lecture), and the panel's redirect followed before
    // avplay opens (avplay is reported to freeze on a 302 while playing).
    if (!live && !replay) {
      if (S.vodBuffer === 'large') o.buffer = { play: 10, resume: 30 };
      o.resolve = true;
      // A file served with ranges: a frozen picture is first repaired by asking for the same place again.
      o.soft = true;
    }
    o.adaptive = L.adaptiveInfo(u, S.qualityCap);
    if (extSub && !live && !replay) o.subtitlePath = extSub;
    return o;
  }
  // The profile guard (profiles builder): kinds are the catalogue types, live, vod and series.
  function locked(ch) {
    var Pr = KP.profiles;
    if (!Pr || !Pr.allowed) return false;
    var kind = live || replay ? 'live' : arg.kind === 'episode' ? 'series' : 'vod';
    var item = live ? ch || arg.list[arg.index] : arg.kind === 'episode' ? { id: arg.seriesId, seriesId: arg.seriesId, episodeId: arg.id, name: arg.name } : arg;
    if (Pr.allowed(kind, item)) return false;
    A.toast('Ce contenu est verrouillé pour ce profil.');
    return true;
  }
  function pos() { return (replay ? rBase : 0) + P.position(); }
  // An ongoing programme (Recommencer) can only be played up to now.
  function dur() { return replay ? Math.min(arg.durMin * 60000, Date.now() - arg.startMs) : P.duration(); }

  function names() {
    if (live) {
      var ch = arg.list[arg.index];
      return { kick: ch.num ? String(ch.num) : '', title: F.title(ch.name).title };
    }
    if (replay) return { kick: (arg.paused ? 'Différé · ' : 'Replay · ') + (arg.name ? F.title(arg.name).title + ' · ' : '') + L.hhmm(arg.startMs), title: arg.title || arg.name };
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
    $('.kick').textContent = n.kick + (!live && P.state() === 'paused' ? ' · en pause' : '');
    $('.ttl').textContent = n.title;
    if (live) {
      var ch = arg.list[arg.index], logo = $('.wlogo'), badge = $('.epg .kp-live');
      badge.textContent = livePaused ? 'EN PAUSE · depuis ' + L.hhmm(livePaused) : 'EN DIRECT';
      badge.classList.toggle('held', !!livePaused);
      // The channel logo beside its name; none, or one that fails to load, and the text moves left (.nologo).
      if (logo.getAttribute('src') !== (ch.icon || '')) {
        osd.classList.toggle('nologo', !ch.icon);
        logo.onerror = function () { osd.classList.add('nologo'); };
        if (ch.icon) logo.src = ch.icon; else logo.removeAttribute('src');
      }
    }
  }

  function showOsd() {
    // The next-episode card and the sleep question hold the only focus while they show.
    if (upState === 'on' || !ask.hidden) return;
    head();
    osd.classList.add('on');
    clearTimeout(osdTimer);
    // Stays while paused or while the options are open; otherwise fades after 5 s without a key.
    if (P.state() !== 'paused' && !livePaused && panel.hidden) osdTimer = setTimeout(function () { osd.classList.remove('on'); if (!live) checkSkip(pos()); }, OSD_MS);
    if (!live) checkSkip(pos());
    if (live) guide();
    else paint();
  }

  function paint() {
    var p = target >= 0 ? target : pos(), d = dur(), r = d > 0 ? Math.min(1, p / d) : 0;
    $('.t-now').textContent = F.clock(p) + (sTimer && target >= 0 ? '  (' + (target >= pos() ? '+' : '−') + F.clock(Math.abs(target - pos())) + ')' : '');
    $('.t-left').textContent = d > 0 ? '−' + F.clock(Math.max(0, d - p)) + (replay ? '' : ' · se termine à ' + L.endsAt(Date.now(), p, d)) : '';
    // A full-length pill slid in from the left inside the clipped track: its rounded end is never squashed.
    $('.fill').style.transform = 'translateX(' + Math.round((r - 1) * BAR_W) + 'px)';
    $('.knob').style.transform = 'translateX(' + Math.round(r * BAR_W) + 'px)';
    $('.pp').innerHTML = P.state() === 'paused' ? I.bigPlay : I.pause;
    $('.seek').classList.toggle('focus', zone === 'bar' && panel.hidden);
    skipEl.classList.toggle('focus', zone === 'skip' && panel.hidden);
    A.focus(btns, zone === 'ctl' && panel.hidden ? bIdx : -1);
  }

  function url(id, ext) { return KP.xtream.streamUrl(A.account(), PATH[arg.kind], id, ext); }

  // Live banner: the programme on air with its progress, and the next one (FR-6, Info key).
  function guide() {
    var ch = arg.list[arg.index];
    if (ch.id === epgFor && (epgNow ? epgNow.end > Date.now() : guideRetryAt > Date.now())) return;
    epgFor = ch.id;
    guideRetryAt = Infinity;
    epgNow = null;
    var my = ++epgGen;
    $('.ep-t').textContent = '';
    $('.ep-n').textContent = KP.xmltv ? 'Chargement du guide…' : '';
    $('.ep-next').textContent = '';
    $('.ep-bar').hidden = true;
    KP.liveEpg.short(ch, function () { return !left && my === epgGen; }).then(function (list) {
      if (left || my !== epgGen) return;
      var now = Date.now(), index = KP.liveEpg.at(list, now), cur = list[index], next = list[index + 1];
      if (!cur || cur.start > now || now >= cur.end) {
        guideRetryAt = Date.now() + 60000;
        $('.ep-n').textContent = 'Pas de programme annoncé';
        if (cur && cur.start > now) $('.ep-next').textContent = 'Ensuite · ' + L.hhmm(cur.start) + '  ' + cur.title;
        return;
      }
      epgNow = cur;
      $('.ep-t').textContent = L.hhmm(cur.start) + ' – ' + L.hhmm(cur.end);
      $('.ep-n').textContent = cur.title;
      $('.ep-bar').hidden = false;
      KP.ui.prog($('.ep-bar'), (Date.now() - cur.start) / (cur.end - cur.start));
      if (next) $('.ep-next').textContent = 'Ensuite · ' + L.hhmm(next.start) + '  ' + next.title;
    }, function () { epgFor = null; });
  }

  // A channel watched REC_MS goes first in recentLive; the one watched before it becomes prevLive (the prevCh key).
  // Channels only zapped through are not recorded.
  function onChannel(ch) {
    A.setSetting('lastLive', ch.id);
    var rec = A.load('recentLive') || [];
    if (rec[0] && String(rec[0].id) !== String(ch.id)) A.save('prevLive', rec[0].id);
    A.save('recentLive', L.addRecent(rec, ch, Date.now()));
  }
  function recordSoon() {
    clearTimeout(recTimer);
    var ch = arg.list[arg.index];
    recTimer = setTimeout(function () { if (!left && arg.list[arg.index] === ch && P.state() === 'playing') onChannel(ch); }, REC_MS);
  }
  // Every new stream: the loading label again, and the audio language applied again at its first frame.
  function opening() {
    say('Chargement');
    langDone = false;
    lost = false;
  }
  function openStream(u, o) {
    if (left || locked()) return;
    opening();
    P.open(u, popts(o, u));
  }
  function tune(i) {
    var n = (i + arg.list.length) % arg.list.length, ch = arg.list[n];
    // A list of one channel (from Recherche, Replay or a reminder): no neighbour, and its stream is already open.
    if (arg.list.length < 2 && P.state() !== 'idle') { showOsd(); return; }
    if (locked(ch)) return;
    arg.index = n;
    clearTimeout(recTimer);
    livePaused = 0;
    lateAt = [];
    lateWarned = false;
    opening();
    var u = url(ch.id, 'ts');
    P.zap(u, popts({}, u));
    showOsd();
  }
  function liveAgain() {
    var ch = arg.list[arg.index];
    livePaused = 0;
    lateAt = [];
    openStream(url(ch.id, 'ts'), {});
  }

  // Pause of live: avplay has no buffer of its own, so the stream closes (one connection, nothing held open).
  // An archive channel resumes through the timeshift from the minute of the pause (a "Différé" replay screen,
  // whose Retour au direct comes back here); any other channel resumes live.
  function pauseLive() {
    var ch = arg.list[arg.index];
    clearTimeout(recTimer);
    livePaused = Date.now();
    P.stop();
    if (!ch.arch) A.toast('Pas de replay sur cette chaîne : la reprise repartira du direct.');
    showOsd();
  }
  function resumeLive() {
    var ch = arg.list[arg.index], plan = L.pausePlan(ch, livePaused, Date.now(), epgNow);
    if (plan.live) { liveAgain(); showOsd(); return; }
    livePaused = 0;
    A.push('watch', { kind: 'replay', paused: true, id: ch.id, name: ch.name, icon: ch.icon, startMs: plan.startMs, durMin: plan.durMin, title: epgNow ? epgNow.title : F.title(ch.name).title, fromLive: true, sleep: sl });
  }
  // "Flux en retard": the live stream keeps stopping to refill; reopening it brings it back to the head of the stream.
  function bufferingLive() {
    var r = L.lateBuffering(lateAt.concat(Date.now()), Date.now());
    lateAt = r.stamps;
    if (!r.late || lateWarned) return;
    lateWarned = true;
    A.ask('Flux en retard', 'Cette chaîne s’interrompt souvent pour se recharger. La relancer la remet à l’heure du direct.', ['Continuer', 'Relancer la chaîne'], function (i) {
      if (i === 1 && !left) liveAgain();
    });
  }

  // TMDB ids of the title: { tmdb } for a film, { tmdb (series), season, episode } for an episode, null when unknown.
  function indexTmdb(type, id) {
    return KP.catlib.index(type).then(function (index) {
      var row = index.filter(function (r) { return String(r[1]) === String(id); })[0];
      return row && row[3] ? row[3] : null;
    });
  }
  // What the online services can find a title by: { tmdb, imdb, title, year[, season, episode] }. Simkl needs tmdb;
  // OpenSubtitles takes the IMDb id or the title when the panel gives no TMDB id. null when nothing names it.
  function named(tmdb, imdb, title, year, ep) {
    if (!tmdb && !imdb && !title) return null;
    ep.tmdb = tmdb || '';
    ep.imdb = imdb || '';
    ep.title = title || '';
    ep.year = year || '';
    return ep;
  }
  function ids() {
    if (idsP) return idsP;
    if (live || replay) idsP = Promise.resolve(null);
    else if (arg.kind === 'episode') {
      var epId = arg.id;
      idsP = A.info('series', arg.seriesId).then(function (r) {
        var ep = L.neighbours(KP.xtream.seasons(r), epId).cur, t = KP.xtream.tmdbOf(r.info);
        if (!ep) return null;
        return (t ? Promise.resolve(t) : indexTmdb('series', arg.seriesId)).then(function (tm) {
          return named(tm, KP.omdb.idFrom(r.info), String(arg.name).split(' · ')[0], '', { season: Number(ep.season), episode: Number(ep.episode_num) });
        });
      });
    } else {
      idsP = A.info('vod', arg.id).then(function (r) {
        var t = KP.xtream.tmdbOf(r.info) || KP.xtream.tmdbOf(r.movie_data), imdb = KP.omdb.idFrom(r.info) || KP.omdb.idFrom(r.movie_data);
        return (t ? Promise.resolve(t) : indexTmdb('vod', arg.id)).then(function (tm) {
          var n = F.title(arg.name);
          return named(tm, imdb, n.title, n.year, {});
        });
      });
    }
    idsP = idsP.then(null, function () { return null; });
    return idsP;
  }

  // Simkl scrobble of films and episodes; KP.simkl spaces the requests out (1 a second, 20 s per title).
  function progress() { var d = P.duration(); return d > 0 ? P.position() / d * 100 : 0; }
  function scrobble(action, pct) {
    if (!simklOn) return;
    var at = pct == null ? progress() : pct;
    ids().then(function (t) { if (t) KP.simkl.scrobble({ client: S.simklClient, token: S.simklToken }, action, t, at); });
  }
  // Another title in the same screen: what belonged to the previous one goes.
  function newTitle() {
    idsP = null;
    osGen++;
    dropSub(extSub);
    extSub = extSubId = null;
    osList = null;
  }

  // The language searched online: Réglages › « Langue des sous-titres en ligne » by default, changed per film here
  // (the owner wants French for some films, English for others) without touching the default.
  var osLang = S.osLang || 'fr', OS_LANGS = [['fr', 'Français'], ['en', 'Anglais']];
  function osSearch() {
    osList = 'busy';
    var my = arg.id;
    ids().then(function (t) {
      if (!t) throw new Error('Ce titre ne peut pas être cherché sur OpenSubtitles.');
      return KP.opensubs.search(S.osKey, t, osLang);
    }).then(function (l) { if (my === arg.id) osList = l; }, function (e) {
      if (my !== arg.id) return;
      osList = null;
      A.toast(e.message || 'Recherche impossible.');
    }).then(function () { if (!left && !panel.hidden) renderPanel(); });
  }
  // The file goes on disk first, then the stream reopens at the same place: avplay only takes an external file before prepare.
  // The reopen keeps what the viewer set: the audio track chosen by hand (not audioLang again) and a pause.
  // Only the last pick loads (osGen); nothing reopens once the title has ended.
  function osLoad(item) {
    if (item.id === extSubId) { subsOn = true; P.subtitles(true); return; }
    var my = arg.id, gen = ++osGen;
    A.toast('Téléchargement du sous-titre…');
    KP.opensubs.download(S.osKey, item.id).then(function (r) {
      osLeft = r.remaining;
      return KP.opensubs.keep(r.text, item.id);
    }).then(function (where) {
      if (left || my !== arg.id || gen !== osGen || ended) { dropSub(where); return; }
      dropSub(extSub);
      extSub = where;
      extSubId = item.id;
      subsOn = true;
      keptAudio = L.activeAudio(P.getTracks());
      openStream(url(arg.id, arg.ext), { seekable: true, start: P.position(), paused: P.state() === 'paused' });
      A.toast('Sous-titres chargés' + (osLeft != null ? ' · ' + osLeft + ' téléchargement' + (osLeft > 1 ? 's' : '') + ' restant' + (osLeft > 1 ? 's' : '') + ' aujourd’hui.' : '.'));
    }, function (e) { if (!left && gen === osGen) A.toast(e.message || 'Téléchargement impossible.'); });
  }
  // A Chrome subtitle is a blob URL: freed once nothing uses it (the TV file stays in the private tmp folder).
  function dropSub(where) { if (where && /^blob:/.test(where)) { try { URL.revokeObjectURL(where); } catch (e) { /* gone */ } } }
  function prevIndex() {
    var id = A.load('prevLive');
    for (var i = 0; id != null && i < arg.list.length; i++) if (String(arg.list[i].id) === String(id) && i !== arg.index) return i;
    return -1;
  }
  // ▶ in full-screen live: cached programmes first, then the visible rows only. OK alone tunes.
  var chanPick = null;
  function openChannels() {
    var E = KP.liveEpg, off = E.offsetMs(), restricted = KP.profiles && KP.profiles.restricted();
    function allowed(ch) { return !restricted || KP.profiles.allowed('live', ch); }
    chanPick = KP.synopsis.pick(el, 'Changer de chaîne', F.title(arg.list[arg.index].name).title,
      arg.list, function (ch, i) { tune(i); }, arg.index, function (ch, i, cached) {
        if (!allowed(ch)) return { label: 'Chaîne verrouillée' };
        var now = Date.now(), pair = cached || E.nowNext(ch.id, now, off), e = pair.current;
        var sub = e ? 'Reste ' + Math.ceil((e.end - now) / 60000) + ' min · ' + e.title : pair.known ? 'Pas de programme annoncé' : '';
        return { label: (ch.num ? ch.num + '   ' : '') + F.title(ch.name).title, sub: sub, current: i === arg.index, now: 'en cours',
          progress: e && (now - e.start) / (e.end - e.start),
          next: pair.next ? 'Ensuite · ' + E.hhmm(pair.next.start) + '  ' + pair.next.title : '' };
      }, E.miniGuide(arg.list, allowed));
  }
  function prevChannel() {
    var i = prevIndex();
    if (i < 0) { A.toast('Pas de chaîne précédente dans cette liste.'); return; }
    tune(i);
  }
  // Recommencer: the programme on air from its start, through the archive; Back (or Retour au direct) comes back here.
  function startOver() {
    var ch = arg.list[arg.index], e = epgNow;
    A.push('watch', { kind: 'replay', id: ch.id, name: ch.name, icon: ch.icon, startMs: e.start, durMin: Math.ceil((e.end - e.start) / 60000), title: e.title, fromLive: true, sleep: sl });
  }

  function openReplay(ms) {
    var r = L.replayAt(arg, A.account(), tzOff, ms);
    rBase = r.base;
    // The seconds past the minute are sought inside the stream; a server that cannot seek a .ts starts at the minute.
    openStream(r.url, { seekable: true, start: ms - r.base });
  }
  // ◀ ▶ move a cursor on the bar; the stream is asked once the keys rest (SEEK_REST_MS) or on OK, never per press:
  // on a slow panel each 30 s step made the film load again (the owner, 2026-12-05). Presses add up from the
  // cursor, not from a position the player has not reached yet. now: seek at once (the « début » button).
  var SEEK_REST_MS = 700, sTimer = null, burst = { dir: 0, n: 0, at: 0 };
  function seekTo(ms, now) {
    var d = dur();
    target = Math.max(0, ms);
    if (d > 0) target = Math.min(target, d - 5000);
    clearTimeout(sTimer);
    sTimer = null;
    if (replay) {
      clearTimeout(rTimer);
      rTimer = setTimeout(function () { openReplay(target); }, now ? 0 : 600);
      return;
    }
    if (now) P.seek(target);
    else sTimer = setTimeout(commitSeek, SEEK_REST_MS);
  }
  function commitSeek() { clearTimeout(sTimer); sTimer = null; if (target >= 0) P.seek(target); paint(); }
  function seekBy(ms) { seekTo((target >= 0 ? target : pos()) + ms); }
  // One press of ◀ ▶ on the bar: the step grows while the presses keep coming in the same direction (a held key
  // repeats about ten times a second), by L.seekStep.
  function barStep(dir) {
    var t = Date.now();
    if (dir !== burst.dir || t - burst.at > SEEK_REST_MS) burst.n = 0;
    burst.dir = dir;
    burst.at = t;
    burst.n++;
    seekBy(dir * L.seekStep(burst.n));
  }
  function toggle() { if (P.state() === 'paused') P.resume(); else P.pause(); }

  function record(p, d) {
    return KP.db.resume.save(arg.kind, arg.id, { pos: p, dur: d, name: arg.name, icon: arg.icon, ext: arg.ext, tmdb: arg.tmdb, seriesId: arg.seriesId, next: nextEp });
  }
  function saveResume() {
    if (live || replay || ended) return;
    var p = P.position(), d = P.duration();
    if (p > 0) { savedAt = Date.now(); record(p, d); }
  }
  // While it plays too, and when the TV goes off: a power cut, or a stream lost for good (the player is closed by
  // then and has no position left to give), costs SAVE_MS of the film at most.
  var SAVE_MS = 30000, savedAt = Date.now();
  // Only a position worth resuming: passing over the last minutes while searching must not mark the title watched.
  function saveSoon(ms) {
    if (live || replay || ended || ms <= 0) return;
    var now = Date.now();
    if (now - savedAt < SAVE_MS || P.state() !== 'playing') return;
    // Throttle the check too: past 95% there is nothing to save, even as time events keep coming.
    savedAt = now;
    var d = P.duration();
    if (KP.db.resumeDecision(ms, d) === 'save') record(ms, d);
  }
  // Watched to the end (pos = dur counts as watched): it leaves Reprendre, and its series points at the next episode.
  function finish() {
    ended = true;
    if (live || replay) return;
    scrobble('stop', 100);
    record(1, 1);
    var w = A.load('watched') || {};
    w[arg.kind + ':' + arg.id] = 1;
    A.save('watched', w);
  }

  function epObj(e, show) {
    var label = 'S' + e.season + ' · É' + e.episode_num;
    return { id: e.id, ext: e.container_extension, name: show + ' · ' + label, label: label, title: F.episodeTitle(e, show), img: (e.info || {}).movie_image, season: e.season, num: e.episode_num };
  }
  function loadEpisodes() {
    nextEp = prevEp = curEp = null;
    segs = undefined;
    skipped = {};
    if (!series) return;
    var my = arg.id, show = names().title;
    A.info('series', arg.seriesId).then(function (r) {
      if (my !== arg.id) return;
      var n = L.neighbours(KP.xtream.seasons(r), arg.id);
      if (n.next) nextEp = epObj(n.next, show);
      if (n.prev) prevEp = epObj(n.prev, show);
      if (n.cur) curEp = epObj(n.cur, show);
      loadIntro(my);
    });
  }
  // TheIntroDB (free, no key needed, by TMDB id + season + episode). No answer means the manual +85 s button.
  function loadIntro(my) {
    if (S.skipIntro === 'off') return;
    KP.catlib.index('series').then(function (index) {
      var row = index.filter(function (r) { return String(r[1]) === String(arg.seriesId); })[0];
      if (!row || !row[3] || !curEp) throw new Error('no tmdb');
      return fetch(INTRODB + '?tmdb_id=' + encodeURIComponent(row[3]) + '&season=' + encodeURIComponent(curEp.season) + '&episode=' + encodeURIComponent(curEp.num));
    }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (r) { if (my === arg.id) segs = L.segments(r); }, function () { if (my === arg.id) segs = null; });  }
  function checkSkip(p) {
    var seg = series && segs !== undefined && S.skipIntro !== 'off' && !ended ? L.skipAt(segs, p) : null;
    if (seg && skipped[seg.kind + seg.start]) seg = null;
    if (seg && S.skipIntro === 'auto' && seg.kind !== 'manual') {
      skipped[seg.kind + seg.start] = 1;
      seekTo(seg.end, true);
      A.toast(seg.kind === 'recap' ? 'Récapitulatif passé.' : 'Générique passé.');
      seg = null;
    }
    skipSeg = seg;
    // Shown alone for SKIP_ALONE_MS when the segment begins, then only with the banner: it leaves with it when the
    // remote rests, and comes back with it on any key while the segment lasts.
    var segKey = seg ? seg.kind + seg.start : '';
    if (segKey && segKey !== skipKey) skipFrom = Date.now();
    skipKey = segKey;
    var visible = !!seg && upState !== 'on' && (osd.classList.contains('on') || Date.now() - skipFrom < SKIP_ALONE_MS);
    skipEl.hidden = !visible;
    if (seg) skipEl.textContent = seg.kind === 'recap' ? 'Passer le récap' : seg.kind === 'manual' ? 'Passer l’intro (+85 s)' : 'Passer l’intro';
    if (!visible && zone === 'skip') { zone = 'bar'; if (osd.classList.contains('on')) paint(); }
  }
  // The skip button is a focus stop above the bar (▲ from the bar, OK on it); OK elsewhere keeps its usual meaning.
  function doSkip() {
    skipped[skipSeg.kind + skipSeg.start] = 1;
    seekTo(skipSeg.end, true);
    skipSeg = null;
    skipEl.hidden = true;
    zone = 'bar';
  }

  function showUpNext() {
    upState = 'on';
    $('.un-k').textContent = 'Épisode suivant · OK pour lancer';
    var hidden = S.hideSpoilers && !KP.catlib.isWatched('episode', nextEp.id);
    $('.un-t').textContent = nextEp.label + (!hidden && nextEp.title ? ' · ' + nextEp.title : '');
    $('.un-img').innerHTML = hidden ? '<span class="ep-hidden">' + I.eyeOff + '</span>' : nextEp.img ? '<img src="' + esc(KP.catlib.thumb(nextEp.img, 'w342')) + '" alt="">' : '';
    up.hidden = false;
    skipEl.hidden = true;
    osd.classList.remove('on');
  }
  function hideUpNext() {
    up.hidden = true;
  }
  // Same screen, another stream: P.open closes the current one first (one connection).
  function playEpisode(e) {
    hideUpNext();
    // Left before its end (CH+, the panel): kept in Reprendre unless past the watched threshold, as on Back.
    if (e === nextEp && !ended && KP.db.resumeDecision(P.position(), P.duration()) === 'remove') finish();
    else { if (!ended) scrobble('stop'); saveResume(); }
    newTitle();
    arg.id = e.id;
    arg.ext = e.ext;
    arg.name = e.name;
    arg.start = 0;
    ended = false;
    upState = '';
    target = -1;
    openStream(url(e.id, e.ext), { seekable: true, start: 0 });
    loadEpisodes();
    showOsd();
  }

  // Another catalogue entry with the same TMDB id (index cell 3), offered as "Existe aussi en VF/VO".
  var versionLoad = Promise.resolve(), switching = 0, recovering = false, cutPosition = 0;
  function loadVersions() {
    versions = [];
    if (live || replay) return;
    var id = series ? arg.seriesId : arg.id, type = series ? 'series' : 'vod';
    versionLoad = KP.catlib.index(type).then(function (index) {
      if (left || id !== (series ? arg.seriesId : arg.id)) return;
      var me = index.find(function (r) { return String(r[1]) === String(id); });
      var hidden = KP.catlib.hiddenCats(type);
      var mine = me ? KP.lang.ofTitle(me[0].toUpperCase()) : '';
      versions = L.otherVersions(index, id).filter(function (r) {
        return !hidden[r[2]] && KP.profiles.allowed(type, { id: r[1], cat: r[2] });
      }).slice(0, 3).map(function (r) {
        var code = KP.lang.ofTitle(r[0].toUpperCase()), lab = L.versionLabel(code, mine);
        return { row: r, text: lab ? 'Existe aussi en ' + lab + ' : y passer au même moment ?' : 'Autre version : y passer au même moment ?', sub: code ? KP.lang.label(code) : '' };
      });
    }).catch(function () { /* playback works without alternatives */ });
  }

  // Terminal errors arrive after AVPlay has closed the stream. Its last position is carried by the event.
  function recover(message, at) {
    recovering = true;
    clearTimeout(sleepTimer);
    clearInterval(askTimer);
    ask.hidden = true;
    switching++;
    clearTimeout(sTimer);
    sTimer = null;
    target = -1;
    hideUpNext();
    upState = '';
    if (!panel.hidden) closePanel();
    say('Lecture interrompue', 'Retour pour quitter', true);
    wait.hidden = false;
    versionLoad.then(function () {
      if (left || !recovering) return;
      var other = versions.length && (!series || curEp) ? versions[0] : null;
      var labels = other ? ['Réessayer', 'Autre version', 'Retour'] : ['Réessayer', 'Retour'];
      A.ask('Lecture interrompue', message, labels, function (i) {
        if (left) return;
        if (i === 0) {
          recovering = false;
          armSleep();
          openStream(url(arg.id, arg.ext), { seekable: true, start: at });
        } else if (i === 1 && other) {
          say('Recherche de l’autre version');
          switchVersion(other, at);
        } else A.back();
      });
    });
  }
  function switchVersion(v, from) {
    var at = from == null ? P.position() : from, type = series ? 'series' : 'vod', ep = curEp;
    var my = ++switching, original = arg.id;
    KP.catlib.item(type, { id: v.row[1], cat: v.row[2] }).then(function (it) {
      if (left || original !== arg.id || my !== switching) return null;
      if (!it || !KP.profiles.allowed(type, it)) throw new Error('absent');
      if (!series) return { id: it.id, ext: it.ext, name: it.name, icon: it.icon };
      if (!ep) throw new Error('absent');
      return A.info('series', it.id).then(function (r) {
        var e = (KP.xtream.seasons(r).byS[String(ep.season)] || []).filter(function (x) { return String(x.episode_num) === String(ep.num); })[0];
        if (!e) throw new Error('absent');
        return { id: e.id, ext: e.container_extension, name: F.title(it.name).title + ' · ' + ep.label, icon: it.icon, seriesId: it.id };
      });
    }).then(function (t) {
      if (left || !t || original !== arg.id || my !== switching) return;
      if (recovering) armSleep();
      recovering = false;
      scrobble('stop');
      saveResume();
      newTitle();
      arg.id = t.id;
      arg.ext = t.ext;
      arg.name = t.name;
      arg.icon = t.icon;
      arg.start = at;
      if (t.seriesId != null) arg.seriesId = t.seriesId;
      target = -1;
      openStream(url(t.id, t.ext), { seekable: true, start: at });
      loadEpisodes();
      loadVersions();
      showOsd();
    }, function () {
      if (left || my !== switching || original !== arg.id) return;
      var msg = series ? 'Cet épisode n’existe pas dans l’autre version.' : 'Cette version n’est plus au catalogue.';
      versions = versions.filter(function (x) { return x !== v; });
      if (recovering) recover(msg, at);
      else A.toast(msg);
    });
  }

  // Sleep timer: at the end, "Toujours là ?" for 60 s; no answer stops playback and leaves the player.
  function setSleep(min) {
    sl.min = min;
    sl.end = min ? Date.now() + min * 60000 : 0;
    armSleep();
  }
  function armSleep() {
    clearTimeout(sleepTimer);
    if (sl.end) sleepTimer = setTimeout(askStill, Math.max(0, sl.end - Date.now()));
  }
  function askStill() {
    if (chanPick) { chanPick.close(); chanPick = null; }
    askLeft = ASK_S;
    panel.hidden = true;
    osd.classList.remove('on');
    ask.hidden = false;
    clearInterval(askTimer);
    askTimer = setInterval(tickAsk, 1000);
    tickAsk();
  }
  function tickAsk() {
    if (askLeft <= 0) {
      clearInterval(askTimer);
      arg.keep = null;
      sl.min = sl.end = 0;
      // A Recommencer replay also closes the live screen under it, which must not reopen its channel.
      sl.quit = !!arg.fromLive;
      A.toast('Lecture arrêtée par la minuterie de veille.');
      A.back();
      return;
    }
    $('.ask-k').textContent = 'La lecture s’arrête dans ' + askLeft + ' s.';
    askLeft--;
  }
  function stillHere() {
    clearInterval(askTimer);
    ask.hidden = true;
    setSleep(sl.min);
    showOsd();
  }

  function offKey() { return arg.kind + ':' + arg.id; }
  function subOffset() { return Number((A.load('subOffset') || {})[offKey()]) || 0; }
  function stepSub(delta) {
    A.save('subOffset', L.stepOffset(A.load('subOffset'), offKey(), delta));
    if (!P.subtitleOffset(subOffset())) A.toast('Ce flux ne permet pas de décaler les sous-titres.');
  }

  function infoText() {
    var i = P.streamInfo(), no = 'non indiqué';
    var lines = [
      ['Image', i.w ? i.w + ' × ' + i.h : no],
      ['Codec', i.codec ? i.codec + (i.audio ? ' · ' + i.audio : '') : no],
      ['Débit', i.bitrate ? String(Math.round(i.bitrate / 100000) / 10).replace('.', ',') + ' Mbit/s' : no],
      ['Bande passante', i.bandwidth || no],
      ['Mémoire tampon', !i.buffer ? no : i.buffer.ms != null ? String(Math.round(i.buffer.ms / 100) / 10).replace('.', ',') + ' s' : i.buffer.pct + ' %'],
      ['Réseau', i.net || no],
      ['Coupures', i.rebuffers + ' rechargement' + (i.rebuffers > 1 ? 's' : '') + ' · ' + i.reconnects + ' reconnexion' + (i.reconnects > 1 ? 's' : '')]
    ];
    return '<h3>Infos du flux</h3>' + lines.map(function (l) { return '<p><span class="c3">' + l[0] + '</span><span>' + esc(l[1]) + '</span></p>'; }).join('');
  }
  function toggleInfo() {
    clearInterval(infoTimer);
    sinfo.hidden = !sinfo.hidden;
    if (sinfo.hidden) return;
    sinfo.innerHTML = infoText();
    infoTimer = setInterval(function () { sinfo.innerHTML = infoText(); }, 1000);
  }

  // Options panel. Rows: { sec, kind, value, text, sub, on }; on undefined = an action row (no radio dot).
  // A row's section, gathered into the category it is listed under on the panel's first level.
  var CATS = { Programme: 'Lecture', 'Chaîne': 'Lecture', 'Épisode': 'Lecture', Version: 'Lecture', 'Format d’image': 'Image',
    'Minuterie de veille': 'Minuterie' };
  function buildRows() {
    var tracks = P.getTracks(), fit = (A.load('fits') || {})[fitKey()] || S.fit || 'auto';
    var audio = tracks.filter(function (t) { return t.type === 'AUDIO'; });
    var out = [];
    function add(sec, kind, value, txt, sub, on) { out.push({ sec: sec, kind: kind, value: value, text: txt, sub: sub || '', on: on }); }
    if (live) {
      var ch = arg.list[arg.index], pi = prevIndex();
      if (ch.arch && epgNow && epgNow.start < Date.now()) add('Programme', 'restart', 0, 'Recommencer depuis le début', L.hhmm(epgNow.start));
      add('Programme', 'lpause', 0, livePaused ? 'Reprendre' : 'Mettre en pause', ch.arch ? 'reprise à l’instant' : 'reprise au direct');
      if (ch.arch && KP.screens.replay) add('Programme', 'replays', 0, 'Revoir les programmes passés', 'replay des jours précédents');
      if (pi >= 0) add('Chaîne', 'prevch', pi, 'Chaîne précédente', F.title(arg.list[pi].name).title);
    }
    if (replay && arg.fromLive) add('Programme', 'golive', 0, 'Retour au direct');
    if (prevEp) add('Épisode', 'ep', prevEp, 'Épisode précédent', prevEp.label);
    if (nextEp) add('Épisode', 'ep', nextEp, 'Épisode suivant', nextEp.label);
    versions.forEach(function (v) { add('Version', 'ver', v, v.text, v.sub); });
    FITS.forEach(function (f) { add('Format d’image', 'fit', f[0], f[1], f[2], f[0] === fit); });
    // Audio and subtitles have their own panel (openSubs); a live channel keeps its audio tracks here and has no subtitles.
    if (live) audio.forEach(function (t, i) { add('Audio', 'AUDIO', t.index, audioName(t, i), audioSub(t), t.on || audio.length === 1); });
    if (S.osKey && !live && !replay) {
      var OS = 'Sous-titres en ligne';
      OS_LANGS.forEach(function (l) { add(OS, 'oslang', l[0], 'En ' + l[1].toLowerCase(), l[0] === osLang ? 'langue cherchée' : '', l[0] === osLang); });
      add(OS, 'osfind', 0, osList === 'busy' ? 'Recherche…' : osList ? 'Chercher à nouveau' : 'Chercher sur OpenSubtitles',
        osLeft != null ? 'reste ' + osLeft + ' aujourd’hui' : KP.lang.label(osLang));
      if (Array.isArray(osList)) {
        if (!osList.length) add(OS, 'osnone', 0, 'Aucun sous-titre trouvé');
        osList.slice(0, 12).forEach(function (o) { add(OS, 'os', o, o.name, (o.hi ? 'malentendants · ' : '') + o.count + ' ↓', subsOn && o.id === extSubId); });
      }
      if (extSub && subsOn) add(OS, 'osoff', 0, 'Masquer les sous-titres en ligne');
    }
    SLEEPS.forEach(function (m) {
      add('Minuterie de veille', 'sleep', m, m ? m + ' min' : 'Désactivée', m && m === sl.min ? 'reste ' + L.sleepLeftMin(sl.end, Date.now()) + ' min' : '', m === sl.min);
    });
    add('Infos', 'info', 0, sinfo.hidden ? 'Afficher les infos du flux' : 'Masquer les infos du flux');
    // Two levels: the categories with their current choice, then the rows of the one opened (cat).
    var groups = [], by = {};
    out.forEach(function (r) { var c = CATS[r.sec] || r.sec; if (!by[c]) { by[c] = []; groups.push(c); } by[c].push(r); });
    if (cat && !by[cat]) cat = null;
    // The online subtitles are reached from Audio et sous-titres only.
    rows = cat ? by[cat] : groups.filter(function (c) { return c !== 'Sous-titres en ligne'; }).map(function (c) {
      if (c === 'Infos') return by[c][0];
      var on = by[c].filter(function (r) { return r.on; })[0];
      return { sec: '', kind: 'cat', value: c, text: c, sub: on ? on.text : '' };
    });
    return rows;
  }
  function renderPanel() {
    if (mode === 'subs') { renderSubs(); return; }
    buildRows();
    var html = '<h2>' + esc(cat || 'Options') + '</h2>', last = '';
    // Section titles only where a category holds several (Sous-titres and Sous-titres en ligne, Épisode and Version).
    var multi = !!cat && rows.some(function (r) { return r.sec !== rows[0].sec; });
    rows.forEach(function (r) {
      if (r.sec !== last) {
        if (multi) html += '<span class="sec">' + esc(r.sec) + '</span>';
        last = r.sec;
      }
      html += '<button class="row' + (r.on ? ' picked' : '') + (r.on === undefined ? ' act' : '') + '">' + (r.on === undefined ? '' : '<span class="dot"></span>') +
        (r.kind === 'os' ? '<span class="svc-rt">' + esc(r.text) + '</span>' : esc(r.text)) + (r.sub ? '<span class="sub">' + esc(r.sub) + '</span>' : '') +
        (r.kind === 'cat' ? '<span class="chev">›</span>' : '') + '</button>';
    });
    if (cat === 'Image') html += '<p class="c3 pnote">Retenu pour ' + (arg.kind === 'episode' ? 'cette série' : replay ? 'le replay' : live ? 'le direct' : 'ce film') + '. Par défaut : Réglages › Lecture.</p>';
    $('.pin').innerHTML = html;
    rIdx = Math.min(rIdx, rows.length - 1);
    paintPanel();
  }
  // Sous-titres panel (OSD button, or Options › Sous-titres): the track, the look (KP.subStyle) and the timing,
  // each changed with ◀ ▶ (OK goes round) and seen at once on the picture, left of the panel (.subedit). A sample
  // line stands in while no real one shows, so a change is always visible.
  var mode = 'opts', editing = false, cueOn = false, xrows = [];
  var SAMPLE = 'Voici vos sous-titres,\ntels qu’ils s’afficheront';
  function restyle() { SS.apply(subs, st); }
  function showSample() {
    if (!editing || cueOn) return;
    subs.innerHTML = '<span>' + esc(SAMPLE).replace(/\n/g, '<br>') + '</span>';
  }
  function clearCue() {
    cueOn = false;
    subs.textContent = '';
    showSample();
  }
  function saveStyle() {
    if (!A.setSetting('subStyle', st)) A.toast('La mémoire du téléviseur est pleine.', { title: 'Réglage non enregistré' });
    restyle();
  }
  function audioName(t, i) { return KP.lang.ofTrack(t.lang) || 'Piste ' + (i + 1); }
  function audioSub(t) { return t.channels > 2 ? (t.channels === 6 ? '5.1' : t.channels + ' canaux') : t.channels ? 'stéréo' : ''; }
  // The player reports a new track a moment after it is chosen: the panel shows the pick meanwhile.
  var pickAudio = null, pickText = null;
  function trackChoices() {
    var text = P.getTracks().filter(function (t) { return t.type === 'TEXT'; });
    var list = [['off', text.length ? 'Désactivés' : 'Aucun dans ce fichier']].concat(text.map(function (t, i) { return [t.index, KP.lang.ofTrack(t.lang) || 'Sous-titres ' + (i + 1)]; }));
    if (extSub) list.push(['ext', 'En ligne (OpenSubtitles)']);
    var on = text.filter(function (t) { return t.on; })[0];
    var cur = !subsOn ? 'off' : pickText != null ? pickText : extSub && !on ? 'ext' : on ? on.index : text.length ? text[0].index : 'off';
    return { list: list, cur: cur };
  }
  function setTrack(v) {
    pickText = v;
    if (v === 'off') { subsOn = false; P.subtitles(false); clearCue(); return; }
    subsOn = true;
    if (v !== 'ext') P.selectTrack('TEXT', v);
    P.subtitles(true);
  }
  function subRowsBuild() {
    var out = [], audio = P.getTracks().filter(function (t) { return t.type === 'AUDIO'; }), tc = trackChoices();
    if (audio.length) {
      var on = audio.filter(function (t) { return t.on; })[0];
      out.push({ sec: 'Audio', k: 'audio', label: 'Piste', cur: pickAudio != null ? pickAudio : on ? on.index : audio[0].index,
        list: audio.map(function (t, i) { var s = audioSub(t); return [t.index, audioName(t, i) + (s ? ' · ' + s : '')]; }) });
    }
    out.push({ sec: 'Sous-titres', k: 'track', label: 'Piste', list: tc.list, cur: tc.cur });
    out.push({ sec: 'Sous-titres', k: 'offset', label: 'Synchronisation', text: L.offsetText(subOffset()) });
    if (S.osKey && !replay) out.push({ sec: 'Sous-titres', k: 'online', label: 'Chercher en ligne', text: 'OpenSubtitles' });
    SS.FIELDS.forEach(function (f) {
      var list = f[0] === 'font' ? SS.fonts() : f[2];
      if (list.length < 2 || (f[0] === 'bgA' && st.bg === 'none')) return;
      out.push({ sec: 'Apparence', k: f[0], label: f[1], list: list, cur: st[f[0]] });
    });
    out.push({ sec: 'Apparence', k: 'reset', label: 'Rétablir l’apparence par défaut' });
    return out;
  }
  function valueText(r) {
    if (r.k === 'offset') return '‹ ' + r.text + ' ›';
    if (r.k === 'online') return r.text + ' ›';
    if (!r.list) return '';
    var o = r.list.filter(function (x) { return x[0] === r.cur; })[0];
    return r.list.length < 2 ? (o ? o[1] : '') : '‹ ' + (o ? o[1] : '') + ' ›';
  }
  function renderSubs() {
    xrows = subRowsBuild();
    var html = '<h2>Audio et sous-titres</h2><p class="c3 pnote sx-tip">◀ ▶ : modifier · l’aperçu s’affiche sur l’image</p>', last = '';
    xrows.forEach(function (r) {
      if (r.sec !== last) { html += '<span class="sec">' + esc(r.sec) + '</span>'; last = r.sec; }
      var v = valueText(r);
      // The height is a graduated slider, the other choices a ‹ value ›.
      var val = r.k === 'pos' ? KP.sysControls.sliderHtml(r.list.length, Number(r.cur), 'span') : v ? '<span class="sub">' + esc(v) + '</span>' : '';
      html += '<button class="row act sx">' + esc(r.label) + val + '</button>';
    });
    $('.pin').innerHTML = html;
    rIdx = Math.min(rIdx, xrows.length - 1);
    paintSubs();
  }
  // The sample line shows while a subtitle row has the focus, not on the audio track.
  function paintSubs() {
    paintPanel();
    var r = xrows[rIdx];
    if (r && r.sec !== 'Audio') showSample();
    else if (!cueOn) subs.textContent = '';
  }
  // dir ±1; wrap: OK goes from the last choice back to the first.
  function changeSub(r, dir, wrap) {
    if (r.k === 'offset') { stepSub(dir * SUB_STEP); renderSubs(); return; }
    if (!r.list || r.list.length < 2) return;
    var i = 0;
    r.list.forEach(function (o, k) { if (o[0] === r.cur) i = k; });
    var n = i + dir;
    if (wrap) n = (n + r.list.length) % r.list.length;
    n = Math.max(0, Math.min(r.list.length - 1, n));
    if (n === i) return;
    var v = r.list[n][0];
    if (r.k === 'audio') {
      if (!P.selectTrack('AUDIO', v)) { A.toast('Cette piste ne peut pas être choisie.'); return; }
      pickAudio = v;
    } else if (r.k === 'track') setTrack(v);
    else { st[r.k] = v; saveStyle(); }
    renderSubs();
  }
  // Audio et sous-titres (OSD button): the audio track, the subtitle track and timing, the look, each changed with
  // ◀ ▶ and seen at once on the picture. Opens on the subtitle track, or on the row given (back from the online list).
  function openSubs(at) {
    mode = 'subs';
    cat = null;
    pickAudio = pickText = null;
    editing = true;
    el.classList.add('subedit');
    panel.hidden = false;
    xrows = subRowsBuild();
    rIdx = 0;
    xrows.forEach(function (r, i) { if (r.k === (at || 'track')) rIdx = i; });
    renderSubs();
    showOsd();
  }
  function endEdit() {
    editing = false;
    el.classList.remove('subedit');
    if (!cueOn) subs.textContent = '';
  }
  function subsKey(act) {
    var r = xrows[rIdx];
    if (act === 'back') closePanel();
    else if (act === 'up') { rIdx = Math.max(0, rIdx - 1); paintSubs(); }
    else if (act === 'down') { rIdx = Math.min(xrows.length - 1, rIdx + 1); paintSubs(); }
    else if (r && r.k === 'online' && (act === 'enter' || act === 'right')) {
      // The online list (Options rows of 'Sous-titres en ligne'), searched at once the first time.
      endEdit();
      mode = 'opts';
      cat = 'Sous-titres en ligne';
      rIdx = 0;
      if (osList == null) osSearch();
      renderPanel();
    }
    else if (r && (act === 'left' || act === 'right')) changeSub(r, act === 'left' ? -1 : 1);
    else if (r && act === 'enter') {
      if (r.k === 'reset') { st = SS.norm({}); saveStyle(); renderSubs(); A.toast('Apparence des sous-titres rétablie.'); }
      else changeSub(r, 1, true);
    }
    return true;
  }

  function openPanel() {
    if (editing) endEdit();
    mode = 'opts';
    rIdx = 0;
    cat = null;
    panel.hidden = false;
    renderPanel();
    showOsd();
  }
  function closePanel() { if (editing) endEdit(); panel.hidden = true; showOsd(); }
  function paintPanel() {
    var list = $('.pin').querySelectorAll('.row');
    A.focus(list, rIdx);
    // Keeps the focused row inside the panel (1000 px tall, 72 px of padding).
    var r = list[rIdx];
    $('.pin').style.transform = 'translateY(' + -(r ? Math.max(0, r.offsetTop + r.offsetHeight - 900) : 0) + 'px)';
  }
  function pick() {
    var r = rows[rIdx];
    if (r.kind === 'cat') {
      cat = r.value;
      rIdx = 0;
      renderPanel();
      // A category opens on its current choice.
      rows.forEach(function (o, i) { if (o.on) rIdx = i; });
      paintPanel();
      return;
    }
    if (r.kind === 'fit') {
      var fits = A.load('fits') || {};
      fits[fitKey()] = r.value;
      A.save('fits', fits);
      P.setFit(r.value);
    } else if (r.kind === 'AUDIO') {
      if (!P.selectTrack('AUDIO', r.value)) { A.toast('Cette piste ne peut pas être choisie.'); return; }
    } else if (r.kind === 'sleep') {
      setSleep(r.value);
      A.toast(r.value ? 'La lecture s’arrêtera dans ' + r.value + ' min.' : 'Minuterie de veille désactivée.');
    } else if (r.kind === 'info') toggleInfo();
    else if (r.kind === 'osnone' || (r.kind === 'osfind' && osList === 'busy')) return;
    else if (r.kind === 'osfind') { osSearch(); renderPanel(); return; }
    // Another language searches at once: the list shown is always the language marked.
    else if (r.kind === 'oslang') { osLang = r.value; osSearch(); renderPanel(); return; }
    else if (r.kind === 'osoff') { subsOn = false; P.subtitles(false); clearCue(); renderPanel(); return; }
    // The live stream stops while the replay list shows (Back reopens it): no sound behind another screen.
    else if (r.kind === 'replays') { arg.keep = null; A.push('replay', { ch: arg.list[arg.index] }); return; }
    else if (r.kind === 'os') { panel.hidden = true; showOsd(); osLoad(r.value); return; }
    else {
      panel.hidden = true;
      if (r.kind === 'ep') playEpisode(r.value);
      else if (r.kind === 'ver') switchVersion(r.value);
      else if (r.kind === 'restart') startOver();
      else if (r.kind === 'golive') A.back();
      else if (r.kind === 'prevch') tune(r.value);
      else if (r.kind === 'lpause') { if (livePaused) resumeLive(); else pauseLive(); }
      return;
    }
    // Tracks are read back from the player, which may lag the selection by a moment: the radio follows the pick.
    var kind = r.kind, value = r.value;
    renderPanel();
    rows.forEach(function (o) { if (o.kind === kind && o.on !== undefined) o.on = o.value === value; });
    var list = $('.pin').querySelectorAll('.row');
    for (var i = 0; i < list.length; i++) list[i].classList.toggle('picked', !!rows[i].on);
  }

  function key(act, e, again) {
    // Held, OK and the media keys would reopen the stream at each repeat (« Depuis le début », pause and resume of live).
    if ((again || (e && e.repeat)) && /^(enter|play|pause|playPause)$/.test(act)) return true;
    if (recovering) { if (act === 'back' || act === 'stop') A.back(); return true; }
    if (chanPick) { if (!chanPick.key(act)) chanPick = null; return true; }
    if (!ask.hidden) { stillHere(); return true; }
    if (act === 'stop') { A.back(); return true; }
    if (lost && canSwitch && act === 'right' && versions.length && (!series || curEp)) {
      P.stop();
      clearTimeout(sleepTimer);
      recovering = true;
      wait.hidden = false;
      say('Recherche de l’autre version');
      switchVersion(versions[0], cutPosition);
      return true;
    }
    if (lost && act === 'enter') {
      say('Nouvel essai');
      if (P.state() === 'idle') liveAgain(); else P.retry();
      return true;
    }
    // The card answers OK; any other key dismisses it and, while the episode still plays, acts as usual.
    if (upState === 'on') {
      if (act === 'enter') { playEpisode(nextEp); return true; }
      upState = 'off';
      hideUpNext();
      if (ended) { A.back(); return true; }
      if (act === 'back') return true;
    }
    if (!panel.hidden) {
      if (mode === 'subs') return subsKey(act);
      var r = rows[rIdx];
      if ((act === 'back' || act === 'left') && cat === 'Sous-titres en ligne') openSubs('online');
      else if ((act === 'back' || act === 'left') && cat) {
        var from = cat;
        cat = null;
        renderPanel();
        rows.forEach(function (o, i) { if (o.value === from) rIdx = i; });
        paintPanel();
      }
      else if (act === 'back' || act === 'left') closePanel();
      else if (act === 'right' && r && r.kind === 'cat') pick();
      else if (act === 'up') { rIdx = Math.max(0, rIdx - 1); paintPanel(); }
      else if (act === 'down') { rIdx = Math.min(rows.length - 1, rIdx + 1); paintPanel(); }
      else if (act === 'enter') pick();
      return true;
    }
    if (act === 'back') { A.back(); return true; }
    if (live) {
      if (livePaused && (act === 'enter' || act === 'playPause' || act === 'play')) { resumeLive(); return true; }
      if (!livePaused && (act === 'playPause' || act === 'pause')) { pauseLive(); return true; }
      if (act === 'chUp' || act === 'up') tune(arg.index + 1);
      else if (act === 'chDown' || act === 'down') tune(arg.index - 1);
      // ◀ is the previous channel too: the owner's remote has no PreviousChannel key.
      else if (act === 'prevCh' || act === 'left') prevChannel();
      else if (act === 'right') openChannels();
      else if (act === 'enter' && osd.classList.contains('on')) openPanel();
      else showOsd();
      return true;
    }
    var shown = osd.classList.contains('on');
    if (act === 'playPause') toggle();
    else if (act === 'play') P.resume();
    else if (act === 'pause') P.pause();
    else if (act === 'rewind' || act === 'fastForward') barStep(act === 'rewind' ? -1 : 1);
    else if (series && (act === 'chUp' || act === 'chDown')) {
      var e = act === 'chUp' ? nextEp : prevEp;
      if (e) { playEpisode(e); return true; }
    }
    // Hidden banner: ◀ ▶ seek at once on the bar, OK pauses (or skips while the skip button shows alone); any
    // other key only brings the banner back.
    else if (!shown) {
      if (act === 'left' || act === 'right') { zone = 'bar'; barStep(act === 'left' ? -1 : 1); }
      else if (act === 'enter' && skipSeg && !skipEl.hidden) doSkip();
      else if (act === 'enter') { zone = 'ctl'; bIdx = 2; toggle(); }
    } else if (zone === 'skip') {
      if (act === 'enter' && skipSeg) doSkip();
      else if (act === 'down') zone = 'bar';
    } else if (zone === 'bar') {
      if (act === 'left' || act === 'right') barStep(act === 'left' ? -1 : 1);
      else if (act === 'down') zone = 'ctl';
      else if (act === 'up' && skipSeg) zone = 'skip';
      // OK while the cursor waits goes there now; otherwise it pauses as before.
      else if (act === 'enter') { if (sTimer) commitSeek(); else toggle(); }
    } else {
      if (act === 'left') bIdx = Math.max(0, bIdx - 1);
      else if (act === 'right') bIdx = Math.min(btns.length - 1, bIdx + 1);
      else if (act === 'up') zone = 'bar';
      else if (act === 'enter') {
        if (bIdx === 0) seekTo(0, true);
        else if (bIdx === 1 || bIdx === 3) seekBy(bIdx === 1 ? -BTN_STEP : BTN_STEP);
        else if (bIdx === 2) toggle();
        else if (btns[bIdx] === $('.b-subs')) { openSubs(); return true; }
        else { openPanel(); return true; }
      }
    }
    showOsd();
    return true;
  }

  // Chrome stand-in for the PreviousChannel key: 'p', only while keys.js gives it no action of its own.
  function rawKey(e) {
    if (live && !chanPick && e.keyCode === KEY_P && !KP.keys.action(e) && panel.hidden && ask.hidden) { e.preventDefault(); prevChannel(); }
  }

  // At the first frame of each stream: the preferred audio language (setting audioLang) and this title's subtitle offset.
  function firstFrame() {
    if (langDone) return;
    langDone = true;
    var tracks = P.getTracks(), plan = L.audioPlan(tracks, S.audioLang, keptAudio), idx = plan.index;
    keptAudio = null;
    if (idx >= 0 && !tracks.some(function (t) { return t.type === 'AUDIO' && t.index === idx && t.on; })) P.selectTrack('AUDIO', idx);
    // A DTS or TrueHD track plays without sound on this TV: another track was taken, or the owner is told at once.
    var codecs = tracks.filter(function (t) { return t.type === 'AUDIO'; }).map(function (t) { return t.codec || '?'; });
    if ((plan.mute || plan.swapped) && KP.errlog) KP.errlog.record('Audio ' + (plan.mute ? 'muet' : 'remplacé') + ' : ' + codecs.join(', '));
    if (plan.swapped) A.toast('La piste DTS, que ce téléviseur ne lit pas, est remplacée par une autre.');
    else if (plan.mute && !live) A.toast('Le son de cette version est en DTS, que ce téléviseur ne lit pas. Essayez une autre version : Options › Version.', { title: 'Pas de son' });
    if (!live && subOffset()) P.subtitleOffset(subOffset());
  }

  // Opening waits for the profile data (KP.profiles.prepare, 1.5 s at most) so a profile just switched to is not refused wrongly.
  function profilesReady() {
    var Pr = KP.profiles;
    if (!Pr || !Pr.prepare) return Promise.resolve();
    return Promise.race([Promise.resolve().then(function () { return Pr.prepare(); }).then(null, function () {}), new Promise(function (r) { setTimeout(r, 1500); })]);
  }
  function openFirst() {
    if (left) return;
    if (locked()) { arg.keep = null; A.back(); return; }
    if (arg.keep && P.state() !== 'idle') {
      P.setRect(FULL);
      P.persist(S.reconnect !== false);
      wait.hidden = P.state() !== 'opening' && P.state() !== 'buffering';
      // The stream may have come back, or moved on to its slow tries, while the preview had no listener here.
      if (P.state() !== 'opening') lost = false;
      langDone = true;
      if (live && P.state() === 'playing') recordSoon();
    } else {
      P.setFit((A.load('fits') || {})[fitKey()] || S.fit || 'auto');
      if (replay) {
        wait.hidden = false;
        KP.db.getMeta().then(function (m) { if (m && typeof m.tzOff === 'number') tzOff = m.tzOff; }, function () {}).then(function () { openReplay(0); });
      } else {
        var id = live ? arg.list[arg.index].id : arg.id;
        openStream(url(id, live ? 'ts' : arg.ext), { seekable: !live, start: arg.start || 0 });
      }
    }
  }

  function clearRefill() {
    clearTimeout(refillTimer);
    refillTimer = null;
    refilling = false;
  }

  return {
    el: el,
    get scroll() { return chanPick && chanPick.scroll; },
    enter: function () {
      document.body.classList.add('video');
      if (live && KP.xmltv) offs.push(KP.xmltv.watch(function () { epgFor = null; guide(); }));
      stopClocks = [A.clock(osd), A.clock($('.aclock'))];
      document.addEventListener('keydown', rawKey);
      offs.push(P.on('state', function (s) {
        // A brief refill keeps the same decoder, tracks and playback session.
        // Leave the viewer's controls and their existing hide timer alone.
        if (s === 'buffering' && !live && !replay) {
          refilling = true;
          refillTimer = setTimeout(function () { wait.hidden = false; }, REFILL_HINT_MS);
          return;
        }
        var refilled = refilling;
        if (refilling) clearRefill();
        wait.hidden = s !== 'opening' && s !== 'buffering';
        // A reopen can land paused, or fail for good: OK is the screen's again as soon as nothing is being asked for.
        if (s !== 'opening') lost = false;
        if (s === 'playing') {
          // A cursor still waiting for its seek (barStep) stays where the owner put it.
          if (!sTimer) target = -1;
          if (refilled) return;
          say('Chargement');
          P.subtitles(subsOn);
          firstFrame();
          if (live) recordSoon();
          scrobble('start');
        } else if (s === 'paused') scrobble('pause');
        else if (s === 'buffering' && live) bufferingLive();
        showOsd();
      }));
      // The reopened stream starts on its default audio track: the one playing (chosen by hand or by audioLang) is
      // read while the broken stream is still open, and applied again at the next first frame.
      offs.push(P.on('reconnect', function (r) {
        var a = L.activeAudio(P.getTracks());
        if (a != null) keptAudio = a;
        langDone = false;
        // Tries spent, or the TV off its network: the stream is still asked for, and OK asks at once.
        lost = r.slow || r.offline;
        canSwitch = r.slow && !r.offline;
        cutPosition = r.position || 0;
        if (r.offline) say('Hors réseau', 'Le téléviseur n’est plus relié au réseau. La lecture reprendra dès son retour.', true);
        else if (r.slow) say('Le flux ne répond pas', (r.stopped ? 'Essais arrêtés pour ménager le serveur' : 'Nouvel essai toutes les 30 secondes') + ' · OK : réessayer' +
          (versions.length && (!series || curEp) ? ' · ▶ : autre version' : '') + ' · Retour : quitter', true);
        // Reopened by the player on the way back from a long pause: nothing was cut under the viewer's eyes.
        else if (r.resumed) say('Chargement');
        else say('Reconnexion', CUT_TEXT);
        wait.hidden = false;
      }));
      offs.push(P.on('suspend', function () { clearRefill(); saveResume(); }));
      offs.push(P.on('time', function (ms) {
        var p = (replay ? rBase : 0) + ms;
        if (target >= 0 && !sTimer && Math.abs(p - target) < 3000) target = -1;
        saveSoon(ms);
        if (!live && osd.classList.contains('on')) paint();
        checkSkip(p);
        if (nextEp && upState === '' && S.autoNext !== false && KP.db.resumeDecision(ms, P.duration()) === 'remove') showUpNext();
      }));
      offs.push(P.on('subtitle', function (s) {
        if (!subsOn) return;
        if (s.image) {
          clearCue();
          if (!imageToast) A.toast('Ces sous-titres sont des images : ils ne peuvent pas être affichés.');
          imageToast = true;
          return;
        }
        var t = L.cueText(s.text);
        clearTimeout(subTimer);
        if (!t) { clearCue(); return; }
        cueOn = true;
        subs.innerHTML = '<span>' + esc(t).replace(/\n/g, '<br>') + '</span>';
        subTimer = setTimeout(clearCue, s.ms || 4000);
      }));
      offs.push(P.on('ended', function () {
        finish();
        // A card already shown stays over the black screen until OK or another key; one never shown shows now (unless
        // autoNext is off). Nothing plays on its own.
        if (nextEp && upState !== 'off' && S.autoNext !== false) { if (upState === '') showUpNext(); return; }
        A.back();
      }));
      offs.push(P.on('error', function (e) {
        if (!live && !replay) { recover(e.message, e.position || 0); return; }
        if (!live) { A.toast(e.message); A.back(); return; }
        lost = true;
        canSwitch = false;
        say('Lecture interrompue', e.message + ' · OK : réessayer · Retour : quitter', true);
        wait.hidden = false;
      }));
      left = false;
      livePaused = 0;
      // The sleep timer ran out during the Recommencer replay: this live screen goes too, without reopening.
      if (sl.quit) {
        sl.quit = false;
        arg.keep = null;
        setTimeout(function () { if (!left) A.back(); }, 0);
        return;
      }
      profilesReady().then(openFirst);
      // Carried over from the live screen to its replay and back: the sleep timer runs on from where it was.
      armSleep();
      loadEpisodes();
      loadVersions();
      showOsd();
    },
    leave: function () {
      left = true;
      clearRefill();
      epgGen++;
      epgFor = null;
      if (chanPick) { chanPick.close(); chanPick = null; }
      clearTimeout(recTimer);
      if (!ended) scrobble('stop');
      saveResume();
      if (!arg.keep) P.stop();
      osGen++;
      dropSub(extSub);
      extSub = extSubId = null;
      // The next stream takes the default format again unless it has its own.
      P.setFit(A.settings().fit || 'auto');
      // After setFit: the frame is the last thing the TV is told, so a display mode applied while playing cannot
      // leave the kept preview stream drawn full screen behind the Direct preview.
      if (arg.keep) { P.setRect(arg.keep); P.persist(false); }
      offs.forEach(function (off) { off(); });
      offs = [];
      document.removeEventListener('keydown', rawKey);
      clearTimeout(osdTimer);
      clearTimeout(subTimer);
      clearTimeout(rTimer);
      clearTimeout(sTimer);
      clearTimeout(sleepTimer);
      clearInterval(askTimer);
      clearInterval(infoTimer);
      stopClocks.forEach(function (stop) { stop(); });
      document.body.classList.remove('video');
    },
    key: key
  };
};
