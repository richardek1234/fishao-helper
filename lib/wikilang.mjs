// Rozbor jazykového balíka wiki (JS chunk typu `var e=JSON.parse(`…`),t={…};export{e as fish,…}`).
// Kód z cudzieho webu sa nespúšťa: každá hodnota sa najprv overí, že sú to čisté dáta.
import vm from 'node:vm';

// Vyreže literál začínajúci na `start` (objekt, pole alebo `template string`); rešpektuje stringy.
export function sliceLiteral(src, start) {
  let depth = 0, inStr = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '`') { inStr = false; if (depth === 0) return src.slice(start, i + 1); }
    } else if (c === '`') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { if (--depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('Nenašiel som koniec dátového literálu');
}

// Literál pochádza z cudzieho webu -> pred vyhodnotením over, že sú to čisté dáta.
export function assertPureData(lit) {
  const strings = lit.match(/`(?:\\.|[^`\\])*`/gs) ?? [];
  if (strings.some((s) => s.includes('${'))) throw new Error('Literál obsahuje interpoláciu');
  const rest = lit.replace(/`(?:\\.|[^`\\])*`/gs, '""');
  if (!/^[\w\s{}\[\],:.!"\-+]*$/.test(rest)) throw new Error('Literál obsahuje kód, nie len dáta');
}

export const evalLiteral = (lit) => {
  assertPureData(lit);
  return vm.runInNewContext(`(${lit})`, Object.create(null), { timeout: 5000 });
};

/** Vráti { fish, locations, baits, rods, baitCategories, … } podľa exportov chunku. */
export function parseLangChunk(src) {
  const vars = {};
  let i = src.indexOf('var ');
  if (i < 0) throw new Error('Jazykový balík má neznámy formát');
  i += 4;
  for (;;) {
    const m = /^([A-Za-z_$][\w$]*)=/.exec(src.slice(i, i + 40));
    if (!m) break;
    i += m[0].length;
    const json = src.startsWith('JSON.parse(', i);
    if (json) i += 'JSON.parse('.length;
    const lit = sliceLiteral(src, i);
    i += lit.length + (json ? 1 : 0);
    // premenná, ktorá len skladá ostatné (u={fish:e,…}), sa nedá vyhodnotiť bez kontextu – tú preskočíme
    try {
      const value = evalLiteral(lit);
      vars[m[1]] = json ? JSON.parse(value) : value;
    } catch (e) {
      if (!(e instanceof ReferenceError) && e?.name !== 'ReferenceError') throw e;
    }
    if (src[i] !== ',') break;
    i++;
  }
  const out = {};
  const exp = /export\{([^}]*)\}/.exec(src)?.[1] ?? '';
  for (const part of exp.split(',')) {
    const [local, , name] = part.trim().split(/\s+/);
    if (name && name !== 'default' && local in vars) out[name] = vars[local];
  }
  if (!out.fish) throw new Error('V jazykovom balíku chýbajú ryby');
  return out;
}
