// Plan a lap by searching real inputs (drift included) on the exact physics.
// node games/initial-g/beam.mjs <width> [hold] [look] [wallCost]  -> output/initial-g/plan-*.json
import { mkdirSync, writeFileSync } from 'node:fs';
import { beamSearch } from '../../shared/beam.mjs';
import { loadGame, FINISH } from './sim.mjs';

export const ACTIONS = [];
for (const steer of [-1, -0.5, -0.2, 0, 0.2, 0.5, 1]) {
  ACTIONS.push({ steer, throttle: 1, boost: 1, brake: 0, hand: 0, analog: true });
  if (steer) ACTIONS.push({ steer, throttle: 1, boost: 1, brake: 0, hand: 1, analog: true });
  ACTIONS.push({ steer, throttle: 0, boost: 0, brake: 1, hand: 0, analog: true });
}

// Replay a plan exactly: action i covers physics steps [i*hold, (i+1)*hold).
export function replay({ hold, actions }, goal = FINISH) {
  const { route, Car } = loadGame();
  const car = new Car(route);
  car.reset(30);
  let step = 0, wall = 0;
  for (; car.s < goal && step < actions.length * hold; step++) {
    car.step(1 / 120, ACTIONS[actions[(step / hold) | 0]]);
    if (car.touch > 0) wall++;
  }
  return { time: step / 120, wall, finished: car.s >= goal };
}

// Object.assign onto Object.create gives slow objects in V8; a constructor does not. The field
// list comes from a fresh car, so state added by a game update is still copied.
export function cloner(sample) {
  const fields = Object.keys(sample).filter((k) => !['pos', 'up', 'quat', 'last', 'view'].includes(k));
  const Copy = new Function('c', fields.map((k) => `this.${k}=c.${k};`).join('') +
    'this.pos=c.pos.clone();this.up=c.up.clone();this.quat=c.quat.clone();this.last=null;');
  Copy.prototype = Object.getPrototypeOf(sample);
  return (c) => new Copy(c);
}

export function plan({ width = 200, hold = 24, look = 0.6, wallCost = 0.15, goal = FINISH, start } = {}) {
  const { route, Car } = loadGame();
  // start: a car already part way down the track (segments.mjs); the plan then begins there.
  const car = start ?? new Car(route);
  if (!start) car.reset(30);
  const clone = cloner(car);
  const expand = ({ car: from, wall }, action) => {
    const c = clone(from);
    let hit = 0;
    for (let i = 0; i < hold; i++) {
      c.step(1 / 120, action);
      if (c.touch > 0) hit++;
      if (c.s >= goal) return { state: { car: c, wall: wall + hit }, score: -i, done: true };
    }
    // progress, plus where the current velocity is about to carry it
    const score = c.s + look * c.v * Math.cos(c.stray) - wallCost * hit - 0.4 * Math.abs(c.side);
    const key = `${c.s / 5 | 0},${Math.round(c.lat / 0.8)},${c.v / 3 | 0},${Math.round(c.stray / 0.12)},${Math.round(c.drift * 2)}`;
    return { state: { car: c, wall: wall + hit }, score, key };
  };
  const { actions } = beamSearch({ start: { car, wall: 0 }, actions: ACTIONS, expand, width });
  return { hold, actions, ...(start ? {} : replay({ hold, actions }, goal)), settings: { width, hold, look, wallCost } };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [width, hold, look, wallCost] = process.argv.slice(2).map(Number);
  const t0 = Date.now(), r = plan({ width, hold, look, wallCost });
  const dir = new URL('../../output/initial-g/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  writeFileSync(new URL(`plan-${width}-${r.settings.hold}-${r.settings.look}-${r.settings.wallCost}.json`, dir), JSON.stringify(r));
  console.log(JSON.stringify(r.settings), 'time', r.time.toFixed(2), 'wall', r.wall, 'finished', r.finished, 'cpu', (Date.now() - t0) / 1000 | 0);
}
