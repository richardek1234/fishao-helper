#!/usr/bin/env node
// Fishao Helper – lokálny vývojový server bez závislostí.
//   node server.mjs            -> http://localhost:4747
// Appka je čisto statická (public/) a rovnako beží na GitHub Pages. Server navyše:
//   - /data/market.json vracia živé ceny a dnešného Herba z wiki (na Pages ich obnovuje GitHub Action)
//   - /local-seed.json vracia data/profiles.json (lokálny fishdex, ktorý sa NEpublikuje)
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unflatten } from './lib/devalue.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC = path.join(ROOT, 'public');
const SEED = path.join(ROOT, 'data', 'profiles.json');
const PORT = +(process.env.PORT ?? 4747);
const WIKI = 'https://www.fishao.net';
const MARKET_TTL = 10 * 60 * 1000;

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

const send = (res, status, body, type = 'application/json') => {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-cache' });
  res.end(body);
};

let market = { at: 0, body: null };
async function liveMarket() {
  if (market.body && Date.now() - market.at < MARKET_TTL) return market.body;
  try {
    const r = await fetch(`${WIKI}/wiki/market/__data.json`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const { prices } = unflatten((await r.json()).nodes.at(-1).data);
    // dnešný Herb je na prehľade wiki; ak zlyhá, ceny sa vrátia bez neho
    const herb = await fetch(`${WIKI}/wiki/__data.json`)
      .then(async (h) => (h.ok ? unflatten((await h.json()).nodes.at(-1).data).herb ?? null : null))
      .catch(() => null);
    market = { at: Date.now(), body: JSON.stringify({ prices, herb, fetchedAt: new Date().toISOString() }) };
    return market.body;
  } catch {
    return market.body; // null -> použije sa statický súbor
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const p = new URL(req.url, 'http://localhost').pathname;
    if (p === '/data/market.json') {
      const live = await liveMarket();
      if (live) return send(res, 200, live);
    }
    if (p === '/local-seed.json') {
      const buf = await fs.readFile(SEED).catch(() => null);
      return buf ? send(res, 200, buf) : send(res, 404, 'null');
    }
    const rel = p === '/' ? 'index.html' : p.slice(1);
    const file = path.join(PUBLIC, path.normalize(rel));
    if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'forbidden', 'text/plain');
    const buf = await fs.readFile(file).catch(() => null);
    if (!buf) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, buf, MIME[path.extname(file)] ?? 'application/octet-stream');
  } catch (e) {
    send(res, 500, JSON.stringify({ error: String(e.message ?? e) }));
  }
});

server.listen(PORT, '127.0.0.1', () => console.log(`Fishao Helper beží na http://localhost:${PORT}`));
