// Čistá herná logika (bez DOM) – dá sa testovať v Node.
import { tt, locale } from './i18n.js';
// Herný čas FISHAO = UTC. Časy rýb ("14:00-22:00") aj sezóny ("07.01-09.30" = MM.DD) sú v UTC.

const DOY = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const dayOfYear = (d) => DOY[d.slice(0, 2) - 1] + +d.slice(3) - 1;
const toFrac = {
  time: (s) => (s.slice(0, 2) * 60 + +s.slice(3)) / 1440,
  date: (s) => dayOfYear(s) / 365,
};
const range = (s, kind) => {
  const [a, b] = s.split('-').map(toFrac[kind]);
  return [a, kind === 'date' ? b + 1 / 365 : b]; // koncový deň sezóny je vrátane
};
const within = (x, [a, b]) => (a < b ? x >= a && x < b : x >= a || x < b);
const ahead = (from, to) => (to - from + 1) % 1 || 1;

/** Dá sa ryba chytiť práve teraz? (rovnaký výpočet ako na wiki) */
export function availability(fish, now = Date.now()) {
  const d = new Date(now);
  const t = (d.getUTCHours() * 60 + d.getUTCMinutes()) / 1440;
  const day = (DOY[d.getUTCMonth()] + d.getUTCDate() - 1) / 365;
  const times = fish.times.map((s) => range(s, 'time'));
  const dates = fish.dates.map((s) => range(s, 'date'));
  const curT = times.find((r) => within(t, r));
  const curD = dates.find((r) => within(day, r));
  const inHours = !times.length || !!curT;
  const inSeason = !dates.length || !!curD;
  return {
    inHours,
    inSeason,
    now: inHours && inSeason,
    minutesLeft: curT ? Math.round(ahead(t, curT[1]) * 1440) : 0,
    minutesUntil: times.length && !curT ? Math.round(Math.min(...times.map((r) => ahead(t, r[0]))) * 1440) : 0,
    daysLeft: curD ? Math.round(ahead(day, curD[1]) * 365) : 0,
    daysUntil: dates.length && !curD ? Math.round(Math.min(...dates.map((r) => ahead(day, r[0]))) * 365) : 0,
  };
}

export const PLACE_NAMES = {
  EFPT_PANHEIRA_BEACH_JETTY: 'Mólo',
  EFPT_COOL_MOUNTAIN_RAFT: 'Plť',
  EFPT_SEAGULL_HARBOR_BOAT: 'Loď',
  EFPT_THOMBANI_TOWN_AFRICAN_LAKE: 'Africké jazero',
  EFPT_LOST_VALLEY_POND_1: 'Rybník 1',
  EFPT_LOST_VALLEY_POND_2: 'Rybník 2',
  EFPT_CLUB_AREA_SALT: 'Slaný rybník',
  EFPT_CLUB_AREA_FRESH: 'Sladkovodný rybník',
};
const PLACE_LOCS = {
  EFPT_PANHEIRA_BEACH_JETTY: 3,
  EFPT_COOL_MOUNTAIN_RAFT: 4,
  EFPT_SEAGULL_HARBOR_BOAT: 8,
  EFPT_THOMBANI_TOWN_AFRICAN_LAKE: 9,
  EFPT_LOST_VALLEY_POND_1: 108,
  EFPT_LOST_VALLEY_POND_2: 108,
  EFPT_CLUB_AREA_SALT: 112,
  EFPT_CLUB_AREA_FRESH: 112,
};
const ZONE_PREFIX = 'EFPT_PALM_ISLAND_ZONE_';
export const ZONES = 'ABCDEFGH'.split('');
const ZONED_LOCS = new Set([11, 204]);
export const TOURNAMENT_LOCS = new Set([201, 202, 203, 204]);
export const BACKYARD = 300;
export const CLUB = 112;
export const PALM = 11;

/** Dĺžka vlasca podľa levelu vlasca (1–20), v cm. */
export const LINE_LENGTHS = [40, 50, 60, 70, 80, 90, 100, 125, 150, 175, 200, 250, 300, 400, 500, 750, 1000, 1250, 1500, 1750];
/** Sila výbavy: hra porovnáva veľkosť ryby s priemerom sily prútu a dĺžky vlasca. */
export const gearStrength = (rod, lineLevel) =>
  ((rod?.power ?? 40) + LINE_LENGTHS[Math.min(20, Math.max(1, lineLevel || 1)) - 1]) / 2;
/** Utiahne výbava rybu? mode: 'avg' = podľa priemernej veľkosti, 'max' = podľa maximálnej. */
export const canLand = (fish, limit, mode = 'avg') => (mode === 'max' ? fish.max : fish.avg) <= limit;
/** Cena jedného náhozu prútom (prúty s uses < 0 sa neopotrebujú). */
export function rodCost(rod) {
  if (!rod || rod.uses < 0) return { fb: 0, fc: 0 };
  return rod.fb > 0 ? { fb: rod.fb / rod.uses, fc: 0 } : { fb: 0, fc: rod.fc / rod.uses };
}

export const LUCKY_RAFT = 12;
/** Ryby Lucky Raftu treba najprv vyhrať na kolese šťastia – okrem obyčajnej Barracudy (#75), tá je na prameni vždy. */
export const raftLocked = (f) => f.locs.includes(LUCKY_RAFT) && f.id !== 75;
export const hasRequirement = (f) =>
  !!(raftLocked(f) || f.clubPoints || f.clubPrice || f.collections.length || f.fruitCombos.length || f.breed);
/**
 * Má hráč rybu odomknutú? Chytená alebo ručne označená = áno; klubové ryby za body
 * podľa bodov klubu v profile; ostatné podmienky (kolekcie, kombá, chov, fishcoiny, Lucky Raft) treba označiť ručne.
 */
export function isUnlocked(fish, profile, caught, unlocked) {
  if (!hasRequirement(fish) || caught.has(fish.id) || unlocked.has(fish.id)) return true;
  if (fish.clubPoints) return (profile.clubPoints ?? 0) >= fish.clubPoints;
  return false;
}

const TOURNAMENTS = ['Lake Run', 'Race', 'Boat On Sea', 'Moray'];
const TOURNAMENT_EVERY = 25 * 60 * 1000;
export function nextTournament(now = Date.now()) {
  const n = Math.floor(now / TOURNAMENT_EVERY) + 1;
  return { name: TOURNAMENTS[n % 4], starts: n * TOURNAMENT_EVERY };
}
/** Trh je v nedeľu (UTC) zatvorený. */
export const marketOpen = (now = Date.now()) => new Date(now).getUTCDay() !== 0;

export function buildIndex(game) {
  const fishById = new Map(game.fish.map((f) => [f.id, f]));
  const locById = new Map(game.locations.map((l) => [l.id, l]));
  const placeLoc = new Map(Object.entries(PLACE_LOCS));
  const baitsByCat = new Map();
  for (const b of game.baits) {
    if (!baitsByCat.has(b.category)) baitsByCat.set(b.category, []);
    baitsByCat.get(b.category).push(b);
  }
  const byName = new Map(game.fish.map((f) => [normName(f.name), f]));
  const rodById = new Map(game.rods.map((r) => [r.id, r]));
  const baitById = new Map(game.baits.map((b) => [b.id, b]));
  const areas = buildAreas(game);
  const areaByKey = new Map(areas.map((a) => [a.key, a]));
  return { fishById, locById, placeLoc, baitsByCat, byName, rodById, baitById, areas, areaByKey };
}

export const normName = (s) =>
  s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();

/** Miesta (spoty) v rámci oblasti, kde ryba berie. '' = bežná voda oblasti. */
export function spotsFor(fish, loc, idx) {
  if (ZONED_LOCS.has(loc)) {
    const zones = fish.places.filter((p) => p.startsWith(ZONE_PREFIX)).map((p) => p.at(-1)).sort();
    return (zones.length ? zones : ZONES).map((z) => `Zóna ${z}`);
  }
  const named = fish.places.filter((p) => idx.placeLoc.get(p) === loc);
  return named.length ? named.map((p) => PLACE_NAMES[p]) : [''];
}

/**
 * Oblasti tak, ako sa zobrazujú v appke. Klub je rozdelený na dva rybníky (ako na wiki),
 * Palm Island má okrem celej oblasti aj zóny A–H. `spot` = miesto v rámci oblasti (viď spotsFor),
 * `sub` = podoblasť (prístup sa riadi rodičovskou oblasťou `loc`).
 */
export function buildAreas(game) {
  const out = [];
  for (const l of game.locations) {
    if (l.id === CLUB) {
      out.push({ key: `${l.id}:fresh`, loc: l.id, name: 'Klub – sladkovodný rybník', spot: PLACE_NAMES.EFPT_CLUB_AREA_FRESH, sub: false, pond: true });
      out.push({ key: `${l.id}:salt`, loc: l.id, name: 'Klub – slaný rybník', spot: PLACE_NAMES.EFPT_CLUB_AREA_SALT, sub: false, pond: true });
      continue;
    }
    out.push({ key: String(l.id), loc: l.id, name: l.name, spot: '', sub: false });
    if (l.id === PALM) for (const z of ZONES) out.push({ key: `${l.id}:${z}`, loc: l.id, name: `Palm Island ${z}`, spot: `Zóna ${z}`, sub: true, zone: z });
  }
  return out;
}

/** Berie ryba v danej (pod)oblasti? */
export const inArea = (fish, area, idx) =>
  fish.locs.includes(area.loc) && (!area.spot || spotsFor(fish, area.loc, idx).includes(area.spot));

/** Krátky popis miesta pre zobrazenie pri rybe (všetkých 8 zón = nič). */
export function spotLabel(fish, loc, idx) {
  const s = spotsFor(fish, loc, idx).filter(Boolean);
  if (!s.length || s.length === ZONES.length) return '';
  return s[0].startsWith('Zóna') ? `${tt('zóna')} ${s.map((x) => x.at(-1)).join(', ')}` : s.map(spotName).join(', ');
}

/** Názov miesta v jazyku stránky (interné názvy miest sú slovenské). */
export const spotName = (s) => (!s ? '' : s.startsWith('Zóna ') ? `${tt('Zóna')} ${s.at(-1)}` : tt(s));

/** Oblasti predvolene zavreté – otvárajú sa ručne v profile. Má prednosť pred údajmi z wiki. */
export const LOCK_OVERRIDES = {
  104: { manual: true }, // Pyramid
  108: { manual: true }, // Lost Valley
  111: { manual: true }, // Pirate Cave
};
const lockOf = (loc) => LOCK_OVERRIDES[loc.id] ?? loc.lock;

/** Má profil prístup do oblasti? Ručné nastavenie v profile má prednosť. */
export function hasAccess(profile, loc, caught) {
  const manual = profile.areas?.[loc.id];
  if (typeof manual === 'boolean') return manual;
  if (loc.id === CLUB) return false; // klubové vody – zapína sa ručne v profile
  const lock = lockOf(loc);
  if (!lock) return true;
  if (lock.level) return (profile.level ?? 1) >= lock.level;
  if (lock.fish) return caught.has(lock.fish);
  return false; // platené oblasti (Palm Island) treba zapnúť ručne
}

export function lockText(loc, idx, nameOf = (f) => f.name) {
  if (loc.id === CLUB) return tt('len pre členov klubu');
  const lock = lockOf(loc);
  if (!lock) return '';
  if (lock.manual) return tt('zapni v profile');
  if (lock.level) return tt`úroveň ${lock.level}`;
  const fish = lock.fish && idx.fishById.get(lock.fish);
  if (lock.fish) return tt`chyť ${fish ? nameOf(fish) : tt('rybu')}`;
  return tt`${lock.coins} fishcoins na ${lock.days} dní`;
}

/** Najlacnejšia návnada z kategórie, ktorú hráč s daným levelom môže kúpiť. */
export function baitFor(category, level, idx) {
  const all = idx.baitsByCat.get(category) ?? [];
  const usable = all.filter((b) => b.level <= level);
  if (!usable.length) {
    const first = [...all].sort((a, b) => a.level - b.level)[0];
    return { bait: first ?? null, fb: 0, fc: 0, lockedLevel: first?.level ?? 0 };
  }
  const cost = (b) => {
    if (b.uses < 0) return { fb: 0, fc: 0, once: b.fc || b.fb ? true : false }; // trvalá návnada
    if (b.fb > 0) return { fb: b.fb / b.uses, fc: 0 };
    if (b.fc > 0) return { fb: 0, fc: b.fc / b.uses };
    return { fb: 0, fc: 0 };
  };
  const rank = (b) => {
    const c = cost(b);
    return c.fc > 0 ? 1e6 + c.fc : c.fb;
  };
  const best = [...usable].sort((a, b) => rank(a) - rank(b))[0];
  // návnady, ktoré sa nedajú bežne kúpiť (tuna/marlin/barracuda/monster lure) – nie dough a háčik
  const special = best.fb === 0 && best.fc === 0 && !['dough', 'hook'].includes(category);
  return { bait: best, ...cost(best), lockedLevel: 0, special };
}

/**
 * Všetky kombinácie oblasť + miesto + návnada s rybami, ktoré tam berú.
 * `fishFilter(fish)` rozhoduje, ktoré ryby sa rátajú (napr. len tie, čo berú teraz).
 */
export function combos(game, idx, fishFilter = () => true) {
  const out = new Map();
  for (const f of game.fish) {
    if (!fishFilter(f)) continue;
    for (const o of f.odds ?? []) {
      for (const spot of spotsFor(f, o.loc, idx)) {
        const key = `${o.loc}|${spot}|${o.bait}`;
        if (!out.has(key)) out.set(key, { key, loc: o.loc, spot, bait: o.bait, fish: [] });
        out.get(key).fish.push({ fish: f, chance: o.chance, luck: o.luck });
      }
    }
  }
  return [...out.values()];
}

export const bestOdds = (fish, locFilter = () => true) =>
  (fish.odds ?? []).filter((o) => locFilter(o.loc)).sort((a, b) => b.chance - a.chance)[0] ?? null;

/** Rozparsuje vložený text (názvy rýb po riadkoch / čiarkach) na ID rýb. */
export function parseNames(text, idx) {
  const ids = [];
  const unknown = [];
  for (const raw of text.split(/[\n,;\t]+/)) {
    const n = normName(raw);
    if (!n) continue;
    const f = idx.byName.get(n);
    if (f) ids.push(f.id);
    else unknown.push(raw.trim());
  }
  return { ids: [...new Set(ids)], unknown };
}

export const fmtDuration = (min) => {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h >= 48 ? `${Math.round(h / 24)}d` : m ? `${h}h ${m}m` : `${h}h`;
};
export const oneIn = (chance) => (chance ? tt`1 z ${Number((1 / chance).toPrecision(2)).toLocaleString(locale())}` : '–');
export const pct = (chance) => (chance < 1e-4 ? '<0,01 %' : `${Number((chance * 100).toPrecision(2)).toLocaleString(locale())} %`);
