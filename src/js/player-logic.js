// Pure helpers of the watch screen, kept apart so they can be tested without a page.
var KP = self.KP || (self.KP = {});
KP.playerLogic = (function () {
  'use strict';

  var RECENT_MAX = 12, OFFSET_MAX = 10000, MANUAL_SKIP_MS = 85000, MANUAL_WINDOW_MS = 300000;

  function hhmm(ms) { var d = new Date(ms); return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2); }

  // Wall-clock time the title ends if it plays on from pos: "22:41", '' while the duration is unknown.
  function endsAt(now, pos, dur) { return dur > 0 ? hhmm(now + Math.max(0, dur - pos)) : ''; }

  // Whole minutes left on the sleep timer, rounded up so the last minute reads "1 min", not "0 min".
  function sleepLeftMin(end, now) { return end > now ? Math.ceil((end - now) / 60000) : 0; }

  // recentLive: newest first, one entry per channel, RECENT_MAX at most.
  function addRecent(list, ch, now) {
    var out = [{ id: ch.id, name: ch.name, icon: ch.icon || '', num: ch.num || 0, at: now }];
    (Array.isArray(list) ? list : []).forEach(function (r) { if (r && String(r.id) !== String(ch.id) && out.length < RECENT_MAX) out.push(r); });
    return out;
  }

  // subOffset map: the step is added and clamped to ±10 s; a zero offset leaves the map.
  function stepOffset(map, key, delta) {
    var out = {}, src = map && typeof map === 'object' ? map : {};
    Object.keys(src).forEach(function (k) { out[k] = src[k]; });
    var v = Math.max(-OFFSET_MAX, Math.min(OFFSET_MAX, (Number(out[key]) || 0) + delta));
    if (v) out[key] = v; else delete out[key];
    return out;
  }
  function offsetText(ms) { return ms ? (ms > 0 ? '+' : '−') + String(Math.abs(ms) / 1000).replace('.', ',') + ' s' : '0 s'; }

  // Timeshift serves whole minutes from a start stamp, so a replay seeks by reopening at a later minute.
  // Returns the URL and the offset (ms into the programme) the new stream starts at.
  function replayAt(arg, account, tzOff, offsetMs) {
    var total = Math.max(1, Math.round(Number(arg.durMin) || 0));
    var min = Math.max(0, Math.min(total - 1, Math.floor((offsetMs || 0) / 60000)));
    return {
      url: KP.xtream.timeshiftUrl(account, arg.id, arg.startMs + min * 60000, total - min, typeof tzOff === 'number' ? tzOff : undefined),
      base: min * 60000
    };
  }

  // Previous and next episode across seasons, from KP.xtream.seasons(); null at either end.
  function neighbours(s, epId) {
    var flat = [];
    s.list.forEach(function (k) { flat = flat.concat(s.byS[k]); });
    for (var i = 0; i < flat.length; i++) {
      if (String(flat[i].id) === String(epId)) return { prev: flat[i - 1] || null, cur: flat[i], next: flat[i + 1] || null };
    }
    return { prev: null, cur: null, next: null };
  }

  // Index rows are [name, id, catId, tmdb]: the other rows sharing this title's TMDB id.
  function otherVersions(index, id) {
    var self = null;
    for (var i = 0; i < index.length; i++) if (String(index[i][1]) === String(id)) { self = index[i]; break; }
    if (!self || !self[3]) return [];
    return index.filter(function (r) { return r[3] === self[3] && String(r[1]) !== String(id); });
  }

  // "VF" for French, "VO" for another stated language, '' when neither title nor category says.
  function versionLabel(code, mine) {
    if (!code || code === mine) return '';
    return code === 'fr' ? 'VF' : 'VO';
  }

  // TheIntroDB answer -> [{ kind, start, end }] in ms; an open end (credits) is dropped, recap and intro kept.
  // null when nothing usable is left (empty or unexpected answer): the manual button is offered instead.
  function segments(r) {
    var out = [];
    ['recap', 'intro'].forEach(function (kind) {
      ((r && r[kind]) || []).forEach(function (s) {
        var a = Number(s && s.start_ms), b = Number(s && s.end_ms);
        if (isFinite(a) && b > a) out.push({ kind: kind, start: a, end: b });
      });
    });
    return out.length ? out : null;
  }
  // The segment to offer at pos: a known one under the playhead, else (no data) the manual +85 s in the first 5 min.
  function skipAt(segs, pos) {
    if (segs) {
      for (var i = 0; i < segs.length; i++) if (pos >= segs[i].start && pos < segs[i].end - 1000) return segs[i];
      return null;
    }
    return pos < MANUAL_WINDOW_MS ? { kind: 'manual', start: 0, end: pos + MANUAL_SKIP_MS } : null;
  }

  // A cue as shown: HTML tags (<i>) and ASS override tags ({\an8}) dropped, line breaks kept, but no empty line
  // nor spaces around a break (an empty line drew a narrow box between the two lines of a boxed cue).
  function cueText(t) {
    return String(t == null ? '' : t).replace(/<[^>]+>/g, '').replace(/\{\\[^}]*\}/g, '').replace(/\s*\n\s*/g, '\n').trim();
  }

  // Index of the audio track in the wanted language ('fr', 'en'), -1 when none matches or none is wanted.
  function audioFor(tracks, code) {
    if (!code) return -1;
    var want = KP.lang.label(code);
    for (var i = 0; i < tracks.length; i++) if (tracks[i].type === 'AUDIO' && KP.lang.ofTrack(tracks[i].lang) === want) return tracks[i].index;
    return -1;
  }

  // Audio track at the first frame: the one chosen by hand before a reopen (kept) wins over the setting audioLang.
  function audioPick(tracks, code, kept) {
    for (var i = 0; kept != null && i < tracks.length; i++) if (tracks[i].type === 'AUDIO' && tracks[i].index === kept) return kept;
    return audioFor(tracks, code);
  }
  // Audio this TV plays silently: DTS and Dolby TrueHD (the 4K French films of one panel carry only DTS, 2026-12-05:
  // the picture plays, no sound). Matched on the track's fourCC whatever its spelling ("dts", "A_DTS", "truehd").
  var MUTE_AUDIO = /dts|dca|truehd|mlp/i;
  function mutedAudio(t) { return t.type === 'AUDIO' && MUTE_AUDIO.test(t.codec || ''); }
  // The audio track to select at the first frame: audioPick's, unless the TV cannot play it and another track it can
  // (same language first). { index (-1: leave it), swapped, mute (every audio track silent) }.
  function audioPlan(tracks, code, kept) {
    var audio = tracks.filter(function (t) { return t.type === 'AUDIO'; }), ok = audio.filter(function (t) { return !mutedAudio(t); });
    var pick = audioPick(tracks, code, kept);
    if (!audio.length) return { index: pick, swapped: false, mute: false };
    if (!ok.length) return { index: pick, swapped: false, mute: true };
    var chosen = audio.filter(function (t) { return pick >= 0 ? t.index === pick : t.on; })[0] || audio[0];
    if (!mutedAudio(chosen)) return { index: pick, swapped: false, mute: false };
    var same = ok.filter(function (t) { return t.lang && t.lang === chosen.lang; })[0];
    return { index: (same || ok[0]).index, swapped: true, mute: false };
  }
  function activeAudio(tracks) {
    for (var i = 0; i < tracks.length; i++) if (tracks[i].type === 'AUDIO' && tracks[i].on) return tracks[i].index;
    return null;
  }

  // Pause of live (avplay keeps no local buffer): a channel with archive resumes through /timeshift/ from the
  // minute of the pause, for the rest of the programme (an hour at least); any other channel, or a pause older
  // than the archive, resumes on the live stream.
  function pausePlan(ch, at, now, prog) {
    if (!ch || !ch.arch || now - at > Math.max(1, Number(ch.archDays) || 1) * 86400000) return { live: true };
    var start = Math.floor(at / 60000) * 60000, end = prog && prog.end > now ? prog.end : now;
    return { live: false, startMs: start, durMin: Math.max(60, Math.ceil((end - start) / 60000)) };
  }

  // Setting qualityCap -> avplay ADAPTIVE_INFO. Adaptive streams only (HLS .m3u8): a .ts has one bitrate.
  // Bitrates in kbit/s, after the avplay reference example "BITRATES=5000~10000" (to confirm on the TV).
  var CAP_KBPS = { '720': 4000, '1080': 8000 };
  function adaptiveInfo(u, cap) {
    if (!CAP_KBPS[cap] || !/\.m3u8($|\?)/i.test(String(u || ''))) return '';
    return 'BITRATES=0~' + CAP_KBPS[cap] + '|STARTBITRATE=HIGHEST';
  }

  // "Flux en retard": LATE_N bufferings of a live stream inside LATE_MS. Returns the stamps still in the window.
  var LATE_N = 3, LATE_MS = 120000;
  function lateBuffering(stamps, now) {
    var kept = (stamps || []).filter(function (t) { return now - t < LATE_MS; });
    return { stamps: kept, late: kept.length >= LATE_N };
  }

  // The n-th press of a run of ◀ ▶ on the seek bar (watch.js barStep): 30 s three times, then 1 min, 2 min, and
  // 5 min from the twentieth, so a held key crosses a film in a few seconds. ponytail: fixed ladder.
  function seekStep(n) { return n <= 3 ? 30000 : n <= 9 ? 60000 : n <= 19 ? 120000 : 300000; }

  return {
    seekStep: seekStep, mutedAudio: mutedAudio, audioPlan: audioPlan,
    hhmm: hhmm, endsAt: endsAt, sleepLeftMin: sleepLeftMin, addRecent: addRecent, stepOffset: stepOffset, offsetText: offsetText,
    replayAt: replayAt, neighbours: neighbours, otherVersions: otherVersions, versionLabel: versionLabel,
    segments: segments, skipAt: skipAt, cueText: cueText, audioFor: audioFor, audioPick: audioPick, activeAudio: activeAudio, pausePlan: pausePlan, adaptiveInfo: adaptiveInfo, lateBuffering: lateBuffering
  };
})();
