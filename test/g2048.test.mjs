import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromGrid, toGrid, move, isOver, legalMoves } from '../games/2048/engine.mjs';
import { strategies, makeRng } from '../games/2048/strategy.mjs';
import { verifyMove, parseSeeds } from '../games/2048/run.mjs';
import { findChrome } from '../shared/browser.mjs';

const slide = (grid, dir) => toGrid(move(fromGrid(grid), dir).rows);

test('engine merges once per pair, toward the move direction', () => {
  assert.deepEqual(slide([[2, 2, 2, 2], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 'left')[0], [4, 4, 0, 0]);
  assert.deepEqual(slide([[2, 2, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 'left')[0], [4, 2, 0, 0]);
  assert.deepEqual(slide([[2, 2, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], 'right')[0], [0, 0, 2, 4]);
  assert.deepEqual(slide([[2, 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0], [4, 0, 0, 0]], 'down').map((r) => r[0]), [0, 0, 4, 8]);
  assert.deepEqual(slide([[2, 0, 0, 0], [2, 0, 0, 0], [4, 0, 0, 0], [4, 0, 0, 0]], 'up').map((r) => r[0]), [4, 8, 0, 0]);
});

test('engine preserves high ranks through vertical and horizontal merges', () => {
  const grid = [[0, 32768, 0, 0], [0, 32768, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
  const first = move(fromGrid(grid), 'up');
  assert.equal(first.score, 65536);
  assert.equal(toGrid(first.rows)[0][1], 65536);
  const second = move(fromGrid([[65536, 65536, 0, 0], ...grid.slice(1)]), 'left');
  assert.equal(second.score, 131072);
  assert.equal(toGrid(second.rows)[0][0], 131072);
});

test('engine reports score gain and game over', () => {
  assert.equal(move(fromGrid([[2, 2, 4, 4], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]), 'left').score, 12);
  const full = [[2, 4, 2, 4], [4, 2, 4, 2], [2, 4, 2, 4], [4, 2, 4, 2]];
  assert.equal(isOver(fromGrid(full)), true);
});

test('every strategy returns a legal move', () => {
  const b = fromGrid([[2, 2, 0, 0], [0, 4, 0, 0], [0, 0, 8, 0], [0, 0, 0, 2]]);
  for (const [name, pick] of Object.entries(strategies)) {
    assert.ok(legalMoves(b).includes(pick(b, { rng: makeRng(1), depth: 2 })), name);
  }
});

test('verifyMove accepts simulation + one spawn and rejects drift', () => {
  const before = { grid: [[2, 2, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 0 };
  const sim = move(fromGrid(before.grid), 'left');
  const ok = { grid: [[4, 0, 0, 0], [0, 0, 2, 0], [0, 0, 0, 0], [0, 0, 0, 0]], score: 4 };
  assert.equal(verifyMove(sim.rows, sim.score, before, ok), null);
  assert.match(verifyMove(sim.rows, sim.score, before, { ...ok, score: 0 }), /score mismatch/);
  assert.match(verifyMove(sim.rows, sim.score, before, { ...ok, grid: [[4, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]] }), /board mismatch/);
});

test('parseSeeds handles single values and ranges', () => {
  assert.deepEqual(parseSeeds('3'), [3]);
  assert.deepEqual(parseSeeds('2-4'), [2, 3, 4]);
  assert.throws(() => parseSeeds('x'));
});

test('headless run reaches 128 with no incidents', { skip: !findChrome() && 'no Chromium' }, () => {
  const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [entry, '2048', 'play', '--seed', '1', '--target', '128', '--depth', '2'], { encoding: 'utf8', timeout: 60000 });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.reachedTarget, true);
  assert.deepEqual(out.incidents, []);
});

test('train and replay verify a seeded score and undo in the browser', { skip: !findChrome() && 'no Chromium' }, () => {
  const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
  const dir = mkdtempSync(join(tmpdir(), '2048-replay-'));
  try {
    const file = join(dir, 'replay.json');
    const train = spawnSync(process.execPath, [entry, '2048', 'train', '--seeds', '1-2', '--width', '4', '--max-moves', '100', '--out', file], { encoding: 'utf8', timeout: 60000 });
    assert.equal(train.status, 0, train.stderr);
    const winner = JSON.parse(train.stdout);
    assert.equal(winner.score, Math.max(...winner.trials.map((trial) => trial.score)));
    const replay = spawnSync(process.execPath, [entry, '2048', 'replay', '--file', file], { encoding: 'utf8', timeout: 60000 });
    assert.equal(replay.status, 0, replay.stderr);
    const verified = JSON.parse(replay.stdout);
    assert.equal(verified.score, winner.score);
    assert.equal(verified.moves, 100);
    assert.deepEqual(verified.grid, winner.grid);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

import { parseVisionReply, compareBoards } from '../games/2048/vision.mjs';

test('vision reply parser extracts JSON from chatty output and rejects bad grids', () => {
  const ok = parseVisionReply('Sure:\n{"grid":[[0,2,0,0],[0,0,0,2],[0,0,0,2],[0,0,8,4]],"score":12}');
  assert.equal(ok.score, 12);
  assert.throws(() => parseVisionReply('no json here'));
  assert.throws(() => parseVisionReply('{"grid":[[1,2],[3,4]],"score":0}'));
});

test('compareBoards lists each wrong cell', () => {
  const truth = { grid: [[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 4]], score: 8 };
  const got = { grid: [[2, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 8]], score: 8 };
  const r = compareBoards(truth, got);
  assert.equal(r.exact, false);
  assert.equal(r.cellsCorrect, 15);
  assert.deepEqual(r.wrong, [{ r: 3, c: 3, expected: 4, got: 8 }]);
  assert.equal(r.scoreCorrect, true);
});
