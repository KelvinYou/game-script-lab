// Board recognition from pixels: classify each of the 6x5 cells by the hue of its centre patch.
// Board geometry on the 1080x2340 MI 9: cells are 180 px, top-left of the board at (0, 1240).
import { capture, meanColor } from './screen.mjs';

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
  if (s < 0.2) return '?';
  if (h >= 345 || h < 18) return 'F';
  if (h < 75) return 'L';
  if (h < 165) return 'E';
  if (h < 255) return 'W';
  if (h < 310) return 'D';
  if (h < 345) return 'H';
  return '?';
}

export function readBoard(f = capture(), geom = GEOM) {
  const out = [];
  for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) {
    const cx = geom.x + (c + 0.5) * geom.cell, cy = geom.y + (r + 0.5) * geom.cell;
    out.push(classify(meanColor(f, [Math.round(cx - 40), Math.round(cy - 40), 80, 80])));
  }
  return out.join('');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const s = readBoard();
  console.log(s.match(/.{6}/g).join('\n'));
}
