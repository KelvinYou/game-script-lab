// Board recognition from pixels: classify each of the 6x5 cells by the hue of its centre patch.
// Board geometry on the 1080x2340 MI 9: cells are 180 px, top-left of the board at (0, 1240).
import { readFileSync } from 'node:fs';
import { capture, meanColor, pixel } from './screen.mjs';

export const GEOM = { x: 0, y: 1240, cell: 180 };

export function toHsv([r, g, b]) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) h = mx === r ? ((g - b) / d + 6) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h * 60, s: mx ? d / mx : 0, v: mx };
}

// Orb colour from a mean RGB: W 水  F 火  E 木  L 光  D 暗  H 心. Returns '?' when nothing fits.
export function classify(rgb) {
  const { h, s, v } = toHsv(rgb);
  if (v < 0.25) return '?';
  // Pale (light-coloured) hearts: bright, washed pink at hue 345–360/0–20 with saturation 0.12–0.5. The hue alone
  // called them fire: every heart on 1797488199525 and 1797488131682 read F (P28). Real fire is never below 0.57.
  if ((h >= 300 || h < 25) && s >= 0.12 && s < 0.5 && v > 0.6) return 'H';
  if (s < 0.2) return '?';
  if (h >= 345 || h < 18) return 'F';
  if (h < 75) return 'L';
  if (h < 165) return 'E';
  if (h < 255) return 'W';
  if (h < 310) return 'D';
  if (h < 345) return 'H';
  return '?';
}

// A dimmed board (animation overlay, pause, skill cut-in) keeps the hues but not their order: on 3 saved dim frames
// (median cell brightness 0.31–0.38; normal boards 0.75–0.93) about half the cells read as the wrong colour (P28).
// Such a board reads as all '?', so the loop waits for it instead of playing a wrong board.
export const DIM_V = 0.5;
const cellRgbs = (f, geom) => {
  const out = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
    const cx = geom.x + (c + 0.5) * geom.cell, cy = geom.y + (r + 0.5) * geom.cell;
    out.push(meanColor(f, [Math.round(cx - 40), Math.round(cy - 40), 80, 80]));
  }
  return out;
};
const medianV = rgbs => rgbs.map(p => toHsv(p).v).sort((a, b) => a - b)[15];
// A board area that is there but dimmed (between waves): readable colours and dimness are both low-cost checks.
export const boardDim = (f, geom = GEOM) => { const v = medianV(cellRgbs(f, geom)); return v >= 0.2 && v < DIM_V; };

// Monochrome orbs (an enemy skill, P40): colour says nothing, so match the symbol's outline against hand-labelled
// cells. Gradient magnitude ignores whether the orb is drawn light-on-dark or dark-on-light.
export function orbShape(f, r, c, geom = GEOM, n = 24) {
  const at = (i, j) => {
    const [R, G, B] = pixel(f, Math.floor(geom.x + (c + 0.2 + 0.6 * j / n) * geom.cell), Math.floor(geom.y + (r + 0.2 + 0.6 * i / n) * geom.cell));
    return 0.3 * R + 0.59 * G + 0.11 * B;
  };
  const g = [];
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) g.push(Math.hypot(at(i + 1, j) - at(i, j), at(i, j + 1) - at(i, j)));
  const mean = g.reduce((a, b) => a + b, 0) / g.length;
  const norm = Math.hypot(...g.map(v => v - mean)) || 1;
  return g.map(v => (v - mean) / norm);
}
let templates;
const loadTemplates = () => (templates ??= JSON.parse(readFileSync(new URL('./data/gray-orbs.json', import.meta.url), 'utf8')));
export const MIN_MATCH = 0.45;
export function matchShape(v, list = loadTemplates()) {
  let best = '?', score = MIN_MATCH;
  for (const t of list) { const d = t.v.reduce((a, x, i) => a + x * v[i], 0); if (d > score) { score = d; best = t.orb; } }
  return best;
}
export const monochrome = rgbs => rgbs.filter(p => toHsv(p).s < 0.15).length >= 27;

export function readBoard(f = capture(), geom = GEOM) {
  const rgbs = cellRgbs(f, geom);
  if (monochrome(rgbs) && medianV(rgbs) >= 0.1) {
    return Array.from({ length: 30 }, (_, i) => matchShape(orbShape(f, Math.floor(i / 6), i % 6, geom))).join('');
  }
  return medianV(rgbs) < DIM_V ? '?'.repeat(30) : rgbs.map(classify).join('');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = readBoard();
  console.log(s.match(/.{6}/g).join('\n'));
}
