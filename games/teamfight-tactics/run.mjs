// Teamfight Tactics mobile (global server) experiment. Phase 0: observation only, no input. See README.md.
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const COMMANDS = ['report', 'sim', 'probe', 'shot', 'tap', 'drag', 'look', 'play'];
const [cmd, ...args] = process.argv.slice(2);

if (!cmd || ['--help', '-h', 'help'].includes(cmd)) {
  console.log(`Teamfight Tactics experiment (mobile, global server)
Usage: node run.mjs teamfight-tactics <command> [args]
Commands:
  report       Last match as a few lines of text (read this instead of the log or screenshots)
  sim [n=1000] [firstSeed=1]  Compare rule changes in n simulated matches each (shop and economy only, no combat, no phone)
  probe        Read-only: is the game installed, in front, patched, and does screencap show it (not a black FLAG_SECURE frame)?
  shot [name]  Save a screenshot under screenshots/ (default name: timestamp)
  tap x y [ms=80]           Tap (a zero-length swipe held ms, as Alune does: a plain input tap is too fast for the game)
  drag x1 y1 x2 y2 [ms=400] One-finger straight drag (move a unit or an item)
  look [name] [waitMs]      Wait, then save a half-size screenshot and print its path
  play [maxSteps=400] [games=1] [pvp]  Tocker's Trials loop (pvp: stage-driven, timed rounds) from the lobby, result screen or mid-match; stops on any unknown screen
Device setup and roadmap: games/teamfight-tactics/README.md`);
  process.exit(0);
}
if (!COMMANDS.includes(cmd)) {
  console.error(`Unknown Teamfight Tactics command: ${cmd}. Use --help.`);
  process.exit(1);
}

if (cmd === 'report') {
  const { readLog, lastMatch, summarize, formatSummary } = await import('../../shared/matchlog.mjs');
  console.log(formatSummary(summarize(lastMatch(readLog(join(here, 'runlog.jsonl'))))));
  process.exit(0);
}

if (cmd === 'sim') {
  // One process per experiment, four at a time: a phone loop may be running beside it.
  const [n, from, only] = [Number(args[0]) || 1000, Number(args[1]) || 1, args[2]];
  const { EXPERIMENTS, report } = await import('./sim.mjs'), names = Object.keys(EXPERIMENTS());
  if (only) { console.log(report(names[only], n, from)); process.exit(0); }
  const { execFile } = await import('node:child_process'), { promisify } = await import('node:util'), out = [];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < names.length) { const i = next++; out[i] = (await promisify(execFile)(process.execPath, [fileURLToPath(import.meta.url), 'sim', n, from, i].map(String))).stdout; }
  }));
  console.log(out.join('\n'));
  process.exit(0);
}

const { PKG, adb, serial, capture, frameStats, looksBlocked, foreground, appInfo, locale } = await import('./observe.mjs');

if (cmd === 'probe') {
  const app = appInfo(), fg = foreground();
  const size = adb('shell', 'wm size').trim().replace('Physical size: ', '');
  const stats = frameStats(capture());
  const report = {
    installed: app.installed, version: app.version, locale: locale(), screen: size,
    foreground: fg, inGame: fg?.pkg === PKG, frame: stats, screencapBlocked: looksBlocked(stats),
  };
  console.log(JSON.stringify(report, null, 2));
  if (!app.installed) console.log('NEXT: install TFT from Google Play (com.riotgames.league.teamfighttactics).');
  else if (!report.inGame) console.log('NEXT: open TFT and run probe again.');
  else if (report.screencapBlocked) console.log('BLOCKED: screencap is black. Try the scrcpy video stream before anything else (README, phase 0).');
  else console.log('OK: screencap shows the game. Run probe again inside a real match to check the board is not black.');
} else if (cmd === 'tap' || cmd === 'drag') {
  const { acquire, lockFile, deviceId } = await import('../../shared/lock.mjs');
  acquire(lockFile(deviceId(adb, serial)));
  if (foreground()?.pkg !== PKG) { console.error('TFT is not in front; no input sent.'); process.exit(1); }
  const n = args.map(Number);
  const [x1, y1, x2, y2, ms] = cmd === 'tap' ? [n[0], n[1], n[0], n[1], n[2] || 80] : [n[0], n[1], n[2], n[3], n[4] || 400];
  if (![x1, y1, x2, y2].every(Number.isFinite)) { console.error('coordinates must be numbers'); process.exit(1); }
  adb('shell', 'input', 'swipe', ...[x1, y1, x2, y2, ms].map(String));
} else if (cmd === 'play') {
  const { acquire, lockFile, deviceId } = await import('../../shared/lock.mjs');
  acquire(lockFile(deviceId(adb, serial)));
  // The focus reads empty for a moment now and then: one miss ended an unattended start.
  let front = foreground();
  for (let k = 0; k < 10 && front?.pkg !== PKG; k++) { await new Promise(r => setTimeout(r, 1000)); front = foreground(); }
  if (front?.pkg !== PKG) { console.error(`TFT is not in front (${front?.pkg ?? 'no focus'}).`); process.exit(1); }
  const { play } = await import('./play.mjs');
  // Stream and control socket when they start; plain adb otherwise (the loop works, only slower).
  let fast = null;
  try { fast = await (await import('./fast.mjs')).openFast({ adb, serial }); }
  catch (e) { console.error(`scrcpy unavailable, using adb: ${e.message.slice(0, 200)}`); }
  const code = await play({ adb, capture: fast?.capture ?? capture, input: fast, maxSteps: Number(args[0]) || 400, games: Number(args[1]) || 1, pvp: args[2] === 'pvp' });
  await fast?.close();
  process.exit(code);
} else if (cmd === 'look') {
  await new Promise(r => setTimeout(r, Number(args[1]) || 0));
  mkdirSync(join(here, 'screenshots'), { recursive: true });
  const file = join(here, 'screenshots', (args[0] ?? 'look') + '.png');
  writeFileSync(file, adb.raw('exec-out', 'screencap', '-p'));
  execFileSync('sips', ['-Z', '1170', file], { stdio: 'ignore' });
  console.log(file);
} else if (cmd === 'shot') {
  mkdirSync(join(here, 'screenshots'), { recursive: true });
  const name = (args[0] ?? new Date().toISOString().replace(/[:.]/g, '-')).replace(/\.png$/, '') + '.png';
  const file = join(here, 'screenshots', name);
  writeFileSync(file, adb.raw('exec-out', 'screencap', '-p'));
  console.log(file);
}
