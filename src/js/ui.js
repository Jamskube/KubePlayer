var KP = self.KP || (self.KP = {});
// Helpers of the glass.css primitives that need JS. The pure maths is exposed for the tests.
KP.ui = (function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Segments share the widest item's width, so the thumb is sized once and only translates.
  function segGeom(widths, index) {
    var w = Math.max.apply(null, widths.concat(0));
    return { w: w, x: clamp(index, 0, widths.length - 1) * w };
  }
  // .kp-seg > .kp-seg-thumb + .kp-seg-item…: marks items[index] .on and slides the thumb under it.
  function seg(el, index) {
    var items = el.querySelectorAll('.kp-seg-item'), thumb = el.querySelector('.kp-seg-thumb');
    if (!el.kpSegW) {
      var ws = [];
      for (var i = 0; i < items.length; i++) ws.push(items[i].offsetWidth);
      var w = segGeom(ws, 0).w;
      // Not in the DOM yet (width 0): measured on the next call.
      if (w) {
        el.kpSegW = w;
        for (var j = 0; j < items.length; j++) items[j].style.width = w + 'px';
        thumb.style.width = w + 'px';
      }
    }
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('on', k === index);
    thumb.style.transform = 'translateX(' + clamp(index, 0, items.length - 1) * (el.kpSegW || 0) + 'px)';
  }

  // .kp-prog > i: the fill scales from the left.
  function prog(el, ratio) {
    el.firstElementChild.style.transform = 'scaleX(' + clamp(+ratio || 0, 0, 1) + ')';
  }

  // Positions in % of the track; the fill runs from the zero (or the nearest end) to the value.
  function sliderGeom(value, min, max) {
    function pos(v) { return max > min ? (clamp(v, min, max) - min) / (max - min) * 100 : 0; }
    var p = pos(value), z = pos(0);
    return { pos: p, from: Math.min(p, z), width: Math.abs(p - z) };
  }
  var TICKS = 10;
  // .kp-slider (.center adds the centre mark): built on the first call; knob and fill move by transform only.
  function slider(el, value, min, max) {
    if (!el.querySelector('.kp-slider-knob')) {
      var h = '<span class="kp-slider-fill"></span>';
      for (var t = 0; t <= TICKS; t++) h += '<span class="kp-slider-tick' + (t * 2 === TICKS ? ' mid' : '') + '" style="left:' + t * 100 / TICKS + '%"></span>';
      el.innerHTML = h + '<span class="kp-slider-run"><span class="kp-slider-knob"></span></span>';
    }
    var g = sliderGeom(value, min, max);
    // A full-width layer translated by a % of its own width moves the knob by that % of the track.
    el.querySelector('.kp-slider-run').style.transform = 'translateX(' + g.pos + '%)';
    el.querySelector('.kp-slider-fill').style.transform = 'translateX(' + g.from + '%) scaleX(' + g.width / 100 + ')';
  }

  var MQ_SPEED = 90, MQ_GAP = 80;
  // Seconds for one pass, or 0 when the text fits.
  function marqueeTime(textW, boxW) {
    return textW > boxW + 1 ? Math.max(3, (textW + MQ_GAP) / MQ_SPEED) : 0;
  }
  // .kp-marquee > span: scrolls only when the text overflows, after a 0.8 s pause; off restores the ellipsis.
  function marquee(el, on) {
    var span = el.firstElementChild;
    el.classList.remove('run');
    if (!on) return;
    var s = marqueeTime(span.offsetWidth, el.clientWidth);
    if (!s) return;
    span.style.animationDuration = s + 's';
    el.classList.add('run');
  }

  // .kp-hold > i + span: the fill is a CSS transition of `ms`, so it costs no JS per frame. OK held on Tizen
  // repeats keydown: a running or finished hold ignores them until release('enter') (app.js keyup).
  var held = null;
  function hold(el, ms, done) {
    if (held && held.el === el) return;
    release('enter');
    var h = held = { el: el, timer: 0, fired: false };
    el.firstElementChild.style.transitionDuration = ms + 'ms';
    el.classList.add('holding');
    h.timer = setTimeout(function () {
      h.fired = true;
      el.classList.remove('holding');
      el.firstElementChild.style.transitionDuration = '';
      done();
    }, ms);
  }
  function release(act) {
    if (act !== 'enter' || !held) return;
    clearTimeout(held.timer);
    held.el.classList.remove('holding');
    held.el.firstElementChild.style.transitionDuration = '';
    held = null;
  }

  return {
    seg: seg, segGeom: segGeom, prog: prog, slider: slider, sliderGeom: sliderGeom,
    marquee: marquee, marqueeTime: marqueeTime, hold: hold, release: release
  };
})();
