// Headless Chromium over raw CDP for every browser experiment (no npm deps).
// launch() starts one browser with a throwaway profile; openPage() opens one tab and gives the
// primitives every web game needs: evaluate, a real mouse click, a screenshot.
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { openCdp } from './cdp.mjs';

export const CHROME_HINT = 'No Chromium found. Set GAME_LAB_CHROME to a Chrome/Chromium binary.';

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

// `headed` opens a window with the GPU on, for games that need real WebGL frame rates.
export async function launch({ chrome = findChrome(), extraArgs = [], headed = false } = {}) {
  if (!chrome) throw new Error(CHROME_HINT);
  const profile = mkdtempSync(join(tmpdir(), 'game-lab-'));
  const proc = spawn(chrome, [
    ...(headed ? [] : ['--headless', '--disable-gpu']), '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--allow-file-access-from-files', ...extraArgs, 'about:blank',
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
  const cdp = await openCdp(wsUrl);
  return {
    cdp,
    async close() {
      try { cdp.close(); } catch {}
      proc.kill('SIGKILL');
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

// One tab. `viewport` and `userAgent` are optional; pages that sniff the browser may need a normal UA.
export async function openPage(browser, { url, viewport = { width: 1280, height: 720 }, userAgent, focus = false } = {}) {
  const { cdp } = browser;
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const call = (method, params) => cdp.send(method, params, sessionId);
  await call('Page.enable');
  if (viewport) await call('Emulation.setDeviceMetricsOverride', { ...viewport, deviceScaleFactor: 1, mobile: false });
  if (userAgent) await call('Emulation.setUserAgentOverride', { userAgent });
  if (focus) await call('Emulation.setFocusEmulationEnabled', { enabled: true });
  if (url) await call('Page.navigate', { url });
  return {
    call,
    ev: (expression, opts) => cdp.evaluate(expression, { sessionId, ...opts }),
    async click(x, y) {   // a real mouse click in viewport coordinates
      for (const type of ['mousePressed', 'mouseReleased']) {
        await call('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
      }
    },
    async screenshotPng() {
      const { data } = await call('Page.captureScreenshot', { format: 'png' });
      return Buffer.from(data, 'base64');
    },
    close: () => cdp.send('Target.closeTarget', { targetId }).catch(() => {}),
  };
}
