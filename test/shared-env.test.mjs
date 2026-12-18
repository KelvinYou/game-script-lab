import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { stuckDetector } from '../shared/stuck.mjs';
import { runEpisode } from '../shared/env.mjs';
import { openEpisode, readEpisode, resolveEpisode, renderTimeline, renderHtml } from '../shared/episode.mjs';
import { summarizeRuns, recordRuns, readEvals } from '../shared/evallog.mjs';
import { levelEnv, parseArgs, STUCK_POLLS } from '../games/plants-vs-zombies/web/play.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'env-'));

test('stuck: fires after `limit` repeats of the same key, resets on change', () => {
  const s = stuckDetector({ limit: 2, key: o => o.t });
  assert.deepEqual([1, 1, 2, 2, 2].map(t => s.push({ t }).stuck), [false, false, false, false, true]);
  s.reset();
  assert.equal(s.push({ t: 2 }).repeats, 0);
  const fuzzy = stuckDetector({ limit: 1, key: o => o, same: (a, b) => Math.abs(a - b) <= 1 });
  assert.equal(fuzzy.push(10).stuck, false);
  assert.equal(fuzzy.push(11).stuck, true);
  assert.throws(() => stuckDetector({ limit: 0 }));
});

// A counter game: each 'inc' adds 1, done at 3. 'noop' never changes anything.
const counter = () => { let v = 0; return { observe: () => ({ v }), act: a => { if (a === 'inc') v++; }, done: o => (o.v >= 3 ? 'won' : null), key: o => o.v }; };

test('env: done, stuck and max-steps end the loop, and every step lands in the episode', async () => {
  const dir = tmp();
  const ep = openEpisode({ game: 'toy', task: 'count', policy: 'inc', dir });
  const r = await runEpisode(counter(), () => ({ action: 'inc', reason: 'go up' }), { episode: ep });
  assert.equal(r.status, 'done');
  assert.equal(r.result, 'won');
  assert.equal(r.steps, 3);
  const e = readEpisode(ep.file);
  assert.equal(e.start.policy, 'inc');
  assert.equal(e.steps.length, 4);                    // 3 actions + the final observation
  assert.equal(e.steps[0].reason, 'go up');
  assert.deepEqual([e.end.status, e.end.result], ['done', 'won']);

  assert.equal((await runEpisode(counter(), () => 'noop', { stuckLimit: 4 })).status, 'stuck');
  assert.equal((await runEpisode(counter(), () => 'noop', { stuckLimit: 0, maxSteps: 5 })).status, 'max-steps');
  let clock = 0;
  assert.equal((await runEpisode(counter(), () => 'noop', { stuckLimit: 0, maxMs: 10, now: () => (clock += 4) })).status, 'timeout');
  await assert.rejects(runEpisode({ observe() {} }, () => 'x'), /env.act/);
});

test('episode: timeline collapses repeats, html escapes, newest file resolves by game id', async () => {
  const dir = tmp();
  const ep = openEpisode({ game: 'toy', task: 't<x>', policy: 'p', dir });
  await runEpisode(counter(), () => 'noop', { stuckLimit: 3, episode: ep });
  const e = readEpisode(ep.file);
  const text = renderTimeline(e);
  assert.match(text, /0-2 ×3 .*→ noop/);
  assert.match(text, /3 .*unchanged for 3 steps/);
  assert.match(text, /end: .*stuck/);
  const html = renderHtml(e, join(dir, 'r.html'));
  assert.doesNotMatch(html, /<h3>[^<]*t<x>/);
  assert.match(html, /t&lt;x&gt;/);
  assert.equal(resolveEpisode('toy', dir), ep.file);
  assert.equal(resolveEpisode('nope', dir), null);
  ep.step({ obs: 1 });                                // after end: ignored
  assert.equal(readEpisode(ep.file).steps.length, e.steps.length);
});

test('evallog: repeats become one row with mean and spread', () => {
  const s = summarizeRuns([{ score: 1, sec: 10 }, { score: 0, sec: 20 }, { score: 1, sec: 30, note: 'x' }, { score: 0, sec: 40 }]);
  assert.equal(s.n, 4);
  assert.deepEqual(s.metrics, { score: 0.5, sec: 25, scoreStd: 0.5 });
  const f = join(tmp(), 'e.jsonl');
  recordRuns({ game: 'g', task: 't', policy: 'p', runs: [{ score: 1 }, { score: 1 }] }, f);
  assert.deepEqual(readEvals(f)[0].metrics, { score: 1, scoreStd: 0 });
  assert.throws(() => summarizeRuns([]));
});

test('pvz web: the level env reads the bot, uses the game clock as stuck key, and repeats parse', async () => {
  const states = [{ now: 1 }, { now: 1 }, { now: 1 }, { now: 2, won: true }];
  const g = { ev: async () => states.shift() };
  const env = levelEnv(g, async () => {});
  assert.equal(env.key({ now: 7 }), 7);
  assert.equal(env.done({ over: true }), 'lost');
  const r = await runEpisode(env, () => 'wait', { stuckLimit: STUCK_POLLS });
  assert.deepEqual([r.status, r.result], ['done', 'won']);
  const frozen = { ev: async () => ({ now: 5 }) };
  assert.equal((await runEpisode(levelEnv(frozen, async () => {}), () => 'wait', { stuckLimit: STUCK_POLLS })).status, 'stuck');
  assert.equal(parseArgs(['3', '--repeat', '5']).repeat, 5);
  assert.equal(parseArgs(['3']).repeat, 1);
});
