// Cache de l'application, des images visitées du compte actif et des ressources publiques. Jamais les réponses API contenant des messages.
const CACHE = 'cg-shell-v4';
const SHELL = ['/', '/manifest.webmanifest', '/logo.svg', '/icons/icon-192.png'];
const offlineUsersByClient = new Map();
self.addEventListener('message', (e) => {
  const d = e.data || {};
  const clientId = e.source && 'id' in e.source ? e.source.id : '';
  if (d.type === 'offline-user' && clientId && typeof d.userId === 'string' && /^[0-9a-f-]{36}$/i.test(d.userId)) offlineUsersByClient.set(clientId, d.userId);
  if (d.type === 'clear-private-media' && typeof d.userId === 'string') {
    if (clientId) offlineUsersByClient.delete(clientId);
    e.waitUntil(caches.delete('cg-private-media-' + d.userId));
  }
});
self.addEventListener('install', (e) => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const page = await fetch('/');
  if (!page.ok) throw new Error('Impossible de préparer le mode hors connexion.');
  const html = await page.clone().text();
  await cache.put('/', page);
  const assets = [...html.matchAll(/(?:src|href)=["']([^"']+)["']/g)]
    .map((match) => {
      try { return new URL(match[1], location.origin); } catch { return null; }
    })
    .filter((url) => url && url.origin === location.origin && url.pathname.startsWith('/assets/') && /\.(?:js|css)$/i.test(url.pathname))
    .map((url) => url.href);
  await Promise.all([...new Set(assets)].map(async (url) => {
    try {
      const response = await fetch(url);
      if (response.ok) await cache.put(url, response);
    } catch { /* Une ressource secondaire ne doit pas empêcher l’installation du shell. */ }
  }));
  await cache.addAll(SHELL.filter((path) => path !== '/'));
  await self.skipWaiting();
})()));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((k) => Promise.all(k.filter((x) => x !== CACHE && !x.startsWith('cg-private-media-')).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname === '/ws' || u.pathname === '/healthz') return;
  if (u.pathname.startsWith('/api/files/')) {
    const offlineUser = offlineUsersByClient.get(e.clientId) || '';
    if (!offlineUser) return;
    const cacheName = 'cg-private-media-' + offlineUser;
    e.respondWith((async () => {
      const cache = await caches.open(cacheName);
      try {
        const response = await fetch(e.request);
        const type = response.headers.get('content-type') || '';
        const size = Number(response.headers.get('content-length') || 0);
        if (response.ok && type.startsWith('image/') && (!size || size <= 8 * 1024 * 1024)) {
          try {
            await cache.put(e.request, response.clone());
            const keys = await cache.keys();
            if (keys.length > 100) await cache.delete(keys[0]);
          } catch { /* Le cache plein ne doit jamais bloquer l’affichage en ligne. */ }
        }
        return response;
      } catch {
        return (await cache.match(e.request)) || Response.error();
      }
    })());
    return;
  }
  if (u.pathname.startsWith('/api/')) return;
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
