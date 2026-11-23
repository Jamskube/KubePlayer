// M0 bench: the same requests as m0.js netTest, from inside a worker (where the sync runs).
self.onmessage = function (e) {
  var u = e.data.url;
  function say(t) { self.postMessage(t); }
  fetch(u, { cache: 'no-store' }).then(function (r) { say('worker fetch → HTTP ' + r.status); },
    function (err) { say('worker fetch → ' + err.name + ' : ' + err.message); });
  var x = new XMLHttpRequest();
  x.open('GET', u);
  x.onload = function () { say('worker XHR → HTTP ' + x.status + ', ' + x.responseText.length + ' caractères'); };
  x.onerror = function () { say('worker XHR → erreur réseau'); };
  x.send();
};
