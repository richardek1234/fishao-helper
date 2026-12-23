// HTML návodov pochádza z cudzieho webu (wiki) a appka ho vkladá cez innerHTML,
// preto z neho ostanú len základné značky bez atribútov; odkazy len na https a na wiki.
const ALLOWED = new Set(['p', 'h2', 'h3', 'h4', 'table', 'thead', 'tbody', 'tr', 'th', 'td', 'ul', 'ol', 'li', 'b', 'strong', 'em', 'i', 'a', 'br']);

export function sanitizeHtml(html, base = 'https://www.fishao.net') {
  return String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|iframe|object|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|<|>/g, (m, close, tag, attrs) => {
      if (!tag) return m === '<' ? '&lt;' : '&gt;';
      tag = tag.toLowerCase();
      if (!ALLOWED.has(tag)) return '';
      if (close) return `</${tag}>`;
      if (tag !== 'a') return `<${tag}>`;
      const href = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(attrs);
      const raw = (href?.[1] ?? href?.[2] ?? '').trim();
      const url = /^\/(?!\/)/.test(raw) ? base + raw : /^https:\/\//i.test(raw) ? raw : '';
      return url && !/[<>"'\s\\]/.test(url) ? `<a href="${url}" target="_blank" rel="noopener">` : '<a>';
    })
    .replace(/\n{2,}/g, '\n')
    .trim();
}
