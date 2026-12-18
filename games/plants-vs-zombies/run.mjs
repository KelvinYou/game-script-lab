#!/usr/bin/env node
// Plants vs Zombies RL experiment: a thin Node wrapper around the Python simulator in sim/.
// No device is touched. Python deps: sim/requirements.txt (use PVZ_PYTHON to pick the interpreter).
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parsePvzEval } from './evalparse.mjs';
import { recordEval } from '../../shared/evallog.mjs';

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const SIM = here('./sim');
const PAGE = here('./page');

const HELP = `Plants vs Zombies experiment (simplified simulator + MaskablePPO, no device needed)
Usage: node run.mjs plants-vs-zombies <command> [args]
  test                      run the simulator's pytest suite
  train [train.py args]     e.g. --timesteps 3000000 --masking --n-envs 8 --run-name long3m
  eval  [eval.py args]      e.g. --policy ppo --algo maskable --model models/x.zip --episodes 100
  export <seed> <out.json> NAME=POLICY[:MODEL.zip] ...   record episodes for the replay page
  serve [port]              serve page/ at http://localhost:<port> (default 8765)
  web <level> [--to N] [--repeat N] [--speed 5] [--timeout 300] [--verbose] [--shot out.png]
                            play the pvz.ee web remake with the in-page bot (needs Chrome; no Python);
                            --repeat plays each level N times and records one win-rate row; each attempt
                            is saved as an episode (node run.mjs episode plants-vs-zombies)
Python: $PVZ_PYTHON, else sim/.venv/bin/python, else python3. Training output goes to sim/models and sim/logs.`;

function python() {
  if (process.env.PVZ_PYTHON) return process.env.PVZ_PYTHON;
  const venv = `${SIM}/.venv/bin/python`;
  return existsSync(venv) ? venv : 'python3';
}

const py = (args, cwd = SIM) => {
  const r = spawnSync(python(), args, { cwd, stdio: 'inherit' });
  if (r.error) console.error(r.error.message);
  process.exitCode = r.status ?? 1;
};

const [cmd, ...args] = process.argv.slice(2);
if (!cmd || ['--help', '-h', 'help'].includes(cmd)) {
  console.log(HELP);
} else if (cmd === 'test') {
  py(['-m', 'pytest', '-q', 'tests']);
} else if (cmd === 'train') {
  py(['train.py', ...args]);
} else if (cmd === 'eval') {
  const r = spawnSync(python(), ['eval.py', ...args], { cwd: SIM, stdio: ['inherit', 'pipe', 'inherit'], encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.error) console.error(r.error.message);
  const rec = r.status === 0 ? parsePvzEval(r.stdout ?? '', args) : null;
  if (rec) recordEval(rec);
  process.exitCode = r.status ?? 1;
} else if (cmd === 'export') {
  const [seed, out, ...specs] = args;
  if (!seed || !out || !specs.length) {
    console.error('Usage: export <seed> <out.json> NAME=POLICY[:MODEL.zip] ...');
    process.exitCode = 1;
  } else {
    py([here('./export_replays.py'), SIM, out, seed, ...specs], process.cwd());
  }
} else if (cmd === 'web') {
  const r = spawnSync(process.execPath, [here('./web/play.mjs'), ...args], { stdio: 'inherit' });
  process.exitCode = r.status ?? 1;
} else if (cmd === 'serve') {
  const port = args[0] ?? '8765';
  spawnSync('python3', ['-m', 'http.server', port, '--directory', PAGE], { stdio: 'inherit' });
} else {
  console.error(`Unknown Plants vs Zombies command: ${cmd}. Run with --help.`);
  process.exitCode = 1;
}
