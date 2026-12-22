var KP = self.KP || (self.KP = {});
// Row controls of Réglages and of the services screen. Row shapes are settings.js build(): a row with `sw` is a
// yes/no switch (one item, OK flips it); a row with `seg` is a choice of 2 to 4 shown as .kp-seg, whose items
// the focus moves through with ◀ ▶ while the thumb stays on the saved value, until OK saves the focused one.
KP.sysControls = (function () {
  'use strict';
  var HOLD_MS = 1200;
  // What ◀ ▶ move through in a row: buttons, or the items of a segmented control.
  var FOCUSABLE = 'button, .kp-seg-item';

  function onIndex(items) {
    for (var i = 0; i < items.length; i++) if (items[i].on) return i;
    return -1;
  }

  // A graduated slider: n steps drawn as dots, the fill and the thumb on step i (-1: none). ◀ ▶ move it at once;
  // its tag is the focusable element of a Réglages row (button) or a span inside a player panel row.
  function sliderHtml(n, i, tag) {
    function at(k) { return 'calc(22px + (100% - 44px) * ' + k + ' / ' + (n - 1) + ')'; }
    var dots = '';
    for (var k = 0; k < n; k++) dots += '<i style="left:' + at(k) + '"></i>';
    return '<' + tag + ' class="kp-steps"><span class="kp-steps-fill" style="width:' + at(Math.max(i, 0)) + ';margin-right:-22px"></span>' +
      dots + (i < 0 ? '' : '<b style="left:' + at(i) + '"></b>') + '</' + tag + '>';
  }

  // KP.ui.hold fills the <i>: a hold button without it throws on OK, and on every key after it.
  function button(cls, it, esc) {
    var t = esc(it.text);
    return '<button class="' + cls + (it.on ? ' on' : '') + (it.hold ? ' kp-hold' : '') + '">' + (it.hold ? '<i></i><span>' + t + '</span>' : t) + '</button>';
  }
  function controlHtml(r, esc) {
    if (r.slider) return sliderHtml(r.items.length, onIndex(r.items), 'button');
    if (r.sw) return '<button class="kp-switch" role="switch"></button>';
    if (r.seg) return '<span class="kp-seg" role="radiogroup"><span class="kp-seg-thumb"></span>' +
      r.items.map(function (it) { return '<span class="kp-seg-item">' + esc(it.text) + '</span>'; }).join('') + '</span>';
    return '<span class="segs">' + r.items.map(function (it) { return button('seg', it, esc); }).join('') + '</span>';
  }

  // The thumb on item i; none when the stored value matches no item (i = -1).
  function place(seg, i) {
    KP.ui.seg(seg, Math.max(i, 0));
    seg.querySelector('.kp-seg-thumb').style.opacity = i < 0 ? '0' : '';
    if (i < 0) seg.querySelector('.kp-seg-item').classList.remove('on');
  }

  // Puts switches and thumbs on the saved values. A control the last OK changed (was[label] = its state before) is
  // drawn in that state first, then moved after one style flush, so its transition runs although the markup is new.
  function settle(boxes, rows, was) {
    var later = [];
    rows.forEach(function (r, i) {
      var box = boxes[i], from = was[r.label];
      if (r.sw) {
        var sw = box.querySelector('.kp-switch'), on = r.items[0].on;
        sw.setAttribute('aria-checked', String(on));
        sw.classList.toggle('on', from != null ? from : on);
        if (from != null && from !== on) later.push(function () { sw.classList.toggle('on', on); });
      } else if (r.seg) {
        var seg = box.querySelector('.kp-seg'), to = onIndex(r.items);
        place(seg, from != null ? from : to);
        if (from != null && from !== to) later.push(function () { place(seg, to); });
      }
    });
    if (!later.length) return;
    void boxes[0].offsetWidth;
    later.forEach(function (f) { f(); });
  }

  return { HOLD_MS: HOLD_MS, FOCUSABLE: FOCUSABLE, onIndex: onIndex, sliderHtml: sliderHtml, button: button, controlHtml: controlHtml, settle: settle };
})();
