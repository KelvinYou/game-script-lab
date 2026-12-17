// Tower of Saviors (神魔之塔) experiment. One action per call; device actions append to runlog.jsonl.
// Board recognition (snap) and the full turn loop come after real screenshots exist; see README.md.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseBoard, formatBoard, solve, SHAPES } from './solve.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const COMMANDS = ['stage', 'enemies', 'solve', 'drag', 'pointer', 'shot', 'auto', 'probe', 'snap', 'turn', 'rules', 'battle'];
const [cmd, ...args] = process.argv.slice(2);

if (!cmd || ['--help', '-h', 'help'].includes(cmd)) {
  console.log(`Tower of Saviors experiment
Usage: node run.mjs tower-of-saviors <command> [args]
Commands:
  solve <30 orbs> [maxSteps] [diag] [clear=L]   Best path (W F E L D H ?); clear=X must remove every X in the first wave
  drag x,y x,y ... [ms=12]            One-finger drag through the pixel points
  pointer on|off                      Android "pointer location" trail, to check drags by eye
  shot [file]                         Save a screenshot under screenshots/
  auto [maxSteps=50] [norules] [nobattle] [force]  Follow screens.mjs; on a battle board play the whole fight in-process
  battle [maxTurns=60] [norules] [force]  Play the current fight: settle → rules once per wave → solve → drag, one log line per turn
  stage                               Read every wave's enemies (HP, attack, defence, skills) from the pause menu; no focus change
  enemies                             List the enemy rule library (data/enemies.json): who has which skills, how often seen
  rules                               Long-press each enemy, OCR its rule panel, print the first-wave constraints
  snap                                Read the 6x5 board from the screen (W F E L D H ?)
  turn [maxSteps=30] [rules] [solve flags]  snap, solve and drag one move; rules reads enemy panels first and only moves when a path satisfies them
  probe [x,y,w,h]                     OCR lines (whole screen) or hash + colour of one rectangle
Device setup: games/tower-of-saviors/README.md`);
  process.exit(0);
}
if (!COMMANDS.includes(cmd)) {
  console.error(`Unknown Tower of Saviors command: ${cmd}. Use --help.`);
  process.exit(1);
}

const log = rec => appendFileSync(join(here, 'runlog.jsonl'), JSON.stringify({ t: new Date().toISOString(), ...rec }) + '\n');

if (cmd === 'enemies') {
  const { openDb } = await import('./enemydb.mjs');
  const { data } = openDb();
  for (const e of data.enemies.sort((a, b) => b.seen - a.seen)) console.log(`${String(e.seen).padStart(3)}x  ${e.summary.join(' + ').padEnd(28)} ${e.hash}  ${e.lastSeen.slice(0, 16)}`);
  console.log(`${data.enemies.length} enemies, ${data.enemies.filter(e => e.summary[0] === '無技能').length} without skills, ${data.unknownLog.length} unrecognised panel texts`);
  for (const u of data.unknownLog) console.log('  unknown: ' + u.text.slice(0, 120));
  process.exit(0);
}
if (cmd === 'solve') {
  const board = parseBoard(args[0] ?? '');
  const clear = args.find(a => a.startsWith('clear='))?.slice(6).toUpperCase() || null;
  const cellsArg = args.find(a => a.startsWith('cells='))?.slice(6).split(';').map(p => p.split('.').map(Number));
  const r = solve(board, { maxSteps: +args[1] || 20, diagonal: args.includes('diag'), clearAll: clear, shape: cellsArg ? cellsArg : SHAPES[args.find(a => a.startsWith('shape='))?.slice(6)] ?? null, shapeFixed: !!cellsArg });
  console.log(formatBoard(board));
  console.log(`combos ${r.combos} (first wave ${r.firstWave}), steps ${r.steps}`);
  console.log('path ' + r.path.map(([y, x]) => `${y}${x}`).join(' '));
  process.exit(0);
}

const { openTouch, adb, screenshot } = await import('./touch.mjs');
if (cmd === 'pointer') {
  adb('shell', 'settings', 'put', 'system', 'pointer_location', args[0] === 'off' ? '0' : '1');
  console.log(`pointer location ${args[0] === 'off' ? 'off' : 'on'}`);
} else if (cmd === 'shot') {
  const dir = join(here, 'screenshots');
  mkdirSync(dir, { recursive: true });
  console.log(screenshot(join(dir, args[0] || `shot-${Date.now()}.png`)));
} else if (cmd === 'auto') {
  const { autopilot } = await import('./auto.mjs');
  const r = await autopilot({ maxSteps: +args.find(a => /^\d+$/.test(a)) || 50, battle: !args.includes('nobattle'), rules: !args.includes('norules'), force: args.includes('force'),
    log: rec => { console.log(JSON.stringify(rec)); log({ cmd, ...rec }); } });
  console.log(`STOPPED: ${r.stop} (screen ${r.screen ?? '-'}, step ${r.step})${r.file ? `\nframe: ${r.file}` : ''}`);
} else if (cmd === 'battle') {
  const { battleLoop } = await import('./battle.mjs');
  const { readRules } = await import('./rules.mjs');
  const { satisfied, buildBonus } = await import('./constraints.mjs');
  const { capture } = await import('./screen.mjs');
  const { loadStage } = await import('./stageinfo.mjs');
  const t = await openTouch();
  try {
    const r = await battleLoop({ capture, touch: t, readRules, loadStage, db: (await import('./enemydb.mjs')).openDb(), satisfied, buildBonus, sleep: ms => new Promise(res => setTimeout(res, ms)),
      log: rec => { console.log(JSON.stringify(rec)); log(rec); }, shotDir: join(here, 'screenshots', 'runs') },
      { maxTurns: +args.find(a => /^\d+$/.test(a)) || 60, rules: !args.includes('norules'), force: args.includes('force') });
    console.log(`STOPPED: ${r.stop} (wave ${r.wave}, ${r.turns} turns)`);
    if (r.rules) console.log('rules ' + JSON.stringify(r.rules));
  } finally { await t.close(); }
} else if (cmd === 'stage') {
  const { loadStage } = await import('./stageinfo.mjs');
  const st = await loadStage();
  if (!st) console.log('pause menu did not read (not in a fight, or an overlay is up)');
  else {
    console.log(`${st.title}  wave ${st.current}/${st.total}  ${st.cached ? 'cached' : 'read'} in ${(st.ms / 1000).toFixed(1)}s`);
    st.waves.forEach((w, i) => w.enemies.forEach(e => console.log(`  wave ${i + 1}: HP ${e.hp?.toLocaleString()}  ATK ${e.attack?.toLocaleString()}  DEF ${e.defense?.toLocaleString()}  ${e.summary.join(' + ')}`)));
  }
} else if (cmd === 'rules') {
  const { readRules } = await import('./rules.mjs');
  const { texts, rules } = await readRules();
  texts.forEach((t, i) => console.log(`panel ${i + 1}: ${t.slice(0, 160)}`));
  console.log(JSON.stringify(rules));
} else if (cmd === 'snap') {
  const { readBoard } = await import('./snap.mjs');
  const b = readBoard();
  console.log(b.match(/.{6}/g).join('\n'));
  if (b.includes('?')) console.log('WARNING: unreadable cells (?). Overlay, animation or not a battle screen.');
} else if (cmd === 'turn') {
  const { readBoard, GEOM } = await import('./snap.mjs');
  const { cellCenter } = await import('./solve.mjs');
  const T0 = Date.now(), ms = {};
  let b = readBoard();
  for (let i = 0; i < 4 && b.includes('?'); i++) { await new Promise(r => setTimeout(r, 1500)); b = readBoard(); }   // skyfall/glow frames
  ms.snapMs = Date.now() - T0;
  console.log(b.match(/.{6}/g).join('\n'));
  if (b.includes('?')) { console.error('unreadable cells; not moving'); process.exit(2); }
  const clear = args.find(a => a.startsWith('clear='))?.slice(6).toUpperCase() || null;
  const cellsArg = args.find(a => a.startsWith('cells='))?.slice(6).split(';').map(p => p.split('.').map(Number));
  let rules = null, bonusFn = null;
  if (args.includes('rules')) {
    const { readRules } = await import('./rules.mjs');
    const { buildBonus } = await import('./constraints.mjs');
    const tr = Date.now();
    ({ rules } = await readRules());
    ms.rulesMs = Date.now() - tr;
    console.log('rules ' + JSON.stringify(rules));
    if (rules.startEnd || rules.shape || rules.unknown.length) { console.error('rule needs manual handling (start/end cells, shape, or unknown); not moving'); process.exit(3); }
    bonusFn = buildBonus(rules, b);
  }
  const ts = Date.now();
  const r = solve(parseBoard(b), { maxSteps: +args.find(a => /^\d+$/.test(a)) || 30, diagonal: args.includes('diag'), clearAll: clear, shape: cellsArg ?? null, shapeFixed: !!cellsArg, bonusFn, beam: bonusFn ? 2500 : 600 });
  if (rules) {
    const { satisfied } = await import('./constraints.mjs');
    const { applyPath, evaluate } = await import('./solve.mjs');
    const nb = applyPath(parseBoard(b), r.path), tot = {};
    for (const c of b) tot[c] = (tot[c] ?? 0) + 1;
    const ok = satisfied(rules, nb, evaluate(nb), tot);
    console.log(`rules satisfied by this move: ${ok}`);
    if (!ok && !args.includes('force')) { console.error('no path satisfies the rules; not moving (add force to move anyway and reshuffle the board)'); process.exit(4); }
  }
  ms.solveMs = Date.now() - ts;
  console.log(`combos ${r.combos} (first wave ${r.firstWave}), steps ${r.steps}`);
  const pts = r.path.map(p => cellCenter(p, GEOM));
  const to = Date.now();
  const t = await openTouch();
  ms.touchOpenMs = Date.now() - to;
  try {
    const out = await t.drag(pts, { stepMs: 9 });
    ms.dragMs = out.ms; ms.totalMs = Date.now() - T0;
    log({ cmd, args, board: b, path: r.path, rules, predicted: { combos: r.combos, firstWave: r.firstWave, steps: r.steps }, samples: out.samples, ms });
    console.log(`dragged ${pts.length} points in ${out.ms} ms`);
  }
  finally { await t.close(); }
} else if (cmd === 'probe') {
  const s = await import('./screen.mjs');
  const { observe, decide } = await import('./auto.mjs');
  const f = s.capture();
  const rect = args[0]?.split(',').map(Number);
  if (rect?.length === 4) {
    console.log(`hash ${s.dhash(f, rect)}  mean ${s.meanColor(f, rect)}`);
    for (const l of s.ocr(f, rect, { psm: 6 })) console.log(`${l.text} @${l.center}`);
  } else {
    const o = observe(f);
    for (const l of o.lines.filter(l => l.text.length > 1)) console.log(`${l.text} @${l.center}`);
    const d = decide(o);
    console.log(`→ screen ${d.id}${d.stop ? ` (${d.stop})` : ''}`);
  }
} else if (cmd === 'drag') {
  const ms = +(args.find(a => a.startsWith('ms='))?.slice(3) ?? 12);
  const points = args.filter(a => /^\d+,\d+$/.test(a)).map(a => a.split(',').map(Number));
  if (points.length < 2) { console.error('drag needs at least two x,y points'); process.exit(1); }
  const t = await openTouch();
  try {
    const out = await t.drag(points, { stepMs: ms });
    console.log(`dragged ${points.length} points, ${out.samples} samples in ${out.ms} ms`);
    log({ cmd, points, stepMs: ms, ...out });
  } finally { await t.close(); }
}
