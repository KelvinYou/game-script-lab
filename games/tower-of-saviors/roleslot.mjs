// 角色符石地型盾 (P48): a few cells are framed in gold, and only the member whose character orb ends there can deal
// damage. The orb is made by pulling a card down onto the board; the same finger keeps holding it, so the drag that
// starts on the card is the whole move and the path must END on a framed cell.
import { pixel } from './screen.mjs';
import { toHsv, GEOM } from './snap.mjs';
import { solve, applyPath, findCombos, cellCenter, ROWS, COLS } from './solve.mjs';

const CORNERS = [[6, 6], [150, 6], [6, 150], [150, 150]];   // 24x24 px patches inside a 180 px cell
// Cards seen with the pink pull arrow on the live team (2, 3, 5; 0-based here). A pulled member is tired for a turn, so rotate.
export const PULL_ORDER = [4, 1, 2];
export const CARD_Y = 1090;

export function lockedSlots(f, geom = GEOM) {
  const out = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const k = geom.cell / 180, x0 = geom.x + c * geom.cell, y0 = geom.y + r * geom.cell;
    let framed = 0;
    for (const [cx, cy] of CORNERS) {
      let n = 0, gold = 0;
      for (let y = 0; y < 24; y += 2) for (let x = 0; x < 24; x += 2) {
        const h = toHsv(pixel(f, Math.round(x0 + (cx + x) * k), Math.round(y0 + (cy + y) * k))); n++;
        if (h.h >= 40 && h.h <= 65 && h.s > 0.7 && h.v > 0.5) gold++;
      }
      if (gold / n >= 0.15) framed++;
    }
    if (framed >= 3) out.push([r, c]);
  }
  return out;
}

// Best path that ends with the character orb on a framed cell inside a first-wave match of its colour, or null.
export function planPull(board, slots, col, colour, { maxSteps = 40, noRevisit = false } = {}) {
  const b = [...board];
  b[col] = colour;   // the card lands on the top orb of its own column
  let best = null;
  for (const end of slots) {
    const at = end[0] * COLS + end[1];
    const match = nb => findCombos(nb).find(g => g.includes(at) && nb[at] === colour);
    const r = solve(b, { maxSteps, noRevisit, beam: 1500, start: [0, col], end, bonusFn: nb => { const g = match(nb); return g ? 3e5 + g.length * 2e4 : 0; } });
    const last = r.path.at(-1);
    if (r.path.length >= 2 && last[0] === end[0] && last[1] === end[1] && match(applyPath(b, r.path)) && (!best || r.combos > best.combos)) best = { ...r, col, board: b };
  }
  return best;
}

export const pullPoints = (plan, geom = GEOM) => {
  const x = Math.round(geom.x + (plan.col + 0.5) * geom.cell);
  return [[x, CARD_Y], [x, geom.y - 60], ...plan.path.map(p => cellCenter(p, geom))];
};
