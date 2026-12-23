// 電擊符石 (P52): two orbs a turn carry lightning. Touching one ends the drag, and one left uncleared zeroes the attack.
// The lightning is animated, so those cells change between frames while every other orb is still (measured
// 2026-12-23: 129 and 142 mean channel change against <= 20). The darkest pixel over the frames removes most of the
// glow; the colour is still tinted, so the symbol outline names those orbs.
import { pixel } from './screen.mjs';
import { GEOM, readBoard, orbShape, matchShape } from './snap.mjs';

export const FLICKER = 60, FRAMES = 5;

export function flickerCells(frames, geom = GEOM) {
  const out = [], k = geom.cell / 180;
  for (let i = 0; i < 30; i++) {
    const x0 = geom.x + (i % 6) * geom.cell, y0 = geom.y + Math.floor(i / 6) * geom.cell;
    let diff = 0, n = 0;
    for (let y = 10; y < 170; y += 4) for (let x = 10; x < 170; x += 4) {
      const [a, ...rest] = frames.map(f => pixel(f, Math.round(x0 + x * k), Math.round(y0 + y * k)));
      for (const p of rest) { diff += Math.abs(p[0] - a[0]) + Math.abs(p[1] - a[1]) + Math.abs(p[2] - a[2]); n++; }
    }
    if (diff / n > FLICKER) out.push(i);
  }
  return out;
}

export function darkest(frames) {
  const px = Buffer.from(frames[0].px);
  for (const f of frames.slice(1)) for (let i = 0; i < px.length; i += 4) if (f.px[i] + f.px[i + 1] + f.px[i + 2] < px[i] + px[i + 1] + px[i + 2]) { px[i] = f.px[i]; px[i + 1] = f.px[i + 1]; px[i + 2] = f.px[i + 2]; }
  return { ...frames[0], px };
}

// { cells, board } from a few frames of the same board.
export function readElectric(frames, geom = GEOM) {
  const cells = flickerCells(frames, geom), still = darkest(frames), board = [...readBoard(still, geom)];
  for (const i of cells) board[i] = matchShape(orbShape(still, Math.floor(i / 6), i % 6, geom));
  return { cells, board: board.join('') };
}
