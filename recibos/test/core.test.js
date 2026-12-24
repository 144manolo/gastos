const test = require('node:test'), assert = require('node:assert');
const C = require('../js/core.js');
let id = 0;
const tx = (sub, date, amount, o) => Object.assign({ id: ++id, type: 'expense', category: 'GASTOS MENSUALES', subcategory: sub, date, amount, description: '' }, o);
const T = '2026-11-15';
const one = (txs, cfg, today) => C.build(txs, cfg || {}, today || T).receipts[0];
const next = (r, cfg, today) => C.agenda([r], cfg || {}, today || T, 365).upcoming[0];

test('mensual: detecta periodo, día e importe', () => {
  const r = one(['07', '08', '09', '10'].map(m => tx('NETFLIX', `2026-${m}-27`, 9)));
  assert.equal(r.period, 1); assert.equal(next(r).date, '2026-11-27'); assert.equal(next(r).amount, 9);
});
test('trimestral conserva su fase aunque un pago se retrase', () => {
  const r = one(['2025-11-03', '2026-02-04', '2026-06-18', '2026-08-06', '2026-11-02'].map(d => tx('COMUNIDAD CASA', d, 150)));
  assert.equal(r.period, 3); assert.equal(next(r).date.slice(0, 7), '2027-02');
});
test('anual: suma varios cargos del mismo día e ignora la devolución', () => {
  const l = []; ['2024', '2025', '2026'].forEach(y => l.push(tx('SEGURO CASA', y + '-02-28', 200), tx('SEGURO CASA', y + '-02-28', 20), tx('SEGURO CASA', y + '-03-03', 40, { type: 'income' })));
  const r = one(l); assert.equal(r.period, 12); assert.equal(next(r).date, '2027-02-28'); assert.equal(next(r).amount, 220);
  assert.equal(C.monthly([r])['2026-03'].total, -40);
});
test('irregular o terminado no genera avisos', () => {
  assert.equal(one(['2024-04-27', '2024-07-08', '2024-12-31', '2025-02-05', '2025-09-01', '2026-05-15', '2026-09-15'].map(d => tx('BONO', d, 4))).period, null);
  const r = one(['2025-01-05', '2025-02-05', '2025-03-05', '2025-04-05'].map(d => tx('X', d, 4))); assert.ok(r.ended); assert.equal(next(r), undefined);
});
test('cargo no apuntado sale como atrasado y se puede marcar', () => {
  const r = one(['2026-07-05', '2026-08-05', '2026-09-05', '2026-10-05'].map(d => tx('X', d, 4)));
  const a = C.agenda([r], {}, T, 60); assert.equal(a.late[0].list[0].date, '2026-11-05'); assert.equal(a.upcoming[0].date, '2026-12-05');
  assert.equal(C.agenda([r], { marks: { [a.late[0].list[0].id]: { u: 1 } } }, T, 60).late.length, 0);
});
test('fecha puesta a mano: el pago real cubre el vencimiento y pasa al siguiente', () => {
  const cfg = { items: { 'GASTOS MENSUALES|X': { nextDate: '2026-12-01', period: 12 } } }, l = [tx('X', '2025-12-01', 50)];
  assert.equal(next(one(l, cfg), cfg).date, '2026-12-01');
  l.push(tx('X', '2026-12-02', 55)); assert.equal(next(one(l, cfg, '2026-12-10'), cfg, '2026-12-10').date, '2027-12-01');
});
test('recibo manual: marcar pagado cuenta en estadísticas', () => {
  const cfg = { manual: { m1: { name: 'IVTM', period: 12, nextDate: '2026-11-10', amount: 80, type: 'impuestos' } }, marks: {} };
  assert.equal(C.agenda([one([], cfg)], cfg, T, 30).late[0].list[0].id, 'm1@2026-11');
  cfg.marks['m1@2026-11'] = { u: 1, amount: 80, date: '2026-11-10' }; const r = one([], cfg);
  assert.equal(C.monthly([r])['2026-11'].total, 80); assert.equal(next(r, cfg).date, '2027-11-10');
});
test('categorías ajenas se proponen, no se incluyen solas', () => {
  const l = [tx('SEGURO', '2025-10-11', 300, { category: 'COCHE' }), tx('GASOLINA', '2025-10-11', 40, { category: 'COCHE' })];
  const b = C.build(l, {}, T); assert.equal(b.receipts.length, 0); assert.deepEqual(b.suggestions.map(s => s.key), ['COCHE|SEGURO']);
  assert.equal(C.build(l, { items: { 'COCHE|SEGURO': { include: true } } }, T).receipts[0].type, 'seguros');
});
test('día 31 se ajusta a meses cortos', () => assert.equal(C.mkDate(2027 * 12 + 1, 31), '2027-02-28'));
test('fusión: gana lo más reciente y lo borrado no vuelve', () => {
  assert.deepEqual(C.mergeTx([{ id: 1, updatedAt: 5, a: 'l' }, { id: 2 }], [{ id: 1, a: 'n' }, { id: 3 }], [2]).map(t => t.a || t.id), ['l', 3]);
  assert.equal(C.mergeCfg({ items: { k: { u: 2, name: 'b' } } }, { items: { k: { u: 1, name: 'a' } } }).items.k.name, 'b');
});
test('calendario: repetición, aviso a las 9:00 y líneas de 75 octetos', () => {
  const r = one(['07', '08', '09', '10'].map(m => tx('LUZ ' + 'Ñ'.repeat(60) + ', casa', `2026-${m}-30`, 9)));
  const s = C.ics([next(r)], {}, '20261115T100000Z');
  assert.match(s, /RRULE:FREQ=MONTHLY;INTERVAL=1\r\n/); assert.match(s, /DTSTART;VALUE=DATE:20261128/); assert.match(s, /TRIGGER:-PT63H/);
  s.split('\r\n').forEach(l => assert.ok(Buffer.byteLength(l) <= 75)); assert.match(s.replace(/\r\n /g, ''), /\\, casa/);
});
