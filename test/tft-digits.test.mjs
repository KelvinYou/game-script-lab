import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { GOLD, readGold } from '../games/teamfight-tactics/digits.mjs';

const { glyphs } = JSON.parse(readFileSync(new URL('../games/teamfight-tactics/data/digits.json', import.meta.url)));
// Draws saved glyphs as white cells of 3x3 px on a dark counter.
const draw = text => {
  const w = 2340, px = Buffer.alloc(w * 1080 * 4, 30);
  [...text].forEach((d, n) => {
    const g = glyphs.find(o => o.d === d), bw = Math.round(g.ratio * 42);
    for (let y = 0; y < 42; y++) for (let x = 0; x < bw; x++) {
      if (g.grid[(y / 3 | 0) * 10 + Math.min(9, x * 10 / bw | 0)] > 0.5) px.fill(255, ((GOLD[1] + 10 + y) * w + GOLD[0] + 6 + n * 42 + x) * 4, ((GOLD[1] + 10 + y) * w + GOLD[0] + 6 + n * 42 + x) * 4 + 4);
    }
  });
  return { w, h: 1080, px };
};
test('readGold tells 33 from 53 and gives null on an empty counter', () => {
  for (const t of ['33', '53', '37', '20', '4']) assert.equal(readGold(draw(t)), Number(t));
  assert.equal(readGold({ w: 2340, h: 1080, px: Buffer.alloc(2340 * 1080 * 4, 30) }), null);
});
