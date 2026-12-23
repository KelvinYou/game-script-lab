import assert from 'node:assert/strict';
import test from 'node:test';
import { climb, search } from '../shared/search.mjs';

test('climb keeps only improvements', async () => {
  const { best, score } = await climb({ evaluate: x => Math.abs(x - 5), mutate: x => x + 1, start: 0, ms: 20 });
  assert.equal(best, 5);
  assert.equal(score, 0);
});

test('search runs an evaluator module in worker threads', async () => {
  const module = 'data:text/javascript,export const evaluate = x => Math.abs(x - 3); export const mutate = x => x + 1;';
  const r = await search({ module, start: 0, seconds: 0.2, workers: 2 });
  assert.equal(r.best, 3);
});
