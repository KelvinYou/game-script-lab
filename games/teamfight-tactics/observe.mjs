// Pixel-only observation for TFT mobile. Pure helpers are tested without a phone (test/tft-observe.test.mjs).
// Input and the scrcpy video stream are NOT here yet: Tower of Saviors owns `touch.mjs` and `video.mjs`, and a game
// must not import another game's module. Promote them to shared/ when phase 1 needs them (see README).
import { createAdb } from '../../shared/adb.mjs';

export const PKG = 'com.riotgames.league.teamfighttactics';
export const { adb, serial } = createAdb({ serialEnv: 'TFT_SERIAL', wifiEnv: 'TFT_WIFI' });

// `screencap` without -p: 12 or 16 byte header (width, height, format[, colour space]) then RGBA rows.
export function parseRaw(buf) {
  const w = buf.readUInt32LE(0), h = buf.readUInt32LE(4), fmt = buf.readUInt32LE(8);
  if (fmt !== 1) throw new Error(`unexpected screencap pixel format ${fmt} (want RGBA_8888)`);
  const head = buf.length - w * h * 4;
  if (head !== 12 && head !== 16) throw new Error(`screencap size mismatch: ${buf.length} bytes for ${w}x${h}`);
  return { w, h, px: buf.subarray(head) };
}

// A FLAG_SECURE window comes back as a fully black frame. `blackShare` is the share of pixels with luma < 8.
export function frameStats({ w, h, px }, step = 7) {
  let n = 0, sum = 0, black = 0;
  for (let i = 0; i < px.length; i += 4 * step) {
    const y = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    sum += y; n++; if (y < 8) black++;
  }
  return { w, h, meanLuma: +(sum / n).toFixed(1), blackShare: +(black / n).toFixed(3) };
}
export const looksBlocked = s => s.blackShare > 0.98;

export const capture = () => parseRaw(adb.raw('exec-out', 'screencap'));

export function foreground() {
  const m = adb('shell', 'dumpsys window | grep mCurrentFocus').match(/ u0 ([\w.]+)\/([\w.$]+)/);
  return m ? { pkg: m[1], activity: m[2] } : null;
}
export function appInfo() {
  const out = adb('shell', `dumpsys package ${PKG}`);
  return { installed: /versionName=/.test(out), version: out.match(/versionName=(\S+)/)?.[1] ?? null };
}
export function locale() { return adb('shell', 'getprop persist.sys.locale').trim() || adb('shell', 'getprop ro.product.locale').trim(); }
