import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { replay } from '../games/initial-g/beam.mjs';
import { hasGame, lap, loadGame, loadOriginal } from '../games/initial-g/sim.mjs';

// vendor/ is downloaded, not committed, so a fresh clone skips this.
test('saved driver still finishes the offline lap', { skip: !hasGame() && 'run: node run.mjs initial-g fetch' }, () => {
  const best = JSON.parse(readFileSync(new URL('../games/initial-g/best.json', import.meta.url)));
  assert.ok(lap(best).time < 480);
});

test('saved plan replays to the same finish', { skip: !hasGame() && 'run: node run.mjs initial-g fetch' }, () => {
  const plan = JSON.parse(readFileSync(new URL('../games/initial-g/plan.json', import.meta.url)));
  const r = replay(plan);
  assert.ok(r.finished && Math.abs(r.time - plan.time) < 0.02);
});

test('fast route lookups match the downloaded code exactly', { skip: !hasGame() && 'run: node run.mjs initial-g fetch' }, () => {
  const { route } = loadGame(), original = loadOriginal().route;
  assert.notEqual(route.project, original.project);
  const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));
  for (let s = -5; s < route.n + 5; s += 7.3) {
    const got = route.at(s);
    same(got, original.at(s));
    const from = Math.min(route.n - 1, Math.max(0, Math.round(s)));
    for (const off of [-6, -0.4, 3]) {
      const x = got.p[0] + got.l[0] * off, z = got.p[2] + got.l[2] * off + 1.7;
      same(route.project(x, z, from), original.project(x, z, from));
    }
  }
});
