// One action per call, always with a before/after diff + new toasts, appended to runlog.jsonl.
// Anything unexpected prints "⚠ INCIDENT" → stop, write it up in PITFALLS.md, fix, then continue.
// usage:
//   node run.mjs status
//   node run.mjs tap "<button text>" [exact]
//   node run.mjs walk [stopDist] [timeoutSec]      (turns quest GPS on first)
//   node run.mjs drive [stopDist] [timeoutSec] [maxThrottle]
//   node run.mjs toasts [n]
import { connect, wakePhone, status, diff, toasts, tap, gpsOn, press, lockPhone } from './lib.mjs';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));

const [cmd, ...args] = process.argv.slice(2);
if (!cmd || cmd === '--help' || cmd === '-h' || cmd === 'help') {
  console.log(`Lepak City experiment
Usage: node run.mjs lepak-city <command> [args]
Commands: status, toasts [n], tap <text> [exact], gps, key <key>, wake,
          walk [stopDist] [timeoutSec], drive [stopDist] [timeoutSec] [maxThrottle]
Device setup and advanced scripts: games/lepak-city/README.md`);
  process.exit(0);
}
if (!['status', 'toasts', 'tap', 'gps', 'key', 'walk', 'drive', 'wake'].includes(cmd)) {
  console.error(`Unknown Lepak City command: ${cmd}. Use --help.`);
  process.exit(1);
}
if (cmd === 'wake') { console.log(await wakePhone()); process.exit(0); }   // P29
if (['tap', 'gps', 'key', 'walk', 'drive'].includes(cmd)) lockPhone();   // status and toasts only read
const c = await connect();
const nT = (await toasts(c)).length;
const before = await status(c);
let result = null;
try {
  if (cmd === 'status') result = before;
  else if (cmd === 'toasts') result = (await toasts(c)).slice(-(+args[0] || 15));
  else if (cmd === 'tap') result = await tap(c, args[0], { exact: args[1] === 'exact' }) ?? 'NOT FOUND';
  else if (cmd === 'gps') result = await gpsOn(c);
  else if (cmd === 'key') { await press(c, args[0]); result = 'pressed ' + args[0]; }   // P20: E/F/R… or Escape
  else if ((cmd === 'walk' && before.inCar) || (cmd === 'drive' && !before.inCar)) result = `REFUSED: ${cmd} while inCar=${before.inCar} (P21: a walk push in a car is throttle)`;
  else if (cmd === 'walk' || cmd === 'drive') {
    // P24: a Grob job (or bag "Route to …") sets its own GPS; tapping the tracker would switch it back to the quest
    const n = process.env.LEPAK_KEEPGPS ? 1 : await gpsOn(c);
    if (n <= 0 && !process.env.LEPAK_TARGET) result = 'no GPS route (already there, or quest has no target)';
    else {
      const ws = (await (await fetch('http://localhost:9333/json')).json()).find(p => /mylepakcity/.test(p.url)).webSocketDebuggerUrl;
      const questWalk = cmd === 'walk' && !process.env.LEPAK_KEEPGPS && !process.env.LEPAK_TARGET;
      result = execFileSync('node', [join(here, cmd === 'walk' ? 'nav.mjs' : 'drive.mjs'), ...args], {
        encoding: 'utf8',
        env: { ...process.env, LEPAK_WS: ws, LEPAK_QUEST_WALK: questWalk ? before.tracker : '' },
        timeout: 300000,
      }).trim();
    }
  } else result = `unknown command ${cmd}`;
} finally {
  const after = await status(c);
  const d = diff(before, after);
  const newT = (await toasts(c)).slice(nT);
  // incident rules (P8): any star gained, any money lost that wasn't a deliberate purchase, any HP lost
  const incident = [];
  if (after.stars > before.stars) incident.push('crime star gained');
  if (after.rm < before.rm - 0.01 && cmd !== 'tap') incident.push('money lost during movement');
  const hpA = +String(after.hp).split('/')[0], hpB = +String(before.hp).split('/')[0];
  if (hpA < hpB) incident.push('HP lost');
  const rec = { t: new Date().toISOString(), cmd, args, result, diff: d, toasts: newT, after: { rm: after.rm, stars: after.stars, hp: after.hp, q: after.q, tracker: after.tracker, prompts: after.prompts }, incident };
  appendFileSync(join(here, 'runlog.jsonl'), JSON.stringify(rec) + '\n');
  console.log(JSON.stringify({ result, diff: d, toasts: newT.map(x => x.join(' ')), tracker: after.tracker, prompts: after.prompts }, null, 1));
  if (incident.length) console.log('⚠ INCIDENT: ' + incident.join(', ') + ' → write up in PITFALLS.md and fix before continuing');
  c.close();
}
