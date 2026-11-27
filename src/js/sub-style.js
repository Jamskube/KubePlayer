// Subtitle look (setting subStyle), shared by the player's Sous-titres panel and Réglages › Sous-titres.
// norm() accepts the older { size: S|M|L, bg: none|box } as is; the older pos bottom|raised becomes level 4|8.
var KP = self.KP || (self.KP = {});
KP.subStyle = (function () {
  'use strict';

  var DEF = { size: 'M', font: 'sans', weight: 'normal', color: 'white', edge: 'shadow', bg: 'box', bgA: '75', pos: '4' };
  // Position: the lowest line's distance from the bottom of the 1080 px picture, by level. Level 4 is the former
  // « En bas » (120 px), 8 the former « Relevés » (260 px); the lower levels are what the owner asked for.
  var POS_PX = [24, 48, 72, 96, 120, 150, 180, 220, 260], OLD_POS = { bottom: '4', raised: '8' };
  var FIELDS = [
    ['size', 'Taille', [['XS', 'Très petite'], ['S', 'Petite'], ['M', 'Moyenne'], ['L', 'Grande'], ['XL', 'Très grande']]],
    ['font', 'Police', [['sans', 'Standard'], ['serif', 'Serif'], ['mono', 'Machine à écrire']]],
    ['weight', 'Épaisseur', [['normal', 'Normale'], ['bold', 'Grasse']]],
    ['color', 'Couleur', [['white', 'Blanc'], ['yellow', 'Jaune'], ['cyan', 'Cyan'], ['green', 'Vert']]],
    ['edge', 'Contour des lettres', [['shadow', 'Ombre'], ['outline', 'Contour'], ['none', 'Aucun']]],
    ['bg', 'Fond', [['none', 'Aucun'], ['box', 'Encadré']]],
    ['bgA', 'Opacité du fond', [['40', 'Légère'], ['60', 'Moyenne'], ['75', 'Forte'], ['100', 'Opaque']]],
    ['pos', 'Hauteur', POS_PX.map(function (px, i) { return [String(i), (i + 1) + ' sur ' + POS_PX.length]; })]
  ];

  function opts(field) {
    for (var i = 0; i < FIELDS.length; i++) if (FIELDS[i][0] === field) return FIELDS[i][2];
    return [];
  }
  function has(field, v) { return opts(field).some(function (o) { return o[0] === v; }); }

  // Every field present and valid: an unknown or missing value takes the default.
  function norm(raw) {
    var out = {}, r = raw && typeof raw === 'object' ? raw : {};
    if (OLD_POS[r.pos]) r = Object.assign({}, r, { pos: OLD_POS[r.pos] });
    FIELDS.forEach(function (f) { out[f[0]] = has(f[0], r[f[0]]) ? r[f[0]] : DEF[f[0]]; });
    return out;
  }

  // The value next to the current one (dir ±1), within the choices given (all of the field's by default).
  function step(field, cur, dir, list) {
    var l = list || opts(field), i = 0;
    l.forEach(function (o, k) { if (o[0] === cur) i = k; });
    return l[Math.max(0, Math.min(l.length - 1, i + dir))][0];
  }
  function label(field, v) {
    var o = opts(field).filter(function (x) { return x[0] === v; })[0];
    return o ? o[1] : '';
  }

  // The classes of the .subs layer for a style (player.css), and its box colour.
  function classes(st) {
    var s = norm(st);
    return 'subs sz-' + s.size + ' f-' + s.font + ' w-' + s.weight + ' c-' + s.color + ' e-' + s.edge +
      (s.bg === 'box' ? ' boxed' : '');
  }
  function boxColor(st) { return 'rgba(0,0,0,' + Number(norm(st).bgA) / 100 + ')'; }
  function bottom(st) { return POS_PX[Number(norm(st).pos)]; }
  function apply(el, st, extra) {
    el.className = classes(st) + (extra ? ' ' + extra : '');
    el.style.bottom = bottom(st) + 'px';
    el.style.setProperty('--kp-sub-bg', boxColor(st));
  }

  // A font the TV lacks falls back to the standard one: a choice that would look the same is not offered.
  // Measured once by comparing text widths on a canvas (no font file is ever loaded).
  var fontOk = null;
  var FAMILY = { serif: 'serif', mono: 'monospace' };
  function fonts() {
    if (!fontOk) {
      fontOk = { sans: true };
      try {
        var x = document.createElement('canvas').getContext('2d'), probe = 'Les sous-titres Wqmil 0123', base;
        x.font = '40px ' + getComputedStyle(document.body).fontFamily;
        base = x.measureText(probe).width;
        Object.keys(FAMILY).forEach(function (k) {
          x.font = '40px ' + FAMILY[k];
          fontOk[k] = Math.abs(x.measureText(probe).width - base) > 1;
        });
      } catch (e) { fontOk = { sans: true }; }
    }
    return opts('font').filter(function (o) { return fontOk[o[0]]; });
  }

  return { DEF: DEF, FIELDS: FIELDS, opts: opts, norm: norm, step: step, label: label, classes: classes, bottom: bottom, boxColor: boxColor, apply: apply, fonts: fonts };
})();
