import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../games/tower-of-saviors/snap.mjs';

test('classify maps measured orb colours (MI 9, 2026-12-17) to orb letters', () => {
  assert.equal(classify([211, 64, 140]), 'H');
  assert.equal(classify([181, 34, 199]), 'D');
  assert.equal(classify([192, 36, 11]), 'F');
  assert.equal(classify([40, 170, 60]), 'E');
  assert.equal(classify([40, 120, 220]), 'W');
  assert.equal(classify([230, 190, 40]), 'L');
});

test('classify returns ? for dark or grey patches', () => {
  assert.equal(classify([20, 20, 20]), '?');
  assert.equal(classify([128, 128, 128]), '?');
});
