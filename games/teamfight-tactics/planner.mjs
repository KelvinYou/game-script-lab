// What to field, buy, sell and craft. Pure functions over what the loop has read from the screen (unit names, stars,
// item counts); no phone here, so every rule has a test. Comps and recipes: data/comps.json, data/items.json.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const load = f => readFileSync(join(here, 'data', f), 'utf8');
export const COMPS = JSON.parse(load('comps.json')).comps;
// The comp being played. Importers see the change (live binding); every rule below reads it.
export let COMP = COMPS[0];
export const useComp = id => { COMP = COMPS.find(c => c.id === id) ?? COMP; return COMP; };
export const ITEMS = JSON.parse(load('items.json'));
export const TRAITS = new Map(load('traits.txt').split('\n').filter(l => l && !l.startsWith('#')).map(l => { const [n, t] = l.split('|'); return [n, t.split(',')]; }));
export const COST = new Map(JSON.parse(load('set19-champions.json')).champions.map(c => [c.name, c.cost]));
const TANK_TRAITS = ['Juggernaut', 'Frontman', 'Bodyguard'];
export const isTank = name => !COMP.carries.includes(name) && (COMP.tanks.includes(name) || (TRAITS.get(name) ?? []).some(t => TANK_TRAITS.includes(t)));

const STAR = { 1: 1, 2: 1.9, 3: 3.4 };
// How much belonging to the comp counts when choosing who fights. Early the stronger unit wins the round: a one-star Olaf
// (flex) was fielded ahead of two-star units. `BONUS.share` is by stage; from stage 4 the comp's traits are worth waiting for.
export const BONUS = { share: { 1: 0.25, 2: 0.25, 3: 0.5 } };
export function unitValue({ name, stars = 1, items = 0 }, share = 1) {
  if (!name) return 2 * STAR[stars] + items * 2;   // unread unit: assume a cheap one
  const comp = COMP.core.includes(name) ? 4 : COMP.flex.includes(name) ? 2 : 0;
  return ((COST.get(name) ?? 1) + 1) * STAR[stars] + comp * share + items * 2;
}
// Greedy team: strongest first, each further unit also scored by traits shared with those already picked. A second copy
// of a champion adds no trait and is kept out unless nothing else is left.
export function chooseBoard(units, level, stage = '4-1') {
  const share = BONUS.share[stage[0]] ?? 1;
  const picked = [], rest = [...units];
  while (picked.length < level && rest.length) {
    // Units that count for the second carry's unlock get a bonus until there are enough of them (or she is owned).
    const lock = COMP.unlock, counts = u => lock && (TRAITS.get(u.name) ?? []).some(t => lock.traits.includes(t));
    const short = lock && !units.some(u => u.name === lock.unit) && picked.filter(counts).length < lock.count;
    const score = u => {
      if (picked.some(p => p.name && p.name === u.name)) return -100 + unitValue(u, share);
      const have = picked.flatMap(p => TRAITS.get(p.name) ?? []);
      return unitValue(u, share) + (short && counts(u) ? 4 : 0) + 1.5 * (TRAITS.get(u.name) ?? []).filter(t => have.includes(t)).length;
    };
    const best = rest.reduce((a, b) => (score(b) > score(a) ? b : a));
    picked.push(best); rest.splice(rest.indexOf(best), 1);
  }
  return picked;
}
// How far a comp has come with the units owned: carries count most, then the rest of the core, then flex; its items a little.
export function compScore(comp, units, items = []) {
  const own = n => Math.min(9, copies(units, n));
  const wants = comp.carries.flatMap(n => comp.items[n]);
  const fit = items.filter(i => wants.includes(i)).length * 2 + wants.filter(w => need(ITEMS.recipes[w] ?? ['-'], items)).length;
  // `weight` below 1: a comp the bot cannot complete (Jax without Seraphine, who needs four early rerolls).
  return (comp.weight ?? 1) * (comp.carries.reduce((s, n) => s + 3 * own(n), 0) + comp.core.filter(n => !comp.carries.includes(n)).reduce((s, n) => s + 1.5 * own(n), 0)
    + comp.flex.reduce((s, n) => s + 0.5 * Math.min(3, own(n)), 0) + Math.min(4, fit));
}
// Which comp to play. Free to move up to 3-1, sticky from 3-2 (a switch wastes what was bought), and from stage 4
// only away from a comp whose carry never came. `current` null: nothing chosen yet (new match or restart).
export function chooseComp(units, items, stage, current = null) {
  const scored = COMPS.map(c => ({ c, s: compScore(c, units, items) })).sort((a, b) => b.s - a.s), best = scored[0];
  const now = scored.find(x => x.c.id === current);
  if (!now) return best.c.id;
  const carried = c => Math.max(...c.carries.map(n => copies(units, n)));
  if (Number(stage[0]) >= 4) return carried(now.c) === 0 && carried(best.c) >= 3 ? best.c.id : current;
  return best.s - now.s >= (stage >= '3-2' ? 6 : 2) ? best.c.id : current;
}
// Star level every main carry has reached (0: one is missing). Rolling stops being urgent at two stars, levelling resumes at three.
// `main`: the carries rolled for first; a second carry that must be unlocked does not hold up the plan.
export const carryStars = units => Math.min(...(COMP.main ?? COMP.carries).map(n => Math.max(0, ...units.filter(u => u.name === n).map(u => u.stars ?? 1))));
const copies = (units, name) => units.filter(u => u.name === name).reduce((n, u) => n + (u.stars === 3 ? 9 : u.stars === 2 ? 3 : 1), 0);
// Should this shop card be bought? Core up to 3-star, comp flex and pairs up to 2-star, anything while the board is short.
export function wantBuy(name, units, level, stage = '1-1') {
  if (!name) return false;
  const have = copies(units, name);
  if (COMP.core.includes(name)) return have < 9;
  // Until the comp is settled, keep the door open to the others: their carries are worth a bench slot.
  if (Number(stage[0]) <= 2 && COMPS.some(c => c.carries.includes(name))) return have < 9;
  if (COMP.flex.includes(name)) return have < 3;
  if (units.length < level && Number(stage[0]) < 4) return true;
  // Pairs outside the comp are only worth it early.
  return have > 0 && have < 3 && Number(stage[0]) <= 2;
}
// Bench units to sell: not on the chosen board, not core or flex, no other copy — once the bench is crowded or late.
export function sellList(units, board, stage = '1-1') {
  const bench = units.filter(u => u.where === 'bench' && !board.includes(u));
  const early = Number(stage[0]) < 3 ? COMPS.flatMap(c => c.carries) : [];
  const extra = bench.filter(u => u.name && !early.includes(u.name) && !COMP.core.includes(u.name) && !COMP.flex.includes(u.name) && !u.items
    && (copies(units, u.name) === 1 || Number(stage[0]) >= 3)).sort((a, b) => unitValue(a) - unitValue(b));
  if (Number(stage[0]) < 3) return extra.slice(0, Math.max(0, bench.length - 5));
  // Late, a crowded bench blocks every buy: beyond the strays, give up the weakest non-core copies down to five.
  if (Number(stage[0]) >= 4 && bench.length - extra.length > 5) {
    const spare = bench.filter(u => u.name && !COMP.core.includes(u.name) && !u.items && !extra.includes(u)).sort((a, b) => unitValue(a) - unitValue(b));
    return [...extra, ...spare.slice(0, bench.length - extra.length - 5)];
  }
  return extra;
}
const EMBLEM_PARTS = ['Spatula', 'Frying Pan'];
const TANK_PARTS = ['Chain Vest', 'Negatron Cloak', "Giant's Belt"];
// Listed for tanks, or built from an armour, cloak or belt part and not on any carry list: Ionic Spark once went to Draven.
const carryItems = () => [...COMP.carries.flatMap(n => COMP.items[n]), ...COMP.items.spare];
// Damage items that also contain one of those parts: they never belong on a tank.
const DAMAGE = ["Kraken's Fury", "Nashor's Tooth", 'Morellonomicon', "Striker's Flail", 'Quicksilver', 'Edge of Night', "Titan's Resolve", 'Bloodthirster'];
const tankItem = item => COMP.items.tank.includes(item) || (!carryItems().includes(item) && !DAMAGE.includes(item) && (ITEMS.recipes[item] ?? []).some(p => TANK_PARTS.includes(p)));
const need = (list, have) => { const left = [...have]; return list.filter(c => { const i = left.indexOf(c); if (i < 0) return false; left.splice(i, 1); return true; }).length === list.length; };
// Book a bought card. Two more one-star copies merge at once: the result stays on the board if a copy was there, else in one of
// the old bench slots. `freed` are slots whose remembered name is no longer true. Changes `owned` and `taken`.
export function recordBuy(owned, taken, name) {
  const slot = [...Array(9).keys()].find(k => !taken.has(k)) ?? null, card = { name, stars: 1, items: 0, where: 'bench', slot };
  const freed = [];
  owned.push(card);
  if (slot != null) taken.add(slot);
  for (const stars of [1, 2]) {
    const same = owned.filter(u => u.name === name && (u.stars ?? 1) === stars);
    if (same.length < 3) break;
    const keep = same.find(u => u.where === 'board') ?? same[0], gone = same.filter(u => u !== keep).slice(-2);
    for (const u of gone) { owned.splice(owned.indexOf(u), 1); if (u.slot != null) { taken.delete(u.slot); freed.push(u.slot); } }
    if (keep.where !== 'board' && keep.slot != null) freed.push(keep.slot);
    keep.items = Math.min(3, [keep, ...gone].reduce((s, u) => s + (u.items ?? 0), 0));
    keep.stars = stars + 1;
  }
  return { slot: freed.length || owned.at(-1) !== card ? null : slot, freed };
}
// Three units of one name and star level cannot exist (they merge), so at least one remembered name is wrong.
export const impossibleNames = units => [...new Set(units.filter(u => u.name && (u.stars ?? 1) < 3
  && units.filter(o => o.name === u.name && (o.stars ?? 1) === (u.stars ?? 1)).length >= 3).map(u => u.name))];
// Stand-ins whose items a carry can use now: selling a unit returns its items. `lent` lists { name, item } put on stand-ins.
export function toRelease(units, lent) {
  const waiting = item => COMP.carries.some(n => COMP.items[n].includes(item) && units.some(u => u.name === n && (u.items ?? 0) < 3));
  return units.filter(u => u.name && u.items > 0 && !COMP.core.includes(u.name) && lent.some(l => l.name === u.name && waiting(l.item)));
}
// Item holders left on the bench outside the chosen team, when somebody fielded has room: their items do nothing there.
export function stranded(units, team) {
  const room = units.some(u => u.where === 'board' && u.name && (u.items ?? 0) < 3);
  return room ? units.filter(u => u.where === 'bench' && u.name && u.items > 0 && !COMP.core.includes(u.name) && !team.includes(u)) : [];
}
export const REMOVERS = ['Golden Item Remover', 'Item Remover'];
// One more unit on the board: worth more than any other use of a Spatula or Frying Pan.
const TEAM_SIZE = ["Tactician's Crown", "Tactician's Cape", "Tactician's Shield"];
// The next item to put on a unit, or null to hold. `items` are the names in the item column; `board` the fielded units.
// Order: a finished item → its user; a recipe on a carry's list; a tank recipe; from stage 2 any spare recipe, so nothing rots
// in the column. Until a carry is fielded a stand-in holds its items (toRelease gets them back).
export function nextCraft(items, board, stage = '1-1') {
  const free = u => (u.items ?? 0) < 3;
  const carry = COMP.carries.map(n => board.find(u => u.name === n && free(u))).find(Boolean)
    ?? [...board].filter(u => u.name && free(u) && !isTank(u.name)).sort((a, b) => COMP.core.includes(a.name) - COMP.core.includes(b.name) || unitValue(b) - unitValue(a))[0];
  const tank = [...board].filter(u => free(u) && isTank(u.name)).sort((a, b) => unitValue(b) - unitValue(a))[0];
  const listed = item => COMP.carries.filter(n => COMP.items[n].includes(item)).map(n => board.find(u => u.name === n && free(u))).find(Boolean);
  // Only tanks fielded: before stage 4 a carry's own item waits for someone who can use it.
  const waits = item => Number(stage[0]) < 4 && !carry && COMP.carries.some(n => COMP.items[n].includes(item));
  // An unlisted damage item goes to a second damage unit: the carry's slots are for its own list.
  const second = [...board].filter(u => u.name && free(u) && !isTank(u.name) && !COMP.carries.includes(u.name)).sort((a, b) => unitValue(b) - unitValue(a))[0];
  const stray = item => DAMAGE.includes(item) && !carryItems().includes(item) && second;
  // On the list of a carry who is not fielded or is full: a stand-in holds it. Rabadon's Deathcap is no use to Qiyana.
  const foreign = item => COMP.carries.some(n => COMP.items[n].includes(item)) && carry && COMP.items[carry.name] && !COMP.items[carry.name].includes(item);
  const userOf = item => {
    if (waits(item)) return undefined;
    if (listed(item)) return listed(item);
    if (foreign(item)) return second ?? (Number(stage[0]) >= 4 ? carry : undefined);
    return (stray(item) || undefined) ?? (tankItem(item) ? tank ?? carry : carry ?? tank);
  };
  const chest = items.includes('Item Chest') && (carry ?? tank);
  if (chest) return { parts: ['Item Chest'], unit: chest, item: 'Item Chest' };
  // A lesser duplicator copies a unit of cost 3 or less: no core unit costs more, so it waits for one that is not 3-star.
  const twin = items.includes('Champion Duplicator') && COMP.core.map(n => board.find(u => u.name === n && (u.stars ?? 1) < 3)).filter(Boolean).sort((a, b) => (b.stars ?? 1) - (a.stars ?? 1))[0];
  if (twin) return { parts: ['Champion Duplicator'], unit: twin, item: 'Champion Duplicator' };
  // An emblem goes to the strongest unit that lacks the trait, non-core first, and never to a listed carry, whose slots are for its items.
  const wearer = trait => [...board].filter(u => u.name && free(u) && !COMP.carries.includes(u.name) && !(TRAITS.get(u.name) ?? []).includes(trait)).sort((a, b) => COMP.core.includes(a.name) - COMP.core.includes(b.name) || unitValue(b) - unitValue(a))[0];
  const emblem = items.find(i => i.endsWith(' Emblem')), wears = emblem && wearer(emblem.slice(0, -' Emblem'.length));
  if (wears) return { parts: [emblem], unit: wears, item: emblem };
  const wide = TEAM_SIZE.find(i => items.includes(i) || (ITEMS.recipes[i] && need(ITEMS.recipes[i], items))), body = tank ?? second ?? carry;
  if (wide && body) return { parts: items.includes(wide) ? [wide] : ITEMS.recipes[wide], unit: body, item: wide };
  const done = items.find(i => ITEMS.recipes[i] && userOf(i));
  if (done) return { parts: [done], unit: userOf(done), item: done };
  const wanted = [
    // Each fielded carry gets its own list: with only the first one served, Draven waited until Kai'Sa was full.
    ...COMP.carries.map(n => board.find(u => u.name === n && free(u))).filter(Boolean).flatMap(u => COMP.items[u.name].map(i => [i, u])),
    ...(carry && !COMP.items[carry.name] ? COMP.carries.flatMap(n => COMP.items[n]).map(i => [i, carry]) : []),
    ...(tank ? COMP.items.tank.map(i => [i, tank]) : []),
  ];
  const loose = items.filter(i => ITEMS.components.includes(i)).length;
  if (loose >= 4 || Number(stage[0]) >= 2) for (const i of [...carryItems()]) if (userOf(i)) wanted.push([i, userOf(i)]);
  const hit = wanted.find(([i]) => need(ITEMS.recipes[i] ?? ['-'], items));
  if (hit) return { parts: ITEMS.recipes[hit[0]], unit: hit[1], item: hit[0] };
  // An emblem of the comp's own trait from stage 3, any other one from stage 5: a Spatula alone does nothing.
  const buildable = [...(Number(stage[0]) >= 3 ? COMP.emblems ?? [] : []), ...(Number(stage[0]) >= 5 ? Object.keys(ITEMS.emblems) : [])];
  const made = buildable.find(t => need(ITEMS.emblems[t], items) && wearer(t));
  if (made) return { parts: ITEMS.emblems[made], unit: wearer(made), item: `${made} Emblem` };
  // No listed recipe fits. An item on a unit beats a component in the column: any plain recipe from stage 4 (or with four
  // loose), and from stage 5 even a single component.
  const plain = c => ITEMS.components.includes(c) && !EMBLEM_PARTS.includes(c);
  if (loose >= 4 || Number(stage[0]) >= 4) {
    for (const [item, parts] of Object.entries(ITEMS.recipes)) {
      if (parts.every(plain) && need(parts, items) && userOf(item)) return { parts, unit: userOf(item), item };
    }
  }
  const single = Number(stage[0]) >= 5 && items.find(plain);
  const holder = single && (TANK_PARTS.includes(single) ? tank ?? carry : carry ?? tank);
  return holder ? { parts: [single], unit: holder, item: single } : null;
}
// Which armory card to take: a carry's own item (that carry fielded first), a tank item, a spare one, then components that
// build carry items. `names` may hold nulls for unread cards.
export function pickItem(names, board = []) {
  const fielded = n => board.some(u => u.name === n), parts = ['B.F. Sword', 'Recurve Bow', 'Sparring Gloves', 'Needlessly Large Rod', 'Tear of the Goddess'];
  const order = [...[...COMP.carries].sort((a, b) => fielded(b) - fielded(a)).flatMap(n => COMP.items[n]), ...COMP.items.tank, ...COMP.items.spare, ...parts];
  const rank = n => { const i = order.indexOf(n); return i < 0 ? (n ? 98 : 99) : i; };
  return names.reduce((best, n, i) => (rank(n) < rank(names[best]) ? i : best), 0);
}
