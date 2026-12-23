import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Script } from 'node:vm';
import { parseArgs } from '../games/plants-vs-zombies/web/play.mjs';

test('pvz web: parseArgs reads level range, speed and flags', () => {
  const a = parseArgs(['4', '--to', '12', '--speed', '10', '--timeout', '120', '--verbose']);
  assert.deepEqual([a.level, a.to, a.speed, a.timeout, a.verbose], [4, 12, 10, 120, true]);
});

test('pvz web: agent.js compiles and keeps the pitfall fixes', () => {
  const src = readFileSync(new URL('../games/plants-vs-zombies/web/agent.js', import.meta.url), 'utf8');
  new Script(src);                              // syntax only; it needs the live game to run
  assert.match(src, /oZ\.\$\[r\]/);             // P6 zombies come from oZ.$
  assert.match(src, /typeof EBody === 'undefined'/);   // P5
  assert.match(src, /failBy: \{\}, shoveled: 0/);  // P17 per-level counters reset
  assert.match(src, /const cellX = /);          // P7/P9 click cell centres from ChosePlantX zones
  assert.doesNotMatch(src, /GetY\(r\) \+ 10/);
});
