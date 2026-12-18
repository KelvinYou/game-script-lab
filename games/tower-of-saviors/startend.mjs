// 起結有序 / 始終盾 (start/end shield): "每回合以指定位置 (綠色漩渦) 的符石開始轉珠及在指定位置 (紅色漩渦) 結束轉珠"
// (zh wiki 敵人技能 pages, read 2026-12-17). The drag must start on the green-vortex cell and end on the red-vortex
// cell; both move every turn, so they are read from each frame (P23).
//
// Measured on saved battle frames (b1, b5, b9; 2026-12-17): a cell's four corners, outside the orb, show the dark board
// (value <= 0.26, at most 4% bright saturated pixels). A vortex drawn round a cell colours those corners. A cell
// counts when at least MIN_SHARE of its corner pixels are bright and saturated, and their mean hue says green or red.
// Calibrated only on frames WITHOUT a vortex: the thresholds are deliberately strict, and anything ambiguous returns
// null (the battle stops, or plays on without the constraint in full mode) and keeps the frame for calibration.
import { pixel } from './screen.mjs';
import { toHsv, GEOM } from './snap.mjs';

const ROWS = 5, COLS = 6;
export const MIN_SHARE = 0.25;
const CORNERS = [[6, 6], [150, 6], [6, 150], [150, 150]];   // 24x24 px patches inside a 180 px cell
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };

// Per cell: share of bright saturated corner pixels and their circular mean hue.
export function cornerStats(f, geom = GEOM) {
  const out = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const x0 = geom.x + c * geom.cell, y0 = geom.y + r * geom.cell, k = geom.cell / 180;
    let n = 0, hit = 0, sx = 0, sy = 0;
    for (const [cx, cy] of CORNERS) for (let y = 0; y < 24; y += 2) for (let x = 0; x < 24; x += 2) {
      const h = toHsv(pixel(f, Math.round(x0 + (cx + x) * k), Math.round(y0 + (cy + y) * k))); n++;
      if (h.s > 0.5 && h.v > 0.4) { hit++; sx += Math.cos(h.h * Math.PI / 180); sy += Math.sin(h.h * Math.PI / 180); }
    }
    out.push({ r, c, share: hit / n, hue: hit ? (Math.atan2(sy, sx) * 180 / Math.PI + 360) % 360 : null });
  }
  return out;
}

// Pure: { start: [r,c], end: [r,c] } when exactly one green and one red cell stand out, else null.
export function pickStartEnd(stats, minShare = MIN_SHARE) {
  const lit = stats.filter(s => s.share >= minShare && s.hue != null);
  const green = lit.filter(s => hueGap(s.hue, 125) <= 45), red = lit.filter(s => hueGap(s.hue, 0) <= 25);
  if (green.length !== 1 || red.length !== 1) return null;
  return { start: [green[0].r, green[0].c], end: [red[0].r, red[0].c] };
}

// Second marking style, measured on a real frame (story 8 boss, 2026-12-18, screenshots/runs/mxsizo2o-f2): the START cell
// carries a white "GO" label (green sparks round it) and the END cell has red sparks in its corners; no vortex ring.
// GO: pure-white pixels (all channels >= 252) fill >= 25 % of the label box (cell x 30-150, y 50-130; measured 39 %) and
// <= 6 % of the rest of the cell (2 %). A glowing orb is white everywhere (17 % in, 11 % out) and is rejected.
// END: corner pixels bright, saturated and red (hue <= 25 or >= 335) in >= 12 % of the samples (17 %; others <= 7 %).
export const GO_MIN_IN = 0.25, GO_MAX_OUT = 0.06, RED_MIN = 0.12;
export function goShare(f, r, c, geom = GEOM) {
  const x0 = geom.x + c * geom.cell, y0 = geom.y + r * geom.cell, k = geom.cell / 180;
  let inn = 0, ni = 0, out = 0, no = 0;
  for (let y = 10; y < 170; y += 2) for (let x = 10; x < 170; x += 2) {
    const p = pixel(f, Math.round(x0 + x * k), Math.round(y0 + y * k)), white = p[0] >= 252 && p[1] >= 252 && p[2] >= 252;
    if (x >= 30 && x <= 150 && y >= 50 && y <= 130) { ni++; if (white) inn++; } else { no++; if (white) out++; }
  }
  return { inside: inn / ni, outside: out / no };
}
// Pure: one GO cell and one red-spark cell (a different one), else null.
export function pickGoRed(goCells, stats, redMin = RED_MIN) {
  const go = goCells.filter(g => g.inside >= GO_MIN_IN && g.outside <= GO_MAX_OUT);
  const red = stats.filter(s => s.hue != null && s.share >= redMin && (hueGap(s.hue, 0) <= 25));
  if (go.length !== 1 || red.length !== 1 || (go[0].r === red[0].r && go[0].c === red[0].c)) return null;
  return { start: [go[0].r, go[0].c], end: [red[0].r, red[0].c] };
}
export function goRedCells(f, geom = GEOM) {
  const go = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) go.push({ r, c, ...goShare(f, r, c, geom) });
  return pickGoRed(go, cornerStats(f, geom));
}
// Fallback (frame mxsjtlwg-f1: sparks scatter along the cell edge, corner share only 5-11 %): red-bright share of the cell's
// outer 22 px ring, skipping fire orbs (red body). Winner must be >= 3.5 % and >= 1.15x the runner-up (4:5 scored 4.0-5.0 %).
export function ringRed(f, r, c, geom = GEOM) {
  const x0 = geom.x + c * geom.cell, y0 = geom.y + r * geom.cell, k = geom.cell / 180, red = h => (h.h <= 25 || h.h >= 335) && h.s > 0.5;
  if (red(toHsv(pixel(f, Math.round(x0 + 90 * k), Math.round(y0 + 90 * k))))) return 0;
  let n = 0, hit = 0;
  for (let y = 0; y < 180; y += 2) for (let x = 0; x < 180; x += 2) {
    if (!(x < 22 || x >= 158 || y < 22 || y >= 158)) continue; n++;
    const h = toHsv(pixel(f, Math.round(x0 + x * k), Math.round(y0 + y * k)));
    if (red(h) && h.s > 0.6 && h.v > 0.75) hit++;
  }
  return hit / n;
}
export function goRingCells(f, geom = GEOM) {
  const go = [], ring = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { go.push({ r, c, ...goShare(f, r, c, geom) }); ring.push({ r, c, v: ringRed(f, r, c, geom) }); }
  const g = go.filter(x => x.inside >= GO_MIN_IN && x.outside <= GO_MAX_OUT);
  const top = ring.filter(x => !(g[0] && x.r === g[0].r && x.c === g[0].c)).sort((a, b) => b.v - a.v);
  if (g.length !== 1 || !top[0] || top[0].v < 0.035 || top[0].v < 1.15 * (top[1]?.v ?? 0)) return null;
  return { start: [g[0].r, g[0].c], end: [top[0].r, top[0].c] };
}
export const startEndCells = (f, geom = GEOM) => pickStartEnd(cornerStats(f, geom)) ?? goRedCells(f, geom) ?? goRingCells(f, geom);
