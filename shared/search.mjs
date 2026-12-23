// Parallel hill climb over any numeric candidate, for every game that tunes a policy offline.
// The evaluator module exports `evaluate(candidate) -> score` (lower is better) and
// `mutate(candidate) -> new candidate`. One worker thread per core; all restart from the
// shared best after each round, so a lucky find spreads.
//   const best = await search({ module: new URL('./sim.mjs', import.meta.url), start, seconds: 600 });
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';

export async function climb({ evaluate, mutate, start, ms }) {
  let best = start, score = evaluate(start), tries = 0;
  for (const end = Date.now() + ms; Date.now() < end; tries++) {
    const next = mutate(best), s = evaluate(next);
    if (s < score - 1e-6) { best = next; score = s; }
  }
  return { best, score, tries };
}

export async function search({ module, start, seconds = 60, roundSeconds = 90, workers = Math.max(1, availableParallelism() - 2), onRound }) {
  let result = { best: start, score: Infinity, tries: 0 };
  for (let left = seconds; left > 0; left -= roundSeconds) {
    const ms = Math.min(left, roundSeconds) * 1000;
    const found = await Promise.all(Array.from({ length: workers }, () => new Promise((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { searchJob: { module: String(module), start: result.best, ms } } });
      w.once('message', resolve);
      w.once('error', reject);
      w.once('exit', (code) => code && reject(new Error(`search worker exited ${code}`)));
    })));
    const top = found.reduce((a, b) => (b.score < a.score ? b : a));
    result = { best: top.best, score: top.score, tries: result.tries + found.reduce((n, f) => n + f.tries, 0) };
    await onRound?.(result);
  }
  return result;
}

if (!isMainThread && workerData?.searchJob) {
  const { module, start, ms } = workerData.searchJob;
  const { evaluate, mutate } = await import(module);
  parentPort.postMessage(await climb({ evaluate, mutate, start, ms }));
}
