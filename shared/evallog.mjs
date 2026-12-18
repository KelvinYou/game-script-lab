// One shape for every game's "how good is it" number, so games can be compared side by side.
// An eval command calls recordEval() once per policy; `node run.mjs evals` prints the latest row of each.
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const evalFile = join(fileURLToPath(new URL('..', import.meta.url)), 'eval-results.jsonl');

// { game, task, policy, n, metrics } -> one JSON line. `metrics` is a flat object of numbers; put the headline
// number in `metrics.score` (0..1, higher is better) so rows from different games line up.
export function recordEval({ game, task, policy, n, metrics }, file = evalFile) {
  if (!game || !task || !policy) throw new Error('recordEval needs game, task and policy');
  if (!Number.isFinite(n) || n < 1) throw new Error('recordEval needs n >= 1 (how many episodes/cells/frames)');
  const row = { at: new Date().toISOString(), game, task, policy, n, metrics };
  appendFileSync(file, JSON.stringify(row) + '\n');
  return row;
}

// Many runs of one task → one row. Each run is a flat metrics object with `score`; every numeric key is
// averaged, and `scoreStd` (population SD) shows how much the runs disagree. Record repeats this way
// instead of one n=1 row per attempt, so `evals` shows a rate, not just the last attempt.
export function summarizeRuns(runs) {
  if (!runs?.length) throw new Error('summarizeRuns needs at least one run');
  const keys = [...new Set(runs.flatMap(r => Object.keys(r).filter(k => Number.isFinite(r[k]))))];
  const metrics = {};
  for (const k of keys) {
    const v = runs.map(r => r[k]).filter(Number.isFinite);
    metrics[k] = v.reduce((a, b) => a + b, 0) / v.length;
  }
  if (Number.isFinite(metrics.score)) {
    const v = runs.map(r => r.score).filter(Number.isFinite);
    metrics.scoreStd = Math.sqrt(v.reduce((a, b) => a + (b - metrics.score) ** 2, 0) / v.length);
  }
  return { n: runs.length, metrics };
}

export function recordRuns({ game, task, policy, runs }, file = evalFile) {
  return recordEval({ game, task, policy, ...summarizeRuns(runs) }, file);
}

export function readEvals(file = evalFile) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
}

// Latest row per game/task/policy, optionally for one game.
export function latest(rows, game) {
  const m = new Map();
  for (const r of rows) if (!game || r.game === game) m.set(`${r.game}|${r.task}|${r.policy}`, r);
  return [...m.values()].sort((a, b) => `${a.game}${a.task}${a.policy}`.localeCompare(`${b.game}${b.task}${b.policy}`));
}

export function renderTable(rows) {
  if (!rows.length) return 'No eval results yet. Run a game\'s eval command (2048 eval, plants-vs-zombies eval, tower-of-saviors snapeval|replay).';
  const f = v => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v));
  const head = ['game', 'task', 'policy', 'n', 'score', 'other metrics', 'date'];
  const body = rows.map(r => {
    const { score, ...rest } = r.metrics ?? {};
    return [r.game, r.task, r.policy, String(r.n), score == null ? '-' : f(score), Object.entries(rest).map(([k, v]) => `${k}=${f(v)}`).join(' '), r.at.slice(0, 10)];
  });
  const w = head.map((h, i) => Math.max(h.length, ...body.map(r => r[i].length)));
  const line = r => r.map((c, i) => c.padEnd(w[i])).join('  ').trimEnd();
  return [line(head), ...body.map(line)].join('\n');
}
