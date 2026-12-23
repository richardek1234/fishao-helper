import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../public/logic.js';
import { unflatten } from '../lib/devalue.mjs';
import { sanitizeHtml } from '../lib/sanitize.mjs';

const game = JSON.parse(fs.readFileSync(new URL('../public/data/game.json', import.meta.url)));
const idx = L.buildIndex(game);
const fish = (o) => ({ times: [], dates: [], ...o });
const at = (iso) => Date.parse(iso);

test('časové okno cez polnoc', () => {
  const f = fish({ times: ['20:00-11:00'] });
  let a = L.availability(f, at('2026-12-05T22:30:00Z'));
  assert.equal(a.now, true);
  assert.equal(a.minutesLeft, 12 * 60 + 30);
  a = L.availability(f, at('2026-12-05T12:00:00Z'));
  assert.equal(a.now, false);
  assert.equal(a.minutesUntil, 8 * 60);
});

test('sezóna: koncový deň je vrátane, mimo sezóny počíta dni', () => {
  const f = fish({ dates: ['07.01-09.30'] });
  assert.equal(L.availability(f, at('2026-09-30T23:00:00Z')).inSeason, true);
  assert.equal(L.availability(f, at('2026-10-01T00:00:00Z')).inSeason, false);
  assert.equal(L.availability(f, at('2026-06-29T10:00:00Z')).daysUntil, 2);
});

test('sezóna cez prelom roka', () => {
  const f = fish({ dates: ['11.01-02.28'] });
  assert.equal(L.availability(f, at('2026-12-05T10:00:00Z')).inSeason, true);
  assert.equal(L.availability(f, at('2026-05-05T10:00:00Z')).inSeason, false);
});

test('parseNames: veľkosť písmen, oddeľovače, neznáme', () => {
  const r = L.parseNames('achilles tang\nAllis Shad, Ariidae;  Neexistujuca Ryba', idx);
  assert.equal(r.ids.length, 3);
  assert.deepEqual(r.unknown, ['Neexistujuca Ryba']);
});

test('prístup do oblastí podľa levelu a ručné prepísanie', () => {
  const loc = (id) => idx.locById.get(id);
  const p = { level: 90, areas: {} };
  assert.equal(L.hasAccess(p, loc(9), new Set()), true); // Thombani 80
  assert.equal(L.hasAccess(p, loc(10), new Set()), false); // Marshville 120
  assert.equal(L.hasAccess(p, loc(11), new Set()), false); // Palm Island platený
  assert.equal(L.hasAccess({ ...p, areas: { 11: true } }, loc(11), new Set()), true);
  assert.equal(L.hasAccess(p, loc(6), new Set()), false); // Sibiri až po Golden Arowana
  assert.equal(L.hasAccess(p, loc(6), new Set([96])), true);
  assert.equal(L.hasAccess({ level: 500, areas: {} }, loc(104), new Set()), false); // Pyramid ručne
  assert.equal(L.hasAccess({ level: 500, areas: {} }, loc(108), new Set()), false); // Lost Valley ručne
  assert.equal(L.hasAccess(p, loc(111), new Set()), false); // Pirate Cave ručne
  assert.equal(L.hasAccess({ ...p, areas: { 111: true } }, loc(111), new Set()), true);
});

test('spoty: mólo patrí Pinheira Beach, zóny Palm Islandu', () => {
  const jetty = game.fish.find((f) => f.places.includes('EFPT_PANHEIRA_BEACH_JETTY'));
  assert.deepEqual(L.spotsFor(jetty, 3, idx), ['Mólo']);
  const palm = game.fish.find((f) => f.locs.includes(11) && !f.places.length);
  assert.equal(L.spotsFor(palm, 11, idx).length, 8);
  assert.equal(L.spotLabel(palm, 11, idx), '');
});

test('návnada: zadarmo má prednosť, zamknutá podľa levelu', () => {
  assert.equal(L.baitFor('dough', 90, idx).fb, 0);
  assert.equal(L.baitFor('meat', 10, idx).lockedLevel, 50);
  const v = L.baitFor('vegetal', 90, idx);
  assert.ok(v.fb > 0 && v.fc === 0);
});

test('unflatten devalue', () => {
  assert.deepEqual(unflatten([{ a: 1, b: 2 }, 5, [3, 1], 'x']), { a: 5, b: ['x', 5] });
});

test('klub je predvolene vypnutý, klubové ryby podľa bodov', () => {
  assert.equal(L.hasAccess({ level: 90, areas: {} }, idx.locById.get(112), new Set()), false);
  const tang = game.fish.find((f) => f.name === 'Achilles Tang'); // 1950 bodov
  const none = new Set();
  assert.equal(L.isUnlocked(tang, { clubPoints: 0 }, none, none), false);
  assert.equal(L.isUnlocked(tang, { clubPoints: 2000 }, none, none), true);
  assert.equal(L.isUnlocked(tang, { clubPoints: 0 }, new Set([tang.id]), none), true);
  const paid = game.fish.find((f) => f.clubPrice);
  assert.equal(L.isUnlocked(paid, { clubPoints: 99999 }, none, none), false);
  assert.equal(L.isUnlocked(paid, {}, none, new Set([paid.id])), true);
});

test('výbava: sila = priemer prútu a vlasca, špeciálne návnady', () => {
  const bamboo = idx.rodById.get(1);
  assert.equal(L.gearStrength(bamboo, 1), 40);
  assert.equal(L.gearStrength(idx.rodById.get(3), 7), 100);
  assert.equal(L.canLand({ avg: 30, max: 60 }, 40, 'avg'), true);
  assert.equal(L.canLand({ avg: 30, max: 60 }, 40, 'max'), false);
  assert.deepEqual(L.rodCost(bamboo), { fb: 0, fc: 0 });
  assert.equal(L.rodCost(idx.rodById.get(3)).fb, 5);
  assert.equal(L.baitFor('monster', 90, idx).special, true);
  assert.ok(!L.baitFor('dough', 90, idx).special);
});

test('oblasti: klub má dva rybníky, Palm Island má zóny A–H', () => {
  const names = idx.areas.map((a) => a.name);
  assert.ok(!names.includes('Club area'));
  const fresh = idx.areaByKey.get('112:fresh');
  const salt = idx.areaByKey.get('112:salt');
  const club = game.fish.filter((f) => f.locs.includes(112));
  const nFresh = club.filter((f) => L.inArea(f, fresh, idx)).length;
  const nSalt = club.filter((f) => L.inArea(f, salt, idx)).length;
  assert.ok(nFresh > 0 && nSalt > 0);
  assert.equal(nFresh + nSalt, club.length); // každá klubová ryba je práve v jednom rybníku
  const palm = game.fish.filter((f) => f.locs.includes(11));
  assert.equal(palm.filter((f) => L.inArea(f, idx.areaByKey.get('11'), idx)).length, palm.length);
  assert.equal(idx.areas.filter((a) => a.sub).length, 8);
  const zoneA = palm.filter((f) => L.inArea(f, idx.areaByKey.get('11:A'), idx));
  assert.ok(zoneA.length > 0 && zoneA.length < palm.length);
  assert.ok(zoneA.includes(palm.find((f) => !f.places.length))); // ryba bez zóny berie vo všetkých
});

test('sanitizeHtml: len bezpečné značky, odkazy na wiki a https', () => {
  const out = sanitizeHtml('<p onclick="x()">a <b>b</b></p><script>alert(1)</script><img src=x onerror=y><a href="/wiki/missions">m</a><a href="javascript:alert(1)">j</a> 1 < 2');
  assert.equal(out, '<p>a <b>b</b></p><a href="https://www.fishao.net/wiki/missions" target="_blank" rel="noopener">m</a><a>j</a> 1 &lt; 2');
  assert.equal(sanitizeHtml('<td title="a>b">x</td>'), '<td>x</td>');
});

test('Lucky Raft: všetko okrem Barracudy je zamknuté, kým to hráč neodomkne ručne', () => {
  const raft = game.fish.filter((f) => f.locs.includes(12));
  const none = new Set();
  const open = raft.filter((f) => L.isUnlocked(f, { level: 200 }, none, none));
  assert.deepEqual(open.map((f) => f.name), ['Barracuda']);
  const tuna = raft.find((f) => f.name === 'Yellowfin Tuna');
  assert.equal(L.isUnlocked(tuna, {}, none, new Set([tuna.id])), true);
  assert.equal(L.isUnlocked(tuna, {}, new Set([tuna.id]), none), true);
});

test('preklady stránky: cz a en majú rovnaké kľúče, sedia zástupné {n} a každý text z kódu má preklad', async () => {
  const cz = (await import('../public/lang/cz.js')).default;
  const en = (await import('../public/lang/en.js')).default;
  assert.deepEqual(Object.keys(en), Object.keys(cz));
  const slots = (s) => [...new Set(s.match(/\{\d\}/g) ?? [])].sort().join();
  for (const d of [cz, en]) for (const [k, v] of Object.entries(d)) assert.equal(slots(v), slots(k), k);
  // jednoduché tt('…') bez premenných sa dajú overiť priamo zo zdrojáku
  for (const file of ['app.js', 'logic.js']) {
    const src = fs.readFileSync(new URL(`../public/${file}`, import.meta.url), 'utf8');
    for (const m of src.matchAll(/\btt\('((?:\\.|[^'\\])*)'\)/g)) assert.ok(m[1] in cz, `chýba preklad: ${m[1]}`);
    for (const m of src.matchAll(/\btt`([^`$]*)`/g)) assert.ok(m[1] in cz, `chýba preklad: ${m[1]}`);
  }
});
