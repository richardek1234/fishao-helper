// Rozbalí "flattened" formát, ktorý SvelteKit posiela v __data.json
// (pole hodnôt, kde objekty/polia odkazujú na ostatné prvky indexom).
export function unflatten(values) {
  const cache = new Map();
  const hydrate = (i) => {
    if (i === -1) return undefined;
    if (i === -3) return NaN;
    if (i === -4) return Infinity;
    if (i === -5) return -Infinity;
    if (i === -6) return -0;
    if (cache.has(i)) return cache.get(i);
    const v = values[i];
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      if (typeof v[0] === 'string') return null; // špeciálne typy (Date, Map...) wiki nepoužíva
      const out = [];
      cache.set(i, out);
      for (const j of v) out.push(hydrate(j));
      return out;
    }
    const out = {};
    cache.set(i, out);
    for (const [k, j] of Object.entries(v)) out[k] = hydrate(j);
    return out;
  };
  return hydrate(0);
}
