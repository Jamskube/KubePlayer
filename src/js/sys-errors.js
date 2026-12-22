var KP = self.KP || (self.KP = {});
// Error log shown in Réglages > À propos: data key `errors`, [{ at, msg }] newest first, 30 max.
KP.errlog = (function () {
  'use strict';
  var MAX = 30, MSG_MAX = 300;

  // Stream and API URLs carry the Xtream user and password in the path or the query: an URL keeps its host only,
  // and the account's own user and password are masked wherever they still appear.
  function redact(msg, secrets) {
    var s = String(msg == null ? '' : msg)
      .replace(/\/(live|movie|series|timeshift)\/[^\/\s'"]+\/[^\/\s'"]+\//gi, '/$1/***/***/')
      .replace(/(\b[a-z][a-z0-9+.-]*:)?\/\/([^\s\/'"@]*@)?([^\s\/?#'"]+)[^\s'"]*/gi, function (m, scheme, cred, host) { return (scheme || '') + '//' + host + '/…'; })
      .replace(/\b(username|password|user|pass|api_key|apikey|token|client_id)=[^\s&'"]*/gi, '$1=***')
      .replace(/\b(Bearer|Api-Key:?)\s+[^\s'"]+/gi, '$1 ***');
    (secrets || []).forEach(function (v) {
      if (v && String(v).length >= 3) s = s.split(String(v)).join('***');
    });
    return s.length > MSG_MAX ? s.slice(0, MSG_MAX) + '…' : s;
  }

  // Returns the new list; `list` is left untouched.
  function add(list, msg, now) {
    var out = [{ at: now, msg: msg }].concat(Array.isArray(list) ? list : []);
    return out.slice(0, MAX);
  }

  function secrets() {
    var a = (KP.app && KP.app.load('account')) || {}, s = (KP.app && KP.app.settings()) || {};
    return [a.pass, a.user, s.tmdbKey, s.omdbKey, s.osKey, s.simklClient, s.simklToken];
  }

  function record(msg, panel) {
    if (!KP.app) return false;
    var rows = add(KP.app.load('errors'), redact(msg, secrets()), Date.now());
    if (/^panelPause\.[0-9a-f]{64}$/.test(panel)) rows[0].panel = panel;
    return KP.app.save('errors', rows);
  }

  function where(file, line) {
    return file ? ' (' + String(file).split(/[\/\\]/).pop().split('?')[0] + (line ? ':' + line : '') + ')' : '';
  }

  function install(target) {
    target.addEventListener('error', function (e) {
      // Resource load errors (a missing poster) reach window listeners only in the capture phase; this one is bubbling.
      if (!e || e.message == null) return;
      record(e.message + where(e.filename, e.lineno));
    });
    target.addEventListener('unhandledrejection', function (e) {
      var r = e && e.reason;
      record('Promesse rejetée : ' + (r && r.message ? r.message : String(r)));
    });
  }

  if (self.addEventListener && self.document) install(self);

  return { redact: redact, add: add, record: record, MAX: MAX };
})();
