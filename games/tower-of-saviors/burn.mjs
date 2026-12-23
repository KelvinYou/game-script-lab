// 燃燒 / 灼熱地型 (P62): a burning cell costs HP when the dragged orb touches it. The fire has black cracks: measured share
// of near-black pixels 0.21-0.22 on burning cells against <= 0.11 on normal orbs. More than 6 hits is a dimmed screen.
import { pixel } from './screen.mjs';
import { GEOM, toHsv } from './snap.mjs';

export function burnCells(f, geom = GEOM) {
  const out = [], k = geom.cell / 180;
  for (let i = 0; i < 30; i++) {
    let dark = 0, n = 0;
    for (let y = 30; y < 150; y += 3) for (let x = 30; x < 150; x += 3) {
      const [r, g, b] = pixel(f, Math.round(geom.x + (i % 6) * geom.cell + x * k), Math.round(geom.y + Math.floor(i / 6) * geom.cell + y * k));
      if (Math.max(r, g, b) < 70) dark++;
      n++;
    }
    if (dark / n > 0.16 && dark / n < 0.35) out.push(i);
  }
  return out.length > 6 ? [] : out;
}

// 爆破炸彈 (P45, P65): a bomb covers the orb with a grey device, so the hue read sees H or W. Measured share of
// mid-grey pixels 0.70-0.72 on bombs, 0.00 on normal orbs. More than 20 is a monochrome board (P40), not bombs.
export function bombCells(f, geom = GEOM) {
  const out = [], k = geom.cell / 180;
  for (let i = 0; i < 30; i++) {
    let grey = 0, n = 0;
    for (let y = 30; y < 150; y += 4) for (let x = 30; x < 150; x += 4) {
      const { s, v } = toHsv(pixel(f, Math.round(geom.x + (i % 6) * geom.cell + x * k), Math.round(geom.y + Math.floor(i / 6) * geom.cell + y * k)));
      if (s < 0.25 && v > 0.25 && v < 0.85) grey++;
      n++;
    }
    if (grey / n > 0.4) out.push(i);
  }
  return out.length > 20 ? [] : out;
}
