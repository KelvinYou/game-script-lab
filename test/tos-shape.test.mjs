import test from 'node:test';
import assert from 'node:assert/strict';
import { shapeFromWalls } from '../games/tower-of-saviors/shape.mjs';

const empty = () => ({ wallH: Array.from({ length: 5 }, () => Array(6).fill(false)), wallV: Array.from({ length: 5 }, () => Array(6).fill(false)) });

test('closed 2x2 block is found', () => {
  const w = empty();
  for (const c of [1, 2]) { w.wallH[1][c] = true; w.wallH[3][c] = true; }
  for (const r of [1, 2]) { w.wallV[r][1] = true; w.wallV[r][3] = true; }
  assert.deepEqual(shapeFromWalls(w), [[1, 1], [1, 2], [2, 1], [2, 2]]);
});

test('no walls: no shape', () => assert.equal(shapeFromWalls(empty()), null));
