// Drive the pvz.ee fan remake in headless Chromium over raw CDP and run the in-page bot (agent.js).
// usage: node play.mjs <level> [--to N] [--repeat N] [--speed 5] [--timeout 300] [--verbose] [--keep-going] [--shot out.png] [--probe "<js expr>"]
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { launch, openPage } from '../../../shared/browser.mjs';
import { recordRuns } from '../../../shared/evallog.mjs';
import { runEpisode } from '../../../shared/env.mjs';
import { openEpisode } from '../../../shared/episode.mjs';

// One JSON line per level attempt (local only, gitignored: it carries pvz.ee level names).
export const RUNLOG = fileURLToPath(new URL('../runlog.jsonl', import.meta.url));

const POLL_MS = 1500;
// The game clock (oSym.Now) frozen for this many polls means a dialog or pause the bot cannot see: stop
// instead of waiting out the whole timeout.
export const STUCK_POLLS = 20;

// Append one attempt to runlog.jsonl.
export function logRun(r, speed) {
  appendFileSync(RUNLOG, JSON.stringify({ t: new Date().toISOString(), speed, ...r }) + '\n');
}

// All attempts at one level → one row in the shared eval log (win rate over n).
export function recordLevel(results) {
  const r0 = results[0];
  return recordRuns({ game: 'plants-vs-zombies', task: `web-level-${r0.lvl ?? r0.asked}`, policy: 'agent.js',
    runs: results.map((r) => ({ score: r.result === 'won' ? 1 : 0, gameTime: r.gameTime, realSec: r.realSec })) });
}

// The in-page bot decides; Node only watches. Game clock is the stuck key.
export function levelEnv(g, sleepFn = sleep) {
  return {
    observe: () => g.ev('__bot.status()'),
    act: () => sleepFn(POLL_MS),
    done: (s) => (s?.won ? 'won' : s?.over ? 'lost' : null),
    key: (s) => s?.now,
  };
}

const GAME = 'https://pvz.ee/iframe.php';
const AGENT = readFileSync(fileURLToPath(new URL('./agent.js', import.meta.url)), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseArgs(argv) {
  const a = { level: undefined, to: undefined, repeat: 1, speed: 5, timeout: 300, shot: null, probe: null, verbose: false, keepGoing: false };
  const rest = [...argv];
  while (rest.length) {
    const t = rest.shift();
    if (t === '--speed') a.speed = Number(rest.shift());
    else if (t === '--timeout') a.timeout = Number(rest.shift());
    else if (t === '--shot') a.shot = rest.shift();
    else if (t === '--probe') a.probe = rest.shift();
    else if (t === '--to') a.to = Number(rest.shift());
    else if (t === '--repeat') a.repeat = Math.max(1, Number(rest.shift()) || 1);
    else if (t === '--verbose') a.verbose = true;
    else if (t === '--keep-going') a.keepGoing = true;
    else if (a.level === undefined) a.level = Number(t);
  }
  return a;
}

const CHROME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36';

// The engine sniffs the browser (P5), so it gets a normal Chrome user agent.
export async function openGame(browser) {
  const page = await openPage(browser, { url: GAME, userAgent: CHROME_UA });
  for (let i = 0; i < 60; i++) {   // wait for the engine to finish loading
    if (await page.ev('typeof oS !== "undefined" && typeof StartAdventure === "function" && typeof ArCard !== "undefined"').catch(() => false)) break;
    await sleep(500);
  }
  return {
    ev: page.ev,
    click: page.click,
    async shot(path) { writeFileSync(path, await page.screenshotPng()); },
  };
}

// Start one level, skip dialogs, inject the bot, wait for won/over/timeout. Returns a result record.
export async function playLevel(g, level, { speed = 5, timeout = 300, log = () => {} } = {}) {
  await g.ev(`StartAdventure(${level})`);
  await sleep(3000);
  let picked = false;
  for (let i = 0; i < 40; i++) {   // skip the intro dialog, choose cards if the level has a selection screen
    const st = await g.ev('({ live: oSym.Now > 0 && ArCard.length > 0 && !!document.getElementById("dCardList"), select: !!oS.CanSelectCard && ArCard.length === 0 && document.querySelectorAll("[id^=Card]").length > 0 })').catch(() => ({}));
    if (st.live) break;
    if (st.select && !picked) {
      await g.ev(AGENT);
      for (const n of await g.ev('__bot.pickCards()')) await g.ev(`SelectCard(${JSON.stringify(n)})`).catch(() => {});   // one missing card must not abort the level
      await g.ev('LetsGO()');
      picked = true;
      await sleep(2500);
      continue;
    }
    await g.click(237, 91);    // Skip button of the Crazy Dave intro
    await g.click(740, 200);   // or the dialog bubble itself ("click the text above to continue")
    await sleep(700);
  }
  const lvl = await g.ev('oS.Lvl');
  await g.ev(`CSpeed(${speed},10,${speed})`);
  await g.ev('oS.AutoSun = 1');
  await g.ev(AGENT);
  const t0 = Date.now();
  await sleep(POLL_MS);
  const episode = openEpisode({ game: 'plants-vs-zombies', task: `web-level-${lvl}`, policy: 'agent.js', meta: { speed } });
  const run = await runEpisode(levelEnv(g), () => ({ action: 'wait' }), { maxMs: timeout * 1000, stuckLimit: STUCK_POLLS, episode, log: ({ obs }) => log(obs) });
  const last = run.last ?? {};
  const result = run.status === 'done' ? run.result : run.status;   // won | lost | stuck | timeout
  return { asked: level, lvl, name: last.name, result, plants: last.plants, placed: last.placed, failedPlace: last.failedPlace, failBy: last.failBy, cards: last.cards, sun: last.sun, zombies: last.zombies, flag: last.flag, notes: (last.notes || []).slice(0, 5), gameTime: last.now, realSec: Math.round((Date.now() - t0) / 1000), episode: episode.file };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const browser = await launch();
  try {
    const g = await openGame(browser);
    if (args.probe) { console.log(JSON.stringify(await g.ev(args.probe))); return; }
    const to = args.to ?? args.level;
    for (let level = args.level; level <= to; level++) {
      const results = [];
      for (let k = 0; k < args.repeat; k++) {
        const r = await playLevel(g, level, { speed: args.speed, timeout: args.timeout, log: args.verbose ? (s) => console.log(JSON.stringify(s)) : () => {} });
        console.log(JSON.stringify(r));
        logRun(r, args.speed);
        results.push(r);
        if (args.shot) await g.shot(args.shot.replace('.png', `-${level}${args.repeat > 1 ? `-${k + 1}` : ''}.png`));
      }
      const row = recordLevel(results);
      if (args.repeat > 1) console.log(`level ${level}: won ${results.filter((r) => r.result === 'won').length}/${results.length}`);
      if (row.metrics.score === 0 && !args.keepGoing) break;
    }
  } finally {
    await browser.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch((e) => { console.error(e.message); process.exitCode = 1; });
