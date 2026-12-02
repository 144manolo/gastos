/* forecast.js — pantalla "Previsión de gastos" · Contabilidad MFB v2 (sustituye a Patrones e Insights) */
const FC_KEY = 'mfb_fc';
let fcMonth = null, fcView = { items: [], res: null }, fcShowHidden = false, fcEditing = null;

function fcLoad() { try { const o = JSON.parse(localStorage.getItem(FC_KEY) || '{}'); return { notes: o.notes || {}, manual: o.manual || [] }; } catch (e) { return { notes: {}, manual: [] }; } }
let fcData = fcLoad();
function fcSave(skipCloud) { try { localStorage.setItem(FC_KEY, JSON.stringify(fcData)); } catch (e) {} if (!skipCloud && typeof saveToCloud === 'function') saveToCloud(); }
function fcState() { return fcData; }
// Fusión con la nube: gana lo más reciente (campo u) por entrada
function fcMerge(remote) {
  if (!remote) return false;
  let ch = false;
  Object.keys(remote.notes || {}).forEach(k => { const r = remote.notes[k], l = fcData.notes[k]; if (!l || (r.u || 0) > (l.u || 0)) { fcData.notes[k] = r; ch = true; } });
  (remote.manual || []).forEach(r => { const i = fcData.manual.findIndex(x => x.id === r.id); if (i < 0) { fcData.manual.push(r); ch = true; } else if ((r.u || 0) > (fcData.manual[i].u || 0)) { fcData.manual[i] = r; ch = true; } });
  if (ch) fcSave(true);
  return ch;
}

function openForecast() {
  const n = new Date();
  if (!fcMonth) fcMonth = { y: n.getFullYear(), m: n.getMonth() };
  document.getElementById('fcOverlay').classList.add('active');
  fcRender();
}
function closeForecast() { document.getElementById('fcOverlay').classList.remove('active'); fcCloseSheet(); }
function fcStep(d) { let i = fcMonth.y * 12 + fcMonth.m + d; fcMonth = { y: Math.floor(i / 12), m: i % 12 }; fcShowHidden = false; fcRender(); }
function fcNow() { const n = new Date(); fcMonth = { y: n.getFullYear(), m: n.getMonth() }; fcRender(); }

const FC_SECTIONS = [
  ['fixed', '📌 Fijos de cada mes', 'Salen todos los meses casi con el mismo importe'],
  ['variable', '🔁 Habituales que cambian', 'Salen todos los meses; estimo con la mediana de los últimos 6'],
  ['annual', null, 'Han salido en este mismo mes en años anteriores'],
  ['periodic', '🗓️ Cada pocos meses', 'Les toca este mes por su ritmo (cada 2, 3 o 6 meses)']
];
// '2025' → '2025'; '2026-06' → 'jun 26'
function fcLabel(l) { return l.length === 4 ? l : MONTHS_SHORT[Number(l.slice(5, 7)) - 1].toLowerCase() + ' ' + l.slice(2, 4); }
function fcId(it) { return fcMonthKey() + '|' + it.key; }
function fcMonthKey() { return fcMonth.y + '-' + String(fcMonth.m + 1).padStart(2, '0'); }
function fcPlanned(it) { const n = fcData.notes[fcId(it)]; return n && n.amount > 0 ? n.amount : it.est; }

function fcRender() {
  const res = ForecastCalc.compute(getAllTransactions(), fcMonth.y, fcMonth.m);
  fcView.res = res; fcView.items = res.items;
  const ym = res.ym, now = new Date(), isCur = fcMonth.y === now.getFullYear() && fcMonth.m === now.getMonth();
  const manual = fcData.manual.filter(x => x.ym === ym && !x.del);
  let planned = 0, spent = 0, pending = 0;
  const shown = [], hidden = [];
  res.items.forEach((it, i) => {
    const n = fcData.notes[fcId(it)] || {};
    if (n.ignore) { hidden.push(i); return; }
    const p = fcPlanned(it); planned += p; spent += Math.min(it.actual, p * 1.5); pending += Math.max(p - it.actual, 0); shown.push(i);
  });
  manual.forEach(x => { planned += x.amount; pending += x.amount; });
  const head = '<div class="fc-month"><button onclick="fcStep(-1)" aria-label="Mes anterior">◀</button><div onclick="fcNow()" title="Ir al mes actual"><b>' + MONTHS[fcMonth.m] + ' ' + fcMonth.y + '</b><small>' + (isCur ? 'mes actual' : 'toca para ir a hoy') + '</small></div><button onclick="fcStep(1)" aria-label="Mes siguiente">▶</button></div>';
  const sum = '<div class="fc-sum"><div><span>PREVISTO</span><b>' + fmtEUR(planned) + '</b></div><div><span>YA GASTADO</span><b class="neg">' + fmtEUR(res.actualTotal) + '</b></div><div><span>POR SALIR</span><b class="pos">' + fmtEUR(pending) + '</b></div></div>' +
    '<div class="fc-note">Calculado con todo tu histórico anterior a ' + MONTHS[fcMonth.m] + ' ' + fcMonth.y + '. “Por salir” = lo previsto que aún no ha aparecido en este mes.' + (res.unforeseen > 0 ? ' Fuera de previsión llevas ' + fmtEUR(res.unforeseen) + '.' : '') + '</div>';
  const row = i => {
    const it = res.items[i], n = fcData.notes[fcId(it)] || {}, p = fcPlanned(it);
    const pct = Math.min(100, Math.round(it.actual / p * 100)), st = it.actual >= p * 0.85 ? 'done' : (it.actual > 0 ? 'part' : 'wait');
    const sub = it.sub && it.sub !== it.cat ? it.sub : it.cat, rest = it.sub && it.sub !== it.cat ? it.cat : '';
    const step = it.step ? ' · cada ' + it.step + ' meses' : '';
    return '<div class="fc-row ' + st + '" onclick="fcEdit(' + i + ')"><div class="fc-ic">' + (st === 'done' ? '✓' : (st === 'part' ? '◐' : '○')) + '</div>' +
      '<div class="fc-main"><b>' + escapeHtml(sub) + '</b><small>' + escapeHtml(rest) + escapeHtml(step) + '</small>' +
      '<small class="fc-hist">' + it.history.map(h => fcLabel(h.label) + ': ' + Math.round(h.val)).join(' · ') + '</small>' +
      (n.note ? '<small class="fc-cmt">💬 ' + escapeHtml(n.note) + '</small>' : '') + '</div>' +
      '<div class="fc-amt"><b>' + fmtEUR(p) + (n.amount > 0 ? ' ✎' : '') + '</b><small>' + (it.actual > 0 ? 'real ' + fmtEUR(it.actual) : 'pendiente') + '</small></div>' +
      '<div class="fc-bar"><i style="width:' + pct + '%"></i></div></div>';
  };
  let html = head + sum;
  FC_SECTIONS.forEach(([k, title, desc]) => {
    const idx = shown.filter(i => res.items[i].kind === k);
    if (!idx.length) return;
    const t = title || ('📆 Suelen salir en ' + MONTHS[fcMonth.m]);
    html += '<div class="fc-sec"><h4>' + t + ' <span>' + fmtEUR(idx.reduce((s, i) => s + fcPlanned(res.items[i]), 0)) + '</span></h4><p>' + desc + '</p>' + idx.map(row).join('') + '</div>';
  });
  if (!shown.length && !manual.length) html += '<div class="empty-state"><div class="empty-state-icon">📈</div><div>No hay gastos periódicos detectados para este mes</div></div>';
  html += '<div class="fc-sec"><h4>✍️ Añadidos por ti <span>' + fmtEUR(manual.reduce((s, x) => s + x.amount, 0)) + '</span></h4><p>Previsiones que apuntas tú para ' + MONTHS[fcMonth.m] + '</p>' +
    manual.map(x => '<div class="fc-row wait" onclick="fcEditManual(\'' + x.id + '\')"><div class="fc-ic">✍️</div><div class="fc-main"><b>' + escapeHtml(x.name) + '</b>' + (x.note ? '<small class="fc-cmt">💬 ' + escapeHtml(x.note) + '</small>' : '') + '</div><div class="fc-amt"><b>' + fmtEUR(x.amount) + '</b></div></div>').join('') +
    '<button class="fc-add" onclick="fcAddManual()">＋ Añadir previsión</button></div>';
  if (hidden.length) {
    html += '<div class="fc-sec"><h4 onclick="fcShowHidden=!fcShowHidden;fcRender()" style="cursor:pointer">🙈 Ocultos este mes (' + hidden.length + ') ' + (fcShowHidden ? '▴' : '▾') + '</h4>' + (fcShowHidden ? hidden.map(row).join('') : '') + '</div>';
  }
  document.getElementById('fcBody').innerHTML = html;
}

// ---------- hoja de edición ----------
function fcCloseSheet() { const s = document.getElementById('fcSheet'); if (s) s.classList.remove('active'); fcEditing = null; }
function fcEdit(i) {
  const it = fcView.items[i], n = fcData.notes[fcId(it)] || {};
  fcEditing = { mode: 'item', id: fcId(it) };
  document.getElementById('fcSheetTitle').textContent = (it.sub && it.sub !== it.cat ? it.sub + ' · ' : '') + it.cat;
  document.getElementById('fcName').parentElement.style.display = 'none';
  document.getElementById('fcAmount').value = n.amount > 0 ? n.amount : '';
  document.getElementById('fcAmount').placeholder = 'Calculado: ' + it.est.toFixed(2);
  document.getElementById('fcNote').value = n.note || '';
  document.getElementById('fcIgnoreRow').style.display = 'flex';
  document.getElementById('fcIgnore').checked = !!n.ignore;
  document.getElementById('fcDel').style.display = 'none';
  document.getElementById('fcSheet').classList.add('active');
}
function fcAddManual() {
  fcEditing = { mode: 'manual', id: null };
  document.getElementById('fcSheetTitle').textContent = 'Nueva previsión · ' + MONTHS[fcMonth.m] + ' ' + fcMonth.y;
  document.getElementById('fcName').parentElement.style.display = 'block';
  ['fcName', 'fcAmount', 'fcNote'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('fcAmount').placeholder = 'Importe €';
  document.getElementById('fcIgnoreRow').style.display = 'none';
  document.getElementById('fcDel').style.display = 'none';
  document.getElementById('fcSheet').classList.add('active');
}
function fcEditManual(id) {
  const x = fcData.manual.find(m => m.id === id); if (!x) return;
  fcAddManual(); fcEditing = { mode: 'manual', id };
  document.getElementById('fcSheetTitle').textContent = 'Editar previsión';
  document.getElementById('fcName').value = x.name; document.getElementById('fcAmount').value = x.amount; document.getElementById('fcNote').value = x.note || '';
  document.getElementById('fcDel').style.display = 'block';
}
function fcSaveSheet() {
  if (!fcEditing) return;
  const amt = parseFloat(String(document.getElementById('fcAmount').value).replace(',', '.')) || 0;
  const note = document.getElementById('fcNote').value.trim(), u = Date.now();
  if (fcEditing.mode === 'item') {
    fcData.notes[fcEditing.id] = { note, amount: amt > 0 ? amt : 0, ignore: document.getElementById('fcIgnore').checked, u };
  } else {
    const name = document.getElementById('fcName').value.trim();
    if (!name || !(amt > 0)) { showNotification('Pon un nombre y un importe', true); return; }
    if (fcEditing.id) { const x = fcData.manual.find(m => m.id === fcEditing.id); if (x) Object.assign(x, { name, amount: amt, note, u }); }
    else fcData.manual.push({ id: 'm' + u, ym: fcMonthKey(), name, amount: amt, note, u });
  }
  fcSave(); fcCloseSheet(); fcRender();
}
function fcDeleteManual() {
  const x = fcData.manual.find(m => m.id === (fcEditing && fcEditing.id)); if (!x) return;
  x.del = true; x.u = Date.now(); fcSave(); fcCloseSheet(); fcRender();
}
