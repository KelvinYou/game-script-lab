import assert from 'node:assert/strict';
import test from 'node:test';
import { beamSearch } from '../shared/beam.mjs';

test('beamSearch returns the shortest finishing action list', () => {
  const r = beamSearch({ start: 0, actions: [1, 3], width: 4,
    expand: (x, a) => ({ state: x + a, score: x + a, key: x + a, done: x + a >= 7 }) });
  assert.deepEqual(r.actions.map((i) => [1, 3][i]), [3, 3, 3]);
});
