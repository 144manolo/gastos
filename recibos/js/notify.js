/* notify.js — avisos de cargos (lo comparten la página y el service worker) · Mis Recibos
 * La página deja un plan en IndexedDB; aquí se lanza lo que toque y se apunta para no repetir. */
(function (root) {
  const eur = n => n.toFixed(2).replace('.', ',') + ' €';
  function open() {
    return new Promise((ok, ko) => { const q = indexedDB.open('mfb-recibos'); q.onupgradeneeded = () => q.transaction.abort(); q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); });
  }
  const done = q => new Promise((ok, ko) => { q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); });
  root.runNotices = async function (reg) {
    if (!('Notification' in root) || Notification.permission !== 'granted') return 0;
    const db = await open(), d = new Date();
    try {
      const today = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
      const kv = () => db.transaction('kv').objectStore('kv');
      const plan = (await done(kv().get('plan'))) || [], seen = (await done(kv().get('seen'))) || {};
      let n = 0;
      for (const p of plan) {
        if (today < p.from || today > p.date) continue;
        const tag = p.id + (today === p.date ? '#hoy' : '#aviso'); if (seen[tag]) continue; // uno al avisar y otro el mismo día
        const f = p.date.split('-');
        await reg.showNotification((today === p.date ? 'Hoy: ' : 'Próximo cargo: ') + p.name, { body: 'Unos ' + eur(p.amount) + ' · ' + f[2] + '/' + f[1] + '/' + f[0], icon: 'icons/icon-192.png', tag, lang: 'es' });
        seen[tag] = today; n++;
      }
      const old = String(+today.slice(0, 4) - 1) + today.slice(4);
      Object.keys(seen).forEach(k => { if (seen[k] < old) delete seen[k]; });
      const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(seen, 'seen');
      await new Promise((ok, ko) => { tx.oncomplete = ok; tx.onerror = () => ko(tx.error); });
      return n;
    } finally { db.close(); }
  };
})(self);
