// Autopilot: racing line, speed profile and steering. Pure functions of car state.
// Self-contained on purpose: `drive` injects this source into the page (see run.mjs).
const HALF = 5.21, CAR_HALF = 0.86, SEG = 60;

// Racing line: relax lateral offsets until the path bends as little as the road allows.
function racingLine(route, margin) {
  const n = route.n, W = HALF - CAR_HALF - margin, o = new Float64Array(n);
  const P = i => [route.r[i].p[0] + route.r[i].l[0] * o[i], route.r[i].p[2] + route.r[i].l[2] * o[i]];
  for (const step of [32, 16, 8, 4, 2]) {
    for (let it = 0; it < 120; it++) {
      for (let i = 2 * step; i < n - 2 * step; i++) {
        const a = P(i - 2 * step), b = P(i - step), c = P(i), d = P(i + step), e = P(i + 2 * step);
        // minimise squared second difference (curvature), not path length
        const tx = (4 * (b[0] + d[0]) - a[0] - e[0]) / 6 - c[0];
        const tz = (4 * (b[1] + d[1]) - a[1] - e[1]) / 6 - c[1];
        const l = route.r[i].l;
        o[i] = Math.max(-W, Math.min(W, o[i] + (tx * l[0] + tz * l[2]) / (l[0] * l[0] + l[2] * l[2])));
      }
    }
  }
  const x = new Float64Array(n), z = new Float64Array(n), k = new Float64Array(n);
  for (let i = 0; i < n; i++) [x[i], z[i]] = P(i);
  for (let i = 6; i < n - 6; i++) {
    const ax = x[i] - x[i - 6], az = z[i] - z[i - 6], bx = x[i + 6] - x[i], bz = z[i + 6] - z[i];
    const cx = x[i + 6] - x[i - 6], cz = z[i + 6] - z[i - 6];
    k[i] = 2 * (ax * bz - az * bx) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(cx, cz) || 1);
  }
  return { x, z, k, o };
}

const cache = new Map();
function cachedLine(route, margin) {
  const key = Math.round(margin * 10) / 10;
  if (!cache.has(key)) cache.set(key, racingLine(route, key));
  return cache.get(key);
}

// p = global gains; mul = per-segment corner-speed multiplier.
export function makeDriver(route, p, mul) {
  const line = cachedLine(route, p.margin), n = route.n, v = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    const corner = Math.sqrt(p.alat / Math.max(Math.abs(line.k[i]), 1e-4)) * mul[Math.floor(i / SEG)];
    v[i] = Math.min(90, corner, i < n - 1 ? Math.sqrt(v[i + 1] ** 2 + 2 * p.adec) : 90);
  }
  return function (car) {
    const speed = Math.max(3, Math.abs(car.v));
    const L = p.l0 + p.l1 * speed;
    const j = Math.min(n - 1, Math.round(car.s + L));
    const dx = line.x[j] - car.pos.x, dz = line.z[j] - car.pos.z;
    const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
    const rx = Math.cos(car.yaw), rz = -Math.sin(car.yaw);
    const alpha = Math.atan2(dx * rx + dz * rz, dx * fx + dz * fz); // + is right
    const want = -2 * Math.sin(alpha) / Math.max(4, Math.hypot(dx, dz)); // + is left, as in game
    const ahead = line.k[Math.min(n - 1, Math.round(car.s + speed * p.preview))];
    const yawErr = want * speed - car.rate;
    const delta = Math.atan(2.52 * want) + p.kd * yawErr - p.kf * Math.atan(2.52 * ahead);
    const dmax = Math.min(0.56, Math.atan(2.52 * 1.2 * 9.81 / (speed * speed)) + 0.13 * 1.12);
    // undo the game's built-in self-countersteer so we command the wheel angle we mean
    const slipF = Math.atan2(car.side + 1.39 * car.rate, speed);
    const x = Math.max(0, Math.min(1, (Math.abs(slipF) - 0.1) / 0.14)), blend = x * x * (3 - 2 * x);
    const assist = -Math.atan2(car.side - 1.13 * car.rate, speed) * 0.86 * blend;
    const steer = Math.max(-1, Math.min(1, (delta - assist) / (dmax * (1 + 0.35 * blend))));
    const target = v[Math.min(n - 1, Math.round(car.s + speed * p.react))];
    const over = car.v - target;
    return {
      steer,
      throttle: over < 0.3 ? 1 : 0,
      boost: over < -0.5 ? 1 : 0,
      brake: over > 0.6 ? Math.min(1, over * p.kb) : 0,
      hand: 0,
    };
  };
}

export { SEG };
