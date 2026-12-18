import test from 'node:test';
import assert from 'node:assert/strict';
import { pickStartEnd, pickGoRed, goRedCells } from '../games/tower-of-saviors/startend.mjs';

const plain = () => Array.from({ length: 30 }, (_, i) => ({ r: i / 6 | 0, c: i % 6, share: 0.02, hue: 30 }));

test('pickStartEnd: one green and one red vortex give start and end', () => {
  const s = plain(); s[7] = { r: 1, c: 1, share: 0.6, hue: 120 }; s[22] = { r: 3, c: 4, share: 0.5, hue: 355 };
  assert.deepEqual(pickStartEnd(s), { start: [1, 1], end: [3, 4] });
});

test('pickStartEnd: a plain board (measured corners <= 4% lit) or an ambiguous one gives null', () => {
  assert.equal(pickStartEnd(plain()), null);
  const two = plain(); two[0] = { r: 0, c: 0, share: 0.6, hue: 120 }; two[1] = { r: 0, c: 1, share: 0.6, hue: 130 }; two[5] = { r: 0, c: 5, share: 0.6, hue: 0 };
  assert.equal(pickStartEnd(two), null);   // two green cells: never guess
});

test('GO + red-spark style (real frame 2026-12-18): GO cell 39 % in / 2 % out, glowing orb 17 % / 11 % is rejected', () => {
  const go = Array.from({ length: 30 }, (_, i) => ({ r: i / 6 | 0, c: i % 6, inside: 0, outside: 0.01 }));
  go[0] = { r: 0, c: 0, inside: 0.39, outside: 0.02 }; go[17] = { r: 2, c: 5, inside: 0.17, outside: 0.11 };
  const stats = plain(); stats[29] = { r: 4, c: 5, share: 0.17, hue: 6 }; stats[21] = { r: 3, c: 3, share: 0.07, hue: 1 };
  assert.deepEqual(pickGoRed(go, stats), { start: [0, 0], end: [4, 5] });
  assert.equal(pickGoRed(go, plain()), null);   // no red-spark cell: never guess
});

test('goRedCells reads a synthetic frame: white GO block on (0,0), red sparks in the corner of (4,5)', () => {
  const w = 1080, h = 2340, px = new Uint8Array(w * h * 4); for (let i = 0; i < w * h; i++) { px[i * 4] = 20; px[i * 4 + 1] = 15; px[i * 4 + 2] = 10; px[i * 4 + 3] = 255; }
  const set = (x, y, rgb) => { const i = (y * w + x) * 4; px[i] = rgb[0]; px[i + 1] = rgb[1]; px[i + 2] = rgb[2]; };
  for (let y = 1240 + 60; y < 1240 + 120; y++) for (let x = 40; x < 140; x++) set(x, y, [255, 255, 255]);
  for (let y = 1240 + 4 * 180 + 150; y < 1240 + 4 * 180 + 174; y++) for (let x = 5 * 180 + 150; x < 5 * 180 + 174; x++) set(x, y, [230, 20, 20]);
  const r = goRedCells({ w, h, px });
  assert.deepEqual(r, { start: [0, 0], end: [4, 5] });
});
