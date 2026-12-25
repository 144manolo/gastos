/* reminders.js — Recordatorios y Medicación (junto a la Lista de la compra) · Contabilidad MFB v2
 * El 🔔 abre la lista de la compra de siempre; arriba hay tres pestañas: Compra · Recordatorios · Medicación.
 * Avisos: sin servidor no hay avisos con la app cerrada. Aquí: contador en el 🔔, aviso al abrir y, si
 * concedes permiso, notificación mientras la app está abierta; y "📅 Al calendario" para tener alarma real. */
const REM_KEY = 'mfb_rem';
let remTab = 'rem', remShowDone = false, remShowLog = false, remEditing = null, remTimer = null;

function remLoad() { try { const o = JSON.parse(localStorage.getItem(REM_KEY) || '{}'); return { items: o.items || [], meds: o.meds || [], current: o.current || [], doctor: o.doctor || { text: '', u: 0 }, doctorLog: o.doctorLog || [] }; } catch (e) { return { items: [], meds: [], current: [], doctor: { text: '', u: 0 }, doctorLog: [] }; } }
let remData = remLoad();
function remSave(skipCloud) { try { localStorage.setItem(REM_KEY, JSON.stringify(remData)); } catch (e) {} if (!skipCloud && typeof saveToCloud === 'function') saveToCloud(); updateCartBadge(); }
function remState() { return remData; }
// Para "Exportar datos": la medicación actual, la que falta o está pedida y las notas para el médico, sin lo borrado
function remExport() {
  const vivos = k => remData[k].filter(x => !x.del);
  return { current: vivos('current'), meds: vivos('meds'), doctor: remData.doctor, doctorLog: vivos('doctorLog') };
}
// Las fotos son enlaces a Cloudinary. Aquí se descargan, se reducen y se devuelven como { enlace: 'data:image/jpeg;base64,…' },
// para que la copia las lleve dentro. Si alguna falla, se cuenta y en la copia queda su enlace.
async function remExportPhotos(enlaces, avance) {
  const cola = [...new Set(enlaces.filter(u => /^https:\/\//.test(u || '')))], total = cola.length, photos = {};
  let hechas = 0, failed = 0;
  const una = async u => {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 20000);
    try {
      const r = await fetch(u, { signal: corte.signal, cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status);
      const b = await r.blob(); if (!/^image\//.test(b.type)) throw new Error('no es una imagen');
      const f = await remShrink(b, 1000);
      photos[u] = await new Promise((ok, mal) => { const l = new FileReader(); l.onload = () => ok(l.result); l.onerror = () => mal(l.error); l.readAsDataURL(f); });
    } catch (e) { failed++; console.log('Foto fuera de la copia:', e); }
    clearTimeout(reloj); avance(++hechas, total);
  };
  const turno = async () => { while (cola.length) await una(cola.shift()); };
  await Promise.all([turno(), turno(), turno(), turno()]);
  return { photos, failed };
}
function remMerge(remote) {
  if (!remote) return false;
  let ch = false;
  if (remote.doctor && (remote.doctor.u || 0) > (remData.doctor.u || 0)) { remData.doctor = remote.doctor; ch = true; }
  ['items', 'meds', 'current', 'doctorLog'].forEach(k => (remote[k] || []).forEach(r => {
    const i = remData[k].findIndex(x => x.id === r.id);
    if (i < 0) { remData[k].push(r); ch = true; } else if ((r.u || 0) > (remData[k][i].u || 0)) { remData[k][i] = r; ch = true; }
  }));
  if (ch) { remSave(true); if (document.getElementById('remOverlay').classList.contains('active')) remRender(); }
  return ch;
}

// ---------- fechas ----------
const rp2 = n => String(n).padStart(2, '0');
function remToday() { const d = new Date(); return d.getFullYear() + '-' + rp2(d.getMonth() + 1) + '-' + rp2(d.getDate()); }
function remAddDays(ds, n) { const d = new Date(ds + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + rp2(d.getMonth() + 1) + '-' + rp2(d.getDate()); }
function remNext(ds, rep) {
  const d = new Date(ds + 'T12:00:00');
  if (rep === 'week') d.setDate(d.getDate() + 7);
  else if (rep === 'month') { const day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); }
  else if (rep === 'year') { const day = d.getDate(), m = d.getMonth(); d.setDate(1); d.setFullYear(d.getFullYear() + 1); d.setMonth(m); d.setDate(Math.min(day, new Date(d.getFullYear(), m + 1, 0).getDate())); }
  return d.getFullYear() + '-' + rp2(d.getMonth() + 1) + '-' + rp2(d.getDate());
}
function remFmtDate(ds) { const d = new Date(ds + 'T12:00:00'); return ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'][d.getDay()] + ' ' + d.getDate() + ' ' + MONTHS_SHORT[d.getMonth()].toLowerCase() + (d.getFullYear() !== new Date().getFullYear() ? ' ' + d.getFullYear() : ''); }
// 'overdue' | 'today' | 'soon' | 'later' | 'nodate'
function remStatus(it) { if (!it.date) return 'nodate'; const t = remToday(); return it.date < t ? 'overdue' : (it.date === t ? 'today' : 'later'); }
function remCounts() {
  const act = remData.items.filter(i => !i.del && !i.done);
  return { due: act.filter(i => { const s = remStatus(i); return s === 'overdue' || s === 'today'; }).length, meds: remData.meds.filter(m => !m.del && m.status !== 'done').length };
}

// El contador del 🔔 suma compra pendiente + recordatorios de hoy o vencidos + medicación que falta
function updateCartBadge() {
  const badge = document.getElementById('cartBadge'); if (!badge) return;
  const shop = (typeof shoppingList !== 'undefined' ? shoppingList : []).filter(i => !i.done).length;
  const c = remCounts(), n = shop + c.due + c.meds;
  badge.textContent = n; badge.className = n > 0 ? 'cart-badge show' : 'cart-badge';
}

// ---------- apertura ----------
function remTabsHtml(active) {
  const t = (k, ic, l, n) => '<button class="rem-tab' + (active === k ? ' active' : '') + '" onclick="' + (k === 'shop' ? 'remGoShop()' : "remSwitch('" + k + "')") + '">' + ic + ' ' + l + (n ? '<i>' + n + '</i>' : '') + '</button>';
  const c = remCounts(), shop = (typeof shoppingList !== 'undefined' ? shoppingList : []).filter(i => !i.done).length;
  return '<div class="rem-tabs">' + t('shop', '🛒', 'Compra', shop) + t('rem', '📅', 'Recordatorios', c.due) + t('med', '💊', 'Medicación', c.meds) + '</div>';
}
function remGoShop() { closeReminders(); openShoppingModalDirect(); }
function remFromShop(tab) { closeShoppingModal(); openReminders(tab); }
function openReminders(tab) {
  if (tab) remTab = tab;
  document.getElementById('remOverlay').classList.add('active');
  remRender();
}
function closeReminders() { document.getElementById('remOverlay').classList.remove('active'); remCloseSheet(); }
function remSwitch(tab) { remTab = tab; remShowDone = false; remShowLog = false; remRender(); }

// ---------- pintado ----------
function remRender() {
  document.getElementById('remHeadTitle').textContent = remTab === 'med' ? 'MEDICACIÓN' : 'RECORDATORIOS';
  const body = document.getElementById('remBody');
  body.innerHTML = remTabsHtml(remTab) + (remTab === 'med' ? remMedHtml() : remItemsHtml());
  updateCartBadge();
}
function remItemsHtml() {
  const act = remData.items.filter(i => !i.del && !i.done).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999') || (a.time || '').localeCompare(b.time || ''));
  const done = remData.items.filter(i => !i.del && i.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const groups = [['overdue', '⚠️ Vencidos', 'rem-red'], ['today', '📍 Hoy', 'rem-cy'], ['later', '📆 Próximos', ''], ['nodate', '📝 Pendientes sin fecha', '']];
  let h = '';
  if ('Notification' in window && Notification.permission === 'default') h += '<button class="rem-notif" onclick="remAskNotif()">🔔 Activar avisos del móvil (mientras la app esté abierta)</button>';
  h += '<button class="fc-add" onclick="remAdd()">＋ Nuevo recordatorio / cita</button>';
  groups.forEach(([k, title, cls]) => {
    const l = act.filter(i => remStatus(i) === k); if (!l.length) return;
    h += '<div class="fc-sec ' + cls + '"><h4>' + title + ' <span>' + l.length + '</span></h4>' + l.map(remRow).join('') + '</div>';
  });
  if (!act.length) h += '<div class="empty-state"><div class="empty-state-icon">📅</div><div>Nada pendiente</div></div>';
  if (done.length) h += '<div class="fc-sec"><h4 onclick="remShowDone=!remShowDone;remRender()" style="cursor:pointer">✅ Hechos (' + done.length + ') ' + (remShowDone ? '▴' : '▾') + '</h4>' + (remShowDone ? done.slice(0, 60).map(remRow).join('') : '') + '</div>';
  return h;
}
function remRow(it) {
  const st = it.done ? 'done' : remStatus(it), when = it.date ? remFmtDate(it.date) + (it.time ? ' · ' + it.time : '') : '';
  const rep = it.repeat ? ' · 🔁 ' + ({ week: 'cada semana', month: 'cada mes', year: 'cada año' }[it.repeat] || '') : '';
  return '<div class="rem-row ' + st + '"><div class="rem-chk" onclick="remToggle(\'' + it.id + '\')">' + (it.done ? '↩' : '✓') + '</div>' +
    (it.img ? '<img class="rem-thumb" src="' + escapeHtml(it.img) + '" onclick="openImgViewer(this.src)" alt="Imagen">' : '') +
    '<div class="rem-main" onclick="remEdit(\'' + it.id + '\')"><b>' + escapeHtml(it.title) + '</b><small>' + escapeHtml(when) + rep + '</small>' + (it.note ? '<small class="fc-cmt">💬 ' + escapeHtml(it.note) + '</small>' : '') + '</div>' +
    (it.date && !it.done ? '<button class="rem-ico" title="Añadir al calendario del móvil" onclick="remIcs(\'' + it.id + '\')">📅</button>' : '') +
    (it.done ? '<button class="rem-ico" onclick="remDelete(\'' + it.id + '\')">🗑️</button>' : '') + '</div>';
}
function remMedHtml() {
  const act = remData.meds.filter(m => !m.del && m.status !== 'done').sort((a, b) => (a.status === b.status ? (b.addedAt || 0) - (a.addedAt || 0) : (a.status === 'falta' ? -1 : 1)));
  const done = remData.meds.filter(m => !m.del && m.status === 'done').sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  const cur = remData.current.filter(c => !c.del).sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const log = remData.doctorLog.filter(l => !l.del).sort((a, b) => (b.at || 0) - (a.at || 0));
  let h = '<div class="med-cur"><h4>💊 MEDICACIÓN ACTUAL <span>' + cur.length + '</span></h4><p>Lo que te tomas ahora. Toca una para editarla.</p>' +
    (cur.length ? cur.map(remCurRow).join('') : '<div class="med-empty">Aún no has añadido nada</div>') +
    '<button class="fc-add" onclick="remAddCur()">＋ Añadir a mi medicación actual</button></div>';
  h += '<button class="fc-add" onclick="remAdd()">＋ Añadir medicación que me falta</button>';
  h += '<div class="med-doc"><label>📝 Para preguntar al médico</label><textarea id="remDoc" rows="4" placeholder="Escribe aquí dudas, síntomas, cosas que decirle en la próxima cita…" oninput="remDocInput(this.value)">' + escapeHtml(remData.doctor.text || '') + '</textarea>' +
    '<div class="med-doc-btns"><button onclick="remDocArchive()">💾 Guardar en historial y limpiar</button>' + (log.length ? '<button class="sec" onclick="remShowLog=!remShowLog;remRender()">📜 Historial (' + log.length + ') ' + (remShowLog ? '▴' : '▾') + '</button>' : '') + '</div>' +
    (remShowLog && log.length ? log.slice(0, 60).map(l => '<div class="med-log"><small>' + new Date(l.at).toLocaleDateString('es-ES') + '</small><div>' + escapeHtml(l.text).replace(/\n/g, '<br>') + '</div><span><button class="rem-ico" title="Recuperar en la casilla" onclick="remDocRestore(\'' + l.id + '\')">↩️</button><button class="rem-ico" onclick="remDelete(\'' + l.id + '\')">🗑️</button></span></div>').join('') : '') + '</div>';
  if (act.length) h += '<button class="rem-share" onclick="remShareMeds()">📤 Compartir lista para la farmacia / médico</button>';
  h += '<div class="fc-sec"><h4>💊 Me falta o la he pedido <span>' + act.length + '</span></h4><p>Toca ✓ al pedirla y otra vez al tenerla: pasa al historial.</p>' +
    (act.length ? act.map(remMedRow).join('') : '<div class="empty-state"><div class="empty-state-icon">💊</div><div>No te falta nada</div></div>') + '</div>';
  if (done.length) h += '<div class="fc-sec"><h4 onclick="remShowDone=!remShowDone;remRender()" style="cursor:pointer">📜 Historial de medicación (' + done.length + ') ' + (remShowDone ? '▴' : '▾') + '</h4>' +
    (remShowDone ? done.slice(0, 80).map(m => '<div class="rem-row done">' + (m.img ? '<img class="rem-thumb" src="' + escapeHtml(m.img) + '" onclick="openImgViewer(this.src)" alt="Imagen">' : '') + '<div class="rem-main" onclick="remEdit(\'' + m.id + '\')"><b>' + escapeHtml(remMedName(m)) + '</b><small>' + (m.doneAt ? 'tenida el ' + new Date(m.doneAt).toLocaleDateString('es-ES') : '') + '</small>' + (m.note ? '<small class="fc-cmt">💬 ' + escapeHtml(m.note) + '</small>' : '') + '</div><button class="rem-ico" title="Me vuelve a faltar" onclick="remMedAgain(\'' + m.id + '\')">↩️</button><button class="rem-ico" onclick="remDelete(\'' + m.id + '\')">🗑️</button></div>').join('') : '') + '</div>';
  return h;
}
// Nombre con dosis: "Omeprazol · 20 mg"
function remMedName(m) { return m.name + (m.dose ? ' · ' + m.dose : ''); }
function remCurRow(c) {
  const who = [c.why, c.doctor ? '👨‍⚕️ ' + c.doctor : ''].filter(Boolean).join(' · '), old = c.rxEnd && c.rxEnd < remToday();
  return '<div class="med-cur-row">' + (c.img ? '<img class="rem-thumb" src="' + escapeHtml(c.img) + '" onclick="openImgViewer(this.src)" alt="Imagen">' : '') +
    '<div class="rem-main" onclick="remEdit(\'' + c.id + '\')"><b>' + escapeHtml(remMedName(c)) + '</b>' + (c.note ? '<small>' + escapeHtml(c.note) + '</small>' : '') + (who ? '<small>' + escapeHtml(who) + '</small>' : '') +
    (c.rxEnd ? '<small' + (old ? ' class="med-rx-old"' : '') + '>📄 Receta ' + (old ? 'caducada el ' : 'hasta el ') + remFmtDate(c.rxEnd) + '</small>' : '') + (c.extra ? '<small class="fc-cmt">💬 ' + escapeHtml(c.extra) + '</small>' : '') +
    '</div><button class="rem-ico" title="Me falta: añadir a pedir" onclick="remCurNeed(\'' + c.id + '\')">🛒</button></div>';
}
function remMedRow(m) {
  const asked = m.status === 'pedida';
  return '<div class="rem-row ' + (asked ? 'later' : 'overdue') + '"><div class="rem-chk" onclick="remMedStep(\'' + m.id + '\')">' + (asked ? '✓✓' : '✓') + '</div>' +
    (m.img ? '<img class="rem-thumb" src="' + escapeHtml(m.img) + '" onclick="openImgViewer(this.src)" alt="Imagen">' : '') +
    '<div class="rem-main" onclick="remEdit(\'' + m.id + '\')"><b>' + escapeHtml(remMedName(m)) + '</b><small>' + (asked ? '📨 Pedida · toca para marcar que ya la tienes' : '❗ Me falta · toca cuando la pidas') + '</small>' + (m.note ? '<small class="fc-cmt">💬 ' + escapeHtml(m.note) + '</small>' : '') + '</div></div>';
}

// ---------- acciones ----------
const remId = () => 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
function remFind(id) { return remData.items.find(i => i.id === id) || remData.meds.find(m => m.id === id) || remData.current.find(c => c.id === id) || remData.doctorLog.find(l => l.id === id); }
let remDocTimer = null;
function remDocInput(v) { remData.doctor = { text: v, u: Date.now() }; clearTimeout(remDocTimer); remDocTimer = setTimeout(() => remSave(), 700); }
function remDocArchive() {
  const t = (remData.doctor.text || '').trim(); if (!t) { showNotification('La casilla está vacía', true); return; }
  const u = Date.now(); remData.doctorLog.push({ id: remId(), text: t, at: u, u }); remData.doctor = { text: '', u };
  remSave(); remRender(); showNotification('💾 Guardado en el historial');
}
function remDocRestore(id) { const l = remData.doctorLog.find(x => x.id === id); if (!l) return; const cur = (remData.doctor.text || '').trim(); remData.doctor = { text: (cur ? cur + '\n' : '') + l.text, u: Date.now() }; remSave(); remRender(); showNotification('↩️ Recuperada en la casilla'); }
// ¿Está ya esta medicación en "Me falta" o pedida?
function remIsNeeded(c) { const n = remMedName(c).toLowerCase(); return remData.meds.some(m => !m.del && m.status !== 'done' && remMedName(m).toLowerCase() === n); }
function remPushNeed(c) { const u = Date.now(); remData.meds.push({ id: remId(), name: c.name, dose: c.dose || '', note: c.note || '', img: c.img || '', status: 'falta', addedAt: u, u }); }
function remCurNeed(id) {
  const c = remData.current.find(x => x.id === id); if (!c) return;
  if (remIsNeeded(c)) { showNotification('Ya está en "Me falta"'); return; }
  remPushNeed(c); remSave(); remRender(); showNotification('🛒 Añadida a lo que me falta');
}
function remAddCur() { remEditing = { id: null, kind: 'cur' }; remOpenSheet({}); }
function remToggle(id) {
  const it = remData.items.find(i => i.id === id); if (!it) return;
  const u = Date.now();
  if (it.done) { it.done = false; it.u = u; }
  else if (it.repeat && it.date) {
    remData.items.push({ id: remId(), title: it.title, date: it.date, time: it.time, note: it.note, done: true, doneAt: u, u });
    it.date = remNext(it.date, it.repeat); it.u = u; showNotification('✓ Hecho · próximo: ' + remFmtDate(it.date));
  } else { it.done = true; it.doneAt = u; it.u = u; }
  remSave(); remRender();
}
function remMedStep(id) {
  const m = remData.meds.find(x => x.id === id); if (!m) return; const u = Date.now();
  if (m.status === 'falta') { m.status = 'pedida'; showNotification('📨 Marcada como pedida'); }
  else { m.status = 'done'; m.doneAt = u; showNotification('✓ Al historial'); }
  m.u = u; remSave(); remRender();
}
function remMedAgain(id) { const m = remData.meds.find(x => x.id === id); if (!m) return; m.status = 'falta'; m.addedAt = Date.now(); m.u = m.addedAt; remSave(); remRender(); showNotification('↩️ Vuelve a la lista'); }
function remDelete(id) { const x = remFind(id); if (!x || !confirm('¿Eliminar definitivamente?')) return; x.del = true; x.u = Date.now(); remSave(); remRender(); }
function remShareMeds() {
  const txt = 'Medicación que me falta:\n' + remData.meds.filter(m => !m.del && m.status !== 'done').map(m => '• ' + remMedName(m) + (m.note ? ' (' + m.note + ')' : '') + (m.status === 'pedida' ? ' — ya pedida' : '')).join('\n');
  if (navigator.share) navigator.share({ text: txt }).catch(() => {});
  else if (navigator.clipboard) navigator.clipboard.writeText(txt).then(() => showNotification('✓ Lista copiada'));
}

// ---------- hoja de edición ----------
function remAdd() {
  remEditing = { id: null, kind: remTab === 'med' ? 'med' : 'item' };
  remOpenSheet({});
}
function remEdit(id) {
  const x = remFind(id); if (!x) return;
  remEditing = { id, kind: remData.meds.some(m => m.id === id) ? 'med' : (remData.current.some(c => c.id === id) ? 'cur' : 'item') };
  remOpenSheet(x);
}
function remOpenSheet(x) {
  const k = remEditing.kind, med = k !== 'item';
  document.getElementById('remSheetTitle').textContent = (remEditing.id ? 'Editar ' : 'Nueva ') + (k === 'cur' ? 'medicación actual' : (med ? 'medicación que me falta' : 'recordatorio'));
  document.getElementById('remTitle').value = (med ? x.name : x.title) || '';
  document.getElementById('remTitle').placeholder = med ? 'Ej.: Omeprazol' : 'Ej.: Cita dentista';
  document.getElementById('remDoseBox').style.display = med ? 'block' : 'none'; document.getElementById('remDose').value = x.dose || '';
  document.getElementById('remCurBox').style.display = k === 'cur' ? 'flex' : 'none';
  document.getElementById('remWhy').value = x.why || ''; document.getElementById('remDoctor').value = x.doctor || '';
  document.getElementById('remRxEnd').value = x.rxEnd || ''; document.getElementById('remExtra').value = x.extra || '';
  document.getElementById('remNoteLabel').textContent = k === 'cur' ? 'Cómo y cuándo la tomo' : 'Comentario';
  document.getElementById('remNote').value = x.note || '';
  document.getElementById('remNote').placeholder = k === 'cur' ? 'Ej.: 1 en el desayuno' : (med ? 'Ej.: 1 al día, receta del 12/11' : 'Ej.: llevar la tarjeta sanitaria');
  document.getElementById('remDateBox').style.display = med ? 'none' : 'block';
  remImgSeq++; remUploading = false; remPendingImg = x.img || ''; remImgPreview();
  document.getElementById('remDate').value = x.date || '';
  document.getElementById('remTime').value = x.time || '';
  document.getElementById('remRepeat').value = x.repeat || '';
  document.getElementById('remDel').style.display = remEditing.id ? 'block' : 'none';
  remPickInit();
  document.getElementById('remSheet').classList.add('active'); document.querySelector('#remSheet .fc-sheet-in').scrollTop = 0;
  if (!remPick) setTimeout(() => document.getElementById('remTitle').focus(), 120);
}

// Desplegable "Elegir de mi medicación actual" al añadir lo que falta: se marcan una o varias y,
// con "Añadir otra diferente", aparecen los campos para escribir una que no esté en la lista.
let remPick = null; // { ids: Set, other: bool, open: bool } o null si no toca mostrarlo
function remPickInit() {
  const cur = remData.current.filter(c => !c.del);
  remPick = remEditing.kind === 'med' && !remEditing.id && cur.length ? { ids: new Set(), other: false, open: false } : null;
  remPickRender();
}
function remPickRender() {
  document.getElementById('remPickBox').style.display = remPick ? 'block' : 'none';
  document.getElementById('remFields').style.display = !remPick || remPick.other ? 'flex' : 'none';
  if (!remPick) return;
  const n = remPick.ids.size + (remPick.other ? 1 : 0), list = document.getElementById('remPickList'), top = list.scrollTop;
  document.getElementById('remPickBtn').textContent = (n ? '💊 ' + n + (n === 1 ? ' elegida' : ' elegidas') : '💊 Elegir de mi medicación actual') + (remPick.open ? ' ▴' : ' ▾');
  list.className = 'med-pick' + (remPick.open ? ' open' : '');
  list.innerHTML = remData.current.filter(c => !c.del).sort((a, b) => a.name.localeCompare(b.name, 'es')).map(c => {
    const off = remIsNeeded(c), sub = off ? 'Ya está en la lista' : c.note;
    return '<label' + (off ? ' class="off"' : '') + '><input type="checkbox"' + (off ? ' disabled' : '') + (remPick.ids.has(c.id) ? ' checked' : '') + ' onchange="remPickSet(\'' + c.id + '\', this.checked)">' +
      (c.img ? '<img class="rem-thumb" src="' + escapeHtml(c.img) + '" alt="">' : '') + '<span class="rem-main"><b>' + escapeHtml(remMedName(c)) + '</b>' + (sub ? '<small>' + escapeHtml(sub) + '</small>' : '') + '</span></label>';
  }).join('') + '<label><input type="checkbox"' + (remPick.other ? ' checked' : '') + ' onchange="remPickOther(this.checked)"><span class="rem-main"><b>＋ Añadir otra diferente</b></span></label>';
  list.scrollTop = top;
}
function remPickToggle() { remPick.open = !remPick.open; remPickRender(); }
function remPickSet(id, on) { if (on) remPick.ids.add(id); else remPick.ids.delete(id); remPickRender(); }
function remPickOther(on) { remPick.other = on; if (on) remPick.open = false; remPickRender(); if (on) document.getElementById('remTitle').focus(); }

let remPendingImg = '', remUploading = false, remImgSeq = 0;
function remImgPreview() {
  const b = document.getElementById('remImgPrev');
  b.innerHTML = remPendingImg ? '<img src="' + escapeHtml(remPendingImg) + '" onclick="openImgViewer(this.src)"><button type="button" onclick="remPendingImg=\'\';remImgPreview()">✕ Quitar</button>' : '';
  document.getElementById('remImgBtn').textContent = remPendingImg ? '📷 Cambiar imagen' : '📷 Adjuntar imagen (' + (remEditing && remEditing.kind === 'cur' ? 'foto de la caja, receta…' : 'foto de la receta, cita…') + ')';
}
// Reduce la foto (máx. 1600 px, JPEG) antes de subirla a Cloudinary
async function remShrink(file, lado = 1600) {
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, lado / Math.max(bmp.width, bmp.height));
    const cv = document.createElement('canvas'); cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
    cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
    const blob = await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85));
    return blob ? new File([blob], 'imagen.jpg', { type: 'image/jpeg' }) : file;
  } catch (e) { return file; }
}
async function remPickImage(input) {
  const f = input.files && input.files[0]; input.value = ''; if (!f) return;
  const seq = ++remImgSeq; remUploading = true;
  document.getElementById('remImgPrev').innerHTML = '<div class="med-empty">⏳ Subiendo imagen…</div>';
  let url = '';
  try { url = await uploadImageToCloudinary(await remShrink(f)); } catch (e) {}
  if (seq !== remImgSeq) return; // se cerró la hoja o se eligió otra foto mientras subía
  remUploading = false;
  if (url) { remPendingImg = url; showNotification('✓ Imagen lista'); } else showNotification('No se pudo subir la imagen', true);
  remImgPreview();
}
function openImgViewer(src) { document.getElementById('imgViewerImg').src = src; document.getElementById('imgViewerOpen').href = src; document.getElementById('imgViewer').classList.add('active'); }
function closeImgViewer() { document.getElementById('imgViewer').classList.remove('active'); }
function remCloseSheet() { const s = document.getElementById('remSheet'); if (s) s.classList.remove('active'); remEditing = null; remImgSeq++; remUploading = false; }
function remSaveSheet() {
  if (!remEditing) return;
  const title = document.getElementById('remTitle').value.trim(), note = document.getElementById('remNote').value.trim(), u = Date.now();
  const val = id => document.getElementById(id).value.trim(), dose = val('remDose');
  if (remUploading) { showNotification('Espera a que termine de subir la imagen', true); return; }
  if (remPick && !remPick.ids.size && !remPick.other) { showNotification('Elige una medicación o añade otra', true); return; }
  if (!title && !(remPick && !remPick.other)) { showNotification('Escribe un nombre', true); return; }
  if (remEditing.kind === 'cur') {
    const f = { name: title, dose, note, why: val('remWhy'), doctor: val('remDoctor'), rxEnd: val('remRxEnd'), extra: val('remExtra'), img: remPendingImg, u };
    if (remEditing.id) { const c = remData.current.find(x => x.id === remEditing.id); if (c) Object.assign(c, f); }
    else remData.current.push({ id: remId(), ...f });
  } else if (remEditing.kind === 'med') {
    if (remEditing.id) { const m = remData.meds.find(x => x.id === remEditing.id); if (m) Object.assign(m, { name: title, dose, note, img: remPendingImg, u }); }
    else {
      if (remPick) remData.current.filter(c => !c.del && remPick.ids.has(c.id) && !remIsNeeded(c)).forEach(remPushNeed);
      if (!remPick || remPick.other) remPushNeed({ name: title, dose, note, img: remPendingImg });
    }
  } else {
    const date = document.getElementById('remDate').value, time = document.getElementById('remTime').value, repeat = date ? document.getElementById('remRepeat').value : '';
    if (remEditing.id) { const i = remData.items.find(x => x.id === remEditing.id); if (i) Object.assign(i, { title, note, date, time, repeat, img: remPendingImg, u }); }
    else remData.items.push({ id: remId(), title, note, date, time, repeat, img: remPendingImg, done: false, u });
  }
  remSave(); remCloseSheet(); remRender();
}
function remDeleteFromSheet() { const id = remEditing && remEditing.id; if (!id) return; const x = remFind(id); if (!x) return; x.del = true; x.u = Date.now(); remSave(); remCloseSheet(); remRender(); }

// ---------- calendario (.ics con alarma) ----------
function remIcsText(it) {
  const esc = s => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
  const d = it.date.replace(/-/g, ''), now = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  let dt;
  if (it.time) {
    const s = d + 'T' + it.time.replace(':', '') + '00', e = new Date(it.date + 'T' + it.time + ':00'); e.setMinutes(e.getMinutes() + 30);
    const ed = e.getFullYear() + rp2(e.getMonth() + 1) + rp2(e.getDate()) + 'T' + rp2(e.getHours()) + rp2(e.getMinutes()) + '00';
    dt = 'DTSTART:' + s + '\r\nDTEND:' + ed + '\r\n';
  } else dt = 'DTSTART;VALUE=DATE:' + d + '\r\nDTEND;VALUE=DATE:' + remAddDays(it.date, 1).replace(/-/g, '') + '\r\n';
  const rr = it.repeat ? 'RRULE:FREQ=' + { week: 'WEEKLY', month: 'MONTHLY', year: 'YEARLY' }[it.repeat] + '\r\n' : '';
  return 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//Contabilidad MFB//ES\r\nBEGIN:VEVENT\r\nUID:' + it.id + '@mfb\r\nDTSTAMP:' + now + '\r\n' + dt + rr +
    'SUMMARY:' + esc(it.title) + '\r\n' + (it.note ? 'DESCRIPTION:' + esc(it.note) + '\r\n' : '') +
    'BEGIN:VALARM\r\nACTION:DISPLAY\r\nDESCRIPTION:' + esc(it.title) + '\r\nTRIGGER' + (it.time ? ':-PT30M' : ';RELATED=START:PT9H') + '\r\nEND:VALARM\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
}
async function remIcs(id) {
  const it = remData.items.find(i => i.id === id); if (!it || !it.date) return;
  const file = new File([remIcsText(it)], 'recordatorio.ics', { type: 'text/calendar' });
  try { if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: it.title }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  const url = URL.createObjectURL(file), a = document.createElement('a');
  a.href = url; a.download = 'recordatorio.ics'; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1500);
  showNotification('📅 Abre el archivo para añadirlo a tu calendario');
}

// ---------- avisos ----------
function remAskNotif() { Notification.requestPermission().then(() => { remRender(); remCheckDue(); }); }
function remNotify(title, body) {
  showNotification('🔔 ' + title + (body ? ' · ' + body : ''));
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) navigator.serviceWorker.getRegistration().then(r => { if (r) r.showNotification(title, { body: body || '', icon: '/gastos/icons/icon-192.png', tag: 'mfb-rem' }); else new Notification(title, { body: body || '' }); });
      else new Notification(title, { body: body || '' });
    }
  } catch (e) {}
}
function remCheckDue() {
  let seen; try { seen = JSON.parse(localStorage.getItem('mfb_rem_seen') || '{}'); } catch (e) { seen = {}; }
  const now = new Date(), t = remToday(), hhmm = rp2(now.getHours()) + ':' + rp2(now.getMinutes());
  remData.items.filter(i => !i.del && !i.done && i.date).forEach(i => {
    const due = i.date < t || (i.date === t && (!i.time || i.time <= hhmm)), key = i.id + '@' + i.date + (i.time || '');
    if (due && !seen[key]) { seen[key] = Date.now(); remNotify(i.title, i.date < t ? 'vencido (' + remFmtDate(i.date) + ')' : (i.time ? 'hoy a las ' + i.time : 'para hoy')); }
  });
  const keys = Object.keys(seen); if (keys.length > 300) keys.sort((a, b) => seen[a] - seen[b]).slice(0, keys.length - 200).forEach(k => delete seen[k]);
  try { localStorage.setItem('mfb_rem_seen', JSON.stringify(seen)); } catch (e) {}
  updateCartBadge();
}
document.addEventListener('DOMContentLoaded', () => { setTimeout(remCheckDue, 2500); remTimer = setInterval(remCheckDue, 60000); updateCartBadge(); });
