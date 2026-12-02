/* forecast-calc.js — detección de gastos periódicos (puro, sin DOM) · Contabilidad MFB v2
 * Mira TODO el histórico anterior al mes pedido y agrupa por categoría+subcategoría
 * (las descripciones son demasiado libres). Tipos:
 *   fixed    → sale cada mes y casi con el mismo importe (luz, parking, cuotas…)
 *   variable → sale cada mes pero cambia (supermercado, gasolina…): se estima con la mediana
 *   annual   → sale este mismo mes en varios años distintos (seguro, lotería, regalos de diciembre…)
 *   periodic → sale cada 2, 3 o 6 meses (agua, trimestres…) y toca este mes */
const ForecastCalc = (function () {
  const pad = n => String(n).padStart(2, '0');
  const ymOf = idx => Math.floor(idx / 12) + '-' + pad((idx % 12) + 1);
  const median = a => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : 0; };
  const mean = a => a.reduce((s, x) => s + x, 0) / (a.length || 1);
  const r2 = x => Math.round(x * 100) / 100;

  function compute(txs, year, month, opts) {
    opts = opts || {};
    const minEst = opts.minEst == null ? 3 : opts.minEst;
    const target = year * 12 + month;
    const tym = ymOf(target);
    const totals = {}, meta = {}, actual = {};
    let first = Infinity;
    txs.forEach(t => {
      if (t.type !== 'expense' || !t.date) return;
      const idx = Number(t.date.slice(0, 4)) * 12 + Number(t.date.slice(5, 7)) - 1;
      const key = t.category + '|' + (t.subcategory || '');
      if (idx < first) first = idx;
      if (idx === target) { actual[key] = (actual[key] || 0) + t.amount; (meta[key] = meta[key] || { cat: t.category, sub: t.subcategory || '' }); return; }
      if (idx > target) return;
      (totals[key] = totals[key] || {})[idx] = ((totals[key] || {})[idx] || 0) + t.amount;
      meta[key] = { cat: t.category, sub: t.subcategory || '' };
    });
    const items = [];
    Object.keys(totals).forEach(key => {
      const T = totals[key];
      const v = i => (T[i] > 0 ? T[i] : 0);
      // 12 meses anteriores que ya tienen datos globales
      const prev = []; for (let i = target - 1; i >= target - 12; i--) if (i >= first) prev.push(i);
      const present = prev.filter(i => v(i) > 0);
      let kind = null, est = 0, hist = [];
      if (prev.length >= 6 && present.length >= Math.ceil(prev.length * 0.75)) {
        const vals = prev.slice(0, 6).map(v).filter(x => x > 0);
        const m = mean(vals), sd = Math.sqrt(mean(vals.map(x => (x - m) * (x - m))));
        if (m > 0 && sd / m <= 0.15) { kind = 'fixed'; est = median(vals.slice(0, 3)); } else { kind = 'variable'; est = median(vals); }
        hist = prev.slice(0, 6).reverse().map(i => ({ label: ymOf(i), val: r2(v(i)) }));
      }
      if (!kind) { // mismo mes en años anteriores
        const ys = []; for (let i = target - 12; i >= first; i -= 12) ys.push(i);
        const hits = ys.filter(i => v(i) > 0);
        if (hits.length >= 2 && hits.length >= Math.ceil(ys.length * 0.6)) {
          kind = 'annual'; est = mean(hits.slice(0, 2).map(v));
          hist = hits.slice().reverse().map(i => ({ label: String(Math.floor(i / 12)), val: r2(v(i)) }));
        }
      }
      if (!kind) { // cada 2, 3 o 6 meses
        for (const step of [2, 3, 6]) {
          const back = [1, 2, 3].map(k => target - step * k).filter(i => i >= first);
          const hits = back.filter(i => v(i) > 0);
          if (back.length >= 2 && hits.length >= 2 && hits.length === back.length) {
            kind = 'periodic'; est = mean(hits.map(v)); hist = hits.slice().reverse().map(i => ({ label: ymOf(i), val: r2(v(i)) })); meta[key].step = step; break;
          }
        }
      }
      if (kind && est >= minEst) items.push(Object.assign({ key, kind, est: r2(est), history: hist, actual: r2(actual[key] || 0) }, meta[key]));
    });
    items.sort((a, b) => b.est - a.est);
    // gasto real del mes en conceptos que no estaban previstos
    const pk = new Set(items.map(i => i.key));
    let unforeseen = 0; Object.keys(actual).forEach(k => { if (!pk.has(k)) unforeseen += actual[k]; });
    return { ym: tym, items, unforeseen: r2(unforeseen), actualTotal: r2(Object.keys(actual).reduce((s, k) => s + actual[k], 0)) };
  }
  const api = { compute, median, ymOf };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  return api;
})();
