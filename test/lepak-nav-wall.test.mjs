import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const project = fileURLToPath(new URL('../games/lepak-city/', import.meta.url));
const fixture = fileURLToPath(new URL('../fixtures/lepak-route-browser.mjs', import.meta.url));

function walk(scenario) {
  const output = execFileSync(process.execPath, ['--import', fixture, 'nav.mjs', '0.8', '30'], {
    cwd: project,
    encoding: 'utf8',
    env: {
      ...process.env,
      LEPAK_WS: 'ws://fixture',
      LEPAK_TARGET: '',
      LEPAK_QUEST_WALK: '',
      LEPAK_STOP_PROMPT: scenario === 'prompt' ? 'Get in your car' : '',
      WALL_SCENARIO: scenario,
    },
  });
  return JSON.parse(output);
}

function assertArrived(result, x, z) {
  const detail = JSON.stringify(result);
  assert.ok(result.log.some(entry => entry.startsWith('arrived')), detail);
  // The runner prints coordinates rounded to one decimal place.
  assert.ok(Math.hypot(result.p[0] - x, result.p[1] - z) <= 0.9, detail);
}

test('the joystick navigator clears a wall before aiming back toward the route', () => {
  const result = walk('wall');
  assertArrived(result, 12, 0);
  assert.equal(result.log.filter(entry => entry.startsWith('detour')).length, 1);
});

test('the navigator tries the other side when the first detour is blocked', () => {
  const result = walk('one-side');
  assertArrived(result, 12, 0);
  assert.ok(result.log.some(entry => entry.startsWith('detour right')), JSON.stringify(result));
});

test('a clear route can initially lead away from the destination', () => {
  const result = walk('bend');
  assertArrived(result, 12, 8);
  assert.ok(!result.log.some(entry => entry.startsWith('detour')), JSON.stringify(result));
});

test('the navigator stops at an interaction before trying to reach the point behind a wall', () => {
  const result = walk('prompt');
  assert.deepEqual(result.log, ['interaction available: Get in your car']);
  assert.ok(result.p[0] < 2.5, JSON.stringify(result));
});
