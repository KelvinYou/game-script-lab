// Offline lap: the game's own car and track code at its fixed 120 Hz. Also the
// evaluator module for shared/search.mjs (evaluate, mutate).
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import { gunzipSync } from 'node:zlib';
import { makeDriver, SEG } from './driver.mjs';
import * as fast from './fastroute.mjs';
import * as math from './math.mjs';

export const FINISH = 18323;
const vendor = (f) => new URL(`./vendor/${f}`, import.meta.url);
export const hasGame = () => existsSync(vendor('physics.js'));

let loaded;
export function loadGame() {
  if (!loaded) {
    loaded = loadOriginal();
    Object.assign(Object.getPrototypeOf(loaded.route), fast);
  }
  return loaded;
}

// The downloaded code untouched, for checking the fast replacements against it.
export function loadOriginal() {
  // physics.js is downloaded code: run it in a bare context with no require or process.
  const ctx = vm.createContext({ module: { exports: null } });
  // Local aliases: every global lookup inside a vm context is very slow.
  const locals = '=>{const {Math,Array,Float32Array,Int16Array}=globalThis;';
  vm.runInContext(readFileSync(vendor('physics.js'), 'utf8').replace('=>{', locals), ctx);
  const { Route, Car } = ctx.module.exports(math.Vector3, math.Quaternion, math.Matrix4, math.MathUtils);
  let raw = readFileSync(vendor('route.bin.gz'));
  if (raw[0] === 31 && raw[1] === 139) raw = gunzipSync(raw);
  const buf = vm.runInContext(`new ArrayBuffer(${raw.byteLength})`, ctx);
  new Uint8Array(buf).set(raw);
  const route = new Route(buf, JSON.parse(readFileSync(vendor('scene.json'), 'utf8')).route);
  return { route, Car };
}

// Controls refresh once per 60 Hz frame, physics runs at 120 Hz, like the browser.
export function lap({ params, mul }) {
  const { route, Car } = loadGame();
  const car = new Car(route), drive = makeDriver(route, params, mul);
  car.reset(30);
  let input, t = 0, hits = 0, touching = false;
  for (let step = 0; car.s < FINISH; step++) {
    if (step % 2 === 0) input = { ...drive(car), analog: true };
    car.step(1 / 120, input);
    t += 1 / 120;
    if (car.touch > 0 && !touching) hits++;
    touching = car.touch > 0;
    if (t > 900) return { time: 900 + (FINISH - car.s), hits };
  }
  return { time: t, hits };
}

export const startCandidate = () => ({
  params: { margin: 0.8, alat: 9, adec: 6, l0: 7, l1: 0.3, kd: 0.05, kf: 0, preview: 0.2, react: 0.15, kb: 0.5 },
  mul: Array(Math.ceil(loadGame().route.n / SEG)).fill(1),
});

export const evaluate = (c) => lap(c).time;

export function mutate(c) {
  const params = { ...c.params }, mul = c.mul.slice();
  if (Math.random() < 0.15) {
    for (const k of Object.keys(params)) {
      if (Math.random() >= 0.3) continue;
      const scale = k === 'kf' ? 0.075 : Math.max(0.02, Math.abs(params[k]) * 0.12);
      const v = params[k] + (Math.random() - 0.5) * 2 * scale;
      params[k] = k === 'kf' ? v : Math.max(0, v);
    }
  } else { // bump a short run of segments up or down
    const at = Math.floor(Math.random() * mul.length), len = 1 + Math.floor(Math.random() * 4);
    const f = 1 + (Math.random() - 0.35) * 0.2;
    for (let i = at; i < Math.min(mul.length, at + len); i++) mul[i] *= f;
  }
  return { params, mul };
}
