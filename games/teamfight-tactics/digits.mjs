// Gold counter by glyph shape. Tesseract read a leading 3 as 5 (33 → 53) on this font, which moved every gold decision.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const W = 10, H = 14;
export const GOLD = [2204, 936, 98, 66];
const file = join(dirname(fileURLToPath(import.meta.url)), 'data', 'digits.json');
let glyphs = null;
const load = () => (glyphs ??= JSON.parse(readFileSync(file)).glyphs);

// White shapes of digit height in a rect, left to right, each scaled to a W x H grid of ink shares (0..1).
export function shapes({ w, px }, [x0, y0, cw, ch] = GOLD, cut = 212) {
  const on = new Uint8Array(cw * ch), out = [];
  for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
    const p = ((y0 + y) * w + x0 + x) * 4;
    on[y * cw + x] = Math.min(px[p], px[p + 1], px[p + 2]) > cut ? 1 : 0;
  }
  for (let s = 0; s < on.length; s++) {
    if (on[s] !== 1) continue;
    const cells = [], stack = [s]; on[s] = 2;
    while (stack.length) {
      const q = stack.pop(), x = q % cw, y = q / cw | 0; cells.push([x, y]);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const a = x + dx, b = y + dy;
        if (a >= 0 && b >= 0 && a < cw && b < ch && on[b * cw + a] === 1) { on[b * cw + a] = 2; stack.push(b * cw + a); }
      }
    }
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    const l = Math.min(...xs), t = Math.min(...ys), bw = Math.max(...xs) - l + 1, bh = Math.max(...ys) - t + 1;
    if (bh < 28 || bh > 48 || bw < 8 || bw > 40) continue;
    const grid = Array(W * H).fill(0), area = (bw / W) * (bh / H);
    for (const [x, y] of cells) grid[Math.min(H - 1, (y - t) * H / bh | 0) * W + Math.min(W - 1, (x - l) * W / bw | 0)] += 1 / area;
    out.push({ x: l, ratio: bw / bh, grid: grid.map(v => +Math.min(1, v).toFixed(2)) });
  }
  return out.sort((a, b) => a.x - b.x);
}
const dist = (a, b) => a.grid.reduce((s, v, i) => s + Math.abs(v - b.grid[i]), 0) / a.grid.length + Math.abs(a.ratio - b.ratio) * 0.5;
// The number, or null when any shape is unclear: a wrong amount costs more than a missing one.
export function readGold(frame, set = load()) {
  const found = shapes(frame);
  if (!found.length || found.length > 3) return null;
  let text = '';
  for (const s of found) {
    const best = {};
    for (const g of set) best[g.d] = Math.min(best[g.d] ?? 9, dist(s, g));
    const [[d, a], [, b] = [, 9]] = Object.entries(best).sort((m, n) => m[1] - n[1]);
    if (a > 0.2 || b - a < 0.03) return null;
    text += d;
  }
  return Number(text);
}
