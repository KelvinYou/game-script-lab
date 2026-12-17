// Enemy focus marks (P20). Pressing an enemy, by tap or long-press, puts it in the focus queue (red crosshair, numbered
// 1, 2, ... when several). Pressing an enemy that is already queued clears the whole queue. Focus redirects damage, so
// a rule read that leaves a crosshair behind changes the fight. Measured on the MI 9 (2026-12-17): the crosshair box
// holds 660+ crosshair-red pixels, a bare enemy holds 0-2.
import { capture as realCapture } from './screen.mjs';
import { tap as realTap, sleep as realSleep } from './touch.mjs';

export const MARK_BOX = { halfW: 70, y: 625, h: 180 };   // around an enemy centre x; crosshairs sit at y 705-725
export const MARK_MIN = 400;                             // extra red pixels over the pre-press baseline that count as a mark
export const MARK_TAP_Y = 705;

const isRed = (r, g, b) => r > 150 && g < 70 && b < 80;

export function redCount(f, cx) {
  const x0 = Math.max(0, cx - MARK_BOX.halfW), x1 = Math.min(f.w, cx + MARK_BOX.halfW);
  let n = 0;
  for (let y = MARK_BOX.y; y < MARK_BOX.y + MARK_BOX.h; y++) {
    for (let x = x0; x < x1; x++) { const i = (y * f.w + x) * 4; if (isRed(f.px[i], f.px[i + 1], f.px[i + 2])) n++; }
  }
  return n;
}

// Baselines first: fire enemies carry red art, so a mark is a jump over what the same box held before any press.
export const baseline = (f, xs) => xs.map(cx => redCount(f, cx));
export const markedXs = (f, xs, base = []) => xs.filter((cx, i) => redCount(f, cx) - (base[i] ?? 0) >= MARK_MIN);

// Clear the queue: one press on a queued enemy empties it. Re-check, at most 3 presses, and report whether it worked.
export async function clearFocus(xs, base, { capture = realCapture, tap = realTap, sleep = realSleep } = {}) {
  let taps = 0, prev = Infinity;
  for (;;) {
    const m = markedXs(capture(), xs, base);
    if (!m.length) return { cleared: true, taps };
    // One press empties the queue, so the marked count must fall. If it did not, stop: another press could add focus back.
    if (taps >= 3 || m.length >= prev) return { cleared: false, taps, left: m };
    prev = m.length;
    tap(m[0], MARK_TAP_Y); taps++;
    await sleep(250);
  }
}
