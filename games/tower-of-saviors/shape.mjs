// 限制形狀盾: the cells that must clear together are outlined on the board with a silver frame (diamond studs at the
// corners). Read the outline from pixels: a grid edge is "framed" when most of its length is silver-grey, and the
// framed edges between cells split the board into regions; the small one is the shape (P19).
import { pixel } from './screen.mjs';
import { toHsv, GEOM } from './snap.mjs';

const ROWS = 5, COLS = 6;
// The frame is silver on some stages and gold on others (story 4, 2026-12-18: (214,170,90), (222,215,148)).
const silver = p => {
  const { h, s, v } = toHsv(p);
  if (s < 0.28 && v > 0.30 && v < 0.95) return true;
  return h >= 30 && h <= 60 && s >= 0.30 && s <= 0.75 && v >= 0.68 && v <= 0.92;
};

// Share of samples along one grid edge (middle part of the cell side, +-6 px across the line) that are silver.
function framed(f, x0, y0, dx, dy, geom, step = 2) {
  let n = 0, t = 0;
  const len = geom.cell - 80;
  for (let k = 0; k < len; k += step) {
    const bx = x0 + dx * (40 + k), by = y0 + dy * (40 + k);
    let hit = false;
    for (let d = -6; d <= 6 && !hit; d += 2) hit = silver(pixel(f, Math.min(f.w - 1, Math.max(0, bx + (dx ? 0 : d))), Math.min(f.h - 1, Math.max(0, by + (dy ? 0 : d)))));
    n++; if (hit) t++;
  }
  return t / n;
}

// Internal edges only: the board's own border is always metal. wallH[r][c]: edge above cell (r,c), r in 1..4;
// wallV[r][c]: edge left of cell (r,c), c in 1..5.
export function frameWalls(f, geom = GEOM, min = 0.6) {
  const wallH = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  const wallV = Array.from({ length: ROWS }, () => Array(COLS).fill(false));
  for (let r = 1; r < ROWS; r++) for (let c = 0; c < COLS; c++) wallH[r][c] = framed(f, geom.x + c * geom.cell, geom.y + r * geom.cell, 1, 0, geom) >= min;
  for (let r = 0; r < ROWS; r++) for (let c = 1; c < COLS; c++) wallV[r][c] = framed(f, geom.x + c * geom.cell, geom.y + r * geom.cell, 0, 1, geom) >= min;
  return { wallH, wallV };
}

// Pure: regions of the board split by walls. Returns the cells of the smallest region of 3..9 cells, or null.
export function shapeFromWalls({ wallH, wallV }) {
  const seen = Array.from({ length: ROWS }, () => Array(COLS).fill(false)), regions = [];
  for (let r0 = 0; r0 < ROWS; r0++) for (let c0 = 0; c0 < COLS; c0++) {
    if (seen[r0][c0]) continue;
    const cells = [], stack = [[r0, c0]]; seen[r0][c0] = true;
    while (stack.length) {
      const [r, c] = stack.pop(); cells.push([r, c]);
      const nb = [[r - 1, c, r > 0 && !wallH[r][c]], [r + 1, c, r < ROWS - 1 && !wallH[r + 1][c]], [r, c - 1, c > 0 && !wallV[r][c]], [r, c + 1, c < COLS - 1 && !wallV[r][c + 1]]];
      for (const [rr, cc, open] of nb) if (open && !seen[rr][cc]) { seen[rr][cc] = true; stack.push([rr, cc]); }
    }
    regions.push(cells);
  }
  if (regions.length < 2) return null;
  const small = regions.filter(g => g.length >= 3 && g.length <= 9).sort((a, b) => a.length - b.length);
  return small.length ? small[0].sort((a, b) => a[0] - b[0] || a[1] - b[1]) : null;
}

export const shapeCells = (f, geom = GEOM) => shapeFromWalls(frameWalls(f, geom));
