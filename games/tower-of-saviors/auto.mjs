// Rule-driven autopilot: keep the app open, recognise the screen, act, repeat.
// Stops (never guesses) on an unknown screen, a stuck screen or a payment screen, and saves the frame.
import { appendFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { adb, tap, back, sleep, openTouch } from './touch.mjs';
import { capture, ocr, dhash, hamming, meanColor, colorDist, savePng } from './screen.mjs';
import { SCREENS, PAY_RE } from './screens.mjs';
import { isBattleFrame } from './battle.mjs';
import { openDb } from './enemydb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const PKG = 'com.madhead.tos.zh';
const STUCK_REPEATS = 6;   // same screen, same picture, this many steps in a row → stop

// Two OCR passes: normal text, then light-on-dark (button labels). See PITFALLS P5.
export const readScreen = f => [...ocr(f), ...ocr(f, null, { light: 200 }).map(l => ({ ...l, light: true }))];

export function observe(f, lines = readScreen(f)) {
  const text = lines.map(l => l.text).join('\n');
  return {
    f, lines, text,
    has: re => re.test(text),
    line: re => lines.find(l => re.test(l.text)) ?? null,
    hashNear: (rect, hash, maxBits = 10) => hamming(dhash(f, rect), hash) <= maxBits,
    colorNear: (rect, rgb, maxDist = 30) => colorDist(meanColor(f, rect), rgb) <= maxDist,
  };
}

// Pure decision for one observation, so rules can be tested on saved frames.
export function decide(o, screens = SCREENS) {
  const rule = screens.find(s => { try { return s.when(o); } catch { return false; } });
  const pay = PAY_RE.test(o.text);
  if (pay && !rule?.payScreenSafe) return { id: rule?.id ?? 'unknown', stop: 'payment screen: real-money guard' };
  if (!rule) return { id: 'unknown', stop: 'unknown screen' };
  return { id: rule.id, rule };
}

const focusLine = () => adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/)?.[0] ?? '';
const foreground = () => focusLine().includes(PKG);
export async function ensureApp() {
  const focus = focusLine();
  // Real-money guard: a Play Store billing window means a purchase flow started. Never touch it.
  if (/com\.android\.vending|billing/i.test(focus)) throw new Error(`PAYMENT WINDOW OPEN (${focus}); stopped without input`);
  if (focus.includes(PKG)) return false;
  adb('shell', 'monkey', '-p', PKG, '-c', 'android.intent.category.LAUNCHER', '1');
  for (let i = 0; i < 30 && !foreground(); i++) await sleep(1000);
  if (!foreground()) throw new Error('game did not come to the foreground');
  return true;
}

// Battle stops that end the run (a human must look); 'board gone' just hands back to the screen rules.
const BATTLE_CONTINUE = /^board gone|^no battle board/;

let _db = null;
const getDb = () => (_db ??= openDb());

export async function autopilot({ maxSteps = 50, log = () => {}, battle = true, rules = true, force = false, full = false, video: wantVideo = true, runId = Date.now().toString(36) } = {}) {
  const shots = join(here, 'screenshots', 'stops');
  mkdirSync(shots, { recursive: true });
  let last = null, repeats = 0, sameId = 0, touch = null, fights = 0, unknownLooks = 0;
  let video = wantVideo ? await (await import('./video.mjs')).startVideo(rec => log(rec)) : null;
  try {
    for (let step = 1; step <= maxSteps; step++) {
      if (await ensureApp()) { log({ step, event: 'launched' }); await sleep(5000); }
      const f = capture();
      // Battle first: no OCR needed, and the loop keeps one scrcpy session for every drag (P15).
      if (battle && isBattleFrame(f)) {
        touch ??= await openTouch();
        fights++;
        const { battleLoop } = await import('./battle.mjs');
        const { readRules } = await import('./rules.mjs');
        const { satisfied, buildBonus } = await import('./constraints.mjs');
        const { loadStage } = await import('./stageinfo.mjs');
        const r = await battleLoop({ capture, touch, readRules, loadStage, db: getDb(), satisfied, buildBonus, sleep, log: rec => log({ step, fight: fights, ...rec }), shotDir: join(here, 'screenshots', 'runs') },
          { rules, force, full, runId: `${runId}-f${fights}` });
        log({ step, screen: 'battle', fight: fights, action: `battle ended: ${r.stop}`, turns: r.turns, wave: r.wave });
        last = null; repeats = 0;
        if (!BATTLE_CONTINUE.test(r.stop) && !(full && r.stop === 'max turns')) {
          const file = savePng(capture(), join(shots, `${Date.now()}-battle.png`), null, 2);
          return { stop: `battle: ${r.stop}`, screen: 'battle', file, step };
        }
        continue;
      }
      const o = observe(f);
      const d = decide(o);
      const look = dhash(f);
      repeats = last && last.id === d.id && hamming(last.look, look) <= 4 ? repeats + 1 : 0;
      // The enemy art keeps animating, so the frame hash alone never counted a stuck dim board (P40).
      sameId = last && last.id === d.id ? sameId + 1 : 0;
      last = { id: d.id, look };
      // A frame no rule knows is usually a transition (banner, fade, loading). Look again before giving up (P19).
      if (d.id === 'unknown' && !d.stop?.startsWith('payment') && unknownLooks < 2) {
        unknownLooks++; log({ step, screen: 'unknown', action: `unrecognised frame, look again (${unknownLooks}/2)` });
        await sleep(2500); continue;
      }
      if (d.id !== 'unknown') unknownLooks = 0;
      const stop = d.stop ?? (d.id === 'battle-dim' && sameId >= 30 ? 'stuck on battle-dim: board unreadable' : null) ?? (repeats >= (d.rule?.maxRepeats ?? STUCK_REPEATS) ? `stuck on ${d.id}` : null);
      // The stream can sit on an old frame (the pause menu read as still open after it had closed, P57). Before calling
      // anything stuck, drop the stream and look again with screencap for the rest of the run.
      if (stop && video && !d.stop) {
        (await import('./screen.mjs')).useVideo(null); video.close(); video = null;
        log({ step, screen: d.id, event: `${stop}: looking again without the video stream` });
        last = null; repeats = 0; sameId = 0; continue;
      }
      if (stop) {
        const file = savePng(f, join(shots, `${Date.now()}-${d.id}.png`), null, 2);
        log({ step, screen: d.id, stop, file, text: o.text.slice(0, 300) });
        return { stop, screen: d.id, file, step };
      }
      const io = { tap, back, wait: ms => sleep(ms), tapLine: l => tap(...l.center) };
      const t0 = Date.now();
      const action = await d.rule.act(o, io);
      log({ step, screen: d.id, action, ms: Date.now() - t0 });
      if (typeof action === 'string' && action.startsWith('STOP')) return { stop: action, screen: d.id, step };
      await sleep(d.rule.waitMs ?? 1500);
    }
    return { stop: 'max steps', step: maxSteps };
  } finally {
    if (touch) await touch.close();
    if (video) { (await import('./screen.mjs')).useVideo(null); video.close(); }
  }
}
