// Relay search: each section starts from the previous winner's car, several settings compete in
// parallel, and each looks `ahead` metres past the section so the exit is not sacrificed.
// node games/initial-g/segments.mjs [width] [length] [ahead]  -> output/initial-g/plan-segments.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { ACTIONS, plan, replay } from './beam.mjs';
import { loadGame, FINISH } from './sim.mjs';

const TICK = 12; // physics steps per committed action; every hold below is a multiple
const SETTINGS = [ // [hold, look, wallCost]
  [36, 1.2, 0.15], [36, 1, 0.4], [36, 1.2, 1], [36, 1.2, 0], [36, 1.7, 0.15],
  [36, 2.4, 0.15], [36, 1.7, 0.4], [48, 1.2, 0.15], [48, 1.7, 0.15], [24, 1.7, 0.15],
];

// Drive the committed actions, then `tail`, until the car passes `goal`.
function drive(prefix, tail = [], goal = Infinity) {
  const { route, Car } = loadGame();
  const car = new Car(route);
  car.reset(30);
  const all = prefix.concat(tail);
  let step = 0;
  for (; step < all.length * TICK && car.s < goal; step++) car.step(1 / 120, ACTIONS[all[(step / TICK) | 0]]);
  return { car, step };
}

function section({ prefix, setting: [hold, look, wallCost], width, boundary, goal }) {
  const found = plan({ width, hold, look, wallCost, goal, start: drive(prefix).car });
  const tail = found.actions.flatMap((a) => Array(hold / TICK).fill(a));
  const reached = drive(prefix, tail, goal).step;
  const keep = goal === FINISH ? tail : tail.slice(0, Math.ceil((drive(prefix, tail, boundary).step) / TICK) - prefix.length);
  return { keep, reached, setting: [hold, look, wallCost] };
}

async function relay(width = 300, length = 1500, ahead = 400) {
  const t0 = Date.now();
  const dir = new URL('../../output/initial-g/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  let prefix = [];
  for (let boundary = length, done = false; !done; boundary += length) {
    done = boundary + ahead >= FINISH;
    const goal = done ? FINISH : boundary + ahead;
    const results = await Promise.all(SETTINGS.map((setting) => new Promise((resolve, reject) => {
      const w = new Worker(new URL(import.meta.url), { workerData: { job: { prefix, setting, width, boundary, goal } } });
      w.once('message', resolve);
      w.once('error', (e) => resolve({ error: String(e) }));
      w.once('exit', (code) => code && reject(new Error(`worker exited ${code}`)));
    })));
    const ok = results.filter((r) => !r.error);
    if (!ok.length) throw new Error(`no setting reached ${goal}: ${results[0].error}`);
    const top = ok.reduce((a, b) => (b.reached < a.reached ? b : a));
    const spread = (Math.max(...ok.map((r) => r.reached)) - top.reached) / 120;
    prefix = prefix.concat(top.keep);
    console.log(`to ${goal}m: ${(top.reached / 120).toFixed(2)}s [${top.setting}] spread ${spread.toFixed(2)}s, ${ok.length}/${SETTINGS.length} ok, elapsed ${(Date.now() - t0) / 1000 | 0}s`);
    writeFileSync(new URL('segments-progress.json', dir), JSON.stringify({ hold: TICK, actions: prefix }));
  }
  const result = { hold: TICK, actions: prefix, ...replay({ hold: TICK, actions: prefix }), settings: { width, length, ahead } };
  writeFileSync(new URL('plan-segments.json', dir), JSON.stringify(result));
  console.log('full lap', result.time.toFixed(2), 'wall', result.wall, 'finished', result.finished, 'search took', (Date.now() - t0) / 1000 | 0, 's');
}

if (!isMainThread) parentPort.postMessage(section(workerData.job));
else if (import.meta.url === `file://${process.argv[1]}`) await relay(...process.argv.slice(2).map(Number));
