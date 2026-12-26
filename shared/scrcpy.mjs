// scrcpy server helpers shared by every phone experiment: touch injection over the control socket (no root; see Tower of
// Saviors P1 for why not sendevent) and a raw H.264 video stream decoded by ffmpeg (Tower of Saviors P24).
// Callers pass their own pinned `adb`/`serial` from shared/adb.mjs and the screen size in the current rotation.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import net from 'node:net';

const here = dirname(fileURLToPath(import.meta.url));
const sleep = ms => new Promise(r => setTimeout(r, ms));
export const SERVER = {
  version: '5.1',
  url: 'https://github.com/Genymobile/scrcpy/releases/download/v5.1/scrcpy-server-v5.1',
  sha256: '7adb82c9634e015df3b34d7eef44a2a0fde4cd2a5d302a886e438e47f15c1739',
  local: join(here, 'vendor', 'scrcpy-server-v5.1'),
  remote: '/data/local/tmp/scrcpy-server-gsl.jar',
};
export function ensureServerFile() {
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

// Control-only server. Returns the raw socket wrapper: touch(action, x, y) and close().
export async function openControl({ adb, serial, size }) {
  ensureServerFile();
  adb('push', SERVER.local, SERVER.remote);
  const scid = (Math.random() * 0x7fffffff | 0).toString(16).padStart(8, '0');
  const port = adb('forward', 'tcp:0', `localabstract:scrcpy_${scid}`).trim();
  const proc = spawn('adb', ['-s', serial(), 'shell',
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
  const send = buf => new Promise((res, rej) => sock.write(buf, e => (e ? rej(e) : res())));
  return {
    size,
    log: () => serverLog,
    async touch(action, x, y) { await send(touchMessage(action, x, y, size)); },
    async close() {
      await sleep(50);
      sock.destroy();
      proc.kill();
      try { adb('forward', '--remove', `tcp:${port}`); } catch {}
    },
  };
}

// Video-only server → ffmpeg in a worker → shared memory. capture() is synchronous: it blocks until a frame that
// arrived after the call plus `lagMs`, so a picture never predates an input sent just before it. A static screen may
// send no new frame; after `maxWaitMs` the newest one is returned.
export function openVideoStream({ adb, serial, size: [w, h], maxFps = 15, bitRate = 16_000_000, lagMs = 60, maxWaitMs = 400 }) {
  ensureServerFile();
  adb('push', SERVER.local, SERVER.remote);
  const scid = (Math.random() * 0x7fffffff | 0).toString(16).padStart(8, '0');
  const port = +adb('forward', 'tcp:0', `localabstract:scrcpy_${scid}`).trim();
  // raw_stream drops the device, codec and frame headers (plain Annex B for ffmpeg); it also drops the dummy byte,
  // which the connect loop needs, so turn that back on.
  const server = spawn('adb', ['-s', serial(), 'shell',
    `CLASSPATH=${SERVER.remote} app_process / com.genymobile.scrcpy.Server ${SERVER.version}`,
    `scid=${scid}`, 'tunnel_forward=true', 'video=true', 'audio=false', 'control=false', 'video_codec=h264',
    `max_fps=${maxFps}`, `video_bit_rate=${bitRate}`, 'raw_stream=true', 'send_dummy_byte=true', 'cleanup=false', 'log_level=warn'],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  let serverLog = '';
  server.stdout.on('data', d => { serverLog += d; });
  server.stderr.on('data', d => { serverLog += d; });

  return startDecoder({ port, w, h, lagMs, maxWaitMs, log: () => serverLog, onClose: () => { server.kill(); try { adb('forward', '--remove', `tcp:${port}`); } catch {} } });
}

// Decoder half, separate so a test can feed it a recorded stream from a local socket.
export function startDecoder({ port, w, h, lagMs = 60, maxWaitMs = 400, log = () => '', onClose = () => {} }) {
  let error = null;
  const size = w * h * 4;
  const sab = new SharedArrayBuffer(32 + 2 * size);
  const hdr = new Int32Array(sab, 0, 4), times = new Float64Array(sab, 16, 2);
  const slots = [new Uint8Array(sab, 32, size), new Uint8Array(sab, 32 + size, size)];
  const worker = new Worker(new URL('./video-worker.mjs', import.meta.url), { workerData: { port, w, h, sab } });
  worker.on('message', m => { if (m.error) error = `${m.error} server: ${log().slice(0, 200)}`; });
  worker.on('error', e => { error = String(e.message ?? e); });
  worker.unref();

  const newest = () => { const s = Atomics.load(hdr, 1); return { seq: Atomics.load(hdr, 0), t: times[s], s }; };
  const copy = s => ({ w, h, px: Buffer.from(slots[s]) });   // copy out: the worker reuses the slot two frames later
  const v = {
    w, h,
    error: () => error,
    frames: () => Atomics.load(hdr, 0),
    // Wait for the first frame (the encoder starts in ~1–3 s). Async: the worker's start-up needs the main event loop.
    async waitFirst(timeoutMs = 8000) {
      const t0 = Date.now();
      while (!Atomics.load(hdr, 0)) {
        if (error) throw new Error(error);
        if (Date.now() - t0 > timeoutMs) throw new Error(`no video frame in ${timeoutMs} ms (screen off or locked?). server: ${log().slice(0, 300)}`);
        await new Promise(r => setTimeout(r, 50));
      }
      return v;
    },
    capture({ fresh = true } = {}) {
      if (error) throw new Error(error);
      const want = Date.now() + (fresh ? lagMs : -Infinity), deadline = Date.now() + maxWaitMs;
      let n = newest();
      while (n.t < want && Date.now() < deadline) { Atomics.wait(hdr, 0, n.seq, Math.max(1, deadline - Date.now())); n = newest(); }
      if (!n.seq) throw new Error('video stream has no frame yet');
      return copy(n.s);
    },
    close() { worker.postMessage('close'); onClose(); },
  };
  return v;
}
