// Worker side of video.mjs: socket → ffmpeg → RGBA frames into shared memory. The main thread blocks on the header
// with Atomics.wait, so its capture() can stay synchronous (P24).
import { workerData, parentPort } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import net from 'node:net';

const { port, w, h, sab } = workerData;
const size = w * h * 4;
const hdr = new Int32Array(sab, 0, 4);          // [seq, slot, ready, unused]
const times = new Float64Array(sab, 16, 2);     // arrival time per slot
const slots = [new Uint8Array(sab, 32, size), new Uint8Array(sab, 32 + size, size)];
const sleep = ms => new Promise(r => setTimeout(r, ms));

let sock = null, first = null;
for (let i = 0; i < 40 && !sock; i++) {
  await sleep(100);
  sock = await new Promise(resolve => {
    const s = net.connect(port, '127.0.0.1');
    const fail = () => { clearTimeout(timer); s.destroy(); resolve(null); };
    const timer = setTimeout(fail, 400);
    s.once('error', fail); s.once('close', fail);
    s.once('data', d => { s.pause(); clearTimeout(timer); s.removeAllListeners('close'); s.removeAllListeners('error'); first = d.subarray(1); resolve(s); });
  });
}
if (!sock) { parentPort.postMessage({ error: 'video socket did not connect' }); process.exit(1); }

// ffmpeg 9 from a pipe (2026-12-17): the default probe waits for ~5 MB of input before the first frame (a quiet screen
// never gets there), so probe 32 bytes; and -fflags nobuffer made it emit no frames at all.
const ff = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-probesize', '32', '-analyzeduration', '0', '-flags', 'low_delay', '-f', 'h264', '-i', 'pipe:0',
  '-vf', `scale=${w}:${h}:flags=bicubic`, '-f', 'rawvideo', '-pix_fmt', 'rgba', 'pipe:1'], { stdio: ['pipe', 'pipe', 'pipe'] });
let ffLog = '';
ff.stderr.on('data', d => { ffLog += d; });
ff.stdin.on('error', () => {});
if (first?.length) ff.stdin.write(first);   // the rest of the first chunk; the socket stayed paused since, so nothing is lost
sock.pipe(ff.stdin);
sock.on('close', () => parentPort.postMessage({ error: `video socket closed. ffmpeg: ${ffLog.slice(0, 200)}` }));

let fill = 0, slot = 1;
ff.stdout.on('data', chunk => {
  for (let off = 0; off < chunk.length;) {
    const n = Math.min(size - fill, chunk.length - off);
    slots[slot].set(chunk.subarray(off, off + n), fill); fill += n; off += n;
    if (fill === size) {
      times[slot] = Date.now();
      Atomics.store(hdr, 1, slot);
      Atomics.add(hdr, 0, 1);
      Atomics.notify(hdr, 0);
      slot ^= 1; fill = 0;
    }
  }
});
parentPort.on('message', m => { if (m === 'close') { sock.destroy(); ff.kill(); process.exit(0); } });
