var KP = self.KP || (self.KP = {});
// Helpers of the glass.css primitives that need JS. The pure maths is exposed for the tests.
KP.ui = (function () {
  'use strict';

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Only the first copy of the title is announced. The moving window lights up the second.
  function waitMessage(title, sub, still) {
    var esc = KP.app.esc, t = esc(title);
    var light = still ? '' : '<span class="kp-shim-w" aria-hidden="true"><span class="kp-shim-h">' + t + '</span></span>';
    return '<span class="wait-t' + (still ? '' : ' kp-shim') + '">' + t + light + '</span>' +
      (sub ? '<span class="wait-s">' + esc(sub) + '</span>' : '');
  }

  var SEG_PAD = 4;                                       // .kp-seg padding in glass.css
  // .kp-seg > .kp-seg-thumb + .kp-seg-item…: the grid makes the items equal, so the thumb is 1/n of the
  // inner width and moves by whole widths. Nothing is measured: it works detached or hidden.
  function seg(el, index) {
    var items = el.querySelectorAll('.kp-seg-item'), thumb = el.querySelector('.kp-seg-thumb');
    var i = clamp(index, 0, items.length - 1);
    for (var k = 0; k < items.length; k++) items[k].classList.toggle('on', k === i);
    thumb.style.width = 'calc((100% - ' + SEG_PAD * 2 + 'px) / ' + items.length + ')';
    thumb.style.transform = 'translateX(' + i * 100 + '%)';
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
    // Measured once per card: reading the widths on every key forced a layout inside the key handler.
    if (el.kpMq === undefined) {
      var boxW = el.clientWidth;
      if (!boxW) return;
      el.kpMq = marqueeTime(span.offsetWidth, boxW);
    }
    if (!el.kpMq) return;
    span.style.animationDuration = el.kpMq + 's';
    el.classList.add('run');
  }

  // A line of text coming up into place, `delay` ms after the one above it.
  function rise(el, delay) {
    if (el.animate) el.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }],
      { duration: 420, delay: delay || 0, easing: 'cubic-bezier(.2,0,0,1)', fill: 'backwards' });
  }

  // .kp-hold > i + span: the fill is a CSS transition of `ms`, so it costs no JS per frame. OK held on Tizen
  // repeats keydown; busy() stays true from the press to the OK keyup, even after done(), and app.js swallows
  // those repeats, so a screen never sees them (nor restarts the hold on markup it rebuilt).
  // Fail-safe: a full fill only arms the action; done() runs on the OK keyup. A keyup lost to a system popup or the
  // Home key therefore deletes nothing: blur and visibilitychange disarm.
  var held = null, busy = false;
  function stop() {
    if (!held) return;
    clearTimeout(held.timer);
    held.el.classList.remove('holding');
    held.el.firstElementChild.style.transitionDuration = '';
    held = null;
  }
  function hold(el, ms, done) {
    stop();
    busy = true;
    var h = held = { el: el, timer: 0, armed: false, done: done };
    el.firstElementChild.style.transitionDuration = ms + 'ms';
    el.classList.add('holding');
    h.timer = setTimeout(function () { h.armed = true; }, ms);
  }
  // app.js keyup. A release may come with no matching press (its keydown went elsewhere).
  function release(act) {
    if (act !== 'enter') return;
    var h = held;
    stop();
    busy = false;
    if (h && h.armed) h.done();
  }
  function drop() { stop(); busy = false; }
  if (self.addEventListener) self.addEventListener('blur', drop);
  if (self.document && self.document.addEventListener) self.document.addEventListener('visibilitychange', drop);

  return {
    waitMessage: waitMessage,
    seg: seg, prog: prog, slider: slider, sliderGeom: sliderGeom, marquee: marquee, marqueeTime: marqueeTime, rise: rise,
    hold: hold, release: release, cancel: stop, busy: function () { return busy; }
  };
})();
