/* La V1 está retirada. Este service worker sustituye al antiguo: borra solo las cachés de la V1
 * y lleva a la V2 las ventanas que siguieran en la V1 (la página nueva lo da de baja). No toca datos, ni v2/, ni recibos/. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => event.waitUntil((async () => {
  await Promise.all(['mfb-v1', 'mfb-v2', 'mfb-v3'].map(k => caches.delete(k)));
  await self.clients.claim();
  const abiertas = await self.clients.matchAll({ type: 'window' });
  // Sin await: la navegación espera a que termine la activación y se bloquearían entre sí
  abiertas.filter(c => /^\/gastos\/(index\.html|historico\.html)?$/.test(new URL(c.url).pathname))
    .forEach(c => c.navigate('/gastos/v2/index.html').catch(() => {}));
})()));
