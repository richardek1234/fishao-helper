import * as L from './logic.js';
import * as S from './storage.js';

const IMG = 'https://www.fishao.net/images/fish';
const ENERGY_COST = 5.25; // najvýhodnejší balík: 100 energie za 525 fishbucks

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const num = (n) => Math.round(n).toLocaleString('sk');
const dec = (n) => n.toLocaleString('sk', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pad = (n) => String(n).padStart(2, '0');
const getJSON = async (url) => {
  const r = await fetch(url, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.json();
};

const TABS = [
  ['now', '🐟', 'Teraz'],
  ['dex', '📖', 'Fishdex'],
  ['profit', '💰', 'Profit'],
  ['profile', '👤', 'Profil'],
];

let game, idx, store;
let market = { prices: {}, fetchedAt: null, error: null };
const ui = {
  tab: location.hash.slice(1).split('/')[0] || 'now',
  now: { lockedAreas: false, lockedFish: false, later: false, bait: '' },
  dex: { q: '', rating: 0, area: '', bait: '', status: 'all', onlyNow: false, sort: 'name' },
  profit: { locked: false, noCoins: true, energy: false, size: 'avg', all: false },
  importMsg: '',
  welcome: false,
};

/* ---------- profily + ukladanie ---------- */
const newProfile = (name) => ({ id: `p${Date.now().toString(36)}`, name, level: 1, caught: [], areas: {}, unlocked: [], clubPoints: 0, rod: 1, line: 1 });
const profile = () => store.profiles.find((p) => p.id === store.active) ?? store.profiles[0];
const defaultStore = () => {
  const p = newProfile('Ja');
  return { active: p.id, profiles: [p] };
};

let user = null; // prihlásený Google účet (alebo null)
let authReady = !S.cloudEnabled; // už vieme, či je niekto prihlásený?
let cloud = 'off'; // off | loading | ok | error
let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    if (!user) return S.saveLocal(store);
    try {
      await S.saveCloud(store);
      cloud = 'ok';
    } catch (e) {
      cloud = 'error';
      toast(`Uloženie do cloudu zlyhalo: ${e.message}`);
    }
    renderChrome();
  }, 300);
}

// Zmena prihlásenia: po prihlásení platí cloud; ak je účet nový, nahrá sa doň lokálny fishdex.
async function onUser(u) {
  user = u;
  authReady = true;
  try {
    if (u) {
      cloud = 'loading';
      render();
      const remote = await S.loadCloud();
      if (remote) store = remote;
      // hráč s prázdnym fishdexom: raz ho pošleme rovno na profil s návodom, ako dostať fishdex z hry
      const fresh = !profile().caught.length && !store.welcomed;
      if (fresh) { store.welcomed = true; ui.tab = 'profile'; location.hash = 'profile'; ui.welcome = true; }
      if (!remote || fresh) {
        await S.saveCloud(store);
        if (!remote && !fresh) toast(`Tvoj fishdex (${profile().caught.length} rýb) je nahraný do účtu ${u.email}.`);
      }
      cloud = 'ok';
    } else {
      cloud = 'off';
      store = (await S.loadLocal()) ?? defaultStore();
    }
  } catch (e) {
    cloud = 'error';
    toast(`Synchronizácia zlyhala: ${e.message}`);
  }
  render();
}

/** Appka s prihlasovaním neukáže žiadne dáta, kým sa hráč neprihlási. */
const gated = () => S.cloudEnabled && (!user || cloud === 'loading');

function context() {
  const p = profile();
  const caught = new Set(p.caught);
  const unlockedSet = new Set(p.unlocked ?? []);
  const now = Date.now();
  const access = new Map(game.locations.map((l) => [l.id, L.hasAccess(p, l, caught)]));
  const av = new Map(game.fish.map((f) => [f.id, L.availability(f, now)]));
  const unlocked = (f) => L.isUnlocked(f, p, caught, unlockedSet);
  const rod = idx.rodById.get(p.rod) ?? game.rods[0];
  const limit = L.gearStrength(rod, p.line);
  return { p, caught, now, access, av, unlocked, rod, limit };
}

/* ---------- malé stavebné bloky ---------- */
const stars = (n) => `<span class="stars" title="${n}★"><i>${'★'.repeat(n)}</i>${'★'.repeat(5 - n)}</span>`;
const locName = (id) => idx.locById.get(id)?.name ?? `#${id}`;
const baitName = (c) => game.baitCategories[c] ?? c;
const price = (f) => market.prices[f.id]?.price ?? null;
const coin = (v) => (v == null ? '<span class="muted">–</span>' : `<span class="fb">${num(v)}</span>`);
const requirement = (f) => [
  ...f.collections.map((c) => `dokonči kolekciu „${c}“`),
  ...f.fruitCombos.map((c) => `Jahni na Palm Islande: ${c}`),
  ...(f.clubPoints ? [`klub potrebuje ${num(f.clubPoints)} bodov`] : []),
  ...(f.clubPrice ? [`odomknutie v klube za ${f.clubPrice} fishcoinov`] : []),
  ...(f.breed ? [`chov u Rexa (${num(f.breed.cost)} fishbucks, ${f.breed.hours} h, ${Math.round(f.breed.rate * 100)} %)`] : []),
].join('; ');
const lockBadge = (f, c) => {
  if (!L.hasRequirement(f) || c.caught.has(f.id)) return '';
  return c.unlocked(f)
    ? `<span class="lock open" title="Odomknutá · ${esc(requirement(f))}">🔓</span>`
    : `<span class="lock" title="${esc(requirement(f))}">🔒</span>`;
};
const change = (f) => {
  const c = market.prices[f.id]?.change;
  if (c == null) return '';
  return `<span class="chg ${c > 0 ? 'up' : c < 0 ? 'down' : ''}">${c > 0 ? '▲' : c < 0 ? '▼' : '='} ${Math.abs(c)} %</span>`;
};
const whereText = (f, locs = f.locs) =>
  locs.map((id) => {
    const s = L.spotLabel(f, id, idx);
    return esc(locName(id)) + (s ? ` <span class="muted">(${esc(s)})</span>` : '');
  }).join(', ');

function windowText(f, a) {
  if (a.now) {
    const parts = [];
    if (f.times.length) parts.push(`ešte ${L.fmtDuration(a.minutesLeft)}`);
    if (f.dates.length && a.daysLeft <= 14) parts.push(`sezóna končí o ${a.daysLeft} d`);
    return parts.length ? `<span class="tag time">⏳ ${parts.join(' · ')}</span>` : '';
  }
  if (!a.inSeason) return `<span class="tag off">sezóna o ${a.daysUntil} d</span>`;
  return `<span class="tag soon">o ${L.fmtDuration(a.minutesUntil)}</span>`;
}

/** Kompaktný riadok ryby. `loc` = v kontexte jednej oblasti (ukáže miesto, nie zoznam oblastí). */
function fishRow(f, c, { loc = null, extra = '', bait = '' } = {}) {
  const a = c.av.get(f.id);
  const best = (f.odds ?? []).filter((o) => (!loc || o.loc === loc) && (!bait || o.bait === bait)).sort((x, y) => y.chance - x.chance)[0] ?? null;
  const spot = loc ? L.spotLabel(f, loc, idx) : '';
  const others = f.baits.filter((b) => b !== best?.bait).map(baitName).join(', ');
  const sub = [
    loc ? (spot ? `<span class="tag spot">${esc(spot)}</span>` : '') : `<span class="where">${esc(f.locs.map(locName).join(', '))}</span>`,
    best ? `<span class="chip best" title="Najlepšia návnada${others ? ` (berie aj na: ${esc(others)})` : ''}">${esc(baitName(best.bait))}</span>` : '',
  ].filter(Boolean).join(' ');
  return `<div class="fish r${f.rating} ${c.caught.has(f.id) ? 'caught' : ''} ${a.now ? '' : 'later'}" data-fish="${f.id}">
    <img src="${IMG}/${f.id}.png" alt="" loading="lazy">
    <div class="f-main">
      <div class="f-name"><b>${esc(f.name)}</b> ${lockBadge(f, c)}</div>
      <div class="f-sub">${stars(f.rating)} ${sub}</div>
    </div>
    <div class="f-side">
      <div>${best ? `<span title="Šanca na úlovok ${bait ? 'na zvolenú návnadu' : 's najlepšou návnadou'}">${L.oneIn(best.chance)}</span>` : ''}${extra ? ` ${extra}` : ''}</div>
      <div class="f-meta">${windowText(f, a) || coin(price(f))}</div>
    </div>
    <button class="check" data-toggle="${f.id}" title="Označiť ako chytenú / nechytenú">✓</button>
  </div>`;
}

/* ---------- TAB: Teraz ---------- */
function renderNow() {
  const c = context();
  const o = ui.now;
  const fishOk = (f) => !c.caught.has(f.id) && (o.lockedFish || c.unlocked(f)) && (!o.bait || f.baits.includes(o.bait));
  const okLoc = (id) => o.lockedAreas || c.access.get(id);
  const fresh = game.fish.filter(fishOk);
  const nowFish = fresh.filter((f) => c.av.get(f.id).now);
  const reachableNow = nowFish.filter((f) => f.locs.some(okLoc));
  const soon = fresh
    .filter((f) => { const a = c.av.get(f.id); return a.inSeason && !a.inHours && f.locs.some(okLoc); })
    .sort((x, y) => c.av.get(x.id).minutesUntil - c.av.get(y.id).minutesUntil);
  const offSeason = fresh.filter((f) => !c.av.get(f.id).inSeason).length;
  const hiddenLocked = game.fish.filter((f) => !c.caught.has(f.id) && !c.unlocked(f)).length;

  // odporúčania: pre každé miesto najlepšia návnada podľa súčtu šancí na nový druh
  const bySpot = new Map();
  for (const x of L.combos(game, idx, (f) => fishOk(f) && c.av.get(f.id).now)) {
    if (x.loc >= 200 || !c.access.get(x.loc)) continue;
    const b = L.baitFor(x.bait, c.p.level, idx);
    if (b.lockedLevel) continue;
    x.total = x.fish.reduce((s, r) => s + r.chance, 0);
    x.baitInfo = b;
    const k = `${x.loc}|${x.spot}`;
    if (!bySpot.has(k) || bySpot.get(k).total < x.total) bySpot.set(k, x);
  }
  // najlepšie miesto + návnada pre každú oblasť
  const bestByLoc = new Map();
  for (const x of bySpot.values()) if (!bestByLoc.has(x.loc) || bestByLoc.get(x.loc).total < x.total) bestByLoc.set(x.loc, x);

  // poradie oblastí ako v hre: Rio Tropical, Laketown, potom ostatné podľa mapy
  const order = (l) => (l.id === 2 ? 0 : l.id === 1 ? 1 : game.locations.indexOf(l) + 2);
  const t = L.nextTournament(c.now);
  const groups = game.locations
    .filter((l) => okLoc(l.id))
    .map((l) => {
      const chance = (f) => Math.max(0, ...(f.odds ?? []).filter((x) => x.loc === l.id && (!o.bait || x.bait === o.bait)).map((x) => x.chance));
      // najprv tie, čo berú (od najľahšej), potom podľa toho, kedy začnú
      const wait = (f) => { const a = c.av.get(f.id); return a.now ? 0 : a.inSeason ? a.minutesUntil : 1e6 + a.daysUntil; };
      const fish = (o.later ? fresh : nowFish).filter((f) => f.locs.includes(l.id)).sort((x, y) => wait(x) - wait(y) || chance(y) - chance(x));
      return { l, fish, biting: fish.filter((f) => c.av.get(f.id).now).length };
    })
    .filter((g) => g.fish.length)
    .map((g) => ({ ...g, rec: bestByLoc.get(g.l.id) }))
    .sort((a, b) => order(a.l) - order(b.l));

  return `
  <section class="stats">
    <div class="stat"><b>${reachableNow.length}</b><span>nových rýb berie práve teraz</span></div>
    <div class="stat"><b>${soon.length}</b><span>začne brať neskôr dnes</span></div>
    <div class="stat"><b>${offSeason}</b><span>nových je mimo sezóny</span></div>
    <div class="stat"><b>${esc(t.name)}</b><span>ďalší turnaj o ${L.fmtDuration(Math.max(1, Math.round((t.starts - c.now) / 60000)))}</span></div>
  </section>

  <div class="toolbar">
    <span class="toolbar-label">Návnada</span>
    <select data-ui="now.bait" class="pill-select ${o.bait ? 'on' : ''}">${opt('', 'všetky návnady', o.bait)}${Object.entries(game.baitCategories).map(([k, v]) => opt(k, v, o.bait)).join('')}</select>
    <span class="toolbar-label">Zobraziť aj</span>
    <label class="inline" title="Ryby, ktoré sú v sezóne mimo svojich hodín alebo úplne mimo sezóny"><input type="checkbox" data-ui="now.later" ${o.later ? 'checked' : ''}> 💤 ryby, čo teraz neberú</label>
    <label class="inline" title="Oblasti, kam sa podľa profilu zatiaľ nedostaneš"><input type="checkbox" data-ui="now.lockedAreas" ${o.lockedAreas ? 'checked' : ''}> 🗺️ zamknuté oblasti</label>
    <label class="inline" title="Klubové ryby, kolekcie fosílií, ovocné kombá, chov u Rexa. Čo máš odomknuté, nastavíš v Profile alebo v detaile ryby."><input type="checkbox" data-ui="now.lockedFish" ${o.lockedFish ? 'checked' : ''}> 🔒 ryby s nesplnenou podmienkou <span class="n">${hiddenLocked}</span></label>
  </div>

  <h2>Kam ísť po nové ryby <small>nové ryby podľa oblastí, od najľahšej</small></h2>
  <div class="areas">${groups.map((g) => `
    <section class="area-card">
      <header>
        <div class="area-title"><b>${esc(g.l.name)}</b>
          <div class="area-tip">${g.rec ? ''
            : !c.access.get(g.l.id) ? `🔒 ${esc(L.lockText(g.l, idx))}` : L.TOURNAMENT_LOCS.has(g.l.id) ? 'len počas turnaja' : g.l.id === L.BACKYARD ? 'vlastný rybník (chov)' : ''}</div>
        </div>
        <span class="count" title="Nové ryby, ktoré tu teraz berú${o.later ? ' / všetky nové ryby v oblasti' : ''}">${g.biting}${o.later ? ` / ${g.fish.length}` : ''}</span>
      </header>
      <div class="area-list">${g.fish.map((f) => fishRow(f, c, { loc: g.l.id, bait: o.bait })).join('')}</div>
    </section>`).join('') || '<p class="muted">V dostupných oblastiach teraz neberie nič nové. Skús zapnúť zamknuté oblasti alebo pozri „Čoskoro“.</p>'}</div>

  <h2>Čoskoro začnú brať <small>v sezóne, ale mimo svojich hodín</small></h2>
  <div class="rows3">${soon.slice(0, 30).map((f) => fishRow(f, c, { bait: o.bait })).join('') || '<p class="muted">Nič.</p>'}</div>
  ${soon.length > 30 ? `<p class="muted">… a ďalších ${soon.length - 30}. Všetky nájdeš vo Fishdexe.</p>` : ''}`;
}

/* ---------- TAB: Fishdex ---------- */
function dexList(c) {
  const d = ui.dex;
  const q = L.normName(d.q);
  const list = game.fish.filter((f) =>
    (!q || L.normName(f.name).includes(q)) &&
    (!d.rating || f.rating === d.rating) &&
    (!d.area || f.locs.includes(+d.area)) &&
    (!d.bait || f.baits.includes(d.bait)) &&
    (d.status === 'all' || (d.status === 'caught') === c.caught.has(f.id)) &&
    (!d.onlyNow || c.av.get(f.id).now));
  const chance = (f) => L.bestOdds(f)?.chance ?? 0;
  const sorts = {
    name: (a, b) => a.name.localeCompare(b.name),
    rare: (a, b) => b.rating - a.rating || chance(a) - chance(b),
    easy: (a, b) => chance(b) - chance(a),
    price: (a, b) => (price(b) ?? -1) - (price(a) ?? -1),
    change: (a, b) => (market.prices[b.id]?.change ?? -999) - (market.prices[a.id]?.change ?? -999),
  };
  return list.sort(sorts[d.sort]);
}

function dexResults() {
  const c = context();
  const list = dexList(c);
  return `<p class="muted">${list.length} rýb · chytených z nich ${list.filter((f) => c.caught.has(f.id)).length}</p>
  <div class="grid">${list.map((f) => {
    const a = c.av.get(f.id);
    return `<div class="card r${f.rating} ${c.caught.has(f.id) ? 'caught' : ''}" data-fish="${f.id}">
      <button class="check" data-toggle="${f.id}" title="Označiť ako chytenú / nechytenú">✓</button>
      <img src="${IMG}/${f.id}.png" alt="" loading="lazy">
      <b>${esc(f.name)}</b>
      <div>${stars(f.rating)} <span class="dot ${a.now ? 'on' : a.inSeason ? 'soon' : 'off'}" title="${a.now ? 'berie teraz' : a.inSeason ? `začne o ${L.fmtDuration(a.minutesUntil)}` : `sezóna o ${a.daysUntil} d`}"></span> ${lockBadge(f, c)}</div>
      <div class="muted small">${esc(f.locs.map(locName).join(', '))}</div>
      <div class="small">${coin(price(f))} ${change(f)}</div>
    </div>`;
  }).join('')}</div>`;
}

const opt = (v, label, cur) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(label)}</option>`;

function renderDex() {
  const d = ui.dex;
  return `<div class="toolbar">
    <input type="search" placeholder="Hľadať rybu…" value="${esc(d.q)}" data-ui="dex.q" autofocus>
    <select data-ui="dex.status">${opt('all', 'Všetky', d.status)}${opt('missing', 'Nechytené', d.status)}${opt('caught', 'Chytené', d.status)}</select>
    <select data-ui="dex.rating" data-num>${opt(0, 'Každá vzácnosť', d.rating)}${[1, 2, 3, 4, 5].map((n) => opt(n, '★'.repeat(n), d.rating)).join('')}</select>
    <select data-ui="dex.area">${opt('', 'Všetky oblasti', d.area)}${game.locations.map((l) => opt(l.id, l.name, d.area)).join('')}</select>
    <select data-ui="dex.bait">${opt('', 'Každá návnada', d.bait)}${Object.entries(game.baitCategories).map(([k, v]) => opt(k, v, d.bait)).join('')}</select>
    <select data-ui="dex.sort">${opt('name', 'Podľa názvu', d.sort)}${opt('rare', 'Najvzácnejšie', d.sort)}${opt('easy', 'Najľahšie', d.sort)}${opt('price', 'Najdrahšie', d.sort)}${opt('change', 'Cena najviac rastie', d.sort)}</select>
    <label class="inline"><input type="checkbox" data-ui="dex.onlyNow" ${d.onlyNow ? 'checked' : ''}> berú teraz</label>
  </div>
  <div id="dex-results">${dexResults()}</div>`;
}

/* ---------- TAB: Profit ---------- */
const rodLabel = (r) => {
  const cost = L.rodCost(r);
  const per = r.uses < 0 ? 'neopotrebuje sa' : cost.fb ? `${dec(cost.fb)} fb/nához` : `${cost.fc.toLocaleString('sk', { maximumFractionDigits: 2 })} fishcoinu/nához`;
  return `${r.name} · sila ${r.power} · ${per}`;
};

function renderProfit() {
  const c = context();
  const o = ui.profit;
  const rod = L.rodCost(c.rod);
  const fixed = rod.fb + (o.energy ? ENERGY_COST : 0);
  const rows = [];
  const tooBig = new Set();
  // 1. len ryby, ktoré berú práve teraz a ktoré má hráč odomknuté
  for (const x of L.combos(game, idx, (f) => c.av.get(f.id).now && (o.locked || c.unlocked(f)))) {
    if (x.loc >= 200 || (!o.locked && !c.access.get(x.loc))) continue;
    // 3. návnada: zadarmo alebo za fishbucks; špeciálne (monster, tuna…) nikdy, fishcoinové voliteľne
    const b = L.baitFor(x.bait, c.p.level, idx);
    if (b.special || (b.lockedLevel && !o.locked)) continue;
    if (o.noCoins && (b.fc > 0 || (b.once && b.bait?.fc > 0))) continue;
    // 2. veľkosť: ryby, ktoré výbava neutiahne, sa nerátajú
    const landable = x.fish.filter((r) => L.canLand(r.fish, c.limit, o.size));
    x.fish.filter((r) => !landable.includes(r)).forEach((r) => tooBig.add(r.fish.id));
    if (!landable.length) continue;
    // 4. + 5. dnešná cena × šanca na úlovok
    const parts = landable.map((r) => ({ ...r, value: r.chance * (price(r.fish) ?? 0) })).sort((p, q) => q.value - p.value);
    const ev = parts.reduce((s, r) => s + r.value, 0);
    rows.push({ ...x, b, parts, ev, lost: x.fish.length - landable.length, net: ev - b.fb - fixed });
  }
  rows.sort((a, b) => b.net - a.net);
  const shown = o.all ? rows : rows.slice(0, 15);
  const baitCost = (b) => b.lockedLevel ? `od levelu ${b.lockedLevel}` : b.fb ? `${dec(b.fb)} fb / nához` : b.fc ? `${b.fc.toLocaleString('sk', { maximumFractionDigits: 2 })} fishcoinu / nához` : b.once ? 'trvalá (fishcoiny)' : 'zadarmo';
  const costs = (r) => [r.b.fb ? `návnada ${dec(r.b.fb)}` : '', rod.fb ? `prút ${dec(rod.fb)}` : '', o.energy ? `energia ${dec(ENERGY_COST)}` : ''].filter(Boolean);

  return `
  ${market.error ? `<p class="banner err">Ceny z marketu sa nepodarilo načítať (${esc(market.error)}).</p>` : ''}
  ${!L.marketOpen(c.now) ? '<p class="banner">V nedeľu (UTC) je trh zatvorený – ryby si nechaj na pondelok alebo ber ceny s rezervou.</p>' : ''}
  <h2>Kde sa teraz oplatí chytať <small>očakávaný čistý zisk na jeden nához</small></h2>
  <div class="gear">
    <label>Prút <select data-prof="rod">${game.rods.map((r) => opt(r.id, rodLabel(r), c.rod.id)).join('')}</select></label>
    <label>Vlasec <select data-prof="line">${L.LINE_LENGTHS.map((cm, i) => opt(i + 1, `level ${i + 1} · ${cm} cm`, c.p.line ?? 1)).join('')}</select></label>
    <label>Ryby rátať podľa <select data-ui="profit.size">${opt('avg', 'priemernej veľkosti', o.size)}${opt('max', 'maximálnej veľkosti', o.size)}</select></label>
    <div class="gear-sum">utiahneš ryby do <b>${num(c.limit)} cm</b>${tooBig.size ? `<span class="muted"> · ${tooBig.size} rýb je priveľkých</span>` : ''}</div>
  </div>
  <div class="toolbar">
    <label class="inline"><input type="checkbox" data-ui="profit.noCoins" ${o.noCoins ? 'checked' : ''}> len návnady zadarmo / za fishbucks</label>
    <label class="inline" title="Ak energiu dokupuješ: 100 energie = 525 fishbucks"><input type="checkbox" data-ui="profit.energy" ${o.energy ? 'checked' : ''}> rátať kupovanú energiu (${dec(ENERGY_COST)} fb / nához)</label>
    <label class="inline"><input type="checkbox" data-ui="profit.locked" ${o.locked ? 'checked' : ''}> aj zamknuté oblasti, ryby a návnady</label>
    <span class="muted small">ceny z ${market.fetchedAt ? new Date(market.fetchedAt).toLocaleString('sk', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' }) : '–'}</span>
  </div>
  <table class="tbl">
    <thead><tr><th>#</th><th>Oblasť</th><th>Návnada</th><th class="r">Zisk / nához</th><th>Na čom zarobíš najviac</th></tr></thead>
    <tbody>${shown.map((r, i) => `<tr class="${r.net < 0 ? 'neg' : ''}">
      <td class="muted">${i + 1}</td>
      <td><b>${esc(locName(r.loc))}</b>${r.spot ? `<br><span class="tag spot">${esc(r.spot)}</span>` : ''}${!c.access.get(r.loc) ? ' <span class="tag off">🔒</span>' : ''}</td>
      <td><b>${esc(baitName(r.bait))}</b><br><span class="muted small">${r.b.bait && r.b.bait.name !== baitName(r.bait) ? `${esc(r.b.bait.name)} · ` : ''}${baitCost(r.b)}</span></td>
      <td class="r"><b class="fb big">${dec(r.net)}</b>${costs(r).length ? `<br><span class="muted small">${dec(r.ev)} − ${costs(r).join(' − ')}</span>` : ''}</td>
      <td class="small">${r.parts.slice(0, 3).map((p) => `<span class="contrib" data-fish="${p.fish.id}">${esc(p.fish.name)} <span class="muted">${coin(price(p.fish))} × ${L.pct(p.chance)}</span></span>`).join('')}${r.lost ? `<span class="muted">${r.lost} priveľkých rýb sa neráta</span>` : ''}</td>
    </tr>`).join('') || '<tr><td colspan="5" class="muted">S touto výbavou a filtrami teraz nič nevychádza.</td></tr>'}</tbody>
  </table>
  ${rows.length > shown.length ? `<p><button class="btn" data-act="profit-all">Zobraziť všetkých ${rows.length}</button></p>` : ''}
  <details class="explain"><summary>Ako sa to počíta</summary>
    <p>Pre každú oblasť + miesto + návnadu: súčet <b>šanca na rybu × dnešná cena na trhu</b> cez ryby, ktoré tam <b>práve teraz berú</b>, máš ich odomknuté a tvoja výbava ich utiahne. Od toho sa odčíta cena jedného použitia návnady a prútu (a energie, ak ju kupuješ).</p>
    <p>Výbava: hra porovnáva veľkosť ryby s priemerom sily prútu a dĺžky vlasca. Ryba nad týmto limitom sa dá chytiť, ale ťažko – tu sa preto neráta vôbec. Prepínač rozhoduje, či sa ryba posudzuje podľa priemernej alebo maximálnej veľkosti.</p>
    <p>Šance sú z wiki a platia pre bežné podmienky (bez Luck Potion). Prúty a návnady len za fishcoiny sa do fishbucks neprepočítavajú. Ber to ako poradie, nie presnú účtovačku.</p>
  </details>`;
}

/* ---------- TAB: Profil ---------- */
function renderProfile() {
  const c = context();
  const total = game.fish.length;
  const areas = game.locations.map((l) => {
    const fish = game.fish.filter((f) => f.locs.includes(l.id));
    return { l, n: fish.length, got: fish.filter((f) => c.caught.has(f.id)).length };
  });
  const club = c.access.get(L.CLUB);
  const clubFish = game.fish.filter((f) => f.locs.includes(L.CLUB));
  const byPoints = clubFish.filter((f) => f.clubPoints);
  const paid = clubFish.filter((f) => f.clubPrice).sort((a, b) => a.clubPrice - b.clubPrice);
  const unlockedSet = new Set(c.p.unlocked ?? []);
  return `
  <div class="cols">
    <section class="panel">
      <h2>Profil</h2>
      <label class="field">Meno <input type="text" value="${esc(c.p.name)}" data-prof="name"></label>
      <label class="field">Level <input type="number" min="1" max="999" value="${c.p.level}" data-prof="level"></label>
      <p class="btns">
        <button class="btn" data-act="new-profile">+ Nový profil</button>
        <button class="btn" data-act="export">Export (JSON)</button>
        <label class="btn">Import (JSON)<input type="file" accept="application/json" data-act="import-file" hidden></label>
        ${store.profiles.length > 1 ? '<button class="btn danger" data-act="delete-profile">Zmazať profil</button>' : ''}
      </p>
      <p class="muted small">Level určuje, ktoré oblasti a návnady sa ti rátajú do odporúčaní. ${user ? `Fishdex sa ukladá do tvojho Google účtu (${esc(user.email)}).` : 'Fishdex sa ukladá len v tomto prehliadači.'}</p>

      <h2>Klub</h2>
      ${club ? `
        <label class="field">Body klubu <input type="number" min="0" step="50" value="${c.p.clubPoints ?? 0}" data-prof="clubPoints"></label>
        <p class="muted small">Podľa bodov je odomknutých <b>${byPoints.filter((f) => c.unlocked(f)).length} z ${byPoints.length}</b> klubových rýb. Ryby za fishcoiny zaškrtni, ak ich klub kúpil:</p>
        <div class="unlock-list">${paid.map((f) => `<label class="inline"><input type="checkbox" data-unlock="${f.id}" ${unlockedSet.has(f.id) || c.caught.has(f.id) ? 'checked' : ''} ${c.caught.has(f.id) ? 'disabled' : ''}> ${esc(f.name)} <span class="muted small">${f.clubPrice} fc</span></label>`).join('')}</div>`
      : '<p class="muted small">Klubové ryby sú skryté. Ak si v klube, zaškrtni <b>Club area</b> v zozname oblastí – potom tu nastavíš body klubu a odomknuté ryby.</p>'}
      <p class="muted small">Ostatné ryby s podmienkou (fosílie, ovocné kombá, chov) odomkneš v detaile ryby tlačidlom „Mám odomknutú“.</p>

      <h2>Hromadné označenie chytených</h2>
      <p class="muted small">Vlož názvy rýb (každú na nový riadok alebo oddelené čiarkou) tak, ako ich máš vo Fishdexe v hre.
        <button class="link" data-act="welcome">Ako dostať zoznam z hry?</button></p>
      <textarea rows="5" id="import-names" placeholder="Achilles Tang&#10;African Butter Catfish&#10;Alpine Bullhead"></textarea>
      <p class="btns"><button class="btn primary" data-act="import-names">Označiť ako chytené</button>
      <button class="btn danger" data-act="clear-caught">Odznačiť všetko</button></p>
      ${ui.importMsg ? `<p class="banner">${ui.importMsg}</p>` : ''}
    </section>

    <section class="panel">
      <h2>Oblasti <small>${c.caught.size} / ${total} druhov</small></h2>
      <p class="muted small">Zaškrtni oblasti, kam sa vieš dostať. Predvolené podľa levelu; Palm Island a Club area treba zapnúť ručne.
        ${Object.keys(c.p.areas ?? {}).length ? '<button class="link" data-act="reset-areas">vrátiť predvolené</button>' : ''}</p>
      ${areas.map(({ l, n, got }) => `
        <label class="area">
          <input type="checkbox" data-area="${l.id}" ${c.access.get(l.id) ? 'checked' : ''}>
          <span class="area-name">${esc(l.name)}${L.lockText(l, idx) ? ` <span class="muted small">${esc(L.lockText(l, idx))}</span>` : ''}</span>
          <span class="bar"><i style="width:${n ? (got / n) * 100 : 0}%"></i></span>
          <span class="area-n">${got} / ${n}</span>
        </label>`).join('')}
    </section>
  </div>
  <p class="muted small">Herné dáta z <a href="https://www.fishao.net/wiki" target="_blank" rel="noopener">FISHAO Wiki</a>, stiahnuté ${new Date(game.updatedAt).toLocaleString('sk')}.</p>`;
}

/* ---------- detail ryby ---------- */
function localTimes(range) {
  const off = -new Date().getTimezoneOffset();
  return range.split('-').map((t) => {
    const m = (((+t.slice(0, 2) * 60 + +t.slice(3) + off) % 1440) + 1440) % 1440;
    return `${pad(Math.floor(m / 60))}:${pad(m % 60)}`;
  }).join('–');
}
const seasonText = (r) => r.split('-').map((d) => `${+d.slice(3)}.${+d.slice(0, 2)}.`).join(' – ');

function renderModal(id) {
  const f = idx.fishById.get(id);
  if (!f) return '';
  const c = context();
  const a = c.av.get(f.id);
  const m = market.prices[f.id];
  const has = c.caught.has(f.id);
  const maxChance = Math.max(...(f.odds ?? []).map((o) => o.chance), 0);
  const req = requirement(f);
  const manual = (c.p.unlocked ?? []).includes(f.id);
  const odds = [...(f.odds ?? [])].sort((x, y) => y.chance - x.chance);
  const fit = f.avg > c.limit
    ? `<span class="tag warn">na tvoju výbavu (${num(c.limit)} cm) priveľká</span>`
    : f.max > c.limit ? `<span class="tag time">kusy nad ${num(c.limit)} cm budú ťažké</span>` : '<span class="tag on">tvoja výbava ju utiahne</span>';
  return `<div class="sheet r${f.rating}" role="dialog" aria-modal="true">
    <button class="close" data-act="close" aria-label="Zavrieť">×</button>
    <div class="sheet-head">
      <img src="${IMG}/${f.id}.png" alt="">
      <div>
        <h1>${esc(f.name)}</h1>
        <div>${stars(f.rating)} <span class="muted">#${f.id}</span> ${f.factor < 1 ? `<span class="tag warn">${Math.round(1 / f.factor)}× vzácnejšia než bežná ${f.rating}★</span>` : ''}</div>
        <div class="state">${a.now ? '<span class="tag on">berie teraz</span>' : ''} ${windowText(f, a)}</div>
        <div class="btns">
          <button class="btn ${has ? '' : 'primary'}" data-toggle="${f.id}">${has ? '✓ Chytená – odznačiť' : 'Označiť ako chytenú'}</button>
          ${req && !has ? (manual || !c.unlocked(f)
            ? `<button class="btn" data-unlock-btn="${f.id}">${manual ? '🔓 Odomknutá – zrušiť' : '🔒 Mám odomknutú'}</button>`
            : '<span class="tag on">🔓 odomknutá bodmi klubu</span>') : ''}
        </div>
      </div>
    </div>
    <dl class="facts">
      <dt>Kde</dt><dd>${f.locs.map((l) => `${whereText(f, [l])}${c.access.get(l) ? '' : ` <span class="tag off">🔒 ${esc(L.lockText(idx.locById.get(l), idx))}</span>`}`).join('<br>')}</dd>
      <dt>Návnada</dt><dd>${f.baits.map((b) => `<span class="chip">${esc(baitName(b))}</span>`).join(' ')}</dd>
      <dt>Čas</dt><dd>${f.times.length ? f.times.map((t) => `${esc(t.replace('-', '–'))} UTC <span class="muted">(${localTimes(t)} u teba)</span>`).join('<br>') : 'celý deň'}</dd>
      <dt>Sezóna</dt><dd>${f.dates.length ? f.dates.map(seasonText).join(', ') : 'celý rok'}</dd>
      <dt>Veľkosť</dt><dd>${f.min}–${f.max} cm <span class="muted">(priemer ${f.avg} cm)</span> ${fit}</dd>
      <dt>Trh</dt><dd>${m ? `${coin(m.price)} ${change(f)} <span class="muted">· shiny ${num(m.shiny)}</span>` : '<span class="muted">bez ceny</span>'}</dd>
      ${f.exp ? `<dt>Exp</dt><dd>${f.exp[0]}–${f.exp[1]}</dd>` : ''}
      ${req ? `<dt>Podmienka</dt><dd>${esc(req)}</dd>` : ''}
    </dl>
    ${odds.length ? `<h3>Šanca na úlovok</h3>
    <table class="tbl compact"><thead><tr><th>Oblasť</th><th>Návnada</th><th class="r">Šanca</th><th class="r">S Luck Potion</th></tr></thead><tbody>
      ${odds.map((o) => `<tr class="${o.chance === maxChance ? 'best' : ''}"><td>${esc(locName(o.loc))}</td><td>${esc(baitName(o.bait))}</td><td class="r">${L.oneIn(o.chance)} <span class="muted">(${L.pct(o.chance)})</span></td><td class="r muted">${o.luck && o.luck !== o.chance ? L.oneIn(o.luck) : '–'}</td></tr>`).join('')}
    </tbody></table>` : ''}
    ${f.description ? `<p class="desc">${esc(f.description)}</p>` : ''}
    <p><a href="https://www.fishao.net/wiki/fish/${f.id}" target="_blank" rel="noopener">Otvoriť na FISHAO Wiki ↗</a></p>
  </div>`;
}

const AI_PROMPT = `Vo videu scrollujem svoj Fishdex z hry FISHAO. Vypíš názvy všetkých rýb, ktoré mám CHYTENÉ – majú farebný obrázok a tmavý názov. Nechytené ryby (sivý obrázok a sivý názov) vynechaj. Názvy píš presne tak, ako sú v hre (po anglicky), každý na nový riadok, bez číslovania a bez akéhokoľvek ďalšieho textu. Prejdi celé video a žiadnu rybu nevynechaj.`;

function renderWelcome() {
  return `<div class="sheet welcome" role="dialog" aria-modal="true">
    <button class="close" data-act="close" aria-label="Zavrieť">×</button>
    <h2>🎣 Vitaj! Nahraj si svoj fishdex</h2>
    <p>Aby ti appka ukazovala len ryby, ktoré ti ešte chýbajú, potrebuje vedieť, čo už máš chytené. Klikať stovky rýb ručne nemusíš – zvládneš to za pár minút:</p>
    <ol class="steps">
      <li><b>Nahraj si obrazovku.</b> V hre otvor Fishdex a spusti nahrávanie obrazovky. Pomaly prescrolluj celý zoznam od prvej ryby po poslednú, aby bol každý názov aspoň chvíľu čitateľný.</li>
      <li><b>Daj video umelej inteligencii.</b> Nahraj ho do Gemini, ChatGPT alebo Claude – podľa toho, čo používaš a čo ti video prijme. Ak ti video nezoberie, pošli namiesto neho screenshoty Fishdexu.</li>
      <li><b>Pošli k nemu túto správu:</b>
        <blockquote id="ai-prompt">${esc(AI_PROMPT)}</blockquote>
        <button class="btn" data-act="copy-prompt">📋 Skopírovať správu</button></li>
      <li><b>Vlož zoznam sem.</b> Odpoveď skopíruj do poľa „Hromadné označenie chytených“ tu v Profile a klikni <b>Označiť ako chytené</b>. Appka ti napíše, koľko rýb rozpoznala a ktoré názvy nepozná – tie doklikáš vo Fishdexe.</li>
    </ol>
    <p class="muted small">Nezabudni si hore v Profile nastaviť aj svoj <b>level</b> a oblasti, kam sa dostaneš. Tento návod nájdeš kedykoľvek v Profile pod „Ako dostať zoznam z hry?“.</p>
    <p class="btns"><button class="btn primary" data-act="welcome-go">Poďme na to</button></p>
  </div>`;
}

/* ---------- render + udalosti ---------- */
const VIEWS = { now: renderNow, dex: renderDex, profit: renderProfit, profile: renderProfile };
let openFish = +location.hash.split('/')[1] || null; // napr. #dex/757 otvorí detail ryby

// Prehliadač vstavaný v appke (Messenger, Instagram, Discord…) – Google prihlásenie v ňom nefunguje.
const UA = navigator.userAgent;
const IN_APP = /FBAN|FBAV|FB_IAB|Instagram|Messenger|Line\/|TikTok|Snapchat|Discord|Twitter|; wv\)/i.test(UA)
  || (/iPhone|iPad|iPod/.test(UA) && !/Safari\//.test(UA));
let gateHelp = IN_APP;

function renderGate() {
  const help = `<div class="gate-help">
      <b>${IN_APP ? '⚠️ Stránku máš otvorenú v prehliadači inej appky' : 'Prihlásenie nejde?'}</b>
      <p>Prihlásenie cez Google funguje len v normálnom prehliadači (Safari, Chrome). Ak si odkaz otvoril z Messengera, Instagramu, Discordu a podobne, ťukni na ikonu kompasu alebo na ⋯ a zvoľ <b>Otvoriť v prehliadači</b> – alebo si odkaz skopíruj a vlož ho do Safari či Chrome.</p>
      <button class="btn" data-act="copy-link">📋 Skopírovať odkaz</button>
    </div>`;
  return `<div class="gate"><div class="gate-card">
    <div class="gate-logo">🎣</div>
    <h1>Fishao Helper</h1>
    <p>Tvoj osobný fishdex, ryby, ktoré práve berú, a najvýnosnejšie miesta na chytanie.</p>
    ${!authReady || cloud === 'loading'
      ? '<p class="muted">Načítavam…</p>'
      : '<button class="btn primary big" data-act="sign-in">Prihlásiť sa cez Google</button><p class="muted small">Fishdex sa uloží k tvojmu účtu a nikto iný ho neuvidí.</p>'
        + (gateHelp ? help : '<button class="link" data-act="gate-help">Prihlásenie nejde?</button>')}
  </div></div>`;
}

function renderChrome() {
  document.body.classList.toggle('gated', gated());
  if (gated()) return;
  $('#tabs').innerHTML = TABS.map(([k, icon, label]) => `<button class="${ui.tab === k ? 'active' : ''}" data-tab="${k}"><span>${icon}</span> ${label}</button>`).join('');
  $('#profile-select').innerHTML = store.profiles.map((p) => `<option value="${p.id}" ${p.id === store.active ? 'selected' : ''}>${esc(p.name)} · lvl ${p.level}</option>`).join('');
  $('#auth').innerHTML = !user ? '' :
    `<span class="who" title="${esc(user.email)} · ${cloud === 'ok' ? 'synchronizované' : 'chyba synchronizácie'}">${user.photoURL ? `<img src="${esc(user.photoURL)}" alt="" referrerpolicy="no-referrer">` : '<span class="who-ph">👤</span>'}<span class="sync ${cloud}"></span></span><button class="btn small" data-act="sign-out">Odhlásiť</button>`;
  const p = profile();
  const got = p.caught.length, total = game.fish.length;
  $('#progress').innerHTML = `<i style="width:${(got / total) * 100}%"></i><span>Fishdex ${got} / ${total} · ${((got / total) * 100).toFixed(1)} %</span>`;
  const d = new Date();
  $('#clock').textContent = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())} UTC`;
}
function render() {
  if (!VIEWS[ui.tab]) ui.tab = 'now';
  renderChrome();
  if (gated()) {
    $('#view').innerHTML = renderGate();
    $('#modal').hidden = true;
    return;
  }
  $('#view').innerHTML = VIEWS[ui.tab]();
  renderModalHost();
}
function renderModalHost() {
  const el = $('#modal');
  el.hidden = openFish == null && !ui.welcome;
  el.innerHTML = openFish != null ? renderModal(openFish) : ui.welcome ? renderWelcome() : '';
}
// prekreslenie po zmene dát bez straty pozície v posuvných zoznamoch
function refresh() {
  renderChrome();
  if (ui.tab === 'dex') $('#dex-results').innerHTML = dexResults();
  else {
    const scroll = [...document.querySelectorAll('.area-list')].map((el) => el.scrollTop);
    $('#view').innerHTML = VIEWS[ui.tab]();
    document.querySelectorAll('.area-list').forEach((el, i) => (el.scrollTop = scroll[i] ?? 0));
  }
  renderModalHost();
}
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), 4500);
}

function toggleIn(list, id, on) {
  const i = list.indexOf(id);
  if (i >= 0 && on !== true) list.splice(i, 1);
  else if (i < 0 && on !== false) list.push(id);
}
function toggleCaught(id) {
  toggleIn(profile().caught, id);
  save();
  refresh();
}
function toggleUnlocked(id, on) {
  const p = profile();
  toggleIn((p.unlocked ??= []), id, on);
  save();
  refresh();
}

const actions = {
  close: () => { if (openFish != null) openFish = null; else ui.welcome = false; renderModalHost(); },
  welcome: () => { ui.welcome = true; renderModalHost(); },
  'welcome-go': () => { ui.welcome = false; renderModalHost(); const ta = $('#import-names'); ta?.scrollIntoView({ behavior: 'smooth', block: 'center' }); ta?.focus({ preventScroll: true }); },
  'copy-prompt': () => navigator.clipboard.writeText(AI_PROMPT).then(() => toast('Správa je skopírovaná.'), () => toast('Kopírovanie zlyhalo – označ text a skopíruj ho ručne.')),
  'sign-in': () => S.signIn().catch((e) => {
    // zavreté či zlyhané okno: ukáž radu, ako stránku otvoriť v normálnom prehliadači
    gateHelp = true;
    if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') toast(`Prihlásenie zlyhalo: ${e.message}`);
    render();
  }),
  'gate-help': () => { gateHelp = true; render(); },
  'copy-link': () => navigator.clipboard.writeText(location.origin + location.pathname).then(() => toast('Odkaz je skopírovaný – vlož ho do Safari alebo Chrome.'), () => toast(`Skopíruj si ho ručne: ${location.origin + location.pathname}`)),
  'sign-out': () => S.signOut(),
  'profit-all': () => { ui.profit.all = true; render(); },
  'new-profile': () => {
    const name = prompt('Meno nového profilu:');
    if (!name?.trim()) return;
    const p = newProfile(name.trim());
    store.profiles.push(p);
    store.active = p.id;
    save(); render();
  },
  'delete-profile': () => {
    const p = profile();
    if (!confirm(`Naozaj zmazať profil „${p.name}“ aj s jeho fishdexom?`)) return;
    store.profiles = store.profiles.filter((x) => x.id !== p.id);
    store.active = store.profiles[0].id;
    save(); render();
  },
  'clear-caught': () => {
    const p = profile();
    if (!confirm(`Odznačiť všetkých ${p.caught.length} chytených rýb v profile „${p.name}“?`)) return;
    p.caught = [];
    ui.importMsg = '';
    save(); render();
  },
  'reset-areas': () => { profile().areas = {}; save(); render(); },
  'import-names': () => {
    const { ids, unknown } = L.parseNames($('#import-names').value, idx);
    const p = profile();
    const before = p.caught.length;
    p.caught = [...new Set([...p.caught, ...ids])];
    ui.importMsg = `Rozpoznaných ${ids.length} rýb, nových označených ${p.caught.length - before}.` +
      (unknown.length ? ` Nepoznám: <b>${unknown.slice(0, 30).map(esc).join(', ')}</b>${unknown.length > 30 ? ` … (+${unknown.length - 30})` : ''}` : '');
    save(); render();
  },
  export: () => {
    const p = profile();
    const data = { ...p, caughtNames: p.caught.map((id) => idx.fishById.get(id)?.name).filter(Boolean).sort() };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' }));
    a.download = `fishdex-${p.name.replace(/\W+/g, '_')}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
  },
};

document.addEventListener('click', (e) => {
  const t = e.target;
  const tog = t.closest('[data-toggle]');
  if (tog) return toggleCaught(+tog.dataset.toggle);
  const unl = t.closest('[data-unlock-btn]');
  if (unl) return toggleUnlocked(+unl.dataset.unlockBtn);
  const tab = t.closest('[data-tab]');
  if (tab) { ui.tab = tab.dataset.tab; location.hash = ui.tab; scrollTo(0, 0); return render(); }
  const act = t.closest('button[data-act]');
  if (act) return actions[act.dataset.act]?.();
  if (t.id === 'modal') return actions.close();
  const fish = t.closest('[data-fish]');
  if (fish) { openFish = +fish.dataset.fish; renderModalHost(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (openFish != null || ui.welcome)) actions.close(); });

function onInput(e) {
  const t = e.target;
  if (t.id === 'profile-select') { store.active = t.value; ui.importMsg = ''; save(); return render(); }
  if (t.dataset.ui) {
    const [group, key] = t.dataset.ui.split('.');
    ui[group][key] = t.type === 'checkbox' ? t.checked : 'num' in t.dataset ? +t.value : t.value;
    if (group === 'dex') return ($('#dex-results').innerHTML = dexResults());
    return render();
  }
  if (t.dataset.area) {
    const p = profile();
    (p.areas ??= {})[t.dataset.area] = t.checked;
    save(); return render();
  }
  if (t.dataset.unlock) return toggleUnlocked(+t.dataset.unlock, t.checked);
  if (t.dataset.prof) {
    const p = profile();
    const key = t.dataset.prof;
    if (key === 'name') p.name = t.value.trim() || p.name;
    else if (key === 'level') p.level = Math.max(1, Math.min(999, Math.round(+t.value) || 1));
    else if (key === 'clubPoints') p.clubPoints = Math.max(0, Math.round(+t.value) || 0);
    else if (key === 'rod' || key === 'line') p[key] = +t.value;
    save(); return render();
  }
  if (t.dataset.act === 'import-file' && t.files?.[0]) {
    t.files[0].text().then((txt) => {
      const d = JSON.parse(txt);
      if (!Array.isArray(d.caught)) throw new Error('súbor neobsahuje pole "caught"');
      const p = { ...newProfile(`${d.name ?? 'Import'}`), level: +d.level || 1, clubPoints: +d.clubPoints || 0, rod: +d.rod || 1, line: +d.line || 1 };
      p.caught = d.caught.filter((id) => idx.fishById.has(id));
      p.unlocked = Array.isArray(d.unlocked) ? d.unlocked.filter((id) => idx.fishById.has(id)) : [];
      p.areas = d.areas && typeof d.areas === 'object' ? d.areas : {};
      store.profiles.push(p);
      store.active = p.id;
      save(); render();
      toast(`Importovaný profil „${p.name}“ (${p.caught.length} rýb).`);
    }).catch((err) => toast(`Import zlyhal: ${err.message}`));
  }
}
document.addEventListener('input', (e) => { if (e.target.type === 'search') onInput(e); });
document.addEventListener('change', (e) => { if (e.target.type !== 'search') onInput(e); });

async function loadMarket() {
  try {
    market = { ...(await getJSON('data/market.json')), error: null };
  } catch (e) {
    market = { ...market, error: e.message };
  }
}

async function init() {
  try {
    game = await getJSON('data/game.json');
  } catch (e) {
    $('#view').innerHTML = `<p class="banner err pad">Herné dáta sa nepodarilo načítať (${esc(e.message)}).</p>`;
    return;
  }
  idx = L.buildIndex(game);
  [store] = await Promise.all([S.loadLocal(), loadMarket()]);
  store ??= defaultStore();
  render();
  S.initAuth(onUser).catch((e) => { authReady = true; render(); toast(`Prihlasovanie nie je dostupné: ${e.message}`); });
  // čas beží -> okná rýb sa menia; taby s formulármi neprekresľujeme pod rukami
  setInterval(() => {
    if (gated()) return;
    if ((ui.tab === 'now' || ui.tab === 'profit') && openFish == null && document.visibilityState === 'visible') refresh();
    else renderChrome();
  }, 60_000);
  setInterval(async () => { await loadMarket(); if (!gated() && ui.tab === 'profit' && openFish == null) refresh(); }, 10 * 60_000);
}
init();
