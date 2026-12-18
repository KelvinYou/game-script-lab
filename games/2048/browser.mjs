// Headless Chromium driven over raw CDP (the launcher lives in shared/browser.mjs).
import { fileURLToPath } from 'node:url';

const PAGE = fileURLToPath(new URL('./page/index.html', import.meta.url));

const KEYS = {
  left: ['ArrowLeft', 37], right: ['ArrowRight', 39], up: ['ArrowUp', 38], down: ['ArrowDown', 40], undo: ['z', 90, 'KeyZ'],
};

// Read-only perception: the DOM is the only source of game state.
const READ_EXPR = `(() => {
  const grid = Array.from({ length: 4 }, () => Array(4).fill(0));
  for (const el of document.querySelectorAll('.tile-container .tile')) {
    const pos = /tile-position-(\\d)-(\\d)/.exec(el.className);
    const val = /(?:^|\\s)tile-(\\d+)(?:\\s|$)/.exec(el.className);
    if (!pos || !val) continue;
    const r = pos[2] - 1, c = pos[1] - 1;
    grid[r][c] = Math.max(grid[r][c], Number(val[1])); // animations can stack two tiles per cell
  }
  return {
    grid,
    score: Number(document.getElementById('score')?.textContent ?? NaN),
    over: !!document.querySelector('.game-message.game-over'),
    won: !!document.querySelector('.game-message.game-won'),
  };
})()`;

export async function openGame(browser, { seed }) {
  const { cdp } = browser;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => cdp.send(method, params, sessionId);
  const evaluate = async (expression) => {
    const r = await call('Runtime.evaluate', { expression, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'evaluate failed');
    return r.result.value;
  };
  await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  await call('Page.navigate', { url: `file://${PAGE}?seed=${seed}` });
  for (let i = 0; i < 100; i++) {
    if (await evaluate('document.readyState === "complete" && !!document.querySelector(".tile")')) break;
    await new Promise((r) => setTimeout(r, 50));
    if (i === 99) throw new Error('2048 page did not load');
  }
  return {
    read: () => evaluate(READ_EXPR),
    async press(dir) {
      const [key, code, physical = key] = KEYS[dir];
      const base = { key, code: physical, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
      await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    /** PNG of the viewport as a Buffer: the only input a vision reader gets. */
    async screenshot({ scale = 1, fullBoard = false } = {}) {
      const clip = { x: 0, y: 0, width: 800, height: 600, scale };
      const options = fullBoard || scale !== 1 ? { clip, captureBeyondViewport: true } : {};
      const { data } = await call('Page.captureScreenshot', { format: 'png', ...options });
      return Buffer.from(data, 'base64');
    },
    close: () => cdp.send('Target.closeTarget', { targetId }).catch(() => {}),
  };
}
