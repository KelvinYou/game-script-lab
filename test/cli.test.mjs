import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
// No adb on PATH: informational or invalid commands must never touch a device.
const run = (...args) => spawnSync(process.execPath, [entry, ...args], {
  encoding: 'utf8', env: { ...process.env, PATH: '' }, timeout: 5000,
});

test('help works without a game or device', () => {
  const result = run('--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Game Script Lab/);
});

test('list reports the implemented experiment', () => {
  const result = run('list');
  assert.equal(result.status, 0);
  assert.equal(result.stdout.trim(), 'lepak-city\ntower-of-saviors\ninitial-g\n2048\nplants-vs-zombies\nteamfight-tactics');
});

test('unregistered paths cannot be executed as games', () => {
  const result = run('../lepak-bot');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown game/);
});

test('adapter help is forwarded without connecting to a device', () => {
  const result = run('lepak-city', '--help');
  assert.equal(result.status, 0);
  assert.match(result.stdout, /Lepak City experiment/);
});

test('invalid adapter commands fail before connecting to a device', () => {
  const result = run('lepak-city', 'unsupported-command');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Unknown Lepak City command/);
});
