/* Service worker · Mis Recibos — primero red, caché sin conexión; avisos en segundo plano */
importScripts('./js/notify.js');
const CACHE = 'mis-recibos-1';
const CORE = ['./', './index.html', './style.css', './manifest.json', './js/core.js', './js/store.js', './js/notify.js', './js/app.js', './icons/icon-192.png'];
self.addEventListener('install', e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))); self.skipWaiting(); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('mis-recibos-') && x !== CACHE).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const r = e.request; if (r.method !== 'GET' || !r.url.startsWith(self.registration.scope)) return;
  e.respondWith(fetch(r.url, { cache: 'no-cache' }).then(res => {
    if (res.ok) { const c = res.clone(); e.waitUntil(caches.open(CACHE).then(x => x.put(r, c))); } return res;
  }).catch(async () => (await caches.match(r, { ignoreSearch: true })) || (r.mode === 'navigate' ? caches.match('./index.html') : Response.error())));
});
self.addEventListener('periodicsync', e => { if (e.tag === 'recibos') e.waitUntil(self.runNotices(self.registration)); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(l => { const c = l.find(x => x.url.startsWith(self.registration.scope)); return c ? c.focus() : self.clients.openWindow('./index.html'); }));
});
