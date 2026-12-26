#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const games = new Map([
  ['lepak-city', new URL('./games/lepak-city/run.mjs', import.meta.url)],
  ['tower-of-saviors', new URL('./games/tower-of-saviors/run.mjs', import.meta.url)],
  ['initial-g', new URL('./games/initial-g/run.mjs', import.meta.url)],
  ['2048', new URL('./games/2048/run.mjs', import.meta.url)],
  ['plants-vs-zombies', new URL('./games/plants-vs-zombies/run.mjs', import.meta.url)],
  ['teamfight-tactics', new URL('./games/teamfight-tactics/run.mjs', import.meta.url)],
]);
const [game, ...args] = process.argv.slice(2);

if (!game || ['--help', '-h', 'help'].includes(game)) {
  console.log(`Game Script Lab — AI-written scripts for game automation experiments
Usage: node run.mjs <game> <command> [args]
       node run.mjs list
       node run.mjs evals [<game>]     latest eval result per game/task/policy
       node run.mjs episode <game|file> [--html out.html]   replay a run's step-by-step trajectory
       node run.mjs <game> --help

Available experiments: ${[...games.keys()].join(', ')}
Only the named game adapter is started. Help and list do not connect to a device.`);
} else if (game === 'evals') {
  const { readEvals, latest, renderTable } = await import('./shared/evallog.mjs');
  console.log(renderTable(latest(readEvals(), args[0])));
} else if (game === 'episode') {
  const { readEpisode, resolveEpisode, renderTimeline, renderHtml } = await import('./shared/episode.mjs');
  const file = resolveEpisode(args[0]);
  if (!file) {
    console.error('Usage: node run.mjs episode <game|file.jsonl> [--html out.html]   (no episode found)');
    process.exitCode = 1;
  } else {
    const ep = readEpisode(file);
    const h = args.indexOf('--html');
    if (h >= 0) {
      const { writeFileSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      const out = resolve(args[h + 1] ?? file.replace(/\.jsonl$/, '.html'));
      writeFileSync(out, renderHtml(ep, out));
      console.log(out);
    } else console.log(renderTimeline(ep));
  }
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
