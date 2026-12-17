#!/usr/bin/env node
// 2048 (local web page) experiment: headless Chromium + DOM perception + keyboard input.
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, openGame, findChrome } from './browser.mjs';
import { fromGrid, toGrid, move, isOver, legalMoves } from './engine.mjs';
import { strategies, makeRng } from './strategy.mjs';
import { readBoardFromPng, compareBoards } from './vision.mjs';

const LOG = fileURLToPath(new URL('./runlog.jsonl', import.meta.url));
const HELP = `2048 experiment (headless Chromium, DOM perception, keyboard input)
Usage:
  node run.mjs 2048 play  [--seed N] [--strategy expectimax|corner|random] [--depth 3]
                          [--target 2048] [--max-moves 5000] [--verbose]
  node run.mjs 2048 eval  [--seeds 1-5] [--strategies expectimax,corner,random] [--depth 3]
                          [--target 2048] [--max-moves 5000]
  node run.mjs 2048 vision-eval [--seed 1] [--samples 12] [--every 80] [--models haiku,sonnet] [--scale 1] [--concurrency 3]
                          Vision model reads screenshots; the DOM reader is the ground truth.
Success = a tile >= --target. Each move is verified against the bot's own simulation;
mismatches are logged as incidents. Needs Chromium (GAME_LAB_CHROME to override).`;

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`Unexpected argument: ${argv[i]}`);
    const key = argv[i].slice(2);
    opts[key] = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
  }
  return opts;
}
export function parseSeeds(spec) {
  const m = /^(\d+)(?:-(\d+))?$/.exec(String(spec));
  if (!m) throw new Error(`Bad --seeds "${spec}", use N or A-B`);
  const a = Number(m[1]), b = Number(m[2] ?? m[1]);
  return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
}

/** After a key press the page must equal our simulation plus exactly one new 2/4 tile. */
export function verifyMove(expectedRows, scoreGain, before, after) {
  const exp = toGrid(expectedRows).flat(), got = after.grid.flat();
  const diff = got.map((v, i) => [i, v]).filter(([i, v]) => v !== exp[i]);
  if (diff.length !== 1 || exp[diff[0][0]] !== 0 || ![2, 4].includes(diff[0][1])) {
    return `board mismatch: ${diff.length} cells differ from simulation`;
  }
  if (after.score - before.score !== scoreGain) {
    return `score mismatch: page +${after.score - before.score}, simulated +${scoreGain}`;
  }
  return null;
}

async function playGame(browser, { seed, strategy, depth, target, maxMoves, verbose }) {
  const pick = strategies[strategy];
  if (!pick) throw new Error(`Unknown strategy: ${strategy}`);
  const rng = makeRng(seed);
  const game = await openGame(browser, { seed });
  const t0 = Date.now();
  const incidents = [];
  let state = await game.read(), rows = fromGrid(state.grid), moves = 0, status = 'max-moves';
  try {
    while (moves < maxMoves) {
      const best = Math.max(...state.grid.flat());
      if (best >= target) { status = 'target'; break; }
      if (state.over) { status = isOver(rows) ? 'over' : 'over-mismatch'; if (status === 'over-mismatch') incidents.push('page says game over but simulation has moves'); break; }
      if (isOver(rows)) { status = 'stuck'; incidents.push('simulation says game over but page does not'); break; }
      const dir = pick(rows, { rng, depth });
      if (!legalMoves(rows).includes(dir)) throw new Error(`${strategy} chose illegal move ${dir}`);
      const sim = move(rows, dir);
      let after = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        await game.press(dir);
        after = await game.read();
        if (JSON.stringify(after.grid) !== JSON.stringify(state.grid)) break;
        incidents.push(`input dropped at move ${moves} (${dir}), retry ${attempt + 1}`);
        after = null;
      }
      if (!after) { status = 'stuck'; break; }
      const problem = verifyMove(sim.rows, sim.score, state, after);
      if (problem) incidents.push(`move ${moves} ${dir}: ${problem}`);
      state = after; rows = fromGrid(state.grid); moves++;
      if (incidents.length > 5) { status = 'aborted'; break; }
      if (verbose && moves % 100 === 0) console.error(`  move ${moves} score ${state.score} max ${Math.max(...state.grid.flat())}`);
    }
  } finally {
    await game.close();
  }
  const ms = Date.now() - t0;
  const result = {
    seed, strategy, status, moves, score: state.score, maxTile: Math.max(...state.grid.flat()),
    reachedTarget: Math.max(...state.grid.flat()) >= target, ms, msPerMove: moves ? Math.round(ms / moves) : 0, incidents,
  };
  appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), result }) + '\n');
  return result;
}

/** Play expectimax via the DOM and snapshot (screenshot + DOM truth) every `every` moves. */
async function collectSamples(browser, { seed, samples, every, depth, scale }) {
  const game = await openGame(browser, { seed });
  const out = [];
  try {
    let state = await game.read(), rows = fromGrid(state.grid), moves = 0;
    while (out.length < samples) {
      if (moves % every === 0) out.push({ moves, truth: state, png: await game.screenshot({ scale }) });
      if (state.over || isOver(rows)) break;
      await game.press(strategies.expectimax(rows, { depth }));
      state = await game.read(); rows = fromGrid(state.grid); moves++;
    }
  } finally { await game.close(); }
  return out;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; results[i] = await fn(items[i], i); }
  }));
  return results;
}

async function visionEval(browser, o, common) {
  const samples = await collectSamples(browser, {
    seed: Number(o.seed ?? 1), samples: Number(o.samples ?? 12), every: Number(o.every ?? 80), depth: common.depth, scale: Number(o.scale ?? 1),
  });
  console.log(`collected ${samples.length} boards (moves ${samples.map((s) => s.moves).join(', ')})`);
  console.log('model      boards  exact  cells   score  ms(mean)  cost($)  failed');
  for (const model of String(o.models ?? 'haiku').split(',')) {
    const rs = await mapLimit(samples, Number(o.concurrency ?? 3), async (s) => {
      try { return { s, got: await readBoardFromPng(s.png, { model }) }; } catch (e) { return { s, error: e.message }; }
    });
    const ok = rs.filter((r) => r.got).map((r) => ({ ...r, cmp: compareBoards(r.s.truth, r.got) }));
    const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '-').padStart(5);
    const row = [
      model.padEnd(10), String(samples.length).padStart(6),
      pct(ok.filter((r) => r.cmp.exact).length, samples.length).padStart(6),
      pct(ok.reduce((t, r) => t + r.cmp.cellsCorrect, 0), samples.length * 16).padStart(7),
      pct(ok.filter((r) => r.cmp.scoreCorrect).length, samples.length).padStart(7),
      String(Math.round(ok.reduce((t, r) => t + r.got.ms, 0) / (ok.length || 1))).padStart(9),
      ok.reduce((t, r) => t + (r.got.costUsd ?? 0), 0).toFixed(4).padStart(8),
      String(rs.length - ok.length).padStart(7),
    ];
    console.log(row.join('  '));
    for (const r of ok.filter((r) => !r.cmp.exact)) {
      console.log(`  move ${r.s.moves}: ${r.cmp.wrong.map((w) => `(${w.r},${w.c}) ${w.expected}->${w.got}`).join(' ')}`);
    }
    for (const r of rs.filter((r) => r.error)) console.log(`  move ${r.s.moves}: FAILED ${r.error}`);
    appendFileSync(LOG, JSON.stringify({ ts: new Date().toISOString(), visionEval: { model, seed: Number(o.seed ?? 1), boards: samples.length, exact: ok.filter((r) => r.cmp.exact).length, failed: rs.length - ok.length } }) + '\n');
  }
}

const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (!cmd || ['--help', '-h', 'help'].includes(cmd)) { console.log(HELP); return; }
  if (!['play', 'eval', 'vision-eval'].includes(cmd)) throw new Error(`Unknown 2048 command: ${cmd}`);
  const o = parseArgs(rest);
  const common = {
    depth: Number(o.depth ?? 3), target: Number(o.target ?? 2048),
    maxMoves: Number(o['max-moves'] ?? 5000), verbose: !!o.verbose,
  };
  if (!findChrome()) throw new Error('No Chromium found. Set GAME_LAB_CHROME to a Chrome/Chromium binary.');
  const browser = await launch();
  try {
    if (cmd === 'vision-eval') {
      await visionEval(browser, o, common);
    } else if (cmd === 'play') {
      const r = await playGame(browser, { seed: Number(o.seed ?? 1), strategy: o.strategy ?? 'expectimax', ...common });
      console.log(JSON.stringify(r, null, 2));
      process.exitCode = r.reachedTarget && !r.incidents.length ? 0 : 1;
    } else {
      const seeds = parseSeeds(o.seeds ?? '1-5');
      const names = String(o.strategies ?? 'expectimax,corner,random').split(',');
      console.log(`strategy    games  reached  maxTile(med)  score(mean)  moves(mean)  ms/move  incidents`);
      for (const strategy of names) {
        const rs = [];
        for (const seed of seeds) rs.push(await playGame(browser, { seed, strategy, ...common }));
        const mean = (f) => Math.round(rs.reduce((s, r) => s + f(r), 0) / rs.length);
        console.log([
          strategy.padEnd(11), String(rs.length).padStart(5),
          `${rs.filter((r) => r.reachedTarget).length}/${rs.length}`.padStart(9),
          String(median(rs.map((r) => r.maxTile))).padStart(13),
          String(mean((r) => r.score)).padStart(12), String(mean((r) => r.moves)).padStart(12),
          String(mean((r) => r.msPerMove)).padStart(8), String(rs.reduce((s, r) => s + r.incidents.length, 0)).padStart(10),
        ].join('  '));
      }
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exitCode = 1; });
}
