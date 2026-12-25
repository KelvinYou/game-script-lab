// Render scene.html frame by frame: node render.mjs [still,still,... | all]
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, normalize } from 'node:path';

const bot = process.env.INITIALG_BOT ?? join(homedir(), 'Documents/dev/initialg-bot'); // playwright and three live there
const { chromium } = createRequire(join(bot, 'package.json'))('playwright');
const here = (f) => new URL(f, import.meta.url), out = (f) => here(`../../../output/initial-g/video/${f}`);
const files = { '/': here('scene.html'), '/shots.json': out('shots.json'), '/finish1.png': join(bot, 'finish.png'), '/finish2.png': here('../../../output/initial-g/finish.png') };
const type = { js: 'text/javascript', json: 'application/json', png: 'image/png' };
const server = createServer((q, r) => {
  const p = normalize(decodeURIComponent(q.url.split('?')[0]));
  try { const f = files[p] ?? (p.startsWith('/three/') ? join(bot, 'node_modules', p) : null); const b = readFileSync(f); r.writeHead(200, { 'content-type': type[p.split('.').pop()] ?? 'text/html' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage();
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(m.type(), m.text().slice(0, 400))); page.on('pageerror', (e) => console.log('pageerror', e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction('window.ready', null, { timeout: 180000 });
  const arg = process.argv[2] ?? 'all', t0 = Date.now();
  if (arg !== 'all') { for (const n of arg.split(',').map(Number)) writeFileSync(out(`still-${n}.jpg`), Buffer.from(await page.evaluate((i) => window.frame(i), n), 'base64')); }
  else {
    const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', '60', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', out('silent.mp4').pathname], { stdio: ['pipe', 'inherit', 'inherit'] });
    const total = await page.evaluate('window.FRAMES');
    for (let n = 0; n < total; n++) { const b = Buffer.from(await page.evaluate((i) => window.frame(i), n), 'base64'); if (!ff.stdin.write(b)) await new Promise((r) => ff.stdin.once('drain', r)); if (n % 100 === 0) console.log(n, ((Date.now() - t0) / 1000) | 0, 's'); }
    ff.stdin.end(); await new Promise((r) => ff.once('close', r));
  }
  console.log('done', ((Date.now() - t0) / 1000).toFixed(1), 's');
} finally { await browser.close(); server.close(); }
