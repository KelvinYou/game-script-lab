// Touch injection through the official scrcpy server (no root). See PITFALLS.md P1 for why not sendevent.
// The server runs on the phone as the shell user and injects MotionEvents through InputManager,
// so a single finger can follow any path: DOWN, many MOVEs, UP.
import { createAdb } from '../../shared/adb.mjs';
import { writeFileSync } from 'node:fs';
import { ACTION, interpolate, openControl } from '../../shared/scrcpy.mjs';

export { SERVER, ensureServerFile, ACTION, touchMessage, interpolate } from '../../shared/scrcpy.mjs';
export const sleep = ms => new Promise(r => setTimeout(r, ms));

// Serial pinning, Wi-Fi fallback and the per-call deadline (P18) live in shared/adb.mjs.
// TOS_SERIAL pins a device; TOS_WIFI=<ip>:5555 is tried when no device is listed.
export { guarded, ADB_TIMEOUT_MS } from '../../shared/adb.mjs';
export const { adb, serial } = createAdb({ serialEnv: 'TOS_SERIAL', wifiEnv: 'TOS_WIFI' });
// Human-like input. HUMAN=0 turns it off (tests, calibration). Amplitudes are px on a 1080-wide screen,
// well inside one orb cell (~180 px) so a wobble never lands on the neighbour.
export const HUMAN = process.env.HUMAN !== '0';
const rnd = (a, b) => a + Math.random() * (b - a);
const gauss = () => { let u = 0; while (!u) u = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random()); };

// Tap: offset from the exact centre, a short press instead of a zero-length one, sometimes a 1-3 px slide.
export function tap(x, y) {
  if (!HUMAN) return void adb('shell', 'input', 'tap', String(Math.round(x)), String(Math.round(y)));
  const x0 = x + gauss() * 4, y0 = y + gauss() * 4;
  const x1 = x0 + (Math.random() < 0.3 ? gauss() * 2 : 0), y1 = y0 + (Math.random() < 0.3 ? gauss() * 2 : 0);
  adb('shell', 'input', 'swipe', ...[x0, y0, x1, y1].map(Math.round).map(String), String(Math.round(rnd(55, 130))));
}

// Hand tremor along a drag: low-pass random walk (smooth, like a real finger) plus a slow drift, not white noise.
// Pinned to 0 at both ends so the pick-up and drop stay on the intended orb.
export function wobble(pts, { amp = 3.5, drift = 5 } = {}) {
  const n = pts.length;
  let vx = 0, vy = 0, ox = 0, oy = 0;
  const phase = Math.random() * 6.28, dir = Math.random() * 6.28;
  return pts.map(([x, y], i) => {
    vx = vx * 0.8 + gauss() * amp * 0.45; vy = vy * 0.8 + gauss() * amp * 0.45;
    ox = ox * 0.85 + vx; oy = oy * 0.85 + vy;
    const edge = Math.min(1, i / 2, (n - 1 - i) / 2);                // 0 at first and last sample
    const slow = Math.sin(Math.PI * i / Math.max(1, n - 1) + phase) * drift;
    return [x + (ox + slow * Math.cos(dir)) * edge, y + (oy + slow * Math.sin(dir)) * edge];
  });
}
export function back() { adb('shell', 'input', 'keyevent', 'KEYCODE_BACK'); }
export function screenSize() {
  const m = adb('shell', 'wm', 'size').match(/(\d+)x(\d+)\s*$/m);
  return m ? [+m[1], +m[2]] : [1080, 2340];
}

export async function openTouch() {
  const control = await openControl({ adb, serial, size: screenSize() });
  return {
    size: control.size,
    log: control.log,
    touch: control.touch,
    // One finger along the points. stepMs is the pause between MOVE samples.
    async drag(points, { stepMs = 12, px = 20, holdMs = 80 } = {}) {
      let pts = interpolate(points, px);
      if (HUMAN) pts = wobble(pts);
      const t0 = Date.now();
      await this.touch(ACTION.DOWN, ...pts[0]);
      await sleep(HUMAN ? holdMs * rnd(0.8, 1.8) : holdMs);   // the game must register the pick-up before the first move
      const n = pts.length;
      for (let i = 1; i < n; i++) {
        await this.touch(ACTION.MOVE, ...pts[i]);
        // bell-shaped speed (slow start, fast middle, slow end) with per-sample timing noise
        const k = HUMAN ? 1.6 - 0.9 * Math.sin(Math.PI * i / n) : 1;
        await sleep(HUMAN ? Math.max(6, stepMs * k * rnd(0.7, 1.4)) : stepMs);
      }
      await sleep(HUMAN ? holdMs * rnd(0.6, 1.6) : holdMs);
      await this.touch(ACTION.UP, ...pts.at(-1));
      return { samples: pts.length, ms: Date.now() - t0 };
    },
    close: control.close,
  };
}

export function screenshot(file) {
  writeFileSync(file, adb.raw('exec-out', 'screencap', '-p'));
  return file;
}
