// Stage info from the pause menu (P21). Pause (gear) -> 關卡資訊 lists every wave's enemies with name, HP, attack,
// defence, skills and CD, before any of them appears, and without touching the focus queue. One read per stage replaces
// the per-wave long-press (about 20 s a wave, and each press moved focus). Results are cached by stage title.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { capture as realCapture, ocr as realOcr, meanColor } from './screen.mjs';
import { tap as realTap, sleep as realSleep } from './touch.mjs';
import { parseRules } from './rules.mjs';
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
export function parseEnemyCard(text) {
  const cd = text.match(/CD\s*(\d+)/i);
  // Take CD out and keep the gaps: "CD 2" next to "2,587,360" must not fuse into 22,587,360.
  const nums = [...text.replace(/CD\s*\d+/gi, ' ').matchAll(/\d{1,3}(?:,\d{3})+|\d{2,}/g)].map(m => +m[0].replace(/,/g, ''));
  const rules = parseRules(text.replace(/\s+/g, ''));
  return { hp: nums[0] ?? null, attack: nums[1] ?? null, defense: nums[2] ?? null, cd: cd ? +cd[1] : null, rules, summary: summarize(rules), text: text.slice(0, 300) };
}

// Title key for the cache: chapter + episode names only. The rest of the header (roman numerals, icons) OCRs differently every run.
export const parseBasic = text => {
  const t = text.replace(/\s+/g, ''), m = t.match(/(\d+)\/(\d+)/);
  const chapter = t.match(/第[一二三四五六七八九十百\d]+章/)?.[0] ?? '', episode = t.match(/第[一二三四五六七八九十百\d]+話[\u4e00-\u9fff]*/)?.[0] ?? '';
  return { current: m ? +m[1] : 1, total: m ? +m[2] : null, title: chapter + episode };
};

export function openStageDb(file = STAGES_FILE) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, stages: {} };
  return {
    data,
    get: title => data.stages[title] ?? null,
    put(title, stage) { data.stages[title] = stage; mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 1)); },
  };
}

// One pass through the pause menu. io: { capture, tap, ocr, sleep, db } (all injectable for tests).
// Returns { title, current, total, waves: [{ enemies: [card] }], cached, ms }, or null when the menu did not read.
export async function loadStage(io = {}) {
  const { capture = realCapture, tap = realTap, ocr = realOcr, sleep = realSleep, db = openStageDb() } = io;
  const t0 = Date.now();
  const pass = (f, rect, psm) => ocr(f, rect, { psm }).map(l => l.text).join(' ');
  // One OCR pass is enough when the card says 沒有技能; a card with skills may carry icon lines that one page mode drops
  // (P16), so those get all three modes. Never trust a single pass for "no rules" without that phrase.
  const read = (f, rect) => {
    let text = pass(f, rect, 6);
    if (!/沒有技能/.test(text.replace(/\s+/g, ''))) text += '|' + [4, 11].map(psm => pass(f, rect, psm)).join('|');
    return text;
  };
  const close = async () => { tap(...CLOSE); await sleep(300); };
  tap(...GEAR); await sleep(500);
  tap(...TAB_BASIC); await sleep(300);   // the menu reopens on the tab used last, so always go to 基本資訊 first
  const basic = parseBasic(ocr(capture(), BASIC_RECT, { psm: 6 }).map(l => l.text).join(''));
  if (!basic.total) { await close(); return null; }
  const hit = basic.title ? db.get(basic.title) : null;
  if (hit && hit.total === basic.total) { await close(); return { ...hit, current: basic.current, cached: true, ms: Date.now() - t0 }; }
  tap(...TAB_STAGE); await sleep(400);
  let open = basic.current - 1;
  const waves = [];
  for (let i = 0; i < basic.total; i++) {
    if (i !== open) { tap(540, headerY(i, open)); open = i; await sleep(350); }
    let f = capture();
    const py = headerY(i, open) + PORTRAIT_DY, n = countPortraits(f, py), xs = portraitXs(n);
    const enemies = [];
    for (let j = 0; j < n; j++) {
      if (j > 0) { tap(xs[j], py); await sleep(250); f = capture(); }
      enemies.push(parseEnemyCard(read(f, detailRect(open))));
    }
    waves.push({ enemies });
  }
  await close();
  const stage = { title: basic.title, total: basic.total, waves };
  // Only cache a read where every wave had enemies and no rule text was unrecognised: a bad read must not stick.
  if (basic.title && waves.every(w => w.enemies.length && w.enemies.every(e => !e.rules.unknown.length && e.hp))) db.put(basic.title, stage);
  return { ...stage, current: basic.current, cached: false, ms: Date.now() - t0 };
}
