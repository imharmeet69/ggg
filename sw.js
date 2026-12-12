// Cat Royale service worker: lets the game be installed as an app (PWA / Android APK via PWABuilder).
// Network first: you always get the newest game when online. The cached copy is only a fallback,
// so the app still opens when offline (and then shows the "can't reach the server" message).
// Logins, the API and live matches (WebSocket) are never cached.
const VERSION = new URL(self.location.href).searchParams.get('v') || 'dev';
const CACHE = `cat-royale-${VERSION}`;
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'audio.js', 'dom.js', 'game.js', 'models.js',
  'scene.js', 'touch.js', 'config.js', 'world.js', 'three.module.js', 'three.core.js', 'pow.js',
  'sw-register.js', 'settings.js', 'extras.js', 'manifest.json', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-192.png', 'icons/maskable-512.png'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE)
    .then((c) => Promise.all(SHELL.map((f) => c.add(new Request(f, { cache: 'reload' })).catch(() => {}))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('cat-royale-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/') || url.pathname.startsWith('/.well-known/')) return;
  e.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch (err) {
      const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (hit) return hit;
      if (req.mode === 'navigate') {
        const shell = await caches.match('index.html') || await caches.match('./');
        if (shell) return shell;
      }
      throw err;
    }
  })());
});
