#!/usr/bin/env node
// Initial G (initialg.aigility.digital) autopilot. Nothing is ever submitted.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launch, openPage } from '../../shared/browser.mjs';
import { recordEval } from '../../shared/evallog.mjs';
import { search } from '../../shared/search.mjs';
import { ACTIONS, replay } from './beam.mjs';
import { hasGame, lap, startCandidate } from './sim.mjs';

const SITE = 'https://initialg.aigility.digital';
const here = (f) => new URL(f, import.meta.url);
const read = (f) => readFileSync(here(f), 'utf8');
const mmss = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
const savedPlan = () => { try { return JSON.parse(read('./plan.json')); } catch { return null; } };
const best = () => { try { return JSON.parse(read('./best.json')); } catch { return startCandidate(); } };

// curl, not fetch: Node rejects a TLS-inspecting proxy (see AGENTS.md, Downloads).
const get = (path) => execFileSync('curl', ['-sf', '--compressed', SITE + path], { maxBuffer: 1 << 26 });

function fetchGame() {
  mkdirSync(here('./vendor/'), { recursive: true });
  const index = get('/').toString().match(/\/assets\/index-[\w-]+\.js/)[0];
  const gamePath = '/assets/' + get(index).toString().match(/game-[\w-]+\.js/)[0];
  const game = get(gamePath).toString();
  const data = game.match(/\/data\/\w+\//)[0];
  const from = game.indexOf('o9=class'), to = game.indexOf(',rS=(e,t)=>', from);
  if (from < 0 || to < 0) throw new Error('game bundle changed: car/track code not found');
  writeFileSync(here('./vendor/game.js'), game);
  writeFileSync(here('./vendor/physics.js'), `module.exports=(q,pr,Y,fr)=>{var i9=.6,a9=165,${game.slice(from, to)};return{Route:o9,Car:nS}};\n`);
  writeFileSync(here('./vendor/scene.json'), get(`${data}scene.json`));
  writeFileSync(here('./vendor/route.bin.gz'), get(`${data}route.bin.gz`));
  console.log('fetched', gamePath, data);
}

async function train(minutes) {
  const before = lap(best()).time;
  console.log('start', mmss(before));
  const r = await search({
    module: here('./sim.mjs'), start: best(), seconds: minutes * 60,
    onRound: ({ best: c, score, tries }) => {
      writeFileSync(here('./best.json'), JSON.stringify(c));
      console.log(`${tries} laps, best ${mmss(score)}`);
    },
  });
  console.log(`${mmss(before)} -> ${mmss(r.score)}`);
}

function evalSim() {
  const plan = savedPlan();
  const { time, wall } = plan ? replay(plan) : (({ time: t, hits }) => ({ time: t, wall: hits }))(lap(best()));
  const policy = plan ? 'beam' : 'line-follower';
  recordEval({ game: 'initial-g', task: 'sim-lap', policy, n: 1,
    metrics: { score: Math.min(1, 473.073 / time), seconds: time, wall } });
  console.log(policy, mmss(time), plan ? 'wall steps' : 'wall touches', wall);
}

// Real browser. With plan.json the searched inputs are fed to the car once per physics
// step (frame jitter cannot shift them); `drive line` uses the virtual gamepad. Every /api/ request is failed before it leaves the
// machine, so a "ranked" lap (no traffic, same as the sim) stays unranked.
async function drive(mode) {
  const plan = mode === 'line' ? null : mode?.endsWith('.json') ? JSON.parse(readFileSync(mode, 'utf8')) : savedPlan();
  const chrome = process.env.GAME_LAB_CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  const browser = await launch({ chrome, headed: true });
  try {
    const page = await openPage(browser, { viewport: { width: 960, height: 600 }, focus: true });
    const src = read('./vendor/game.js'), anchor = 'D=new nS(E);D.reset(30);';
    if (!src.includes(anchor)) throw new Error('game changed: run `fetch`, then check the anchor');
    const stepCall = ':(D.step(1/120,r),';
    if (!src.includes(stepCall)) throw new Error('game changed: physics step call not found');
    const patched = src.replace(anchor, `${anchor}window.__car=D,window.__route=E;`)
      .replace(stepCall, ':(D.step(1/120,window.__input?window.__input(r):r),');
    const body = Buffer.from(patched).toString('base64');
    let blocked = 0;
    browser.cdp.on('Fetch.requestPaused', ({ requestId, request }, sessionId) => {
      const reply = (method, params) => browser.cdp.send(method, { requestId, ...params }, sessionId).catch(() => {});
      if (request.url.includes('/api/')) { blocked++; reply('Fetch.failRequest', { errorReason: 'BlockedByClient' }); }
      else reply('Fetch.fulfillRequest', { responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/javascript' }], body });
    });
    await page.call('Fetch.enable', { patterns: [{ urlPattern: '*/api/*' }, { urlPattern: '*/assets/game-*.js' }] });
    const driver = read('./driver.mjs').replace(/^export \{.*$/m, '').replace(/^export /gm, '');
    await page.call('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
      localStorage.setItem('initialg.level', '0');
      localStorage.setItem('initialg.music', '0');
      localStorage.setItem('initialg.scene', 'day');
      const plan = ${JSON.stringify(plan && { hold: plan.hold, inputs: plan.actions.map((a) => ACTIONS[a]) })};
      if (plan) {
        let step = 0;
        window.__input = (idle) => plan.inputs[(step++ / plan.hold) | 0] ?? idle;
        return;
      }
      ${driver}
      const cfg = ${JSON.stringify(best())};
      let pilot;
      navigator.getGamepads = () => {
        const car = window.__car;
        if (!car) return [];
        pilot ??= makeDriver(window.__route, cfg.params, cfg.mul);
        const c = pilot(car);
        // inverse of the game's stick curve: |deadzoned axis| ** 1.5, deadzone 0.12
        const axis = c.steer ? -Math.sign(c.steer) * (0.12 + 0.88 * Math.abs(c.steer) ** (1 / 1.5)) : 0;
        const buttons = Array.from({ length: 17 }, () => ({ value: 0 }));
        buttons[7].value = c.throttle; buttons[6].value = c.brake; buttons[4].value = c.boost;
        return [{ connected: true, mapping: 'standard', index: 0, id: 'bot', axes: [axis, 0, 0, 0], buttons }];
      };
    })();` });
    await page.call('Page.navigate', { url: `${SITE}/` });
    const until = async (expr, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 1000))) {
        if (await page.ev(expr)) return true;
      }
      return false;
    };
    if (!await until(`!!document.getElementById('ranked')?.onclick || document.readyState === 'complete'`, 30000)) throw new Error('page did not load');
    await page.ev(`document.getElementById('setup').requestSubmit()`);
    if (!await until(`!document.getElementById('results').hidden`, 15 * 60000)) throw new Error('lap did not finish in 15 min');
    const [time, outcome] = await page.ev(`[document.getElementById('time').textContent, document.getElementById('outcome').textContent]`);
    mkdirSync(here('../../output/initial-g/'), { recursive: true });
    writeFileSync(here('../../output/initial-g/finish.png'), await page.screenshotPng());
    console.log('finish', time, outcome, 'blocked api calls', blocked);
  } finally {
    await browser.close();
  }
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === 'fetch') fetchGame();
else if (cmd === 'train' || cmd === 'eval' || cmd === 'drive') {
  if (!hasGame()) fetchGame();
  if (cmd === 'train') await train(Number(arg) || 10);
  else if (cmd === 'eval') evalSim();
  else await drive(arg);
} else {
  console.log(`Initial G autopilot
  fetch             download the current game code and track
  train [minutes]   parallel search over the offline sim, saves best.json
  eval              one sim lap, records to eval-results.jsonl
  drive [line|file.json]  run plan.json (or the line follower, or another plan) in real Chrome; /api/ is blocked`);
}
