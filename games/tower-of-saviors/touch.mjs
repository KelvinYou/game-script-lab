// Touch injection through the official scrcpy server (no root). See PITFALLS.md P1 for why not sendevent.
// The server runs on the phone as the shell user and injects MotionEvents through InputManager,
// so a single finger can follow any path: DOWN, many MOVEs, UP.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import net from 'node:net';

const here = dirname(fileURLToPath(import.meta.url));
export const SERVER = {
  version: '5.1',
  url: 'https://github.com/Genymobile/scrcpy/releases/download/v5.1/scrcpy-server-v5.1',
  sha256: '7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739',
  local: join(here, 'vendor', 'scrcpy-server-v5.1'),
  remote: '/data/local/tmp/scrcpy-server-gsl.jar',
};
export const sleep = ms => new Promise(r => setTimeout(r, ms));

let SERIAL = process.env.TOS_SERIAL || null;
function pickSerial() {
  const dev = execFileSync('adb', ['devices'], { encoding: 'utf8', timeout: ADB_TIMEOUT_MS, killSignal: 'SIGKILL' }).split('\n').slice(1)
    .filter(l => /\tdevice$/.test(l)).map(l => l.split('\t')[0]);
  if (!dev.length) throw new Error('PHONE NOT CONNECTED: no adb device. Plug in USB, unlock, accept the debugging prompt.');
  return dev.find(s => !s.includes(':')) || dev[0];
}
// Every adb call has a deadline: a hung `screencap` once blocked the whole run for 20 minutes with no output (P18).
// A timed-out call is killed and tried once more, then fails loudly so the caller can stop.
export const ADB_TIMEOUT_MS = 25000;
export function guarded(call, { tries = 2, label = 'adb' } = {}) {
  for (let i = 1; ; i++) {
    try { return call(); } catch (e) {
      if (e.code !== 'ETIMEDOUT') throw e;
      if (i >= tries) throw new Error(`${label} timed out after ${tries} tries of ${ADB_TIMEOUT_MS / 1000}s: the phone or adb is hung (unplug and replug USB, then \`adb kill-server\`)`);
    }
  }
}
export function adb(...args) {
  SERIAL ??= pickSerial();
  return guarded(() => execFileSync('adb', ['-s', SERIAL, ...args], { encoding: 'utf8', timeout: ADB_TIMEOUT_MS, killSignal: 'SIGKILL' }), { label: `adb ${args.slice(0, 2).join(' ')}` });
}
adb.raw = (...args) => {   // binary output (screencap)
  SERIAL ??= pickSerial();
  return guarded(() => execFileSync('adb', ['-s', SERIAL, ...args], { maxBuffer: 64 << 20, timeout: ADB_TIMEOUT_MS, killSignal: 'SIGKILL' }), { label: `adb ${args.slice(0, 2).join(' ')}` });
};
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

function ensureServerFile() {
  if (!existsSync(SERVER.local)) {
    // P2: curl, not fetch: Node does not trust the system keychain, so a TLS-inspecting proxy breaks fetch
    mkdirSync(dirname(SERVER.local), { recursive: true });
    execFileSync('curl', ['-fsSL', '-o', SERVER.local, SERVER.url]);
  }
  const sum = createHash('sha256').update(readFileSync(SERVER.local)).digest('hex');
  if (sum !== SERVER.sha256) throw new Error(`scrcpy server checksum mismatch (${sum}); delete ${SERVER.local} and retry`);
}

// Control message INJECT_TOUCH_EVENT (scrcpy 5.1, 32 bytes, big endian).
export const ACTION = { DOWN: 0, UP: 1, MOVE: 2 };
export function touchMessage(action, x, y, [w, h]) {
  const buf = Buffer.alloc(32);
  buf[0] = 2;                                   // SC_CONTROL_MSG_TYPE_INJECT_TOUCH_EVENT
  buf[1] = action;
  buf.writeBigInt64BE(1n, 2);                   // pointer id
  buf.writeInt32BE(Math.round(x), 10);
  buf.writeInt32BE(Math.round(y), 14);
  buf.writeUInt16BE(w, 18);
  buf.writeUInt16BE(h, 20);
  buf.writeUInt16BE(action === ACTION.UP ? 0 : 0xffff, 22);   // pressure
  return buf;                                   // action button and buttons stay 0
}

// Points between a and b, one every `px` pixels, excluding a.
export function interpolate(points, px = 20) {
  const out = [points[0]];
  for (let k = 1; k < points.length; k++) {
    const [x0, y0] = points[k - 1], [x1, y1] = points[k];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / px));
    for (let i = 1; i <= n; i++) out.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
  }
  return out;
}

export async function openTouch() {
  ensureServerFile();
  SERIAL ??= pickSerial();
  adb('push', SERVER.local, SERVER.remote);
  const scid = (Math.random() * 0x7fffffff | 0).toString(16).padStart(8, '0');
  const port = adb('forward', 'tcp:0', `localabstract:scrcpy_${scid}`).trim();
  const proc = spawn('adb', ['-s', SERIAL, 'shell',
    `CLASSPATH=${SERVER.remote} app_process / com.genymobile.scrcpy.Server ${SERVER.version}`,
    `scid=${scid}`, 'tunnel_forward=true', 'video=false', 'audio=false', 'control=true',
    'send_device_meta=false', 'clipboard_autosync=false', 'cleanup=false', 'log_level=warn'], { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  proc.stdout.on('data', d => { serverLog += d; });
  proc.stderr.on('data', d => { serverLog += d; });

  // Before the server listens, adb accepts and then drops the connection: wait for the dummy byte.
  let sock = null;
  for (let i = 0; i < 40 && !sock; i++) {
    await sleep(100);
    sock = await new Promise(resolve => {
      const s = net.connect(+port, '127.0.0.1');
      const fail = () => { clearTimeout(timer); s.destroy(); resolve(null); };
      const timer = setTimeout(fail, 400);
      s.once('error', fail);
      s.once('close', fail);
      s.once('data', () => { clearTimeout(timer); s.removeAllListeners('close'); s.removeAllListeners('error'); resolve(s); });
    });
  }
  if (!sock) { proc.kill(); throw new Error(`scrcpy server did not start. Log:\n${serverLog || '(empty)'}`); }
  sock.setNoDelay(true);
  const size = screenSize();
  const send = buf => new Promise((res, rej) => sock.write(buf, e => (e ? rej(e) : res())));
  return {
    size,
    log: () => serverLog,
    async touch(action, x, y) { await send(touchMessage(action, x, y, size)); },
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
    async close() {
      await sleep(50);
      sock.destroy();
      proc.kill();
      try { adb('forward', '--remove', `tcp:${port}`); } catch {}
    },
  };
}

export function screenshot(file) {
  SERIAL ??= pickSerial();
  writeFileSync(file, adb.raw('exec-out', 'screencap', '-p'));
  return file;
}
