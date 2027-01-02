// Seul le squelette statique est mis en cache. Jamais /api, /ws, messages ni médias.
const CACHE = 'cg-shell-v2';
const SHELL = ['/', '/manifest.webmanifest', '/logo.svg', '/icons/icon-192.png'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api') || u.pathname === '/ws' || u.pathname === '/healthz') return;
  const isStatic = /^\/(assets|icons|stickers)\//.test(u.pathname) || SHELL.includes(u.pathname);
  if (e.request.mode !== 'navigate' && !isStatic) return;
  e.respondWith(fetch(e.request).then((r) => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request.mode === 'navigate' ? '/' : e.request, copy)); }
    return r;
  }).catch(() => caches.match(e.request.mode === 'navigate' ? '/' : e.request).then((r) => r || Response.error())));
});
self.addEventListener('push', (e) => {
  const d = e.data ? e.data.json() : {};
  e.waitUntil(self.registration.showNotification(d.title || 'CRAZY GANG', { body: d.body || 'Nouveau message', icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: d.roomId, data: d }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const roomId = e.notification.data && e.notification.data.roomId;
  e.waitUntil(clients.matchAll({ type: 'window' }).then((l) => {
    if (!l[0]) return clients.openWindow(roomId ? '/?room=' + encodeURIComponent(roomId) : '/');
    l[0].postMessage({ type: 'open', roomId });
    return l[0].focus();
  }));
});
