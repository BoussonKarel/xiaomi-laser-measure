// Offline support. Everything is fetched from the network first, so updates show up straight away
// and all files stay in step. The saved copy is only used when there is no connection.
const CACHE = 'room-mapper-v2';
const SHELL = ['./', 'index.html', 'geometry.js', 'laser.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];
const FONTS = ['fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('room-mapper-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || (url.origin !== location.origin && !FONTS.includes(url.hostname))) return;
  const saved = () => caches.match(req, { ignoreSearch: url.origin === location.origin }).then(hit => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined) || Response.error());
  // GitHub Pages lets browsers reuse files for 10 minutes. Ask whether there is a newer one instead.
  e.respondWith(fetch(req, url.origin === location.origin ? { cache: 'no-cache' } : {}).then(res => {
    if (res.ok) { const copy = res.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(req, copy))); }
    return res;
  }, saved));
});
