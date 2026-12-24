/* store.js — de dónde salen los datos · Mis Recibos
 * GASTOS solo se LEE: nunca se escribe en `nexus_*`, en su base de datos ni en su archivo de la nube.
 * Lo propio (ajustes, recibos a mano, pagos marcados) va en `mfb_recibos_cfg` y, si hay nube, en un
 * archivo aparte del mismo Gist. Los documentos adjuntos se quedan solo en este móvil (IndexedDB). */
const Store = (function () {
  const CFG = 'mfb_recibos_cfg', MAIN_FILE = 'billetera-2025-2026.json', OWN_FILE = 'recibos-config.json', LIVE_START = '2025-01-01';
  const ls = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const arr = v => Array.isArray(v) ? v : [];
  const raw = k => localStorage.getItem(k) || '';
  let cfg = Core.mergeCfg(ls(CFG, {}), {});

  const done = q => new Promise((ok, ko) => { q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error); });
  let dbp;
  function db() {
    return dbp || (dbp = new Promise((ok, ko) => {
      const q = indexedDB.open('mfb-recibos', 1);
      q.onupgradeneeded = () => { q.result.createObjectStore('kv'); q.result.createObjectStore('docs', { keyPath: 'id' }); };
      q.onsuccess = () => ok(q.result); q.onerror = () => ko(q.error);
    }));
  }
  const get = async k => done((await db()).transaction('kv').objectStore('kv').get(k));
  async function write(store, fn) {
    const tx = (await db()).transaction(store, 'readwrite'); fn(tx.objectStore(store));
    return new Promise((ok, ko) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => ko(tx.error); });
  }
  const set = (k, v) => write('kv', s => s.put(v, k));

  // Archivo histórico de GASTOS v2. Si esa base no existe se aborta para no crearla vacía.
  function gastosArchive() {
    return new Promise(ok => {
      let q; try { q = indexedDB.open('mfb'); } catch (e) { return ok([]); }
      q.onupgradeneeded = () => q.transaction.abort();
      q.onerror = e => { e.preventDefault(); ok([]); };
      q.onsuccess = () => {
        const d = q.result;
        if (!d.objectStoreNames.contains('kv')) { d.close(); return ok([]); }
        const g = d.transaction('kv').objectStore('kv').get('archive');
        g.onsuccess = () => { d.close(); ok(arr(g.result)); }; g.onerror = () => { d.close(); ok([]); };
      };
    });
  }

  async function transactions() {
    const cloud = (await get('cloud').catch(() => null)) || {}, imported = arr(await get('import').catch(() => null));
    const deleted = arr(ls('nexus_deleted_ids', [])).concat(arr(cloud.deletedIds));
    const live = Core.mergeTx(arr(ls('nexus_transactions', [])), arr(cloud.transactions), deleted);
    // Igual que GASTOS: del archivo solo cuenta lo anterior a LIVE_START si hay datos vivos
    const old = Core.mergeTx(imported, await gastosArchive(), deleted).filter(t => !live.length || t.date < LIVE_START);
    return Core.mergeTx(old, live, deleted);
  }

  const hasCloud = () => !!(raw('nexus_token') && raw('nexus_gist_id'));
  const headers = () => ({ Authorization: 'token ' + raw('nexus_token'), Accept: 'application/vnd.github.v3+json' });
  const url = () => 'https://api.github.com/gists/' + encodeURIComponent(raw('nexus_gist_id'));
  async function content(f) {
    if (!f) return null;
    if (!f.truncated) return JSON.parse(f.content);
    const r = await fetch(f.raw_url); if (!r.ok) throw new Error('Error ' + r.status); return JSON.parse(await r.text());
  }
  async function sync() {
    if (!hasCloud()) return false;
    const r = await fetch(url(), { headers: headers(), cache: 'no-store' });
    if (!r.ok) throw new Error(r.status === 401 ? 'token no válido o caducado' : r.status === 404 ? 'no se encuentra el Gist' : 'error ' + r.status);
    const files = (await r.json()).files || {}, main = await content(files[MAIN_FILE]);
    if (main) await set('cloud', { transactions: arr(main.transactions), deletedIds: arr(main.deletedIds) });
    const remote = await content(files[OWN_FILE]);
    cfg = Core.mergeCfg(cfg, remote || {}); saveLocal();
    const text = canon(cfg);
    if (text !== canon(Core.mergeCfg(remote || {}, {})) ) {
      const w = await fetch(url(), { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/json' }, headers()), body: JSON.stringify({ files: { [OWN_FILE]: { content: text } } }) });
      if (!w.ok) throw new Error('no se pudieron guardar los ajustes (' + w.status + ')');
    }
    return true;
  }
  const canon = v => JSON.stringify(v, (k, x) => x && typeof x === 'object' && !Array.isArray(x) ? Object.keys(x).sort().reduce((o, y) => (o[y] = x[y], o), {}) : x);
  const saveLocal = () => localStorage.setItem(CFG, JSON.stringify(cfg));
  let timer;
  function put(section, key, value) {
    const u = Date.now();
    if (section === 'settings') cfg.settings = Object.assign({}, cfg.settings, value, { u });
    else cfg[section][key] = Object.assign({}, value, { u });
    saveLocal(); clearTimeout(timer);
    if (hasCloud()) timer = setTimeout(() => sync().catch(e => console.log('Nube:', e)), 2500);
  }

  return {
    get cfg() { return cfg; }, put, get, set, transactions, sync, hasCloud,
    setCloud(token, gist) { localStorage.setItem('nexus_token', token); localStorage.setItem('nexus_gist_id', gist); },
    async importFile(file) {
      const d = JSON.parse(await file.text()), list = arr(Array.isArray(d) ? d : d && d.transactions).filter(t => t && t.id != null && Core.isDate(t.date) && isFinite(Number(t.amount)));
      if (!list.length) throw new Error('el archivo no tiene movimientos de GASTOS');
      await set('import', list); return list.length;
    },
    async docs(key) { return (await done((await db()).transaction('docs').objectStore('docs').getAll())).filter(d => key == null || d.key === key); },
    // Lo propio de esta app en un archivo, para pasarlo a Mi Central. Nunca lleva el token ni el Gist.
    async exportFile(date, nameOf) {
      const b64 = b => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => ko(r.error); r.readAsDataURL(b); });
      const list = (await this.docs()).filter(d => d.blob && d.blob.size), out = ['{"app":"mis-recibos","version":1,"date":' + JSON.stringify(date) + ',"cfg":' + JSON.stringify(cfg) + ',"docs":['];
      for (let i = 0; i < list.length; i++) { const d = list[i]; out.push((i ? ',' : '') + JSON.stringify({ id: d.id, key: d.key, receipt: nameOf(d.key), name: d.name, type: d.type || d.blob.type, date: d.date, data: await b64(d.blob) })); }
      out.push(']}'); return { blob: new Blob(out, { type: 'application/json' }), docs: list.length };
    },
    addDoc: d => write('docs', s => s.put(d)), delDoc: id => write('docs', s => s.delete(id))
  };
})();
