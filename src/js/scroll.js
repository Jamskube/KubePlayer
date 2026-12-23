// The index changes on every key. Only the painting of intermediate positions may be skipped.
var KP = self.KP || (self.KP = {});
KP.scroll = (function () {
  'use strict';

  function arrows(act) { return act === 'left' || act === 'right' || act === 'up' || act === 'down'; }
  function create(el, settled) {
    var dir = '', repeats = 0, pending = null, frame = 0, timeout = 0, restore = 0;
    // Never ask for a backdrop on an intermediate step. Coalesce taps, and start immediately
    // on screen entry or the final release of a held arrow (including a missing keyup).
    var previewJob = null, previewTimer = 0;
    function runPreview() {
      var job = previewJob;
      previewJob = null;
      previewTimer = 0;
      if (job) job();
    }
    function preview(job) {
      clearTimeout(previewTimer);
      previewJob = job;
      if (!dir) runPreview();
    }
    function flush() {
      var job = pending;
      pending = null;
      frame = 0;
      if (job) job();
    }
    function draw(job) {
      if (!repeats) return job();
      pending = job;
      if (!frame) frame = requestAnimationFrame(flush);
    }
    function normal() {
      if (!restore) return;
      cancelAnimationFrame(restore);
      restore = 0;
      el.classList.remove('kp-settle');
    }
    // A restored window and a held-arrow release both need one paint without a slide from the old offset.
    function snap() {
      if (restore) cancelAnimationFrame(restore);
      el.classList.add('kp-settle');
      restore = requestAnimationFrame(function () { restore = requestAnimationFrame(normal); });
    }
    function finish(cancel, changing) {
      if (timeout) clearTimeout(timeout);
      timeout = 0;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      if (cancel) {
        clearTimeout(previewTimer);
        previewJob = pending = null;
        normal();
      }
      if (!repeats) {
        dir = '';
        if (previewJob) previewTimer = setTimeout(runPreview, 95);
        return;
      }
      repeats = 0;
      el.classList.remove('kp-rush', 'kp-glide');
      if (cancel) { dir = ''; return; }
      // Snap the last transform on keyup, even when it arrives before the scheduled paint.
      snap();
      flush();
      dir = '';
      if (!changing) runPreview();
      if (settled) settled();
    }
    function press(act, e) {
      normal();
      if (act !== dir && dir) { finish(false, arrows(act)); normal(); }
      if (!arrows(act)) return;
      clearTimeout(previewTimer);
      if (dir === act || (e && e.repeat)) {
        repeats++;
        if (repeats === 1) el.classList.add('kp-rush');
        if (repeats === 5) el.classList.add('kp-glide');
      }
      dir = act;
      // Some remotes lose keyup on a system overlay or do not supply KeyboardEvent.repeat.
      clearTimeout(timeout);
      timeout = setTimeout(function () { finish(false); }, repeats ? 240 : 650);
    }
    return {
      press: press, draw: draw, preview: preview, snap: snap, held: function () { return repeats > 0; },
      fast: function () { return repeats >= 5; },
      release: function (act) { if (act === dir) finish(false); },
      cancel: function () { finish(true); }
    };
  }

  // Optional local measurement. Nothing is persisted or sent. No idle animation loop.
  var enabled = false, meter = null, raf = 0, lastKey = 0, previous = 0, frames, elapsed, slow, gaps, maxKey, maxWait, waiting;
  function stopMeter() {
    if (raf) cancelAnimationFrame(raf);
    if (meter) meter.remove();
    meter = null;
    raf = previous = 0;
  }
  function report() {
    var heap = performance.memory && performance.memory.usedJSHeapSize;
    var hz = elapsed ? Math.round(frames * 1000 / elapsed) : 0;
    meter.textContent = 'Interface · ' + hz + ' i/s · ' + slow + ' intervalles > 25 ms · ' + gaps + ' > 50 ms' +
      ' · Touche max. ' + Math.ceil(maxKey) + ' ms · Prochaine trame max. ' + Math.ceil(maxWait) + ' ms' +
      (heap ? ' · JS ' + Math.round(heap / 1048576) + ' Mio' : '');
  }
  function tick() {
    var now = performance.now(), dt = now - previous;
    if (previous) {
      frames++;
      elapsed += dt;
      if (dt > 25) slow++;
      if (dt > 50) gaps++;
    }
    previous = now;
    if (waiting != null) maxWait = Math.max(maxWait, now - waiting);
    waiting = null;
    var done = now - lastKey > 300;
    if (frames && (done || frames % 20 === 0)) report();
    raf = done ? 0 : requestAnimationFrame(tick);
  }
  function sample(start) {
    if (!raf) {
      if (!meter) {
        meter = document.createElement('div');
        meter.className = 'kp-meter';
        document.body.appendChild(meter);
      }
      previous = frames = elapsed = slow = gaps = maxKey = maxWait = 0;
      waiting = null;
      raf = requestAnimationFrame(tick);
    }
    lastKey = performance.now();
    maxKey = Math.max(maxKey, lastKey - start);
    if (waiting == null) waiting = start;
  }

  return { create: create, arrows: arrows, sample: sample, stopMeter: stopMeter,
    enabled: function () { return enabled; }, enable: function (on) { enabled = on; if (!on) stopMeter(); } };
})();
