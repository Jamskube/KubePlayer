var KP = self.KP || (self.KP = {});
KP.keys = (function () {
  'use strict';

  var CODE = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009,
    CH_UP: 427, CH_DOWN: 428,
    PLAY_PAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, REWIND: 412, FAST_FORWARD: 417,
    RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406, INFO: 457, PREV_CH: 10190
  };

  var TV_KEYS = ['ChannelUp', 'ChannelDown', 'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop',
    'MediaRewind', 'MediaFastForward', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue', 'Info', 'PreviousChannel',
    '0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

  // keyCode -> action. TV codes first, then the desktop keyboard stand-ins for Chrome development.
  var ACTION = {};
  ACTION[CODE.LEFT] = 'left'; ACTION[CODE.UP] = 'up'; ACTION[CODE.RIGHT] = 'right'; ACTION[CODE.DOWN] = 'down';
  ACTION[CODE.ENTER] = 'enter'; ACTION[CODE.BACK] = 'back';
  ACTION[CODE.CH_UP] = 'chUp'; ACTION[CODE.CH_DOWN] = 'chDown';
  ACTION[CODE.PLAY_PAUSE] = 'playPause'; ACTION[CODE.PLAY] = 'play'; ACTION[CODE.PAUSE] = 'pause';
  ACTION[CODE.STOP] = 'stop'; ACTION[CODE.REWIND] = 'rewind'; ACTION[CODE.FAST_FORWARD] = 'fastForward';
  ACTION[CODE.RED] = 'red'; ACTION[CODE.GREEN] = 'green'; ACTION[CODE.YELLOW] = 'yellow'; ACTION[CODE.BLUE] = 'blue';
  ACTION[CODE.INFO] = 'info'; ACTION[CODE.PREV_CH] = 'prevCh';
  ACTION[80] = 'prevCh';                               // p
  ACTION[27] = 'back'; ACTION[8] = 'back';             // Escape, Backspace
  ACTION[33] = 'chUp'; ACTION[34] = 'chDown';          // PageUp, PageDown
  ACTION[112] = 'red'; ACTION[113] = 'green'; ACTION[114] = 'yellow'; ACTION[115] = 'blue'; // F1-F4
  ACTION[73] = 'info';                                 // i
  for (var d = 0; d <= 9; d++) ACTION[48 + d] = String(d);

  function register() {
    var t = self.tizen, n = 0;
    if (!t || !t.tvinputdevice) return 0;
    TV_KEYS.forEach(function (name) {
      try { t.tvinputdevice.registerKey(name); n++; } catch (e) { /* key absent on this remote */ }
    });
    return n;
  }

  // Backspace and digits are also text input: callers skip this while a text field has focus.
  function action(e) { return ACTION[e.keyCode] || null; }

  return { CODE: CODE, register: register, action: action };
})();
