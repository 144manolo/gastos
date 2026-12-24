/* app.js — pantallas · Mis Recibos */
(function () {
  'use strict';
  const C = Core, $ = id => document.getElementById(id);
  const MES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const eur = n => (Math.abs(n) < 0.005 ? 0 : n).toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }) + ' €';
  const eur0 = n => Math.round(n).toLocaleString('es-ES', { useGrouping: 'always' }) + ' €';
  const now = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const fd = d => +d.slice(8, 10) + ' ' + MES[+d.slice(5, 7) - 1].slice(0, 3) + ' ' + d.slice(0, 4);
  const mName = i => { const m = MES[i % 12]; return m[0].toUpperCase() + m.slice(1) + ' ' + Math.floor(i / 12); };
  const safeUrl = u => /^https:\/\//i.test(u || '') ? u : null;
  // Documentos enlazados en un movimiento de GASTOS (foto, archivo o adjunto)
  function links(t) {
    const a = t.attachment, l = [t.imageUrl, t.fileUrl, typeof a === 'string' ? a : a && (a.url || a.data)];
    return [...new Set(l.filter(u => safeUrl(u) || /^data:(image\/(jpeg|png|webp|gif)|application\/pdf);base64,/i.test(u || '')))];
  }
  const isImg = u => /^data:image\//i.test(u) || /cloudinary\.com\/.+\/image\/upload\//i.test(u) && !/\.pdf($|\?)/i.test(u) || /\.(jpe?g|png|webp|gif|heic)($|\?)/i.test(u);
  const driveId = u => { const m = /^https:\/\/(?:drive|docs)\.google\.com\/.*?(?:\/d\/|[?&]id=)([\w-]{20,})/.exec(u); return m && m[1]; };
  const inDays = d => { const n = C.diffDays(today, d); return n === 0 ? 'hoy' : n === 1 ? 'mañana' : n < 0 ? 'hace ' + -n + ' días' : 'en ' + n + ' días'; };
  const plur = (n, a, b) => n + ' ' + (n === 1 ? a : b);

  let today = now(), tab = 'prox', R = [], S = [], M = {}, ag = { upcoming: [], late: [] }, sel = null, cur = null, viewed = [], blobUrl = null, back = null, cloudMsg = '', nTx = 0, toastT;
  const cfg = () => Store.cfg, byKey = k => R.find(r => r.key === k);
  function toast(t) { $('toast').textContent = t; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 3200); }

  // ---------- Datos ----------
  async function reload() {
    today = now();
    const txs = await Store.transactions(); nTx = txs.length;
    ({ receipts: R, suggestions: S } = C.build(txs, cfg(), today));
    M = C.monthly(R); ag = C.agenda(R, cfg(), today, 365);
    const ms = Object.keys(M).filter(k => k <= today.slice(0, 7)).sort();
    if (sel == null) sel = ms.length ? C.mi(ms[ms.length - 1] + '-01') : C.mi(today);
    render(); plan();
  }
  async function plan() {
    const p = ag.upcoming.map(d => ({ id: d.id, name: d.r.name, amount: d.amount, date: d.date, from: C.addDays(d.date, -C.leadOf(d.r, cfg())) }));
    try {
      await Store.set('plan', p);
      const n = p.filter(x => x.from <= today).length;
      if (navigator.setAppBadge) (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
      if (navigator.serviceWorker && 'Notification' in window && Notification.permission === 'granted') await runNotices(await navigator.serviceWorker.ready);
    } catch (e) { console.log('Avisos:', e); }
  }

  // ---------- Piezas ----------
  const icon = r => '<span class="ic" style="--c:' + C.TYPES[r.type].color + '">' + C.TYPES[r.type].icon + '</span>';
  const row = (r, sub, am, small) => '<button class="row" data-act="open" data-id="' + esc(r.key) + '">' + icon(r) + '<span class="tx"><b>' + esc(r.name) + '</b><span class="mut">' + sub + '</span></span><span class="am">' + am + (small ? '<small>' + small + '</small>' : '') + '</span></button>';
  const delta = (a, b) => { const d = C.r2(a - b); if (Math.abs(d) < 0.005) return '<span class="mut">igual</span>'; return '<span class="' + (d > 0 ? 'up' : 'down') + '">' + (d > 0 ? '▲ ' : '▼ ') + eur(Math.abs(d)) + (b > 0 ? ' (' + (d > 0 ? '+' : '−') + Math.abs(d / b * 100).toFixed(0) + ' %)' : '') + '</span>'; };

  // Barras verticales. series: [{name,color,vals}]
  function bars(labels, series, act, aria) {
    const W = 340, H = 170, L = 34, B = 20, T = 8, all = series.flatMap(s => s.vals), max = Math.max(1, ...all);
    const pow = Math.pow(10, Math.floor(Math.log10(max))), step = [0.25, 0.5, 1, 2, 5].map(x => x * pow).find(x => max / x <= 4) || pow * 5, top = Math.ceil(max / step) * step;
    const y = v => T + (H - T - B) * (1 - Math.max(0, v) / top), gw = (W - L) / labels.length, bw = Math.min(24, (gw * 0.72 - 2 * (series.length - 1)) / series.length);
    let g = '';
    for (let v = 0; v <= top + step / 9; v += step) g += '<line x1="' + L + '" x2="' + W + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + (v ? '#26304a' : '#4a5676') + '"/><text x="' + (L - 5) + '" y="' + (y(v) + 4) + '" text-anchor="end">' + (top >= 10000 ? (v / 1000).toLocaleString('es-ES') + (v ? ' mil' : '') : v.toLocaleString('es-ES')) + '</text>';
    labels.forEach((l, i) => {
      const x0 = L + gw * i + (gw - bw * series.length - 2 * (series.length - 1)) / 2;
      series.forEach((s, k) => { const v = s.vals[i]; if (!(v > 0)) return; const x = x0 + k * (bw + 2), yy = y(v), h = y(0) - yy, r = Math.min(4, h, bw / 2); g += '<path fill="' + s.color + '" d="M' + x + ' ' + (yy + h) + 'v' + -(h - r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bw - 2 * r) + 'q' + r + ' 0 ' + r + ' ' + r + 'v' + (h - r) + 'z"/>'; });
      g += '<text x="' + (L + gw * (i + 0.5)) + '" y="' + (H - 5) + '" text-anchor="middle">' + esc(l) + '</text>';
      const tip = l + ': ' + series.map(s => (series.length > 1 ? s.name + ' ' : '') + eur(s.vals[i] || 0)).join(' · ');
      g += '<rect class="hit" tabindex="0" role="button" aria-label="' + esc(tip) + '" data-act="' + (act || 'tip') + '" data-id="' + i + '" data-tip="' + esc(tip) + '" x="' + (L + gw * i) + '" y="0" width="' + gw + '" height="' + H + '"><title>' + esc(tip) + '</title></rect>';
    });
    return (series.length > 1 ? '<div class="leg">' + series.map(s => '<span><i style="background:' + s.color + '"></i>' + esc(s.name) + '</span>').join('') + '</div>' : '') + '<svg viewBox="0 0 ' + W + ' ' + H + '" role="group" aria-label="' + esc(aria) + '">' + g + '</svg>';
  }

  // ---------- Pantallas ----------
  function vEmpty() {
    return '<h1>Mis Recibos</h1><div class="card"><b>Todavía no encuentro datos de GASTOS</b><p class="mut">Si usas GASTOS en este mismo móvil y navegador, ábrela una vez y vuelve aquí. Si no, conéctala con el mismo token y Gist, o importa el archivo que saca «Exportar datos».</p><div class="btns"><button class="btn pri" data-act="cloud">☁️ Conectar</button><button class="btn" data-act="import">📥 Importar archivo</button></div></div><button class="btn wide" data-act="new">➕ Añadir un recibo a mano</button>';
  }
  function vProx() {
    if (!R.length) return vEmpty();
    const m = today.slice(0, 7), paid = (M[m] || { total: 0 }).total, soon = ag.upcoming.filter(d => d.date.slice(0, 7) === m), pend = soon.reduce((s, d) => s + d.amount, 0);
    const y = ag.upcoming.reduce((s, d) => s + d.amount, 0);
    let h = '<div class="top"><h1>Mis Recibos</h1><button class="x" data-act="sync" aria-label="Actualizar desde GASTOS">🔄</button></div><div class="card"><div class="mut">Falta por pagar en ' + MES[+m.slice(5) - 1] + '</div><div class="big">' + eur(pend) + '</div><div class="mut">Pagado este mes: ' + eur(paid) + '</div></div>';
    if (S.length && !(cfg().settings || {}).sugOk) h += '<div class="card ban"><b>Hay más recibos fuera de «Gastos mensuales»</b><p class="mut">Por ejemplo: ' + S.slice(0, 3).map(s => esc(s.cat + ' · ' + s.sub)).join(', ') + '.</p><div class="btns"><button class="btn pri" data-act="cats">Elegir cuáles añadir</button><button class="btn" data-act="sugno">Ahora no</button></div></div>';
    if (ag.late.length) {
      h += '<h2>¿Ya cobrado y sin apuntar?</h2><div class="card">' + ag.late.map(l => '<div class="row">' + icon(l.r) + '<span class="tx"><b>' + esc(l.r.name) + '</b><span class="mut">' + (l.list.length > 1 ? plur(l.list.length, 'cargo', 'cargos') + ' desde ' : 'Se esperaba ') + fd(l.list[0].date) + ' · ' + eur(l.list[0].amount) + '</span></span><button class="btn" data-act="paid" data-id="' + esc(l.r.key) + '">Pagado</button></div>').join('') + '</div>';
    }
    const groups = new Map(); ag.upcoming.filter(d => C.diffDays(today, d.date) <= 92).forEach(d => { const k = C.mi(d.date); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(d); });
    groups.forEach((l, k) => { h += '<h2>' + mName(k) + ' · ' + eur(l.reduce((s, d) => s + d.amount, 0)) + '</h2><div class="card">' + l.map(d => row(d.r, fd(d.date) + ' · <span class="' + (C.diffDays(today, d.date) <= C.leadOf(d.r, cfg()) ? 'soon' : '') + '">' + inDays(d.date) + '</span>', '~' + eur(d.amount))).join('') + '</div>'; });
    if (!ag.upcoming.length) h += '<div class="card mut">No hay cargos previstos.</div>';
    else {
      const i0 = C.mi(today), vals = Array.from({ length: 12 }, (_, i) => C.r2(ag.upcoming.filter(d => C.mi(d.date) === i0 + i).reduce((s, d) => s + d.amount, 0)));
      h += '<h2>Previsión de los próximos 12 meses</h2><div class="card"><div class="big">' + eur0(y) + '</div><div class="mut">unos ' + eur0(y / 12) + ' al mes de media</div>' + bars(vals.map((_, i) => MES[(i0 + i) % 12][0].toUpperCase()), [{ name: 'Previsto', color: '#3987e5', vals }], 'tip', 'Previsión por mes') + '</div>';
    }
    return h;
  }
  function vLista() {
    if (!R.length) return vEmpty();
    let h = '<div class="top"><h1>Recibos</h1></div><div class="two"><button class="btn" data-act="docs">📎 Documentos</button><button class="btn pri" data-act="new">➕ Nuevo</button></div>';
    const next = new Map(); ag.upcoming.forEach(d => { if (!next.has(d.r.key)) next.set(d.r.key, d); });
    Object.keys(C.TYPES).forEach(t => {
      const l = R.filter(r => r.type === t && !r.ended); if (!l.length) return;
      h += '<h2>' + C.TYPES[t].icon + ' ' + C.TYPES[t].name + '</h2><div class="card">' + l.map(r => { const d = next.get(r.key); return row(r, (C.PERIODS[r.period] || 'Sin periodo') + (d ? ' · próximo ' + fd(d.date) : ''), d ? '~' + eur(d.amount) : r.last ? eur(r.last.amount) : ''); }).join('') + '</div>';
    });
    const e = R.filter(r => r.ended);
    if (e.length) h += '<details><summary>Terminados o sin periodo fijo (' + e.length + ')</summary><div class="card">' + e.map(r => row(r, r.last ? 'Último: ' + fd(r.last.date) : 'Sin pagos', r.last ? eur(r.last.amount) : '')).join('') + '</div></details>';
    return h;
  }
  function vComp() {
    if (!Object.keys(M).length) return vEmpty();
    const g = i => M[C.ym(i)] || { total: 0, byType: {}, byKey: {} }, a = g(sel), p = g(sel - 1), y = g(sel - 12), yr = Math.floor(sel / 12), mo = sel % 12;
    const has = i => !!M[C.ym(i)], series = k => Array.from({ length: 12 }, (_, i) => g(k * 12 + i).total);
    let h = '<h1>Comparar</h1><div class="mon"><button class="x" data-act="mon" data-id="-1" aria-label="Mes anterior">‹</button><b>' + mName(sel) + '</b><button class="x" data-act="mon" data-id="1" aria-label="Mes siguiente">›</button></div>';
    h += '<div class="card"><div class="mut">Total del mes' + (C.ym(sel) === today.slice(0, 7) ? ' (en curso)' : '') + '</div><div class="big">' + eur(a.total) + '</div></div>';
    h += '<div class="two"><div class="card"><span class="mut">Mes anterior</span><b>' + eur(p.total) + '</b><span class="sm">' + delta(a.total, p.total) + '</span></div><div class="card"><span class="mut">' + MES[mo] + ' ' + (yr - 1) + '</span><b>' + (has(sel - 12) ? eur(y.total) : 'Sin datos') + '</b><span class="sm">' + (has(sel - 12) ? delta(a.total, y.total) : '') + '</span></div></div>';
    const A = series(yr), B = series(yr - 1);
    h += '<h2>Mes a mes (toca un mes)</h2><div class="card">' + bars(MES.map(m => m[0].toUpperCase()), [{ name: String(yr - 1), color: '#6b7897', vals: B }, { name: String(yr), color: '#3987e5', vals: A }], 'pick', 'Gasto por mes, ' + (yr - 1) + ' y ' + yr) + '<details><summary>Ver en tabla</summary><table><tr><th>Mes</th><th>' + (yr - 1) + '</th><th>' + yr + '</th></tr>' + MES.map((m, i) => '<tr><td>' + m + '</td><td>' + eur(B[i]) + '</td><td>' + eur(A[i]) + '</td></tr>').join('') + '</table></details></div>';
    const ty = Object.keys(C.TYPES).filter(t => a.byType[t]), mx = Math.max(1, ...ty.map(t => a.byType[t] || 0));
    if (ty.length) h += '<h2>Por tipo en ' + MES[mo] + '</h2><div class="card">' + ty.map(t => '<div class="hb"><div><span>' + C.TYPES[t].icon + ' ' + C.TYPES[t].name + '</span><b>' + eur(a.byType[t] || 0) + '</b></div><div class="bar" style="background:' + C.TYPES[t].color + ';width:' + Math.max(0, (a.byType[t] || 0) / mx * 100) + '%"></div></div>').join('') + '</div>';
    const ks = R.filter(r => a.byKey[r.key] || p.byKey[r.key] || y.byKey[r.key]).sort((u, v) => (a.byKey[v.key] || 0) - (a.byKey[u.key] || 0));
    const c = v => v == null ? '–' : v.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    h += '<h2>Recibo a recibo (€)</h2><div class="card tw"><table><tr><th>Recibo</th><th>' + MES[mo].slice(0, 3) + ' ' + yr % 100 + '</th><th>' + MES[(mo + 11) % 12].slice(0, 3) + '</th><th>' + MES[mo].slice(0, 3) + ' ' + (yr - 1) % 100 + '</th></tr>' + ks.map(r => '<tr><td>' + esc(r.name) + '</td><td><b>' + c(a.byKey[r.key]) + '</b></td><td>' + c(p.byKey[r.key]) + '</td><td>' + c(y.byKey[r.key]) + '</td></tr>').join('') + '</table></div>';
    const ya = C.sumMonths(M, yr, mo), yb = C.sumMonths(M, yr - 1, mo), y0 = Math.min(...Object.keys(M).map(k => +k.slice(0, 4))), yrs = []; for (let k = Math.max(y0, yr - 5); k <= +today.slice(0, 4); k++) yrs.push(k);
    h += '<h2>Año a año</h2><div class="card"><div class="mut">De enero a ' + MES[mo] + '</div><div>' + yr + ': <b>' + eur(ya) + '</b> · ' + (yr - 1) + ': <b>' + eur(yb) + '</b></div><div class="sm">' + delta(ya, yb) + '</div>' + bars(yrs.map(String), [{ name: 'Total', color: '#3987e5', vals: yrs.map(k => C.sumMonths(M, k, 11)) }], 'tip', 'Total por año') + '</div>';
    const pc = R.map(C.priceChange).filter(x => x && Math.abs(x.pct) >= 2).sort((u, v) => v.pct - u.pct);
    if (pc.length) h += '<h2>Qué ha subido o bajado</h2><div class="card"><p class="mut sm">Último recibo frente al de hace un año.</p>' + pc.map(x => row(x.r, eur(x.from) + ' → ' + eur(x.to), '<span class="' + (x.diff > 0 ? 'up">▲ ' : 'down">▼ ') + Math.abs(x.pct).toFixed(0) + ' %</span>')).join('') + '</div>';
    return h;
  }
  function vAjus() {
    const perm = 'Notification' in window ? Notification.permission : 'no', lead = C.leadOf({ conf: {} }, cfg());
    return '<h1>Ajustes</h1><h2>Avisos</h2><div class="card"><label style="margin:0">Avisarme con antelación<select id="lead">' + [0, 1, 2, 3, 5, 7, 15, 30].map(n => '<option value="' + n + '"' + (n === lead ? ' selected' : '') + '>' + (n ? plur(n, 'día', 'días') + ' antes' : 'El mismo día') + '</option>').join('') + '</select></label>' +
      '<button class="btn pri wide" data-act="ics">📅 Pasar los avisos al calendario</button><p class="mut sm">Es la forma segura: el calendario del móvil avisa aunque esta app esté cerrada. Si cambian fechas o importes, borra los anteriores y vuelve a pasarlos.</p>' +
      (perm === 'granted' ? '<p>✅ Notificaciones activadas</p>' : perm === 'default' ? '<button class="btn wide" data-act="perm">🔔 Activar notificaciones</button>' : '<p class="mut">Las notificaciones están bloqueadas o este navegador no las permite.</p>') +
      '<p class="mut sm">Las notificaciones salen al abrir la app. En Android con Chrome y la app instalada también pueden salir en segundo plano, pero el móvil decide cuándo.</p></div>' +
      '<h2>Datos de GASTOS</h2><div class="card"><p style="margin-top:0">' + plur(nTx, 'movimiento leído', 'movimientos leídos') + ', ' + plur(R.length, 'recibo', 'recibos') + '.</p><p class="mut sm">' + esc(cloudMsg || (Store.hasCloud() ? 'Nube conectada.' : 'Sin nube: uso lo guardado en este móvil.')) + '</p><div class="btns"><button class="btn" data-act="cats">🏷️ Categorías incluidas</button><button class="btn" data-act="sync">🔄 Actualizar</button><button class="btn" data-act="cloud">☁️ Conexión</button><button class="btn" data-act="import">📥 Importar archivo</button></div><p class="mut sm">Lo que apuntes en GASTOS aparece solo al abrir esta app o volver a ella. Con «Actualizar» lo fuerzas.</p><p class="mut sm">Esta app solo lee GASTOS: no cambia ni borra ningún movimiento.</p></div>' +
      '<h2>Pasar a Mi Central</h2><div class="card"><button class="btn pri wide" data-act="export">📤 Exportar</button><p class="mut sm">Guarda un archivo con los recibos que añadiste a mano, los pagos que marcaste, tus notas y tus documentos. En Mi Central: Ajustes → Traer mis datos.</p><p class="mut sm">No lleva tu token. Los movimientos de GASTOS se exportan desde GASTOS.</p></div>';
  }
  function render() {
    $('view').innerHTML = { prox: vProx, lista: vLista, comp: vComp, ajus: vAjus }[tab]();
    document.querySelectorAll('#nav button').forEach(b => { const on = b.dataset.id === tab; b.classList.toggle('on', on); b.toggleAttribute('aria-current', on); });
  }

  // ---------- Hojas ----------
  function sheet(title, html) { $('sheetBody').innerHTML = '<div class="top"><h1>' + esc(title) + '</h1><button class="x" data-act="close" aria-label="Cerrar">✕</button></div>' + html; if (!$('sheet').open) $('sheet').showModal(); $('sheet').scrollTop = 0; }
  const close = () => { cur = null; $('sheet').close(); };
  async function detail(key) {
    const r = byKey(key); if (!r) return close(); cur = key;
    const docs = await Store.docs(key), o = r.conf, d = ag.upcoming.find(x => x.r === r), occ = r.occ.slice(-12), y = +today.slice(0, 4), pc = C.priceChange(r);
    if (cur !== key) return;
    let h = '<div class="mut">' + C.TYPES[r.type].icon + ' ' + C.TYPES[r.type].name + ' · ' + (r.ended ? 'Terminado o sin periodo fijo' : C.PERIODS[r.period]) + '</div>';
    if (d) h += '<div class="card" style="margin-top:12px"><div class="mut">Próximo cargo</div><div class="big">~' + eur(d.amount) + '</div><div>' + fd(d.date) + ' · ' + inDays(d.date) + '</div><div class="btns"><button class="btn" data-act="ics1">📅 Al calendario</button><button class="btn" data-act="paid1">✓ Ya está pagado</button></div></div>';
    h += '<div class="btns"><button class="btn" data-act="edit">✏️ Editar</button><button class="btn" data-act="doc">📎 Añadir documento</button></div>';
    const info = [['Compañía', o.company], ['Nº póliza / contrato', o.ref], ['Teléfono', o.phone], ['Notas', o.notes]].filter(x => x[1]);
    if (info.length) h += '<h2>Datos</h2><div class="card">' + info.map(x => '<div><span class="mut">' + x[0] + ':</span> ' + esc(x[1]) + '</div>').join('') + '</div>';
    viewed = docList([r], docs);
    if (viewed.length) h += '<h2>Documentos (' + viewed.length + ')</h2><div class="card">' + docRows(viewed.slice(0, 6), true) + '</div>' + (viewed.length > 6 ? '<details><summary>Ver ' + plur(viewed.length - 6, 'documento más', 'documentos más') + '</summary><div class="card">' + docRows(viewed.slice(6), true, 6) + '</div></details>' : '');
    if (occ.length) h += '<h2>Últimos pagos</h2><div class="card">' + (pc ? '<div class="sm">Frente a hace un año: ' + delta(pc.to, pc.from) + '</div>' : '') + bars(occ.map(x => String(x.i % 12 + 1) + (occ.length < 8 ? '/' + Math.floor(x.i / 12) % 100 : '')), [{ name: 'Importe', color: C.TYPES[r.type].color, vals: occ.map(x => x.amount) }], 'tip', 'Importe por mes de pago') + '<table><tr><th>Año</th><th>Total</th></tr>' + [y, y - 1, y - 2, y - 3, y - 4].map(k => [k, C.sumMonths(M, k, 11, r.key)]).filter(x => x[1]).map(x => '<tr><td>' + x[0] + '</td><td>' + eur(x[1]) + '</td></tr>').join('') + '</table></div>';
    if (r.txs.length) h += '<details><summary>Todos los movimientos (' + r.txs.length + ')</summary><div class="card">' + r.txs.map(t => { const a = C.signed(t); return '<div class="row"><span class="tx"><b>' + fd(t.date) + '</b><span class="mut">' + esc(t.description) + (links(t).length ? ' 📎' : '') + '</span></span><span class="am ' + (a < 0 ? 'down' : '') + '">' + eur(a) + '</span></div>'; }).join('') + '</div></details>';
    sheet(r.name, h);
  }
  // ---------- Documentos ----------
  function docList(rs, own) {
    const l = own.map(x => ({ title: x.name, sub: 'Guardado en este móvil', date: x.date, doc: x, key: x.key }));
    rs.forEach(r => r.txs.forEach(t => links(t).forEach(u => l.push({ title: r.name, sub: eur(C.signed(t)) + (t.description ? ' · ' + t.description.slice(0, 60) : ''), date: t.date, url: u, key: r.key }))));
    return l.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  }
  const docRows = (l, del, from) => l.map((x, i) => '<div class="row"><button class="row" style="padding:0;border:0" data-act="view" data-id="' + (i + (from || 0)) + '"><span class="ic">' + (x.url ? isImg(x.url) ? '🖼️' : '📄' : /^image/.test(x.doc.type || x.doc.blob.type) ? '🖼️' : '📄') + '</span><span class="tx"><b>' + esc(x.doc || !del ? x.title : fd(x.date)) + '</b><span class="mut">' + (x.doc || !del ? fd(x.date) + ' · ' : '') + esc(x.sub) + '</span></span></button>' + (x.doc && del ? '<button class="btn bad" data-act="docdel" data-id="' + esc(x.doc.id) + '" aria-label="Borrar documento">🗑️</button>' : '') + '</div>').join('');
  async function allDocs() {
    cur = null; const own = (await Store.docs()).filter(d => byKey(d.key)).map(d => Object.assign({}, d, { name: byKey(d.key).name + ' · ' + d.name }));
    viewed = docList(R, own);
    let y = '', h = ''; viewed.forEach((x, i) => { if (x.date.slice(0, 4) !== y) { h += (y ? '</div>' : '') + '<h2>' + (y = x.date.slice(0, 4)) + '</h2><div class="card">'; } h += docRows([x], false, i); });
    sheet('Documentos', viewed.length ? h + '</div>' : '<p class="mut">Aún no hay documentos. Se ven aquí las fotos y archivos que añadas en GASTOS, y los que adjuntes desde cada recibo.</p>');
  }
  function view(i) {
    const x = viewed[i]; if (!x) return; back = cur;
    if (blobUrl) URL.revokeObjectURL(blobUrl); blobUrl = null;
    let u = x.url, img = u && isImg(u);
    if (x.doc) { u = blobUrl = URL.createObjectURL(x.doc.blob); img = /^image/.test(x.doc.blob.type); }
    else if (/^data:/.test(u)) { const b = atob(u.slice(u.indexOf(',') + 1)); u = blobUrl = URL.createObjectURL(new Blob([Uint8Array.from(b, c => c.charCodeAt(0))], { type: u.slice(5, u.indexOf(';')) })); }
    const dr = x.url && driveId(x.url);
    sheet(x.title, '<div class="mut">' + fd(x.date) + ' · ' + esc(x.sub) + '</div><div class="btns"><button class="btn" data-act="viewback">‹ Volver</button><a class="btn pri" href="' + esc(u) + '" target="_blank" rel="noopener noreferrer">Abrir a pantalla completa</a></div>' +
      (img ? '<img class="doc" alt="' + esc(x.title) + '" src="' + esc(u) + '">' : dr ? '<iframe class="doc" title="' + esc(x.title) + '" src="https://drive.google.com/file/d/' + esc(dr) + '/preview"></iframe><p class="mut sm">Si Google Drive no lo muestra aquí, ábrelo a pantalla completa con tu cuenta.</p>' : '<p class="mut">Pulsa «Abrir a pantalla completa» para ver este archivo.</p>'));
    const im = document.querySelector('img.doc'); if (im) im.addEventListener('error', () => { const p = document.createElement('p'); p.className = 'mut'; p.textContent = 'No se pudo cargar la imagen. Comprueba la conexión o ábrela a pantalla completa.'; im.replaceWith(p); });
  }
  function form(r) {
    const o = r ? r.conf : {}, man = !r || r.manual, d = r && ag.upcoming.find(x => x.r === r), per = r ? r.period : 1;
    const f = (id, l, v, x) => '<label>' + l + '<input id="f_' + id + '" value="' + esc(v == null ? '' : v) + '" ' + (x || '') + '></label>';
    const auto = !man;
    sheet(r ? 'Editar' : 'Nuevo recibo', (auto ? '<p class="mut">Lo que dejes vacío se calcula solo con tus pagos.</p>' : '') +
      f('name', 'Nombre', auto ? o.name : r && r.name, 'placeholder="' + esc(auto ? r.name : 'Seguro del coche') + '"') +
      '<label>Tipo<select id="f_type">' + Object.keys(C.TYPES).map(t => '<option value="' + t + '"' + (r && r.type === t ? ' selected' : '') + '>' + C.TYPES[t].name + '</option>').join('') + '</select></label>' +
      '<label>Cada cuánto<select id="f_period">' + (auto ? '<option value="">Automático (' + (r.auto ? C.PERIODS[r.auto].toLowerCase() : 'sin patrón') + ')</option>' : '') + Object.keys(C.PERIODS).map(p => '<option value="' + p + '"' + ((auto ? o.period : per) === +p ? ' selected' : '') + '>' + C.PERIODS[p] + '</option>').join('') + '</select></label>' +
      f('nextDate', 'Próximo cargo o vencimiento' + (auto && d && !o.nextDate ? ' (previsto: ' + fd(d.date) + ')' : ''), o.nextDate, 'type="date"') + f('amount', 'Importe previsto (€)', o.amount == null ? '' : String(o.amount).replace('.', ','), 'inputmode="decimal"' + (d ? ' placeholder="' + eur(d.amount) + '"' : '')) +
      f('lead', 'Días de antelación del aviso', o.lead, 'type="number" min="0" max="90" placeholder="' + C.leadOf({ conf: {} }, cfg()) + '"') +
      '<label>Estado<select id="f_status">' + [['', auto ? 'Automático' : 'Activo'], ...(auto ? [['on', 'Activo']] : []), ['fin', 'Terminado']].map(x => '<option value="' + x[0] + '"' + ((o.status || '') === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select></label>' +
      f('company', 'Compañía', o.company) + f('ref', 'Nº de póliza o contrato', o.ref) + f('phone', 'Teléfono', o.phone, 'type="tel"') + '<label>Notas<textarea id="f_notes" rows="3">' + esc(o.notes) + '</textarea></label>' +
      '<button class="btn pri wide" data-act="save">Guardar</button>' + (r ? '<button class="btn bad wide" data-act="remove">' + (man ? '🗑️ Borrar este recibo' : 'Quitar de esta app') + '</button>' : ''));
  }
  const num = s => { s = String(s).trim().replace(/[€\s]/g, ''); if (!s) return null; if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.'); const n = Number(s); return isFinite(n) && n >= 0 ? C.r2(n) : NaN; };
  async function save() {
    const v = id => $('f_' + id).value.trim(), r = cur && byKey(cur), man = !r || r.manual, o = Object.assign({}, r ? r.conf : {});
    const amount = num(v('amount')), lead = v('lead') === '' ? null : Math.min(90, Math.max(0, parseInt(v('lead'), 10) || 0));
    if (Number.isNaN(amount)) return toast('El importe no es válido');
    if (man && (!v('name') || !v('nextDate') || amount == null)) return toast('Pon nombre, fecha e importe');
    if (!man && +v('period') === 0 && v('period') !== '' && !v('nextDate')) return toast('Pon la fecha del cargo');
    Object.assign(o, { name: v('name') || null, period: v('period') === '' ? null : +v('period'), nextDate: v('nextDate') || null, amount, lead, status: v('status') || null, company: v('company'), ref: v('ref'), phone: v('phone'), notes: v('notes') });
    if (man || v('type') !== C.typeOf(r.cat, r.sub)) o.type = v('type'); else delete o.type;
    const key = r ? r.key : 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    Store.put(man ? 'manual' : 'items', key, o); await reload(); toast('Guardado'); detail(key);
  }
  function cats() {
    const base = R.filter(r => !r.manual).map(r => ({ key: r.key, label: r.name, on: true })), off = Object.keys(cfg().items).filter(k => cfg().items[k].include === false).map(k => ({ key: k, label: k.replace('|', ' · '), on: false }));
    const box = x => '<label class="chk"><input type="checkbox" data-cat="' + esc(x.key) + '"' + (x.on ? ' checked' : '') + '><span>' + esc(x.label) + (x.info ? '<br><span class="mut">' + x.info + '</span>' : '') + '</span></label>';
    sheet('Categorías incluidas', (S.length ? '<h2>Propuestas de otras categorías</h2><div class="card">' + S.map(s => box({ key: s.key, label: s.cat + ' · ' + s.sub, info: plur(s.n, 'pago', 'pagos') + ', último ' + fd(s.last) })).join('') + '</div>' : '') + '<h2>Incluidas</h2><div class="card">' + base.concat(off).map(box).join('') + '</div><button class="btn pri wide" data-act="catsave">Guardar</button>');
  }
  function cloud() {
    sheet('Conexión con GASTOS', '<p class="mut">Usa el mismo token y Gist ID que en GASTOS (Menú → Configurar token). Se guardan solo en este móvil. Los movimientos solo se leen; los ajustes de esta app se guardan en un archivo aparte del mismo Gist.</p><label>Token de GitHub<input id="c_token" type="password" autocomplete="off" value="' + esc(localStorage.getItem('nexus_token')) + '"></label><label>Gist ID<input id="c_gist" autocomplete="off" value="' + esc(localStorage.getItem('nexus_gist_id')) + '"></label><button class="btn pri wide" data-act="cloudsave">Guardar y conectar</button>');
  }
  async function sync(loud) {
    if (!Store.hasCloud()) { if (loud) { await reload(); toast('Datos del móvil actualizados'); } return; }
    try { await Store.sync(); cloudMsg = 'Nube actualizada a las ' + new Date().toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) + '.'; if (loud) toast('Actualizado'); }
    catch (e) { cloudMsg = 'No se pudo leer la nube: ' + e.message + '. Uso los datos guardados.'; if (loud) toast(cloudMsg); }
    await reload();
  }
  function saveFile(blob, name) {
    const u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  function download(list) {
    if (!list.length) return toast('No hay cargos previstos');
    const txt = C.ics(list, cfg(), new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z');
    saveFile(new Blob([txt], { type: 'text/calendar' }), list.length > 1 ? 'mis-recibos.ics' : 'recibo.ics');
    toast('Abre el archivo descargado para añadirlo al calendario');
  }
  const firsts = () => { const s = new Set(); return ag.upcoming.filter(d => !s.has(d.r.key) && s.add(d.r.key)); };
  function pay(list) { list.forEach(d => Store.put('marks', d.id, d.r.manual ? { amount: d.amount, date: d.date } : {})); }

  // ---------- Acciones ----------
  const act = {
    tab: id => { tab = id; render(); scrollTo(0, 0); }, open: detail, close, tip: (id, el) => toast(el.dataset.tip),
    mon: id => { const n = sel + +id; if (n > C.mi(today) || !Object.keys(M).some(k => k <= C.ym(n))) return; sel = n; render(); },
    pick: (id, el) => { const n = Math.floor(sel / 12) * 12 + +id; toast(el.dataset.tip); if (n <= C.mi(today)) { sel = n; render(); } },
    new: () => { cur = null; form(null); }, edit: () => form(byKey(cur)), save, cats, cloud, sync: () => sync(true),
    paid: async id => { const l = ag.late.find(x => x.r.key === id); if (l) pay(l.list); await reload(); toast('Marcado como pagado'); },
    paid1: async () => { const k = cur, d = ag.upcoming.find(x => x.r.key === k); if (d) pay([d]); await reload(); toast('Marcado como pagado'); detail(k); },
    remove: async () => { const r = byKey(cur); if (!r || !confirm(r.manual ? '¿Borrar «' + r.name + '»?' : '¿Quitar «' + r.name + '» de esta app? En GASTOS no se borra nada.')) return; if (r.manual) Store.put('manual', r.key, { del: true }); else Store.put('items', r.key, Object.assign({}, r.conf, { include: false })); close(); await reload(); },
    sugno: () => { Store.put('settings', null, { sugOk: true }); render(); },
    catsave: async () => {
      const inc = new Set(R.map(r => r.key));
      document.querySelectorAll('[data-cat]').forEach(b => { if (b.checked !== inc.has(b.dataset.cat)) Store.put('items', b.dataset.cat, Object.assign({}, cfg().items[b.dataset.cat], { include: b.checked })); });
      Store.put('settings', null, { sugOk: true }); close(); await reload(); toast('Categorías guardadas');
    },
    cloudsave: async () => { const t = $('c_token').value.trim(), g = $('c_gist').value.trim(); if (!t || !g) return toast('Completa los dos campos'); Store.setCloud(t, g); close(); toast('Conectando…'); await sync(true); },
    import: () => $('fileJson').click(), doc: () => $('fileDoc').click(),
    export: async () => { const x = await Store.exportFile(today, k => (byKey(k) || {}).name || ''); saveFile(x.blob, 'mis-recibos_' + today + '.json'); toast(x.docs ? 'Exportado, con ' + plur(x.docs, 'documento', 'documentos') : 'Exportado'); },
    docs: allDocs, view, viewback: () => back ? detail(back) : allDocs(),
    docdel: async id => { if (confirm('¿Borrar este documento?')) { await Store.delDoc(id); detail(cur); } },
    ics: () => download(firsts()), ics1: () => download(firsts().filter(d => d.r.key === cur)),
    perm: async () => {
      if (await Notification.requestPermission() === 'granted') { await periodic(); await plan(); toast('Notificaciones activadas'); } render();
    }
  };
  async function periodic() { try { const g = await navigator.serviceWorker.ready; if (g.periodicSync) await g.periodicSync.register('recibos', { minInterval: 12 * 36e5 }); } catch (e) { console.log('Segundo plano no disponible:', e.message); } }
  const run = el => Promise.resolve(act[el.dataset.act](el.dataset.id, el)).catch(e => toast('Error: ' + e.message));
  document.addEventListener('click', e => { const el = e.target.closest('[data-act]'); if (el) run(el); else if (e.target === $('sheet')) close(); });
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.hit')) { e.preventDefault(); run(e.target); } });
  document.addEventListener('change', async e => {
    if (e.target.id === 'lead') { Store.put('settings', null, { lead: +e.target.value }); await reload(); toast('Guardado'); }
    const f = e.target.files && e.target.files[0]; if (!f) return; const id = e.target.id;
    try {
      if (id === 'fileJson') { const n = await Store.importFile(f); sel = null; await reload(); toast(plur(n, 'movimiento importado', 'movimientos importados')); }
      if (id === 'fileDoc' && cur) {
        if (!/^image\/(jpeg|png|webp|heic|heif|gif)$|^application\/pdf$/.test(f.type)) throw new Error('solo fotos o PDF');
        await Store.addDoc({ id: Date.now().toString(36), key: cur, name: f.name, date: today, blob: f }); if (navigator.storage && navigator.storage.persist) navigator.storage.persist(); toast('Documento guardado'); detail(cur);
      }
    } catch (x) { toast('No se pudo leer: ' + x.message); }
    e.target.value = '';
  });
  // GASTOS abierta en otra pestaña o ventana: lo nuevo aparece al momento
  let storeT; window.addEventListener('storage', e => { if (e.key !== 'nexus_transactions' && e.key !== 'nexus_deleted_ids') return; clearTimeout(storeT); storeT = setTimeout(reload, 400); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(false).then(() => { if (!Store.hasCloud()) return reload(); }); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => { if ('Notification' in window && Notification.permission === 'granted') periodic(); }).catch(e => console.log('SW:', e));
  reload().then(() => sync(false)).catch(e => { $('view').textContent = 'No se pudo abrir: ' + e.message; });
})();
