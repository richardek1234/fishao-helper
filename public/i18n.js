// Jazyk stránky. Zdrojové texty v kóde sú po slovensky; čeština a angličtina sú slovníky v lang/.
//   tt`Text s ${hodnotou}`  alebo  tt('Text')
// Kľúč do slovníka je slovenský text, hodnoty v ${…} sú v ňom ako {0}, {1}…
let lang = 'sk';
let dict = null;
/** Kľúče, ktoré v slovníku chýbali (pomôcka pri dopĺňaní prekladu). */
export const missing = new Set();

export const SITE_LANGS = ['sk', 'cz', 'en'];
export const siteLang = () => lang;
/** Locale pre formátovanie čísel a dátumov. */
export const locale = () => ({ cz: 'cs', en: 'en-GB' })[lang] ?? 'sk';

export async function setSiteLang(l) {
  lang = SITE_LANGS.includes(l) ? l : 'sk';
  dict = lang === 'sk' ? null : (await import(`./lang/${lang}.js`)).default;
}

export function tt(strings, ...vals) {
  if (typeof strings === 'string') {
    if (dict && !(strings in dict)) missing.add(strings);
    return dict?.[strings] ?? strings;
  }
  if (dict) {
    const key = strings.reduce((a, s, i) => `${a}{${i - 1}}${s}`);
    if (key in dict) return dict[key].replace(/\{(\d+)\}/g, (_, i) => vals[i]);
    missing.add(key);
  }
  return strings.reduce((a, s, i) => a + vals[i - 1] + s);
}
