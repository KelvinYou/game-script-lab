// Frames from the scrcpy video stream instead of `screencap` (P24). `screencap` costs ~1.8 s over Wi-Fi (P22). A
// video-only scrcpy server (its own scid, beside the touch server) sends raw H.264 to ffmpeg in a worker thread, which
// writes RGBA frames into shared memory (video-worker.mjs). Measured 2026-12-17 on the MI 9: stream frames differ from
// screencap by 3/255 on average (p95 8), enough for the hue-based board reader and OCR.
//
// capture() is synchronous like screen.mjs capture(): it blocks (Atomics.wait) until a frame that arrived after the
// call plus `lagMs`, so a picture never predates an input sent just before it. A static screen may send no new frame;
// after `maxWaitMs` the newest one is returned (nothing changed, so it is current).
import { adb, serial, screenSize } from './touch.mjs';
import { openVideoStream, startDecoder } from '../../shared/scrcpy.mjs';

export { startDecoder };

// Open, wait for the first frame and install as the capture source. Returns null (screencap stays) when it fails.
export async function startVideo(log = () => {}) {
  let v = null;
  try { v = openVideo(); await v.waitFirst(); (await import('./screen.mjs')).useVideo(v); log({ event: 'video capture on' }); return v; }
  catch (e) { try { v?.close(); } catch {} log({ event: 'video capture off, using screencap', error: String(e.message ?? e).slice(0, 200) }); return null; }
}

export const openVideo = (opts = {}) => openVideoStream({ adb, serial, size: screenSize(), ...opts });
