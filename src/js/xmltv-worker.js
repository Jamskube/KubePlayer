// Classic worker. Never send the feed, account, URL or XML errors back to the page.
if (typeof importScripts === 'function') importScripts('xtream.js', 'db.js', 'xmltv-key.js');
var KP = self.KP || (self.KP = {});
KP.xmlImport = (function () {
  'use strict';

  var MAX_FEED = 192 * 1024 * 1024, MAX_CACHE = 2 * 1024 * 1024;
  var MAX_EVENTS = 30000, MAX_PER_CHANNEL = 96, MAX_CHANNELS = 1200, MAX_NAMES = 10000, DESCRIPTIONS = 9000;
  var key = KP.xmlKey;
  function invalid() { throw new Error('Guide XMLTV incomplet ou incompatible'); }
  // V8 can keep a whole source chunk alive for a single short substring.
  function detach(s) { return s.split('').join(''); }

  // XMLTV timestamps are UTC unless the source specifies an offset.
  function time(s) {
    var m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?(?:\s*(?:Z|UTC|GMT|([+-])(\d\d):?(\d\d)))?$/.exec(s);
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > 31 || +m[4] > 23 ||
        +m[5] > 59 || +m[6] > 59 || +m[8] > 23 || +m[9] > 59) return NaN;
    var off = m[7] ? (m[7] === '-' ? -1 : 1) * (m[8] * 60 + Number(m[9])) : 0;
    return Date.UTC(+m[1], m[2] - 1, +m[3], +m[4], m[5] - off, +(m[6] || 0)) / 1000;
  }
  var entities = { amp: '&', lt: '<', gt: '>', apos: "'", quot: '"' };
  function decode(s) {
    return s.replace(/&(amp|lt|gt|apos|quot|#x[\da-fA-F]+|#\d+);/g, function (_, code) {
      if (code[0] !== '#') return entities[code];
      var n = code[1] === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
    });
  }
  function attrs(tag) {
    var r = Object.create(null);
    tag.replace(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, function (_, k, a, b) {
      r[k] = decode(a == null ? b : a);
    });
    return r;
  }

  // Carry at most one unfinished tag, comment or CDATA section between chunks.
  // Never expand a DTD. Only the first title, description and display name matter.
  function parser(channel, wanted, programme) {
    var buf = '', stack = [], root = false, closed = false, item = null, field = '', text = '';
    function append(s, literal) {
      if (field && text.length < 320) {
        s = s.slice(0, 320);
        text += literal ? s : decode(s);
      } else if (!stack.length && s.trim()) invalid();
    }
    function close(n) {
      if (stack.pop() !== n) invalid();
      if (stack.length === 2 && field === n) {
        item[n] = text.trim().replace(/\s+/g, ' ');
        field = '';
      } else if (stack.length === 1 && item) {
        if (n === 'channel') channel(item);
        else programme(item);
        item = null;
      } else if (!stack.length) closed = true;
    }
    function tag(t) {
      var m = /^<(\/?)([\w:.-]+)(?=[\s/>])/.exec(t);
      if (!m || closed) invalid();
      var n = m[2];
      if (m[1]) { close(n); return; }
      if (!stack.length) {
        if (n !== 'tv' || root) invalid();
        root = true;
      } else if (stack.length === 1 && (n === 'channel' || n === 'programme')) {
        if (n === 'channel') item = attrs(t);
        else {
          var id = /\schannel\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(t);
          if (id && wanted(decode(id[1] || id[2] || ''))) item = attrs(t);
        }
      } else if (stack.length === 2 && item && !item[n] && (n === 'title' || n === 'desc' || n === 'display-name')) {
        field = n;
        text = '';
      }
      if (stack.length >= 32) invalid();
      stack.push(n);
      if (t[t.length - 2] === '/') close(n);
    }
    function push(chunk) {
      buf += chunk;
      var p = 0;
      while (p < buf.length) {
        var i = buf.indexOf('<', p);
        if (i < 0) break;
        append(buf.slice(p, i));
        p = i;
        var comment = buf.startsWith('<!--', i), literal = buf.startsWith('<![CDATA[', i);
        var end = comment ? '-->' : literal ? ']]>' : '>';
        var j = buf.indexOf(end, i + 1);
        if (j < 0) break;
        p = j + end.length;
        if (literal) append(buf.slice(i + 9, j), true);
        else if (!comment && !buf.startsWith('<?', i) && !buf.startsWith('<!DOCTYPE tv', i)) tag(buf.slice(i, p));
      }
      buf = buf.slice(p);
      if (buf.length > 65536) invalid();
    }
    return { push: push, finish: function () { if (!closed || stack.length || buf.trim()) invalid(); } };
  }

  function collect(nowMs) {
    var now = Math.floor(nowMs / 1000), names = new Set(), ids = new Set(), channels = new Map(), count = 0;
    function catalogue(ch) {
      var n = key.name(ch.name), id = key.id(ch.epgId);
      // A +1 variant can have the unshifted station's id. Never infer its schedule.
      if (key.shifted(n)) return;
      if (n && names.size < MAX_NAMES) names.add(n);
      if (id && ids.size < MAX_NAMES) ids.add(id);
    }
    function channel(a) {
      if (!a.id || a.id.length > 128 || channels.size >= MAX_CHANNELS) return;
      var n = key.name(a['display-name']), id = key.id(a.id);
      if (key.shifted(n) || (!names.has(n) && !ids.has(id))) return;
      channels.set(detach(a.id), { id: detach(id), name: detach(n), events: [], until: 0 });
    }
    function wanted(id) { return count < MAX_EVENTS && channels.has(id); }
    function programme(a) {
      var c = channels.get(a.channel);
      if (!c || !a.title || c.events.length >= MAX_PER_CHANNEL) return;
      var start = time(a.start), stop = time(a.stop);
      if (!(stop > start && stop > now - 86400 && start < now + 36 * 3600 && stop - start <= 86400)) return;
      var e = [start, stop, detach(a.title.slice(0, 100))];
      if (count < DESCRIPTIONS && a.desc) e.push(detach(a.desc.slice(0, 140)));
      c.events.push(e);
      c.until = Math.max(c.until, stop);
      count++;
      if (count === DESCRIPTIONS + 1) channels.forEach(function (station) {
        station.events.forEach(function (event) { event.length = 3; });
      });
    }
    var xml = parser(channel, wanted, programme);
    function finish(owner) {
      xml.finish();
      var encoder = new TextEncoder(), rows = [], bytes = 0;
      var head = { owner: owner, at: nowMs, names: Object.create(null), ids: Object.create(null), until: 0, events: 0 };
      // Spend the budget on listings first, then on descriptions. No partial
      // station is persisted if a single record would cross the payload limit.
      channels.forEach(function (c) {
        if (c.until <= now || (head.names[c.name] != null && head.ids[c.id] != null)) return;
        var sorted = c.events.sort(function (a, b) { return a[0] - b[0]; }).filter(function (e, i, all) {
          return !i || e[0] !== all[i - 1][0];
        });
        var data = encoder.encode(JSON.stringify(sorted)), i = rows.length;
        var cost = data.length + encoder.encode(JSON.stringify([c.name, c.id])).length + 32;
        if (bytes + cost > MAX_CACHE - 512) return;
        bytes += cost;
        rows.push(data);
        if (names.has(c.name) && head.names[c.name] == null) head.names[c.name] = i;
        if (ids.has(c.id) && head.ids[c.id] == null) head.ids[c.id] = i;
        head.until = Math.max(head.until, c.until * 1000);
        head.events += sorted.length;
      });
      if (!rows.length) invalid();
      head.bytes = bytes;
      head.stations = rows.length;
      return { head: head, rows: rows };
    }
    return { catalogue: catalogue, push: xml.push, finish: finish, ready: function () { return names.size || ids.size; } };
  }

  async function read(body, guide, owner) {
    if (!body || !body.getReader) invalid();
    var reader = body.getReader(), decoder = new TextDecoder('utf-8', { fatal: true }), bytes = 0;
    try {
      while (true) {
        var part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > MAX_FEED) invalid();
        for (var i = 0; i < part.value.length; i += 32768) {
          guide.push(decoder.decode(part.value.subarray(i, i + 32768), { stream: true }));
        }
      }
      guide.push(decoder.decode());
      return guide.finish(owner);
    } finally { reader.releaseLock(); }
  }

  async function run(m) {
    var guide = collect(Date.now());
    await KP.db.eachCategory('live', function (list) { list.forEach(guide.catalogue); });
    if (!guide.ready()) return { error: 'catalogue' };
    // Ask for a slot only after scanning IndexedDB, immediately before starting the GET.
    var a = await new Promise(function (resolve) {
      self.onmessage = function (e) { resolve(e.data.account); };
      self.postMessage({ ready: true });
    });
    var url = a.server + '/xmltv.php?username=' + encodeURIComponent(a.user) + '&password=' + encodeURIComponent(a.pass);
    var response = await fetch(url, { credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/xml, text/xml, */*' } });
    if (!response.ok) return { status: response.status, delay: KP.xtream.retryAfter(response), ref: KP.xtream.refusalRef(response) };
    self.postMessage({ downloading: true });
    var snapshot = await read(response.body, guide, m.owner);
    await KP.db.writeGuide(snapshot.head, snapshot.rows);
    return { updated: true };
  }

  if (typeof importScripts === 'function') self.onmessage = function (e) {
    run(e.data).then(function (result) { self.postMessage(result); }, function (err) {
      self.postMessage({ error: err && err.name === 'QuotaExceededError' ? 'quota' : 'guide' });
    });
  };
  return { collect: collect, read: read, time: time };
})();
