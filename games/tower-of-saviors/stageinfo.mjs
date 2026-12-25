// Stage info from the pause menu (P21). Pause (gear) -> 關卡資訊 lists every wave's enemies with name, HP, attack,
// defence, skills and CD, before any of them appears, and without touching the focus queue. One read per stage replaces
// the per-wave long-press (about 20 s a wave, and each press moved focus). Results are cached by stage title.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture as realCapture, ocr as realOcr, meanColor, savePng } from './screen.mjs';
import { adb, tap as realTap, sleep as realSleep } from './touch.mjs';
import { parseRules, mergeRules } from './rules.mjs';
import { summarize } from './enemydb.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const STAGES_FILE = join(here, 'data', 'stages.json');

// Coordinates measured on the MI 9 (1080x2340). The accordion shows one wave open; headers are 105 px apart and the
// open block adds 924 px under its header. Portraits sit 216 px under their header, 297 px apart, centred on x=540.
export const GEAR = [1020, 235], TAB_BASIC = [185, 238], TAB_STAGE = [497, 238], CLOSE = [786, 2160];
export const HEAD0 = 344, HEAD_STEP = 105, HEAD_EXTRA = 924, PORTRAIT_DY = 216, PORTRAIT_STEP = 297, DETAIL_DY = 345, DETAIL_H = 580;
export const BASIC_RECT = [40, 330, 1000, 260];

export const headerY = (i, open) => HEAD0 + HEAD_STEP * i + (i > open ? HEAD_EXTRA : 0);
export const portraitXs = n => Array.from({ length: n }, (_, j) => Math.round(540 + (j - (n - 1) / 2) * PORTRAIT_STEP));
export const detailRect = (open) => [60, headerY(open, open) + DETAIL_DY, 960, DETAIL_H];

// Count portraits in the open wave: the largest n whose every slot is bright art (the background is near black).
export function countPortraits(f, py) {
  for (let n = 5; n >= 1; n--) {
    const xs = portraitXs(n);
    if (xs.every(x => x >= 40 && x <= 1040 && Math.max(...meanColor(f, [x - 30, py - 30, 60, 60])) > 70)) return n;
  }
  return 0;
}

// Pure: OCR text of one enemy card -> numbers, skills and a plain summary. Numbers come in the order HP, attack, defence.
// Stat numbers of one OCR pass. Comma-grouped numbers are stats; digits in a name (武裝機體序號5213) never have commas, so
// they only count when fewer than three grouped numbers exist (a stat under 1,000 has no comma).
const statNums = pass => {
  const body = pass.replace(/^.*?CD\s*\d+/i, ' ').replace(/CD\s*\d+/gi, ' ');
  const grouped = [...body.matchAll(/\d{1,3}(?:,\d{3})+/g)].map(m => +m[0].replace(/,/g, ''));
  return grouped.length >= 3 ? grouped : [...pass.replace(/CD\s*\d+/gi, ' ').matchAll(/\d{1,3}(?:,\d{3})+|\d{2,}/g)].map(m => +m[0].replace(/,/g, ''));
};
// Big HP prints as "320 億"; dropping the unit read a 32,000,000,000 boss as 320 HP (P41).
const expandYi = t => t.replace(/(\d[\d,]*(?:\.\d+)?)\s*億/g, (m, n) => Math.round(+n.replace(/,/g, '') * 1e8).toLocaleString('en-US'));
export function parseEnemyCard(raw) {
  const text = expandYi(raw);
  const cd = text.match(/CD\s*(\d+)/i);
  // Each OCR page mode is joined with '|'. Numbers come from ONE pass, never merged. The HP icon often prints as a leading
  // digit (610,395,140 for 10,395,140): when another pass reads the same HP one digit shorter, that one wins (P26).
  const passes = text.split('|').map(statNums), full = passes.filter(n => n.length >= 3);
  let nums = full[0] ?? passes.reduce((best, n) => (n.length > best.length ? n : best), []);
  if (full.length > 1) { const alt = full.find(n => String(n[0]) === String(nums[0]).slice(1)); if (alt) nums = alt; }
  const rules = parseRules(text.replace(/\s+/g, ''));
  // Two numbers means the HP line was lost, not that HP is the first: "泉湖之鹿CD1 @1,725@5,200" is attack + defence (P26).
  const [hp, attack, defense] = nums.length === 2 ? [null, nums[0], nums[1]] : nums;
  return { name: text.split(/CD\s*\d|\s/i)[0].trim() || null, hp: hp ?? null, attack: attack ?? null, defense: defense ?? null, cd: cd ? +cd[1] : null, rules, summary: summarize(rules), text: text.slice(0, 300) };
}

// The HP icon sometimes OCRs as a leading digit: 迅捷獵犬 read 41,613,810 once and 1,613,810 elsewhere (P26). When the
// same enemy name has both readings, one equal to the other minus its first digit, keep the shorter one.
export function fixGluedHp(waves) {
  const byName = new Map();
  for (const w of waves) for (const e of w.enemies) if (e.name && e.hp) (byName.get(e.name) ?? byName.set(e.name, new Set()).get(e.name)).add(e.hp);
  let fixed = 0;
  for (const w of waves) for (const e of w.enemies) {
    const s = String(e.hp ?? '');
    if (s.length > 1 && byName.get(e.name)?.has(+s.slice(1))) { e.hp = +s.slice(1); fixed++; }
  }
  return fixed;
}

// Title key for the cache: chapter + episode names only. The rest of the header (roman numerals, icons) OCRs differently every run.
export const parseBasic = text => {
  const t = text.replace(/\s+/g, ''), m = t.match(/(\d+)\/(\d+)/);
  const chapter = t.match(/第[一二三四五六七八九十百\d]+章/)?.[0] ?? '', episode = t.match(/第[一二三四五六七八九十百\d]+話/)?.[0] ?? ''   // the name after 話 OCRs differently every run (P38), so it stays out of the key;
  return { current: m ? +m[1] : 1, total: m ? +m[2] : null, title: chapter + episode };
};

// A read is worth keeping only when every enemy showed a skill (or says 沒有技能) and nothing was left unrecognised (P63: summary is an array).
export const cacheable = stage => stage.waves.every(w => w.enemies.length && w.enemies.every(e => e.hp && !e.rules.unknown?.length && (!e.summary.includes('無技能') || /沒有技能/.test((e.text ?? '').replace(/\s+/g, '')))));

export function openStageDb(file = STAGES_FILE) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, stages: {} };
  return {
    data,
    get: title => data.stages[title] ?? null,
    put(title, stage) { data.stages[title] = stage; mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 1)); },
  };
}

// Has the panel stopped moving? Pixels, not OCR text: OCR noise differs on identical views, so a text compare never ended (P66).
export function sameView(a, b, [x0, y0, w, h]) {
  let diff = 0, n = 0;
  for (let y = y0; y < y0 + h; y += 4) for (let x = x0; x < x0 + w; x += 4, n++) {
    const i = (y * a.w + x) * 4;
    if (Math.abs(a.px[i] - b.px[i]) + Math.abs(a.px[i + 1] - b.px[i + 1]) + Math.abs(a.px[i + 2] - b.px[i + 2]) > 60) diff++;
  }
  return diff < n * 0.005;
}

// Pure: the title lines (【skill】 or 第N階段) that are collapsed: a skill with no text right under it, a phase followed by
// another phase or nothing (an open phase is followed by its own skills).
export function collapsedTitles(lines) {
  const kind = l => (/第\s*\d+\s*階段/.test(l.text) ? 'phase' : /[【】\[\]]/.test(l.text) ? 'skill' : 'text');
  const items = [...lines].sort((a, b) => a.center[1] - b.center[1]);
  return items.map((l, i) => ({ l, i, k: kind(l) }))
    .filter(({ k, i }) => k !== 'text' && (!items[i + 1] || (k === 'phase' ? kind(items[i + 1]) === 'phase' : kind(items[i + 1]) !== 'text')))   // an open phase shows its own skills right under it
    .map(({ l }) => l).sort((a, b) => b.center[1] - a.center[1]);
}

// Lines of two OCR page modes, one per screen row: psm 6 loses the red 第N階段 titles (P64), psm 11 keeps them.
// A title beats whatever junk the other mode read on the same row.
export function mergeLines(...lists) {
  const title = l => /第\s*\d+\s*階段|[【】\[\]]/.test(l.text);
  const out = [];
  for (const l of lists.flat().filter(l => l.center).sort((a, b) => title(b) - title(a))) if (!out.some(o => Math.abs(o.center[1] - l.center[1]) < 30)) out.push(l);
  return out;
}

// Merge several scans of the same stage. Numbers: the most common (hp, attack, defence) triple among the readings with a
// plausible defence (a read of "DEF 31" or "HP 5,213" is OCR noise). Rules: the UNION over scans, because OCR loses a rule
// far more often than it invents one, and ignoring a real shield costs a whole fight while an extra one costs a few combos.
export function mergeScans(scans) {
  return scans[0].map((w, wi) => ({
    enemies: w.enemies.map((e, ei) => {
      const cands = scans.map(sc => sc[wi]?.enemies[ei]).filter(Boolean);
      const key = c => `${c.hp}|${c.attack}|${c.defense}`;
      const ok = cands.filter(c => c.hp && c.defense >= 1000);
      const pool = ok.length ? ok : cands;
      const count = new Map(); for (const c of pool) count.set(key(c), (count.get(key(c)) ?? 0) + 1);
      const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0][0];
      const chosen = pool.find(c => key(c) === best);
      const rules = mergeRules(cands.map(c => c.rules));
      // Attack above HP with a tiny defence means the HP line was dropped and the numbers moved left (P66).
      const shifted = chosen.attack > chosen.hp && chosen.defense < 1000;
      return { ...chosen, ...(shifted && { hp: null, attack: null, defense: null }), rules, summary: summarize(rules) };
    }),
  }));
}

// One pass through the pause menu. io: { capture, tap, ocr, sleep, db } (all injectable for tests).
// Returns { title, current, total, waves: [{ enemies: [card] }], cached, ms }, or null when the menu did not read.
export async function loadStage(io = {}) {
  const { capture = realCapture, tap = realTap, ocr = realOcr, sleep = realSleep, db = openStageDb() } = io;
  // A test that fakes the screen must never swipe the real phone.
  const swipe = io.swipe ?? (io.capture ? () => {} : (y0, y1) => adb('shell', 'input', 'swipe', '540', String(y0), '540', String(y1), '900'));
  const debugDir = 'debugDir' in io ? io.debugDir : join(here, 'screenshots', 'stageinfo');
  if (debugDir) mkdirSync(debugDir, { recursive: true });
  const t0 = Date.now();
  const pass = (f, rect, psm) => ocr(f, rect, { psm }).map(l => l.text).join(' ');
  // One OCR pass is enough when the card says 沒有技能; a card with skills may carry icon lines that one page mode drops
  // (P16), so those get all three modes. Never trust a single pass for "no rules" without that phrase.
  const read = (f, rect) => {
    let text = pass(f, rect, 6);
    // Always a second pass (psm 11): the HP line is the one a single pass drops or glues an icon digit onto, and the
    // glue fix in parseEnemyCard needs another reading to compare. Cards with skills (or too few numbers) get psm 4 too.
    text += '|' + pass(f, rect, 11);
    if (!/沒有技能/.test(text.replace(/\s+/g, '')) || statNums(text.split('|')[0]).length < 3) text += '|' + pass(f, rect, 4);
    return text;
  };
  // Skill lines (▶ 【title】) and boss phases (▶ 第N階段) are collapsed until tapped; the numbers (6 combos, GO cell) live
  // underneath, and a phase holds collapsed skills of its own, indented. The panel scrolls, so a long body pushes the
  // next skill out of view: tap what is collapsed, keep the text, scroll, until the view stops changing (P65). A title
  // is tapped once only, so an open section can never be closed by a second tap. Returns every view's text.
  const expandSkills = async (f, rect) => {
    const seen = new Set(), texts = [];
    let phased = false, last = null;
    for (let round = 0; round < 14; round++) {
      const lines = mergeLines(...[6, 11].map(psm => ocr(f, rect, { psm }))).filter(l => l.center[0] < 760);
      const todo = collapsedTitles(lines).filter(t => !seen.has(t.text));
      if (todo.length) {
        for (const t of todo) {
          const phase = /第\s*\d+\s*階段/.test(t.text);
          phased ||= phase;
          seen.add(t.text); tap(!phase && phased ? 182 : 112, t.center[1]); await sleep(200);
        }
        await sleep(250); f = capture();
        continue;
      }
      if (!seen.size || (last && sameView(last, f, rect))) break;
      texts.push(read(f, rect));
      last = { w: f.w, px: Buffer.from(f.px) };
      swipe(rect[1] + rect[3] - 60, rect[1] + 120); await sleep(900); f = capture();
    }
    return { f, texts };
  };
  // Is the settings menu still up? Its two blue buttons (離開戰鬥 / 取消) sit at y 2100-2220; the board never has them.
  const menuUp = f => { const [r, , b] = meanColor(f, [150, 2120, 300, 80]); return b - r > 40; };
  const close = async () => { for (let k = 0; k < 4; k++) { tap(...CLOSE); await sleep(400); if (!menuUp(capture())) return; } };
  tap(...GEAR); await sleep(500);
  tap(...TAB_BASIC); await sleep(300);   // the menu reopens on the tab used last, so always go to 基本資訊 first
  const basic = parseBasic(ocr(capture(), BASIC_RECT, { psm: 6 }).map(l => l.text).join(''));
  if (!basic.total) { await close(); return null; }
  if (io.currentOnly) { await close(); return { current: basic.current, total: basic.total }; }
  const hit = basic.title && !io.onlyWave ? db.get(basic.title) : null;
  // lazy: only the wave being fought has to be in the cache.
  const part = io.lazy && hit?.waves[basic.current - 1];
  if (hit && hit.total === basic.total && cacheable(part ? { waves: [part] } : hit)) { await close(); return { ...hit, current: basic.current, cached: true, ms: Date.now() - t0 }; }
  tap(...TAB_STAGE); await sleep(400);
  let open = basic.current - 1;
  // One full pass over every wave. OCR on this screen is not stable from run to run (a boss read right once and as
  // "無技能" with another HP the next time, 2026-12-18), so a result counts only when two passes agree.
  const scanOnce = async (indices = [...Array(basic.total).keys()]) => {
    const waves = [];
    for (const i of indices) {
      if (i !== open) { tap(540, headerY(i, open)); open = i; await sleep(350); }
      // The accordion animates (about 1 s for a 924 px block): poll until the portraits are drawn instead of trusting one frame.
      const py = headerY(i, open) + PORTRAIT_DY;
      let f = capture(), n = countPortraits(f, py);
      for (let k = 0; k < 8 && !n; k++) { await sleep(250); f = capture(); n = countPortraits(f, py); }
      if (!n && debugDir) { try { savePng(f, join(debugDir, `stageinfo-wave${i + 1}-${Date.now()}.png`)); } catch {} }
      const xs = portraitXs(n);
      const enemies = [];
      for (let j = 0; j < n; j++) {
        if (j > 0) { tap(xs[j], py); await sleep(250); f = capture(); }
        // Read the collapsed titles too: opening one skill pushes the next out of the panel (P63).
        const closed = parseEnemyCard(read(f, detailRect(open)));
        const opened = await expandSkills(f, detailRect(open));
        f = opened.f;
        const card = parseEnemyCard([read(f, detailRect(open)), ...opened.texts].join('|')), rules = mergeRules([closed.rules, card.rules]);
        enemies.push({ ...card, rules, summary: summarize(rules) });
      }
      waves.push({ enemies });
    }
    fixGluedHp(waves);
    return waves;
  };
  // A recheck needs one wave, once (P66): the whole stage takes minutes. Other waves stay empty; never cached.
  if (io.onlyWave || io.lazy) {
    const i = open, [wave] = mergeScans([await scanOnce([i])]);
    await close();
    const waves = Array.from({ length: basic.total }, (_, k) => (k === i ? wave : { enemies: [] }));
    if (io.lazy && basic.title && cacheable({ waves: [wave] })) {
      const kept = hit?.total === basic.total ? [...hit.waves] : [...waves];
      kept[i] = wave;
      db.put(basic.title, { title: basic.title, total: basic.total, waves: kept });
    }
    return { title: basic.title, total: basic.total, waves, current: basic.current, cached: false, ms: Date.now() - t0 };
  }
  const sig = ws => JSON.stringify(ws.map(w => w.enemies.map(e => [e.hp, e.attack, e.defense, { ...e.rules, unknown: e.rules.unknown.length }])));
  const scans = [await scanOnce()];
  let stable = false;
  for (let k = 1; k < 3 && !stable; k++) { scans.push(await scanOnce()); stable = sig(scans[k]) === sig(scans[k - 1]); }
  const waves = mergeScans(scans);
  await close();
  const stage = { title: basic.title, total: basic.total, waves, stable };
  // Only cache a read where every wave had enemies and no rule text was unrecognised: a bad read must not stick.
  if (stable && basic.title && cacheable(stage)) db.put(basic.title, stage);
  return { ...stage, current: basic.current, cached: false, ms: Date.now() - t0 };
}
