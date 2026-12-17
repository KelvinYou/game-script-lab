#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const games = new Map([
  ['lepak-city', new URL('./games/lepak-city/run.mjs', import.meta.url)],
  ['tower-of-saviors', new URL('./games/tower-of-saviors/run.mjs', import.meta.url)],
  ['2048', new URL('./games/2048/run.mjs', import.meta.url)],
]);
const [game, ...args] = process.argv.slice(2);

if (!game || ['--help', '-h', 'help'].includes(game)) {
  console.log(`Game Script Lab — AI-written scripts for game automation experiments
Usage: node run.mjs <game> <command> [args]
       node run.mjs list
       node run.mjs <game> --help

Available experiments: ${[...games.keys()].join(', ')}
Only the named game adapter is started. Help and list do not connect to a device.`);
} else if (game === 'list') {
  console.log([...games.keys()].join('\n'));
} else if (!games.has(game)) {
  console.error(`Unknown game: ${game}. Run "node run.mjs list" for experiments.`);
  process.exitCode = 1;
} else {
  const result = spawnSync(process.execPath, [fileURLToPath(games.get(game)), ...args], {
    stdio: 'inherit',
  });
  if (result.error) console.error(result.error.message);
  process.exitCode = result.status ?? 1;
}
