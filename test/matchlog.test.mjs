import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { parsePlacement, lastMatch, summarize, formatSummary } from '../shared/matchlog.mjs';

test('a match is summarised from its own rows only', () => {
  const rows = [{ match: 'a', ms: 9000, stage: '2-1', team: ['x'] }, { match: 'b', ms: 8000, stage: '2-1', team: [] },
    { match: 'b', ms: 36000, stage: '6-1', team: ['x'], level: 8, crafted: ['I→x'] }, { match: 'b', done: 'game over', placement: 1 }];
  const s = summarize(lastMatch(rows));
  assert.deepEqual([s.passes, s.placement, s.slow, s.emptyTeam, s.lastStage], [2, 1, ['6-1'], ['2-1'], '6-1']);
  assert.ok(formatSummary(s).split('\n').length <= 12);
  assert.equal(parsePlacement('YOU FINISHED 5TH PLACE'), 5);
  assert.equal(parsePlacement('STH PLACE'), 5);
  assert.equal(parsePlacement('PLAY AGAIN'), null);
});

test('supervise.sh refuses an unknown game', () => {
  assert.throws(() => execFileSync('sh', ['shared/supervise.sh', 'nope', 'status'], { stdio: 'pipe' }));
});
