import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordEval, readEvals, latest, renderTable } from '../shared/evallog.mjs';
import { parsePvzEval } from '../games/plants-vs-zombies/evalparse.mjs';

const tmp = () => join(mkdtempSync(join(tmpdir(), 'evallog-')), 'r.jsonl');

test('evallog: records one JSON line, keeps the latest per game/task/policy', () => {
  const f = tmp();
  recordEval({ game: 'g', task: 't', policy: 'p', n: 10, metrics: { score: 0.5 } }, f);
  recordEval({ game: 'g', task: 't', policy: 'p', n: 20, metrics: { score: 0.7, steps: 3 } }, f);
  recordEval({ game: 'g', task: 't', policy: 'q', n: 5, metrics: { score: 0.1 } }, f);
  assert.equal(readFileSync(f, 'utf8').trim().split('\n').length, 3);
  const rows = latest(readEvals(f));
  assert.equal(rows.length, 2);
  assert.equal(rows.find(r => r.policy === 'p').n, 20);
  assert.match(renderTable(rows), /g\s+t\s+p\s+20\s+0\.700\s+steps=3/);
  assert.equal(latest(readEvals(f), 'other').length, 0);
});

test('evallog: rejects an empty or unnamed record', () => {
  assert.throws(() => recordEval({ game: 'g', task: 't', n: 1, metrics: {} }, tmp()));
  assert.throws(() => recordEval({ game: 'g', task: 't', policy: 'p', n: 0, metrics: {} }, tmp()));
  assert.match(renderTable([]), /No eval results/);
});

test('pvz: eval.py summary becomes a shared record', () => {
  const out = 'Episode 1: reward=1.00, steps=900, win=True\nEpisode 2: reward=-3.00, steps=700, win=False\n' +
    '------\nPolicy: ppo\nAlgo: maskable\nAverage reward: -1.00 ± 2.00\nAverage steps: 800.0\nWin rate: 50.00%\n';
  const r = parsePvzEval(out, ['--model', 'models/x.zip']);
  assert.equal(r.n, 2);
  assert.equal(r.policy, 'maskable:x.zip');
  assert.deepEqual(r.metrics, { score: 0.5, avgSteps: 800, avgReward: -1 });
  assert.equal(parsePvzEval('crashed', []), null);
});
