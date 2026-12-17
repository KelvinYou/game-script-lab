// Headless Chromium driven over raw CDP using Node's built-in WebSocket (no npm deps).
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PAGE = fileURLToPath(new URL('./page/index.html', import.meta.url));

export function findChrome() {
  if (process.env.GAME_LAB_CHROME) return process.env.GAME_LAB_CHROME;
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).filter((d) => d.startsWith('chromium_headless_shell')).sort().reverse()) {
      for (const arch of ['chrome-headless-shell-mac-arm64', 'chrome-headless-shell-mac-x64']) {
        const bin = join(cache, dir, arch, 'chrome-headless-shell');
        if (existsSync(bin)) return bin;
      }
    }
  }
  return ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/chromium']
    .find(existsSync) ?? null;
}

class Cdp {
  constructor(ws) {
    this.ws = ws; this.id = 0; this.pending = new Map();
    ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result);
    });
    ws.addEventListener('close', () => {
      for (const p of this.pending.values()) p.reject(new Error('CDP connection closed'));
      this.pending.clear();
    });
  }
  send(method, params = {}, sessionId) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
}

export async function launch(chrome = findChrome()) {
  if (!chrome) throw new Error('No Chromium found. Set GAME_LAB_CHROME to a Chrome/Chromium binary.');
  const profile = mkdtempSync(join(tmpdir(), 'game-lab-2048-'));
  const proc = spawn(chrome, [
    '--headless', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--disable-gpu', '--allow-file-access-from-files', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    const timer = setTimeout(() => reject(new Error('Chromium did not report a DevTools port in 10s')), 10000);
    proc.stderr.on('data', (d) => {
      buf += d;
      const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
      if (m) { clearTimeout(timer); resolve(m[1]); }
    });
    proc.on('exit', (code) => reject(new Error(`Chromium exited early (code ${code})`)));
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('CDP connect failed')); });
  const cdp = new Cdp(ws);
  return {
    cdp,
    async close() {
      try { ws.close(); } catch {}
      proc.kill('SIGKILL');
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

const KEYS = {
  left: ['ArrowLeft', 37], right: ['ArrowRight', 39], up: ['ArrowUp', 38], down: ['ArrowDown', 40],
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
      const [key, code] = KEYS[dir];
      const base = { key, code: key, windowsVirtualKeyCode: code, nativeVirtualKeyCode: code };
      await call('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...base });
      await call('Input.dispatchKeyEvent', { type: 'keyUp', ...base });
    },
    /** PNG of the viewport as a Buffer: the only input a vision reader gets. */
    async screenshot({ scale = 1 } = {}) {
      const clip = { x: 0, y: 0, width: 800, height: 600, scale };
      const { data } = await call('Page.captureScreenshot', { format: 'png', ...(scale === 1 ? {} : { clip }) });
      return Buffer.from(data, 'base64');
    },
    close: () => cdp.send('Target.closeTarget', { targetId }).catch(() => {}),
  };
}
