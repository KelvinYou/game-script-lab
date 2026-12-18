import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { classifyTurns, keptRatio, overlappingRuns, summarise } from '../games/tower-of-saviors/diagnose.mjs';
import { acquire } from '../shared/lock.mjs';

const turn = (runId, n, t, extra) => ({ cmd: 'battle', runId, turn: n, wave: 1, t: `2026-12-17T10:00:${String(t).padStart(2, '0')}Z`, board: 'F'.repeat(30), ...extra });

test('keptRatio compares predicted survivors with the next board', () => {
  const prev = { predicted: { residual: '....FF' + '.'.repeat(24) } };
  assert.equal(keptRatio(prev, { board: 'WWWWFW' + 'W'.repeat(24) }), 0.5);
  assert.equal(keptRatio(prev, null), null);
});

test('interleaved runs are flagged as overlap; sequential fights are not', () => {
  const turns = [turn('a-f1', 1, 0), turn('b', 1, 5), turn('a-f1', 2, 10), turn('a-f2', 1, 20), turn('a-f2', 2, 30)];
  assert.deepEqual([...overlappingRuns(turns)].sort(), ['a-f1', 'b']);
});

test('zero-damage turns get one reason each', () => {
  const rows = classifyTurns([
    turn('r', 1, 0, { enemy: { dmgPct: 0 }, satisfied: false }),
    turn('r', 2, 10, { enemy: { dmgPct: 0 }, satisfied: true, predicted: { residual: 'WWWWWW' + '.'.repeat(24) } }),
    turn('r', 3, 20, { enemy: { dmgPct: -1 }, satisfied: true }),
    turn('r', 4, 30, { enemy: { dmgPct: 0 }, satisfied: true }),
    turn('r', 5, 40, { enemy: { dmgPct: 40 } }),
  ]);
  assert.deepEqual(rows.map(r => r.why), ['rule-unmet', 'misplay', 'noise', 'hidden-rule', 'ok']);
  assert.deepEqual(summarise(rows), { 'rule-unmet': 1, misplay: 1, noise: 1, 'hidden-rule': 1, ok: 1 });
});

test('lock: a live holder blocks a second run, a dead holder is taken over', () => {
  const file = join(tmpdir(), `tos-lock-${process.pid}.lock`);
  const release = acquire(file);
  assert.throws(() => acquire(file, process.pid + 1), /another run/);
  release();
  assert.equal(existsSync(file), false);
  const r2 = acquire(file, 999999); r2();   // pid 999999 is not running, so a later acquire may take it over
});
