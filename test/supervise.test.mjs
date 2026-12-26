import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, readdirSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pruneRuns } from '../shared/prune.mjs';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('supervise.sh starts a loop, reports it, and stop ends the whole process tree', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sup-')), runner = join(dir, 'runner.sh');
  writeFileSync(runner, `#!/bin/sh\necho "child $$"\nsleep 30\n`); chmodSync(runner, 0o755);
  const sh = (...a) => execFileSync('sh', ['shared/supervise.sh', '2048', ...a], { env: { ...process.env, RUNNER: runner, SUPERVISE_DIR: dir, NOTIFY: 'true' } }).toString();
  assert.match(sh('start', 'eval'), /started/);
  let child;
  for (let i = 0; i < 40 && !child; i++) { await sleep(100); try { child = Number(readFileSync(join(dir, '2048.log'), 'utf8').match(/child (\d+)/)?.[1]); } catch {} }
  assert.ok(child && alive(child));
  assert.match(sh('status'), /^running/);
  sh('stop');
  for (let i = 0; i < 20 && alive(child); i++) await sleep(100);
  assert.equal(alive(child), false);
  assert.match(sh('status'), /not running/);
});

test('pruneRuns keeps the newest folders and leaves other files', () => {
  const dir = mkdtempSync(join(tmpdir(), 'runs-'));
  for (const h of ['01', '02', '03']) mkdirSync(join(dir, `2026-01-01T${h}-00-00Z`));
  mkdirSync(join(dir, 'keep-me'));
  assert.deepEqual(pruneRuns(dir, 2), ['2026-01-01T01-00-00Z']);
  assert.equal(readdirSync(dir).length, 3);
});

test('pruneShots keeps the newest loose shots', async () => {
  const { pruneShots } = await import('../shared/prune.mjs');
  const dir = mkdtempSync(join(tmpdir(), 'shots-'));
  for (const n of ['a.png', 'b.png', 'c.png', 'note.txt']) { writeFileSync(join(dir, n), n); await sleep(5); }
  assert.deepEqual(pruneShots(dir, 2), ['a.png']);
  assert.equal(readdirSync(dir).length, 3);
});
