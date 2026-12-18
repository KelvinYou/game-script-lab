import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
// No python on PATH: help and invalid commands must not start training or touch a device.
const run = (...args) => spawnSync(process.execPath, [entry, 'plants-vs-zombies', ...args], {
  encoding: 'utf8', env: { ...process.env, PATH: '' }, timeout: 5000,
});

test('pvz help lists the commands', () => {
  const r = run('--help');
  assert.equal(r.status, 0);
  for (const c of ['train', 'eval', 'export', 'serve']) assert.match(r.stdout, new RegExp(c));
});

test('pvz unknown command fails', () => {
  const r = run('nope');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown Plants vs Zombies command/);
});

test('pvz export needs seed, output and at least one run spec', () => {
  const r = run('export', '7');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Usage: export/);
});
