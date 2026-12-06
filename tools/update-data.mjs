#!/usr/bin/env node
// Stiahne herné dáta z FISHAO wiki (https://www.fishao.net/wiki) do data/game.json.
// Použitie: node tools/update-data.mjs [--skip-details | --market-only]
//  - ceny z marketu idú do public/data/market.json (--market-only stiahne len tie)
//  - základné dáta (ryby, oblasti, návnady...) sú v JS bundli wiki
//  - šance na chytenie + exp + popis sú na detaile každej ryby (615 requestov, robí sa šetrne)
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { unflatten } from '../lib/devalue.mjs';

const BASE = 'https://www.fishao.net';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data', 'game.json');
const MARKET_OUT = path.join(ROOT, 'public', 'data', 'market.json');
const skipDetails = process.argv.includes('--skip-details');
const marketOnly = process.argv.includes('--market-only');

const get = async (url, as = 'text') => {
  for (let attempt = 1; ; attempt++) {
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return await r[as]();
    } catch (e) {
      if (attempt >= 4) throw new Error(`${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 1000 * attempt));
    }
  }
};

// Vyreže objektový literál začínajúci na `start` (rešpektuje `template stringy`).
function sliceLiteral(src, start) {
  let depth = 0, inStr = false;
  for (let i = start; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '`') inStr = false;
    } else if (c === '`') inStr = true;
    else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') { if (--depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('Nenašiel som koniec dátového literálu');
}

// Literál pochádza z cudzieho webu -> pred vyhodnotením over, že sú to čisté dáta.
function assertPureData(lit) {
  const strings = lit.match(/`(?:\\.|[^`\\])*`/gs) ?? [];
  if (strings.some((s) => s.includes('${'))) throw new Error('Literál obsahuje interpoláciu');
  const rest = lit.replace(/`(?:\\.|[^`\\])*`/gs, '""');
  if (!/^[\w\s{}\[\],:.!"\-+]*$/.test(rest)) throw new Error('Literál obsahuje kód, nie len dáta');
}

const DOY = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const doy = (d) => DOY[d.slice(0, 2) - 1] + +d.slice(3) - 1;
// Spojí nadväzujúce dátumové rozsahy (napr. 10.01-12.31 + 01.01-03.31), rovnako ako wiki.
function mergeDates(dates) {
  const t = dates.map((d) => d.split('-'));
  const adj = (a, b) => (doy(a[1]) + 1) % 365 === doy(b[0]);
  for (let i = 0; i < t.length; i++) {
    const j = t.findIndex((r, k) => k !== i && adj(t[i], r));
    if (j < 0) continue;
    t[i][1] = t[j][1];
    t.splice(j, 1);
    i = -1;
  }
  return t.some((r) => adj(r, r)) ? [] : t.map((r) => r.join('-'));
}

async function loadBundle() {
  const html = await get(`${BASE}/wiki/fish`);
  const chunks = [...new Set(html.match(/\/_app\/immutable\/[^"]+\.js/g) ?? [])];
  for (const c of chunks) {
    const src = await get(BASE + c);
    const at = src.indexOf('{fish:[{id:');
    if (at < 0) continue;
    const lit = sliceLiteral(src, at);
    assertPureData(lit);
    return vm.runInNewContext(`(${lit})`, Object.create(null), { timeout: 5000 });
  }
  throw new Error('Dátový bundle sa nenašiel – wiki sa asi zmenila');
}

async function pool(items, size, fn) {
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) {
      const item = items[i++];
      await fn(item);
      if (++done % 50 === 0 || done === items.length) process.stdout.write(`\r  detaily: ${done}/${items.length}`);
      await new Promise((r) => setTimeout(r, 120));
    }
  }));
  process.stdout.write('\n');
}

async function saveMarket() {
  const j = JSON.parse(await get(`${BASE}/wiki/market/__data.json`));
  const { prices } = unflatten(j.nodes.at(-1).data);
  if (!prices || Object.keys(prices).length < 100) throw new Error('Market vrátil podozrivo málo cien');
  await fs.mkdir(path.dirname(MARKET_OUT), { recursive: true });
  await fs.writeFile(MARKET_OUT, JSON.stringify({ prices, fetchedAt: new Date().toISOString() }));
  console.log(`Market: ${Object.keys(prices).length} cien -> ${MARKET_OUT}`);
}

await saveMarket();
if (marketOnly) process.exit(0);

const game = await loadBundle();
for (const f of game.fish) f.dates = mergeDates(f.dates);
console.log(`Bundle: ${game.fish.length} rýb, ${game.locations.length} oblastí, ${game.baits.length} návnad`);

let old = null;
try { old = JSON.parse(await fs.readFile(OUT, 'utf8')); } catch {}
const oldById = new Map((old?.fish ?? []).map((f) => [f.id, f]));

if (skipDetails) {
  for (const f of game.fish) {
    const o = oldById.get(f.id);
    if (o) Object.assign(f, { description: o.description, exp: o.exp, odds: o.odds });
  }
} else {
  await pool(game.fish, 4, async (f) => {
    try {
      const j = JSON.parse(await get(`${BASE}/wiki/fish/${f.id}/__data.json`));
      const d = unflatten(j.nodes.at(-1).data);
      f.description = d.description ?? '';
      f.exp = d.exp ?? null;
      f.odds = d.odds ?? [];
    } catch (e) {
      const o = oldById.get(f.id);
      Object.assign(f, { description: o?.description ?? '', exp: o?.exp ?? null, odds: o?.odds ?? [] });
      console.warn(`\n  ! ${f.name}: ${e.message}`);
    }
  });
}

game.updatedAt = new Date().toISOString();
await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, JSON.stringify(game));
console.log(`Uložené: ${OUT}`);
