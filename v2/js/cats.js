/* Limpieza de categorías de fábrica (las que no se usan). Solo toca las que coinciden con el nombre de fábrica
   tal cual o en minúscula; las escritas en MAYÚSCULAS (las tuyas) no se tocan nunca. */
const CatsClean = (function () {
  const DEFAULTS = {
    income: ['Salario', 'Freelance', 'Inversiones', 'Otros Ingresos'],
    expense: ['Alimentación', 'Transporte', 'Vivienda', 'Salud', 'Entretenimiento', 'Educación', 'Ropa', 'Tecnología', 'Otros Gastos']
  };
  const KEY = 'mfb_cats_removed';
  function isDefault(type, name) {
    return (DEFAULTS[type] || []).some(d => name === d || name === d.toLowerCase());
  }
  function removedList() { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (e) { return {}; } }
  function saveRemoved(o) { try { localStorage.setItem(KEY, JSON.stringify(o)); } catch (e) {} }

  // Quita de `cats` las de fábrica sin movimientos. `used` = Set 'tipo|categoría'. Devuelve {removed, kept}.
  function purge(cats, used, removed) {
    const out = { removed: [], kept: [] };
    ['income', 'expense'].forEach(type => {
      Object.keys((cats && cats[type]) || {}).forEach(name => {
        if (!isDefault(type, name)) return;
        if (used.has(type + '|' + name)) { out.kept.push(name); return; }
        delete cats[type][name];
        out.removed.push(name);
        removed[type] = removed[type] || [];
        if (removed[type].indexOf(name) < 0) removed[type].push(name);
      });
    });
    return out;
  }
  // Tras fusionar con la nube: lo que ya quité y que la nube vuelve a traer, fuera (si no lo tenía antes)
  function dropRemoved(cats, had) {
    const rem = removedList();
    ['income', 'expense'].forEach(type => {
      (rem[type] || []).forEach(name => {
        if (cats[type] && cats[type][name] && !(had && had[type] && had[type][name])) delete cats[type][name];
      });
    });
  }
  async function run() {
    try {
      if (typeof loadArchive === 'function') await loadArchive();
      const used = new Set();
      getAllTransactions().forEach(t => used.add(t.type + '|' + t.category));
      const removed = removedList();
      const r = purge(categories, used, removed);
      saveRemoved(removed);
      if (r.removed.length) {
        saveCategories();
        if (typeof updateCategoriesSelect === 'function') updateCategoriesSelect();
        if (typeof renderCatList === 'function' && document.getElementById('catList')) { try { renderCatList(); } catch (e) {} }
        showNotification('🧹 Quitadas ' + r.removed.length + ' categorías de fábrica sin uso');
      }
      if (r.kept.length) {
        const sig = r.kept.slice().sort().join('|');
        if (localStorage.getItem('mfb_cats_kept_sig') !== sig) {
          localStorage.setItem('mfb_cats_kept_sig', sig);
          setTimeout(() => showNotification('Categorías de fábrica con movimientos (no se borran): ' + r.kept.join(', '), true), 2500);
        }
      }
      return r;
    } catch (e) { console.log('CatsClean:', e); return null; }
  }
  const api = { DEFAULTS, isDefault, purge, dropRemoved, run, removedList };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else document.addEventListener('DOMContentLoaded', () => setTimeout(run, 1800));
  return api;
})();
