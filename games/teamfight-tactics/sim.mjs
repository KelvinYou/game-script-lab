// Shop and economy simulator: plays the bot's own rules (planner.mjs and the exported rules of play.mjs) against random
// shops, thousands of matches a minute, no phone. It has NO combat: it says how fast a board comes together, not the place.
// Known (data/odds.json): shop odds, pool sizes, XP, base gold, interest. Assumed: ASSUME below.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from './planner.mjs';
import * as G from './play.mjs';

const ODDS = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'data', 'odds.json')));
const LOCKED = new Set(ODDS.locked);
export const ASSUME = {
  streak: 1.2,                                               // gold per round from wins and streaks, averaged
  pveGold: { '1-2': 1, '1-3': 1, '1-4': 2, '2-7': 6, '3-7': 4, '4-7': 6, '5-7': 6 },
  parts: { '1-2': 1, '1-3': 1, '1-4': 1, '2-4': 1, '2-7': 2, '3-4': 1, '3-7': 2, '4-4': 1, '4-7': 2, '5-4': 1 },
  taken: { 1: 0.05, 2: 0.1, 3: 0.2, 4: 0.28, 5: 0.32, 6: 0.35 }, // share of every pool held by the other seven players
};
export const ROUNDS = ['1-2', '1-3', '1-4', ...[2, 3, 4, 5].flatMap(a => [1, 2, 3, 4, 5, 6, 7].map(b => `${a}-${b}`)), '6-1'];
const BY_COST = {};
for (const [name, cost] of P.COST) if (cost <= 5) (BY_COST[cost] ??= []).push(name);
const PARTS = P.ITEMS.components.filter(c => c !== 'Spatula' && c !== 'Frying Pan');

const rng = seed => { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
const copiesOf = u => 3 ** (u.stars - 1);
const sellPrice = u => P.COST.get(u.name) * copiesOf(u) - (u.stars > 1 && P.COST.get(u.name) > 1 ? 1 : 0);
// Rough fighting value, the same for every comp. Our own scale: only for comparing two versions of one comp.
const POWER = { 1: 1, 2: 1.3, 3: 1.7, 4: 2.3, 5: 2.9 };
export const strength = team => team.reduce((s, u) => s + POWER[P.COST.get(u.name)] * 1.8 ** (u.stars - 1) * (1 + 0.2 * Math.min(3, u.items)), 0);

// `policy` replaces rules: { floor, target, mayRoll, weights: { id: n }, force: id }. Missing ones are the live rules.
export function simulate(seed, policy = {}) {
  const floor = policy.floor ?? G.rollFloor, target = policy.target ?? G.targetLevel, mayRoll = policy.mayRoll ?? G.mayRoll;
  const saved = P.COMPS.map(c => c.weight);
  for (const c of P.COMPS) if (policy.weights?.[c.id] != null) c.weight = policy.weights[c.id];
  const share = P.BONUS.share;
  if (policy.share) P.BONUS.share = policy.share;
  const partsRng = rng(seed * 7919 + 1);
  let gold = 0, level = 2, xp = 0, comp = null, unlocked = false, lent = [], items = [], units = [], rolls = 0, idle = 0, idleN = 0;
  const seen = {}, power = {}, arrive = {};
  const count = name => units.filter(u => u.name === name).reduce((n, u) => n + copiesOf(u), 0);
  const addXp = n => { xp += n; while (level < 9 && xp >= ODDS.xp[level]) { xp -= ODDS.xp[level]; level++; } };
  try {
    ROUNDS.forEach((stage, r) => {
      const a = Number(stage[0]), carousel = G.isCarousel(stage);
      for (let k = 0; k < (ASSUME.parts[stage] ?? 0); k++) items.push(PARTS[partsRng() * PARTS.length | 0]);
      const base = { '1-2': 2, '1-3': 2, '1-4': 3, '2-1': 4 }[stage] ?? 5;
      if (!carousel) { gold += base + (a > 1 ? Math.min(5, Math.floor(gold / 10)) + ASSUME.streak : 0); if (r > 0) addXp(2); }
      gold += ASSUME.pveGold[stage] ?? 0;
      if (carousel) return;
      arrive[stage] = gold;
      // The shop of (seed, round, roll) is the same for every policy: differences come from decisions, not from luck.
      const shop = n => {
        const rnd = rng(seed * 1000003 + r * 1009 + n * 31);
        return Array.from({ length: 5 }, () => {
          let x = rnd() * 100, cost = 1;
          for (const p of ODDS.shop[level]) { if (x < p) break; x -= p; cost++; }
          cost = Math.min(5, cost);
          const names = BY_COST[cost].filter(n => !LOCKED.has(n) || (n === 'Evelynn' && unlocked));
          const left = names.map(n => Math.max(0, ODDS.pool[cost] * (1 - ASSUME.taken[a]) - count(n)));
          let y = rnd() * left.reduce((s, v) => s + v, 0), i = 0;
          while (i < left.length - 1 && y >= left[i]) y -= left[i++];
          return names[i];
        });
      };
      const sell = u => { gold += sellPrice(u); units.splice(units.indexOf(u), 1); lent = lent.filter(l => l.name !== u.name); for (const i of u.held ?? []) items.push(i); };
      const field = () => {
        comp = policy.force ?? P.chooseComp(units, items, stage, comp); P.useComp(comp);
        for (const u of P.toRelease(units, lent)) sell(u);
        const team = P.chooseBoard(units, level, stage);
        for (const u of units) u.where = team.includes(u) ? 'board' : 'bench';
        if (a >= 3) for (const u of P.stranded(units, team)) sell(u);
        for (const u of P.sellList(units, team, stage)) sell(u);
        const kda = new Set(team.filter(u => (P.TRAITS.get(u.name) ?? []).some(t => t === 'K/DA' || t === 'Renegade')).map(u => u.name));
        if (kda.size >= 3) unlocked = true;
        return team;
      };
      const craft = team => {
        for (let n = 0; n < 5; n++) {
          const plan = P.nextCraft(items, team, stage);
          if (!plan) break;
          for (const p of plan.parts) items.splice(items.indexOf(p), 1);
          plan.unit.items++; (plan.unit.held ??= []).push(plan.item);
          if (P.ITEMS.recipes[plan.item] && !P.isTank(plan.unit.name)) lent.push({ name: plan.unit.name, item: plan.item });
        }
      };
      craft(field());
      const plan = () => ({ rollLevel: P.COMP.rollLevel, stars: P.carryStars(units), low: false });
      const benchUsed = () => units.filter(u => u.where === 'bench').length;
      const buy = cards => {
        for (const name of cards) {
          const cost = P.COST.get(name);
          if (gold < cost || !P.wantBuy(name, units, level, stage)) continue;
          if (units.length >= level && !P.COMP.core.includes(name) && !units.some(u => u.name === name) && G.losesInterest(stage, gold, cost)) continue;
          if (benchUsed() >= 9 && units.filter(u => u.name === name && u.stars === 1).length !== 2) continue;
          gold -= cost;
          units.push({ name, stars: 1, items: 0, where: 'bench', held: [] });
          for (const s of [1, 2]) {
            const same = units.filter(u => u.name === name && u.stars === s);
            if (same.length < 3) break;
            const keep = same.find(u => u.where === 'board') ?? same[0], gone = same.filter(u => u !== keep).slice(0, 2);
            for (const u of gone) { units.splice(units.indexOf(u), 1); keep.held.push(...u.held); }
            for (const i of keep.held.splice(3)) items.push(i);
            keep.items = keep.held.length; keep.stars++;
          }
        }
      };
      const wanted = target(stage, plan());
      const finishLevel = () => {
        while (G.owesXp(level, wanted, gold)) {
          const cost = G.levelCost(level, { have: xp, need: ODDS.xp[level] });
          if (gold < cost + G.keepAfterXp(stage, cost, false)) return;
          gold -= cost; addXp(cost);
        }
      };
      if (a >= 4) finishLevel();
      buy(shop(0));
      finishLevel();
      for (let n = 1; n <= 14 && gold >= floor(stage, plan()) && mayRoll(level, stage, plan()); n++) { gold -= 2; rolls++; buy(shop(n)); }
      const holding = level >= target(stage, plan()) && level === P.COMP.rollLevel && P.carryStars(units) < 3 && stage < '6';
      while (!holding && gold >= 54 && level < 9) { gold -= 4; addXp(4); }
      const team = field();
      power[stage] = strength(team);
      if (a >= 3) { idle += items.length; idleN++; }
      const stars = P.carryStars(units), second = P.COMP.main ? Math.max(0, ...units.filter(u => u.name === 'Evelynn').map(u => u.stars)) : null;
      if (P.COMP.carries.some(n => units.some(u => u.name === n && u.stars === 3))) seen.any3 ??= r;
      for (const s of [1, 2, 3]) { if (stars >= s) seen[`main${s}`] ??= r; if (second >= s) seen[`eve${s}`] ??= r; }
    });
  } finally { P.BONUS.share = share; P.COMPS.forEach((c, i) => { if (saved[i] == null) delete c.weight; else c.weight = saved[i]; }); P.useComp(P.COMPS[0].id); }
  return { comp, seen, power, arrive, gold, level, rolls, idle: idle / idleN };
}

const mean = v => v.reduce((a, b) => a + b, 0) / (v.length || 1);
const before = stage => ROUNDS.indexOf(stage);
export function metrics(runs) {
  const hit = (key, stage) => Math.round(100 * mean(runs.map(r => (r.seen[key] != null && r.seen[key] <= before(stage) ? 1 : 0))));
  const pow = a => r => mean(Object.entries(r.power).filter(([s]) => s[0] === String(a)).map(([, v]) => v));
  return {
    'main 2* by 4-1 %': hit('main2', '4-1'), 'by 4-5 %': hit('main2', '4-5'), 'main 3* by 4-7 %': hit('main3', '4-7'), 'by 5-5 %': hit('main3', '5-5'),
    'any carry 3* by 5-5 %': hit('any3', '5-5'), 'by 6-1 %': hit('any3', '6-1'),
    'Evelynn by 5-1 %': hit('eve1', '5-1'),
    power3: +mean(runs.map(pow(3))).toFixed(2), power4: +mean(runs.map(pow(4))).toFixed(2), power5: +mean(runs.map(pow(5))).toFixed(2),
    rolls: +mean(runs.map(r => r.rolls)).toFixed(1), idle: +mean(runs.map(r => r.idle)).toFixed(1), level: +mean(runs.map(r => r.level)).toFixed(1),
  };
}
export const runs = (policy, n, from = 1) => Array.from({ length: n }, (_, i) => simulate(from + i, policy));
// Mean paired difference in board strength over stages 3 to 5, with its standard error.
export function compare(base, other) {
  const all = r => mean(Object.entries(r.power).filter(([s]) => s >= '3-1' && s < '6').map(([, v]) => v));
  const d = base.map((r, i) => all(other[i]) - all(r)), m = mean(d);
  return { diff: +m.toFixed(3), se: +(Math.sqrt(mean(d.map(x => (x - m) ** 2)) / d.length)).toFixed(3) };
}

// One experiment as text. `from` picks the seeds: confirm a winner on seeds it was not chosen on.
export function report(name, n, from = 1) {
  let base;
  return [`## ${name}`, ...Object.entries(EXPERIMENTS()[name]).map(([k, p]) => {
    const r = runs(p, n, from), d = base && compare(base, r); base ??= r;
    return `${k.padEnd(30)} ${d ? `${d.diff >= 0 ? '+' : ''}${d.diff} (se ${d.se})` : 'baseline'} | ${Object.entries(metrics(r)).map(([a, b]) => `${a} ${b}`).join(', ')}`;
  })].join('\n');
}
// Only the named rule differs from the live one.
export const EXPERIMENTS = () => {
  const two = (stage, p) => p.rollLevel <= 6 && stage[0] === '4' && p.stars === 2;
  const draven = p => p.rollLevel === 7;
  return {
    'comp choice: weight of Jax': { live: {}, 'jax 0.5': { weights: { jax: 0.5 } }, 'jax 1': { weights: { jax: 1 } }, 'no jax': { weights: { jax: 0 } } },
    'comp bonus when choosing who fights': { live: {}, 'full from the start (before P59)': { share: {} }, 'none in stage 2 and 3': { share: { 1: 0, 2: 0, 3: 0 } }, 'quarter through stage 3': { share: { 1: 0.25, 2: 0.25, 3: 0.25 } } },
    'each comp alone': Object.fromEntries(P.COMPS.map(c => [c.id, { force: c.id }])),
    'Qiyana: gold kept in stage 4 at two stars': Object.fromEntries([['live 32', {}], ...[10, 20, 50].map(n => [`keep ${n}`, { floor: (s, p) => (two(s, p) ? n : G.rollFloor(s, p)) }])].map(([k, v]) => [k, { force: 'qiyana', ...v }])),
    'Qiyana: when to dig in stage 3': Object.fromEntries([['live 20', {}], ...[10, 34, 50].map(n => [`keep ${n}`, { floor: (s, p) => (p.rollLevel <= 6 && s[0] === '3' && p.stars < 2 ? n : G.rollFloor(s, p)) }])].map(([k, v]) => [k, { force: 'qiyana', ...v }])),
    'Draven: when to roll': Object.fromEntries([
      ['live: level 7, keep 20', {}],
      ['level 7, keep 10', { floor: (s, p) => (draven(p) && s[0] === '4' && p.stars < 2 ? 10 : G.rollFloor(s, p)) }],
      ['level 7, keep 32', { floor: (s, p) => (draven(p) && s[0] === '4' && p.stars < 2 ? 32 : G.rollFloor(s, p)) }],
      ['level 7, keep 50', { floor: (s, p) => (draven(p) && s[0] === '4' && p.stars < 2 ? 50 : G.rollFloor(s, p)) }],
      ['from level 6 at 3-2, keep 20', { mayRoll: (l, s, p) => G.mayRoll(l, s, p) || (l >= 6 && s >= '3-2'), floor: (s, p) => (draven(p) && s[0] === '3' ? 20 : G.rollFloor(s, p)) }],
      ['level 7 at 3-5', { target: (s, p) => (draven(p) && s >= '3-5' && s < '4' ? 7 : G.targetLevel(s, p)), floor: (s, p) => (draven(p) && s >= '3-5' && s < '4' && p.stars < 2 ? 20 : G.rollFloor(s, p)) }],
    ].map(([k, v]) => [k, { force: 'draven-kaisa', ...v }])),
    'Draven: stage 5': Object.fromEntries([
      ['live: stay 7 for three stars', {}],
      ['level 8 at 5-1', { target: (s, p) => (draven(p) && s[0] === '5' ? 8 : G.targetLevel(s, p)) }],
      ['level 8 at 5-1 from two stars', { target: (s, p) => (draven(p) && s[0] === '5' && p.stars >= 2 ? 8 : G.targetLevel(s, p)) }],
    ].map(([k, v]) => [k, { force: 'draven-kaisa', ...v }])),
  };
};
