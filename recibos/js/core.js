/* core.js — cálculo de recibos: detección, vencimientos, estadísticas y calendario · Mis Recibos
 * Código puro (sin DOM): se usa en la app y se prueba con `node --test recibos/test/*.js`. */
(function (root) {
  'use strict';
  const BASE = 'GASTOS MENSUALES';
  const TYPES = {
    suministros: { name: 'Suministros', icon: '💡', color: '#3987e5' },
    seguros: { name: 'Seguros', icon: '🛡️', color: '#d95926' },
    impuestos: { name: 'Impuestos y tasas', icon: '🏛️', color: '#199e70' },
    vivienda: { name: 'Vivienda y garaje', icon: '🏠', color: '#c98500' },
    cuotas: { name: 'Cuotas y suscripciones', icon: '🔁', color: '#d55181' },
    otros: { name: 'Otros', icon: '📄', color: '#008300' }
  };
  // El orden importa: "SEGURO CASA" es un seguro, no vivienda.
  const RULES = [
    ['seguros', /SEGURO|MAPFRE|POLIZA/],
    ['impuestos', /IMPUEST|TASA|CONTRIBUCION|\bIBI\b|BASURA|AYUNTAMIENTO|\bITV\b|HACIENDA|^MOTO$|CIRCULACION/],
    ['suministros', /\bLUZ\b|ENDESA|AGUA|AQUALIA|\bGAS\b|DIGI|JAZZTEL|MOVISTAR|VODAFONE|ORANGE|INTERNET|TELEFONO/],
    ['vivienda', /COMUNIDAD|PRES?TAMO|HIPOTECA|ALQUILER|GARAJE|PARKING/],
    ['cuotas', /GIMNASIO|NETFLIX|SPOTIFY|\bHBO\b|DISNEY|PRIME|VIVID|ABONO|CSIF|CUOTA|FUTBOL/]
  ];
  // Categorías ajenas a GASTOS MENSUALES que suelen ser recibos y se proponen al usuario
  const SUGGEST = /SEGURO|\bITV\b|IMPUEST|TASA|AYUNTAMIENTO|CSIF|GARAJE|COMUNIDAD/;
  const PERIODS = { 0: 'Una sola vez', 1: 'Mensual', 2: 'Cada 2 meses', 3: 'Trimestral', 6: 'Semestral', 12: 'Anual' };

  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  const pad = n => String(n).padStart(2, '0');
  const r2 = x => Math.round((x + Number.EPSILON) * 100) / 100;
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
  const mode = a => { const c = new Map(); let b = a[0]; a.forEach(x => c.set(x, (c.get(x) || 0) + 1)); c.forEach((n, x) => { if (n > c.get(b)) b = x; }); return b; };
  const mi = d => Number(d.slice(0, 4)) * 12 + Number(d.slice(5, 7)) - 1;       // fecha → índice de mes
  const ym = i => Math.floor(i / 12) + '-' + pad(i % 12 + 1);                   // índice de mes → AAAA-MM
  const dim = i => new Date(Date.UTC(Math.floor(i / 12), i % 12 + 1, 0)).getUTCDate();
  const mkDate = (i, day) => ym(i) + '-' + pad(Math.min(Math.max(1, day), dim(i)));
  const dayNum = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
  const diffDays = (a, b) => Math.round(dayNum(b) - dayNum(a));
  const addDays = (d, n) => new Date((dayNum(d) + n) * 864e5).toISOString().slice(0, 10);
  const keyOf = t => norm(t.category) + '|' + norm(t.subcategory);
  const signed = t => (t.type === 'income' ? -1 : 1) * (Number(t.amount) || 0); // las devoluciones restan
  const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

  function typeOf(cat, sub) {
    const c = norm(cat), s = norm(sub);
    for (const [t, re] of RULES) if (re.test(s)) return t;
    if (c !== norm(BASE)) for (const [t, re] of RULES) if (re.test(c)) return t;
    return 'otros';
  }

  // Pagos agrupados por mes: solo cargos reales (ni devoluciones ni importes a 0)
  function occurrences(txs) {
    const m = new Map();
    txs.forEach(t => {
      const a = signed(t); if (!(a > 0)) return;
      const i = mi(t.date), o = m.get(i) || { i, amount: 0, top: 0, date: t.date };
      o.amount = r2(o.amount + a); if (a > o.top) { o.top = a; o.date = t.date; }
      m.set(i, o);
    });
    return [...m.values()].sort((a, b) => a.i - b.i);
  }

  // Periodicidad en meses, o null si no hay un patrón claro
  function detectPeriod(occ) {
    const last = occ.slice(-9), gaps = last.slice(1).map((o, k) => o.i - last[k].i);
    if (!gaps.length) return null;
    const g = median(gaps), near = (x, p) => Math.abs(x - p) <= (p >= 6 ? 1 : 0);
    const p = [1, 2, 3, 6, 12].find(x => near(g, x));
    if (!p) return null;
    if (gaps.length < 2 && p !== 12) return null;
    return gaps.filter(x => near(x, p)).length >= gaps.length / 2 ? p : null;
  }
  const endAfter = p => p <= 3 ? p * 2 + 1 : p + 3; // meses sin cargos para darlo por terminado
  const coverDays = p => p ? Math.min(p * 15, 60) : 30;

  function estimate(occ, period, targetIdx) {
    if (!occ.length) return 0;
    const last = occ[occ.length - 1];
    if (period !== 1) { // el mayor del último ciclo (ignora pequeños suplementos)
      return Math.max(...occ.filter(o => o.i > last.i - Math.max(1, (period || 1) / 2)).map(o => o.amount));
    }
    const l3 = occ.slice(-3).map(o => o.amount), m = median(l3);
    const spread = (Math.max(...l3) - Math.min(...l3)) / m;
    if (spread <= 0.1) return last.amount;
    const ly = occ.find(o => o.i === targetIdx - 12); // consumo variable: pesa el mismo mes del año pasado
    return r2(ly ? (ly.amount + m) / 2 : m);
  }

  function build(txs, cfg, today) {
    cfg = cfg || {}; const items = cfg.items || {}, groups = new Map(), suggestions = [];
    txs.forEach(t => {
      if (!t || !isDate(t.date)) return;
      const k = keyOf(t); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t);
    });
    const out = [], now = mi(today);
    groups.forEach((list, key) => {
      const o = items[key] || {}, t0 = list[0], base = norm(t0.category) === BASE;
      const inc = o.include == null ? base : o.include;
      if (!inc) {
        if (!base && o.include == null && SUGGEST.test(key) && list.some(t => t.type !== 'income')) suggestions.push({ key, cat: t0.category, sub: t0.subcategory || '', n: list.length, last: list.reduce((m, t) => t.date > m ? t.date : m, '') });
        return;
      }
      list.sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
      const occ = occurrences(list), last = occ[occ.length - 1];
      const auto = detectPeriod(occ), period = o.period != null ? o.period : auto;
      let ended = !last || period == null || (now - last.i > endAfter(period || 12));
      if (o.nextDate && o.nextDate >= addDays(today, -62)) ended = false;
      if (o.status) ended = o.status === 'fin';
      const sub = t0.subcategory || t0.category;
      out.push({ key, manual: false, cat: t0.category, sub, name: o.name || (base ? sub : t0.category + ' · ' + sub), type: o.type || typeOf(t0.category, sub), period, auto, ended, occ, txs: list, last, conf: o });
    });
    Object.keys(cfg.manual || {}).forEach(id => {
      const m = cfg.manual[id]; if (!m || m.del) return;
      const list = Object.keys(cfg.marks || {}).filter(k => k.startsWith(id + '@') && !cfg.marks[k].del && cfg.marks[k].amount != null)
        .map(k => ({ id: k, type: 'expense', amount: cfg.marks[k].amount, date: cfg.marks[k].date, category: 'Manual', subcategory: m.name, description: '' }))
        .sort((a, b) => a.date < b.date ? 1 : -1);
      const occ = occurrences(list);
      out.push({ key: id, manual: true, cat: 'Manual', sub: m.name, name: m.name, type: m.type || 'otros', period: m.period, auto: null, ended: m.status === 'fin', occ, txs: list, last: occ[occ.length - 1], conf: m });
    });
    out.sort((a, b) => a.name.localeCompare(b.name, 'es'));
    suggestions.sort((a, b) => a.last < b.last ? 1 : -1);
    return { receipts: out, suggestions };
  }

  // Vencimientos de un recibo hasta `to`. `paid` = ya hay pago en GASTOS o marcado a mano.
  function dues(r, cfg, to) {
    if (r.ended || r.period == null) return [];
    const p = r.period, marks = (cfg && cfg.marks) || {}, res = [];
    let idx, day;
    if (r.conf.nextDate) { idx = mi(r.conf.nextDate); day = +r.conf.nextDate.slice(8, 10); }
    else {
      if (!r.last) return [];
      const recent = r.occ.slice(-6), days = recent.map(o => +o.date.slice(8, 10));
      day = Math.max(...days) - Math.min(...days) > 20 ? days[days.length - 1] : Math.round(median(days));
      if (!p) return [];
      const phase = mode(recent.map(o => o.i % p).reverse());
      idx = r.last.i + Math.max(1, Math.ceil(p / 2)); while (idx % p !== phase) idx++;
    }
    const end = mi(to);
    for (let n = 0; idx <= end && n < 400; n++, idx += p) {
      const date = mkDate(idx, day); if (date > to) break;
      const id = r.key + '@' + ym(idx), mark = marks[id];
      const covered = r.occ.some(o => Math.abs(diffDays(o.date, date)) < coverDays(p));
      res.push({ id, date, r, paid: covered || !!(mark && !mark.del), amount: r.conf.amount != null ? r.conf.amount : estimate(r.occ, p, idx) });
      if (!p) break;
    }
    return res;
  }

  function agenda(receipts, cfg, today, days) {
    const to = addDays(today, days), upcoming = [], late = [];
    receipts.forEach(r => {
      const pend = dues(r, cfg, to).filter(d => !d.paid);
      pend.filter(d => d.date >= today).forEach(d => upcoming.push(d));
      const l = pend.filter(d => d.date < today); if (l.length) late.push({ r, list: l });
    });
    upcoming.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    late.sort((a, b) => a.list[0].date < b.list[0].date ? 1 : -1);
    return { upcoming, late };
  }

  const leadOf = (r, cfg) => r.conf.lead != null ? r.conf.lead : (cfg.settings && cfg.settings.lead != null ? cfg.settings.lead : 3);

  // Totales netos: { mes: { total, byType, byKey } }
  function monthly(receipts) {
    const M = {};
    receipts.forEach(r => r.txs.forEach(t => {
      const k = t.date.slice(0, 7), a = signed(t), m = M[k] || (M[k] = { total: 0, byType: {}, byKey: {} });
      m.total = r2(m.total + a); m.byType[r.type] = r2((m.byType[r.type] || 0) + a); m.byKey[r.key] = r2((m.byKey[r.key] || 0) + a);
    }));
    return M;
  }
  const sumMonths = (M, year, upto, key) => { let s = 0; for (let m = 0; m <= upto; m++) { const x = M[ym(year * 12 + m)]; if (x) s += key ? (x.byKey[key] || 0) : x.total; } return r2(s); };

  // Último importe frente al pago más parecido de hace un año
  function priceChange(r) {
    if (!r.last || r.ended) return null;
    const prev = r.occ.filter(o => Math.abs(r.last.i - o.i - 12) <= 1).sort((a, b) => Math.abs(r.last.i - a.i - 12) - Math.abs(r.last.i - b.i - 12))[0];
    if (!prev) return null;
    const diff = r2(r.last.amount - prev.amount);
    return { r, from: prev.amount, to: r.last.amount, diff, pct: diff / prev.amount * 100, fromDate: prev.date, toDate: r.last.date };
  }

  // ---------- Calendario ----------
  const icsEsc = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
  function icsFold(line) { // máx. 75 octetos por línea, sin partir caracteres
    const out = []; let cur = '', n = 0;
    for (const ch of line) { const b = ch.codePointAt(0); const w = b < 128 ? 1 : b < 2048 ? 2 : b < 65536 ? 3 : 4; if (n + w > 73) { out.push(cur); cur = ' '; n = 1; } cur += ch; n += w; }
    out.push(cur); return out.join('\r\n');
  }
  function ics(list, cfg, stamp) { // list = primer vencimiento pendiente de cada recibo
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mis Recibos//ES', 'CALSCALE:GREGORIAN'];
    list.forEach(d => {
      const p = d.r.period, lead = leadOf(d.r, cfg);
      // del 29 al 31 se adelanta al 28 para que exista en todos los meses
      const start = p && +d.date.slice(8, 10) > 28 ? d.date.slice(0, 8) + '28' : d.date;
      const uid = [...d.r.key].reduce((h, c) => (Math.imul(h, 31) + c.codePointAt(0)) >>> 0, 7).toString(36) + '-' + d.r.key.length;
      L.push('BEGIN:VEVENT', 'UID:recibo-' + uid + '@mis-recibos', 'DTSTAMP:' + stamp, 'DTSTART;VALUE=DATE:' + start.replace(/-/g, ''), 'DTEND;VALUE=DATE:' + addDays(start, 1).replace(/-/g, ''));
      if (p) L.push('RRULE:FREQ=MONTHLY;INTERVAL=' + p);
      L.push('SUMMARY:' + icsEsc('💶 ' + d.r.name + ' (~' + d.amount.toFixed(2).replace('.', ',') + ' €)'), 'DESCRIPTION:' + icsEsc('Cargo previsto: ' + d.date.split('-').reverse().join('/')), 'TRANSP:TRANSPARENT');
      const h = lead * 24 - 9; // aviso a las 9:00, `lead` días antes
      L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + icsEsc(d.r.name), 'TRIGGER:' + (h > 0 ? '-' : '') + 'PT' + Math.abs(h) + 'H', 'END:VALARM', 'END:VEVENT');
    });
    L.push('END:VCALENDAR'); return L.map(icsFold).join('\r\n') + '\r\n';
  }

  // ---------- Fusión ----------
  const stampOf = t => t && typeof t.updatedAt === 'number' ? t.updatedAt : 0;
  function mergeTx(a, b, deleted) { // empate: gana b (la nube)
    const del = new Set((deleted || []).map(String)), m = new Map();
    (a || []).forEach(t => { if (t && t.id != null) m.set(String(t.id), t); });
    (b || []).forEach(t => { if (!t || t.id == null) return; const l = m.get(String(t.id)); if (!l || stampOf(l) <= stampOf(t)) m.set(String(t.id), t); });
    return [...m.values()].filter(t => !del.has(String(t.id)));
  }
  function mergeCfg(a, b) { // cada entrada por separado: gana la más reciente (`u`)
    const out = { items: {}, manual: {}, marks: {} };
    ['items', 'manual', 'marks'].forEach(s => [a, b].forEach(c => Object.entries((c && c[s]) || {}).forEach(([k, v]) => { if (v && (!out[s][k] || (v.u || 0) > (out[s][k].u || 0))) out[s][k] = v; })));
    const sa = (a && a.settings) || {}, sb = (b && b.settings) || {}; out.settings = (sb.u || 0) > (sa.u || 0) ? sb : sa;
    return out;
  }

  const api = { BASE, TYPES, PERIODS, norm, r2, mi, ym, mkDate, addDays, diffDays, keyOf, signed, isDate, typeOf, occurrences, detectPeriod, estimate, build, dues, agenda, leadOf, monthly, sumMonths, priceChange, ics, mergeTx, mergeCfg };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : globalThis);
