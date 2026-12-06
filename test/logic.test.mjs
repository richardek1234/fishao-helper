import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as L from '../public/logic.js';
import { unflatten } from '../lib/devalue.mjs';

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
