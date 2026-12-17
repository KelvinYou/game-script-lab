import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../games/lepak-city/', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/lepak-route-browser.mjs', import.meta.url));

test('the driver brakes and stops when another car blocks its lane', () => {
  const output = execFileSync(process.execPath, ['--import', fixture, 'drive.mjs', '2', '12'], {
    cwd: project,
    encoding: 'utf8',
    env: { ...process.env, LEPAK_WS: 'ws://fixture', WALL_SCENARIO: 'traffic' },
  });
  assert.deepEqual(JSON.parse(output).log, ['waiting for traffic', 'blocked by traffic']);
});
