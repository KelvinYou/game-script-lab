// Frames from the scrcpy video stream instead of `screencap` (P24). `screencap` costs ~1.8 s over Wi-Fi (P22). A
// video-only scrcpy server (its own scid, beside the touch server) sends raw H.264 to ffmpeg in a worker thread, which
// writes RGBA frames into shared memory (video-worker.mjs). Measured 2026-12-17 on the MI 9: stream frames differ from
// screencap by 3/255 on average (p95 8), enough for the hue-based board reader and OCR.
//
// capture() is synchronous like screen.mjs capture(): it blocks (Atomics.wait) until a frame that arrived after the
// call plus `lagMs`, so a picture never predates an input sent just before it. A static screen may send no new frame;
// after `maxWaitMs` the newest one is returned (nothing changed, so it is current).
import { spawn } from 'node:child_process';
import { Worker } from 'node:worker_threads';
import { adb, serial, screenSize, SERVER, ensureServerFile } from './touch.mjs';

// Open, wait for the first frame and install as the capture source. Returns null (screencap stays) when it fails.
export async function startVideo(log = () => {}) {
  let v = null;
  try { v = openVideo(); await v.waitFirst(); (await import('./screen.mjs')).useVideo(v); log({ event: 'video capture on' }); return v; }
  catch (e) { try { v?.close(); } catch {} log({ event: 'video capture off, using screencap', error: String(e.message ?? e).slice(0, 200) }); return null; }
}

export function openVideo({ maxFps = 15, bitRate = 16_000_000, lagMs = 60, maxWaitMs = 400 } = {}) {
  ensureServerFile();
  adb('push', SERVER.local, SERVER.remote);
  const [w, h] = screenSize();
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
