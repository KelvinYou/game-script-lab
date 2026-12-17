import { DIRS, move, evaluate, emptyCells, place, legalMoves } from './engine.mjs';

// All strategies take (rows, ctx) and return a legal direction.
// ctx = { rng: () => [0,1), depth }.

const random = (b, { rng }) => {
  const legal = legalMoves(b);
  return legal[Math.floor(rng() * legal.length)];
};

// Naive baseline: prefer down, left, right, up. The classic "corner" player.
const corner = (b) => ['down', 'left', 'right', 'up'].find((d) => move(b, d).moved);

const CPROB_MIN = 0.001;

function maxNode(b, depth, cprob) {
  if (depth === 0) return evaluate(b);
  let best = 0;
  for (const d of DIRS) {
    const m = move(b, d);
    if (m.moved) best = Math.max(best, chanceNode(m.rows, depth, cprob));
  }
  return best;
}

function chanceNode(b, depth, cprob) {
  const empties = emptyCells(b);
  if (!empties.length || cprob < CPROB_MIN) return evaluate(b);
  let total = 0;
  for (const [r, c] of empties) {
    total += 0.9 * maxNode(place(b, r, c, 1), depth - 1, cprob * 0.9 / empties.length);
    total += 0.1 * maxNode(place(b, r, c, 2), depth - 1, cprob * 0.1 / empties.length);
  }
  return total / empties.length;
}

const expectimax = (b, { depth = 3 }) => {
  let best = null, bestScore = -Infinity;
  for (const d of DIRS) {
    const m = move(b, d);
    if (!m.moved) continue;
    const s = chanceNode(m.rows, depth, 1);
    if (s > bestScore) { bestScore = s; best = d; }
  }
  return best;
};

export const strategies = { expectimax, corner, random };

/** Seeded PRNG so random-strategy runs are reproducible. */
export function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
