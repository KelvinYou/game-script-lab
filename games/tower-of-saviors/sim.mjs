// Offline solver tuning (P29): random boards, the real solver, skyfall from a seeded RNG, and the usual Tower of
// Saviors damage formula. No phone. Compares solver settings on the same boards and skyfall seeds.
//   colour damage = Σ over that colour's groups (1 + 0.25·(orbs − 3)), only for colours the team has
//   turn damage  = Σ colours × (1 + 0.25·(combos − 1)), combos counting cascades and skyfall combos
// Animation time grows ~1.3 s per combo (P22), so combos are reported too.
import { findCombos, solve, applyPath, ROWS, COLS } from './solve.mjs';
import { teamBonus } from './team.mjs';

export function rng(seed) {   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const ORBS = 'WFELDH';
export const randomBoard = r => Array.from({ length: ROWS * COLS }, () => ORBS[Math.floor(r() * 6)]);

// Play out a board after the drag: clear, drop, refill from r(), repeat. Returns every group with its colour and size.
export function cascade(board, r) {
  const b = [...board], groups = [];
  for (let wave = 0; wave < 50; wave++) {
    const gs = findCombos(b);
    if (!gs.length) break;
    for (const g of gs) groups.push({ color: b[g[0]], size: g.length, wave });
    for (const g of gs) for (const i of g) b[i] = '.';
    for (let c = 0; c < COLS; c++) {
      const col = [];
      for (let row = ROWS - 1; row >= 0; row--) if (b[row * COLS + c] !== '.') col.push(b[row * COLS + c]);
      for (let row = ROWS - 1, k = 0; row >= 0; row--, k++) b[row * COLS + c] = col[k] ?? ORBS[Math.floor(r() * 6)];
    }
  }
  return groups;
}

// team: one character per card, so 'EFWFFE' weights fire ×3, wood ×2, water ×1 (each card attacks on its colour).
export function damage(groups, team) {
  const per = {};
  for (const g of groups) per[g.color] = (per[g.color] ?? 0) + 1 + 0.25 * (g.size - 3);
  const base = [...team].reduce((a, c) => a + (per[c] ?? 0), 0);
  return base * (1 + 0.25 * (groups.length - 1));
}

// One setting over n boards. Same seed → same boards and the same skyfall for every setting.
export function evalSetting({ team = 'EFW', attrWeight = 0, pairsWeight = 3, stepCost = 1, n = 40, seed = 1, maxSteps = 30, beam = 600 } = {}) {
  const r = rng(seed);
  let dmg = 0, combos = 0, missed = 0, steps = 0;
  const colours = [...new Set(team.replace(/[^WFELD]/g, ''))].join('');   // as battleLoop: distinct colours
  const bonusFn = attrWeight ? teamBonus(colours, attrWeight) : null;
  for (let k = 0; k < n; k++) {
    const board = randomBoard(r);
    const sky = rng(seed * 1000 + k);
    const res = solve(board, { maxSteps, beam, bonusFn, pairsWeight, stepCost });
    const gs = cascade(applyPath(board, res.path), sky);
    dmg += damage(gs, team); combos += gs.length; steps += res.steps;
    if (![...colours].every(c => gs.some(g => g.color === c && g.wave === 0))) missed++;
  }
  return { dmg: +(dmg / n).toFixed(2), combos: +(combos / n).toFixed(2), steps: +(steps / n).toFixed(1), missedColourTurns: missed, n };
}
