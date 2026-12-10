// Registers the service worker (sw.js) as early as possible, so the game can be installed
// as an app and PWABuilder can find it. Small classic script: it runs before the big game files load.
(function () {
  try {
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
    var me = document.currentScript;
    var v = (me && me.getAttribute('data-v')) || 'dev';
    navigator.serviceWorker.register('sw.js?v=' + encodeURIComponent(v)).catch(function () {});
  } catch (e) { /* never break the game */ }
})();
