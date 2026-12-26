import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { COMP, COMPS, COST } from '../games/teamfight-tactics/planner.mjs';
import { simulate, runs, compare, metrics, strength, EXPERIMENTS } from '../games/teamfight-tactics/sim.mjs';

const odds = JSON.parse(readFileSync(new URL('../games/teamfight-tactics/data/odds.json', import.meta.url)));
test('odds add up to 100 and locked names are champions', () => {
  for (const [level, row] of Object.entries(odds.shop)) assert.equal(row.reduce((a, b) => a + b), 100, level);
  for (const n of odds.locked) assert.ok(COST.has(n), n);
});
test('a seed repeats, gold never goes below zero, and the live comp and weights are put back', () => {
  const weights = COMPS.map(c => c.weight), id = COMP.id;
  assert.deepEqual(simulate(3), simulate(3));
  for (const r of runs({ weights: { jax: 0 } }, 40)) { assert.ok(r.gold >= 0 && r.level <= 9); assert.notEqual(r.comp, 'jax'); }
  assert.deepEqual(COMPS.map(c => c.weight), weights); assert.equal(COMP.id, id);
});
test('the same rules differ by nothing; Evelynn stays out of the shop until she is unlocked', () => {
  const a = runs({}, 30);
  assert.deepEqual(compare(a, runs({}, 30)), { diff: 0, se: 0 });
  assert.equal(metrics(runs({ force: 'jax' }, 30))['Evelynn by 5-1 %'], 0);
  assert.ok(strength([{ name: 'Draven', stars: 2, items: 0 }]) > strength([{ name: 'Draven', stars: 1, items: 0 }]));
  for (const ps of Object.values(EXPERIMENTS())) for (const p of Object.values(ps)) simulate(1, p);
});
