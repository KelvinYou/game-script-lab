// Export the driven path of each shot (real inputs on the real physics) for scene.html.
import { readFileSync, writeFileSync } from 'node:fs';
import { ACTIONS } from '../beam.mjs';
import { makeDriver } from '../driver.mjs';
import { FINISH, loadGame } from '../sim.mjs';

const read = (f) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
const { route, Car } = loadGame();
const r3 = (x) => Math.round(x * 1e4) / 1e4;
const LEAD = 1.5; // seconds before the shot, so camera, smoke and skid marks have settled

function record(next) {
  const car = new Car(route), rows = [];
  car.reset(30);
  for (let step = 0; car.s < FINISH && step < 120 * 900; step++) {
    const input = next(car, step);
    car.step(1 / 120, input);
    rows.push([car.pos.x, car.pos.y, car.pos.z, car.quat.x, car.quat.y, car.quat.z, car.quat.w, car.yaw, car.v, car.side,
      car.drift, car.touch, car.delta, car.spin, car.pitch, car.roll, car.brake, input.steer, input.throttle, input.hand, car.s, car.lat].map(r3));
  }
  return rows;
}

const plan = read('../plan.json'), best = read('../best.json');
const beam = record((c, i) => ACTIONS[plan.actions[(i / plan.hold) | 0]] ?? ACTIONS[9]);
const pilot = makeDriver(route, best.params, best.mul);
let held;
const line = record((c, i) => (i % 2 === 0 ? (held = { hand: 0, ...pilot(c), analog: true }) : held));

// Longest hard wall contact of the first version.
function scrape(rows, seconds) {
  const n = seconds * 120;
  let sum = 0, top = 0, at = 0;
  const hit = (r) => (r[11] > 0 ? Math.min(1, r[8] / 35) + Math.min(1, r[11]) : 0);
  rows.forEach((r, i) => {
    sum += hit(r) - (i >= n ? hit(rows[i - n]) : 0);
    if (i > 600 && sum > top) { top = sum; at = i - n; }
  });
  return at / 120;
}

const shot = (rows, from, seconds) => {
  const a = Math.max(0, Math.round((from - LEAD) * 120));
  const cut = rows.slice(a, Math.round((from + seconds) * 120) + 4), s = cut[0][20];
  const road = [];
  for (let i = Math.max(0, Math.floor(s) - 500); i < Math.min(route.n - 1, s + 1100); i += 2) {
    const p = route.r[i];
    road.push([i, ...p.p, p.l[0], p.l[2], p.h[1], p.h[5], p.h[10], p.h[15], p.h[19]].map(r3));
  }
  return { from, seconds, lead: LEAD, lap: rows.length / 120, rows: cut, road };
};
const wallAt = scrape(line, 2);
const shots = [shot(beam, Number(process.argv[2] ?? 153.2), 3.2), shot(line, wallAt, 2), shot(beam, Number(process.argv[3] ?? 415.4), 2.4)];
writeFileSync(new URL('../../../output/initial-g/video/shots.json', import.meta.url), JSON.stringify(shots));
for (const s of shots) {
  const cut = s.rows.slice(LEAD * 120);
  console.log(s.from.toFixed(1), 'lap', s.lap.toFixed(2), 's', cut[0][20] | 0, 'kmh', (cut[0][8] * 3.6) | 0,
    'maxSide', Math.max(...cut.map((r) => Math.abs(r[9]))).toFixed(1), 'wall', cut.filter((r) => r[11] > 0).length, '/', cut.length);
}
