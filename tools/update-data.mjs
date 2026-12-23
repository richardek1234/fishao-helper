#!/usr/bin/env node
// Stiahne herné dáta z FISHAO wiki (https://www.fishao.net/wiki) do data/game.json.
// Použitie: node tools/update-data.mjs [--skip-details | --market-only | --guides-only | --names-only]
//  - ceny z marketu + dnešný Herb idú do public/data/market.json (--market-only stiahne len tie)
//  - návody idú do public/data/guides.json (--guides-only stiahne len tie); wiki ich má len po anglicky,
//    preklady sú ručne v guides.sk.json / guides.cz.json a platia, kým sa anglický originál nezmení (hash)
//  - slovenské a české názvy rýb, oblastí, návnad a prútov idú do public/data/names.<jazyk>.json
//  - základné dáta (ryby, oblasti, návnady...) sú v JS bundli wiki
//  - šance na chytenie + exp + popis sú na detaile každej ryby (615 requestov, robí sa šetrne)
import fs from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unflatten } from '../lib/devalue.mjs';
import { sanitizeHtml } from '../lib/sanitize.mjs';
import { sliceLiteral, assertPureData, parseLangChunk } from '../lib/wikilang.mjs';

const BASE = 'https://www.fishao.net';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'public', 'data', 'game.json');
const MARKET_OUT = path.join(ROOT, 'public', 'data', 'market.json');
const skipDetails = process.argv.includes('--skip-details');
const GUIDES_OUT = path.join(ROOT, 'public', 'data', 'guides.json');
const marketOnly = process.argv.includes('--market-only');
const guidesOnly = process.argv.includes('--guides-only');
const namesOnly = process.argv.includes('--names-only');
const LANGS = ['sk', 'cz'];
const namesOut = (l) => path.join(ROOT, 'public', 'data', `names.${l}.json`);
const guidesLangOut = (l) => path.join(ROOT, 'public', 'data', `guides.${l}.json`);
const guideHash = (g) => crypto.createHash('sha1').update(`${g.title}\n${g.summary}\n${g.html}`).digest('hex').slice(0, 12);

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

let chunkCache = null;
// JS súbory, ktoré načíta stránka wiki (dáta hry aj odkazy na jazykové balíky sú v nich)
async function wikiChunks() {
  if (chunkCache) return chunkCache;
  const html = await get(`${BASE}/wiki/fish`);
  const urls = [...new Set(html.match(/\/_app\/immutable\/[^"]+\.js/g) ?? [])];
  chunkCache = [];
  for (const c of urls) chunkCache.push({ url: c, src: await get(BASE + c) });
  return chunkCache;
}

// Preložené názvy z wiki. Balík je indexovaný poradím v dátach hry, výstup je podľa ID.
async function saveNames(game) {
  const chunks = await wikiChunks();
  for (const l of LANGS) {
    const re = new RegExp(`/langs/${l}\\.json"[^\`]{0,80}\`\\.\\./chunks/([\\w.-]+\\.js)\``);
    const file = chunks.map((c) => re.exec(c.src)?.[1]).find(Boolean);
    if (!file) throw new Error(`Jazykový balík „${l}“ sa na wiki nenašiel`);
    const pack = parseLangChunk(await get(`${BASE}/_app/immutable/chunks/${file}`));
    const byId = (list, tr, pick = (v) => v?.name) => {
      const out = {};
      list.forEach((x, i) => { const v = pick(tr?.[i]); const name = typeof v === 'string' ? v.trim() : ''; if (name && name !== x.name) out[x.id] = name; });
      return out;
    };
    const arr = (o) => (o && typeof o === 'object' ? Object.values(o).map(String) : null);
    const req = {};
    game.fish.forEach((f, i) => {
      const t = pack.fish[i];
      const r = { ...(arr(t?.collections) && { collections: arr(t.collections) }), ...(arr(t?.fruitCombos) && { fruitCombos: arr(t.fruitCombos) }) };
      if (Object.keys(r).length) req[f.id] = r;
    });
    const names = {
      fish: byId(game.fish, pack.fish), req,
      locations: byId(game.locations, pack.locations), baits: byId(game.baits, pack.baits), rods: byId(game.rods, pack.rods), items: byId(game.items, pack.items),
      baitCategories: Object.fromEntries(Object.entries(pack.baitCategories ?? {}).filter(([k, v]) => k in game.baitCategories && typeof v === 'string')),
    };
    if (Object.keys(names.fish).length < 100) throw new Error(`Jazykový balík „${l}“ má podozrivo málo rýb`);
    await fs.writeFile(namesOut(l), JSON.stringify(names));
    console.log(`Názvy (${l}): ${Object.keys(names.fish).length} rýb -> ${namesOut(l)}`);
  }
}

async function loadBundle() {
  for (const { src } of await wikiChunks()) {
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
  const herb = await loadHerb();
  await fs.writeFile(MARKET_OUT, JSON.stringify({ prices, herb, fetchedAt: new Date().toISOString() }));
  console.log(`Market: ${Object.keys(prices).length} cien${herb ? ' + Herb' : ' (Herb sa nepodarilo načítať)'} -> ${MARKET_OUT}`);
}

// Herb (kde dnes je, akú rybu a koľko kusov chce) je na prehľade wiki; bez neho sa ceny uložia aj tak.
async function loadHerb() {
  try {
    const j = JSON.parse(await get(`${BASE}/wiki/__data.json`));
    const h = unflatten(j.nodes.at(-1).data).herb;
    const ok = h && [h.loc, h.fish, h.amount, h.leaves].every(Number.isFinite);
    return ok ? { loc: h.loc, fish: h.fish, bait: Number.isFinite(h.bait) ? h.bait : null, amount: h.amount, leaves: h.leaves } : null;
  } catch {
    return null;
  }
}

async function saveGuides() {
  const page = async (slug) => unflatten(JSON.parse(await get(`${BASE}/wiki/guides${slug ? `/${slug}` : ''}/__data.json`)).nodes.at(-1).data);
  const list = (await page('')).guides ?? [];
  if (!list.length) throw new Error('Wiki nevrátila žiadne návody');
  const guides = [];
  for (const g of list) {
    if (!/^[a-z0-9-]+$/.test(g.slug)) continue;
    const d = await page(g.slug);
    const guide = { slug: g.slug, title: String(d.title ?? g.title), summary: String(d.summary ?? g.summary ?? ''), html: sanitizeHtml(d.html) };
    guides.push({ ...guide, hash: guideHash(guide) });
  }
  // preklad sa v appke použije len vtedy, keď jeho `src` sedí s hashom anglického originálu
  for (const l of LANGS) {
    const tr = await fs.readFile(guidesLangOut(l), 'utf8').then(JSON.parse).catch(() => null);
    const stale = guides.filter((g) => tr?.guides?.find((x) => x.slug === g.slug)?.src !== g.hash).map((g) => g.slug);
    if (stale.length) console.warn(`  ! návody (${l}): chýba alebo je zastaraný preklad: ${stale.join(', ')}`);
  }
  await fs.writeFile(GUIDES_OUT, JSON.stringify({ guides, updatedAt: new Date().toISOString() }));
  console.log(`Návody: ${guides.length} -> ${GUIDES_OUT}`);
}

if (guidesOnly) {
  await saveGuides();
  process.exit(0);
}
if (!namesOnly) await saveMarket();
if (marketOnly) process.exit(0);
// návody sú doplnok – ak zlyhajú, ostane posledná uložená verzia
if (!namesOnly) await saveGuides().catch((e) => console.warn(`  ! návody: ${e.message}`));

const game = await loadBundle();
// preklady názvov sú doplnok – ak zlyhajú, ostane posledná uložená verzia
await saveNames(game).catch((e) => console.warn(`  ! názvy: ${e.message}`));
if (namesOnly) process.exit(0);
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
