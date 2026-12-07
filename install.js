// Install: Android and desktop get a button; iPhone gets a short instruction.
// Moved out of index.html so the page's Content-Security-Policy can disallow
// inline scripts.
(function () {
  var deferred = null;
  var isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) && !window.MSStream;
  var standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  if (standalone) return;
  window.addEventListener('beforeinstallprompt', function (e) {
    e.preventDefault(); deferred = e; document.getElementById('installBtn').hidden = false;
  });
  document.getElementById('installBtn').addEventListener('click', function () {
    if (!deferred) return;
    deferred.prompt();
    deferred.userChoice.then(function () { deferred = null; this.hidden = true; }.bind(this));
  });
  window.addEventListener('appinstalled', function () { document.getElementById('installBtn').hidden = true; });
  if (isIOS) document.getElementById('iosHint').hidden = false;
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
})();
