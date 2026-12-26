// Fast path for the play loop: frames from the scrcpy video stream (a screencap costs ~770 ms on the MI 9) and touches
// over the scrcpy control socket (an `adb shell input` call costs ~430 ms). TFT is landscape, so the size is fixed.
import { ACTION, interpolate, openControl, openVideoStream } from '../../shared/scrcpy.mjs';

const SIZE = [2340, 1080];
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function openFast({ adb, serial }) {
  const control = await openControl({ adb, serial, size: SIZE });
  const video = openVideoStream({ adb, serial, size: SIZE });
  try { await video.waitFirst(); } catch (e) { video.close(); await control.close(); throw e; }
  return {
    capture: () => video.capture(),
    async tap(x, y) { await control.touch(ACTION.DOWN, x, y); await sleep(70); await control.touch(ACTION.UP, x, y); },
    // Hold on pick-up and before the drop: the game ignores a drag that starts or ends instantly.
    async drag([x1, y1], [x2, y2]) {
      const pts = interpolate([[x1, y1], [x2, y2]], 60);
      await control.touch(ACTION.DOWN, x1, y1); await sleep(90);
      for (const [x, y] of pts.slice(1)) { await control.touch(ACTION.MOVE, x, y); await sleep(8); }
      await sleep(90); await control.touch(ACTION.UP, x2, y2);
    },
    async close() { video.close(); await control.close(); },
  };
}
