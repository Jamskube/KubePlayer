// The viewer's own touches on the channel lists (data key liveCustom): personal groups, channels pinned to the top
// of their category, hidden channels and renamed ones. Pure functions over the stored object; the screen saves it.
var KP = self.KP || (self.KP = {});
KP.liveCustom = (function () {
  'use strict';

  function arr(v) { return Array.isArray(v) ? v : []; }
  function same(a, b) { return String(a) === String(b); }
  function has(list, id) { return list.some(function (x) { return same(x, id); }); }
  function without(list, id) { return list.filter(function (x) { return !same(x, id); }); }

  function norm(raw) {
    var c = raw && typeof raw === 'object' ? raw : {};
    return {
      groups: arr(c.groups).filter(function (g) { return g && g.name; }).map(function (g) { return { name: String(g.name), ids: arr(g.ids) }; }),
      pinned: arr(c.pinned),
      hidden: arr(c.hidden),
      names: c.names && typeof c.names === 'object' ? c.names : {}
    };
  }

  function toggle(list, id) { return has(list, id) ? without(list, id) : list.concat([id]); }

  // Copies of the channels as the viewer wants them: renamed, hidden ones dropped (or flagged when showHidden),
  // pinned ones first when pinTop, server order kept otherwise.
  function view(chans, c, o) {
    var opts = o || {}, top = [], rest = [];
    chans.forEach(function (ch) {
      var hidden = has(c.hidden, ch.id);
      if (hidden && !opts.showHidden) return;
      var copy = {};
      Object.keys(ch).forEach(function (k) { copy[k] = ch[k]; });
      var name = c.names[ch.id];
      if (name) copy.name = name;
      copy.hidden = hidden;
      copy.pinned = has(c.pinned, ch.id);
      (opts.pinTop && copy.pinned ? top : rest).push(copy);
    });
    return top.concat(rest);
  }

  function rename(c, id, name) {
    var n = String(name || '').trim();
    if (n) c.names[id] = n; else delete c.names[id];
    return c;
  }

  // Index of the group of that name, created at the end when missing.
  function group(c, name) {
    var n = String(name || '').trim();
    if (!n) return -1;
    for (var i = 0; i < c.groups.length; i++) if (c.groups[i].name.toLowerCase() === n.toLowerCase()) return i;
    c.groups.push({ name: n, ids: [] });
    return c.groups.length - 1;
  }

  function addTo(c, gi, id) { var g = c.groups[gi]; if (g && !has(g.ids, id)) g.ids.push(id); return c; }
  function removeFrom(c, gi, id) { var g = c.groups[gi]; if (g) g.ids = without(g.ids, id); return c; }
  function dropGroup(c, gi) { c.groups.splice(gi, 1); return c; }

  return { norm: norm, has: has, toggle: toggle, view: view, rename: rename, group: group, addTo: addTo, removeFrom: removeFrom, dropGroup: dropGroup };
})();
