import test from 'node:test';
import assert from 'node:assert/strict';
import { rng, randomBoard, cascade, damage, evalSetting } from '../games/tower-of-saviors/sim.mjs';
import { solve } from '../games/tower-of-saviors/solve.mjs';

test('rng is seeded and repeatable', () => {
  const a = rng(7), b = rng(7);
  assert.deepEqual(randomBoard(a), randomBoard(b));
});

test('damage: only team colours hit, extra orbs +25 %, combos multiply', () => {
  const gs = [{ color: 'F', size: 3 }, { color: 'F', size: 5 }, { color: 'W', size: 3 }, { color: 'H', size: 3 }];
  // F: 1 + 1.5 = 2.5; W not in team; 4 combos → ×1.75
  assert.equal(damage(gs, 'FE'), 2.5 * 1.75);
});

test('cascade clears, drops and refills until stable', () => {
  const b = [...'FFFWEL' + 'WELDHW' + 'ELDHWE' + 'LDHWEL' + 'DHWELD'];
  const gs = cascade(b, rng(1));
  assert.ok(gs.length >= 1);
  assert.deepEqual(gs[0], { color: 'F', size: 3, wave: 0 });
});

test('solve weights are options; evalSetting is repeatable', () => {
  const b = randomBoard(rng(3));
  assert.deepEqual(solve(b, { maxSteps: 8, beam: 60 }), solve(b, { maxSteps: 8, beam: 60, pairsWeight: 3, stepCost: 1 }));
  const s1 = evalSetting({ n: 2, maxSteps: 8, beam: 60 }), s2 = evalSetting({ n: 2, maxSteps: 8, beam: 60 });
  assert.deepEqual(s1, s2);
});
