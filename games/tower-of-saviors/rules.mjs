// Enemy rule panel: long-press an enemy, OCR the panel, turn the text into first-wave constraints.
import { capture, ocr, meanColor } from './screen.mjs';
import { adb, tap, sleep } from './touch.mjs';
import { baseline, clearFocus } from './focus.mjs';

const COLOR = { 水: 'W', 火: 'F', 木: 'E', 光: 'L', 暗: 'D' };
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const colorOf = s => COLOR[s];

// Pure: one panel's text -> constraints. Unknown rule words go to `unknown` so a run never guesses.
export function parseRules(text) {
  const t = text.replace(/\s+/g, '');
  const r = { clear: [], avoid: [], minCombos: 0, plus: false, plusColor: null, minOrbs: [], attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, unknown: [] };
  let m;
  if ((m = t.match(/全消([水火木光暗])盾/)) || (m = t.match(/首批消除場上所有([水火木光暗])符石/))) r.clear.push(colorOf(m[1]));
  if ((m = t.match(/反首消([水火木光暗])符石盾/))) r.avoid.push(colorOf(m[1]));
  if ((m = t.match(/([水火木光暗])連擊零化/))) r.avoid.push(colorOf(m[1]));   // 光連擊零化: clearing that colour in the first wave zeroes the team's attack
  if ((m = t.match(/固定(\d|[一二三四五六七八九十])連擊盾/))) r.minCombos = Math.max(r.minCombos, +m[1] || CN_NUM[m[1]]);
  if ((m = t.match(/[≥>=](\d)連擊盾/)) || (m = t.match(/(\d)連擊\(Combo\)或以上/))) r.minCombos = Math.max(r.minCombos, +m[1]);
  if (/十字限盾|以【?十】?形首批消除/.test(t)) r.plus = true;
  if ((m = t.match(/([水火木光暗])十字限盾/))) r.plusColor = colorOf(m[1]);   // 火十字限盾: the plus must be that colour
  if ((m = t.match(/(\d)組屬性符石/))) r.attrs = +m[1];   // OCR often garbles the 首消≥ prefix
  if ((m = t.match(/[≥>=]\s*(\d+)粒([水火木光暗])符石盾/)) || (m = t.match(/消除[^\d粒]{0,2}\s*(\d+)粒([水火木光暗])符石(?!護盾)/)) || (m = t.match(/(\d)粒([水火木光暗])符石[|=>⇒]{0,3}才能對敵人造成傷害/))) r.minOrbs.push({ color: colorOf(m[2]), n: +m[1] });   // 湖藍水盾: first wave must clear >= N orbs of a colour
  if (/五屬盾|同時消除五屬/.test(t)) r.attrs = Math.max(r.attrs, 5);   // 五屬盾: all five colours in the first wave
  if (/起結有序|指定位置/.test(t)) r.startEnd = true;
  if (/限制形狀盾|指定形狀/.test(t)) r.shape = true;
  if (/不受任何攻擊傷害/.test(t)) r.ignore = true;
  if ((m = t.match(/護盾(\d+)粒|消除(\d+)粒([水火木光暗])符石/)) && (m = t.match(/([水火木光暗])符石護盾(\d+)粒/))) r.accum = { color: colorOf(m[1]), n: +m[2] };   // cumulative across turns
  const known = r.clear.length || r.minOrbs.length || r.avoid.length || r.minCombos || r.plus || r.attrs || r.startEnd || r.shape || r.ignore || r.accum
    || /轉化為[水火木光暗]符石|攻擊循環|防禦盾|CD變0/.test(t);
  if (!known && /盾|首批|首消|每回合|首回合/.test(t)) r.unknown.push(t.slice(0, 80));
  return r;
}

export function mergeRules(list) {
  const out = { clear: [], avoid: [], minCombos: 0, plus: false, plusColor: null, minOrbs: [], attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, unknown: [] };
  for (const r of list) {
    if (r.accum) out.accum = r.accum;
    out.clear.push(...r.clear); out.avoid.push(...r.avoid); out.unknown.push(...r.unknown);
    out.minCombos = Math.max(out.minCombos, r.minCombos); out.attrs = Math.max(out.attrs, r.attrs);
    out.plus ||= r.plus; out.plusColor ||= r.plusColor; out.minOrbs.push(...r.minOrbs); out.startEnd ||= r.startEnd; out.shape ||= r.shape; out.ignore ||= r.ignore;
  }
  out.clear = [...new Set(out.clear)]; out.avoid = [...new Set(out.avoid)];
  return out;
}

const PANEL = [100, 1000, 880, 1000];
const DEFAULT_XS = [230, 330, 540, 780, 850];
const FALLBACK_XS = [541, 237, 845];   // one, two or three enemies: the middle and both outer slots
// One OCR mode drops lines that carry an icon (live 2026-12-17: 火十字限盾 vanished under psm 6), so read with three
// page modes and join them; the parsers only search the text.
const readPanel = f => [6, 4, 11].map(psm => ocr(f, PANEL, { psm }).map(l => l.text).join('')).join('|');
// The panel is a large dark box over the board: the board area averages <= 31 per channel with it open and >= 90
// with it closed (17 saved frames, 2026-12-17). Text cannot tell, because an enemy with no skills has a panel
// with no rule words at all, and treating that as "no panel" made every skill-less wave cost 42 s (P18).
export const panelOpen = f => Math.max(...meanColor(f, [200, 1400, 680, 500])) < 60;
// A 300 ms press already opens the panel (live 2026-12-17); 600 ms leaves margin. The old 1500 ms hold was pure waiting.
export const HOLD_MS = 600;
// Long-press each enemy, read its panel, close it. Returns the merged rules, raw texts and timing.
// xs: enemy centres from the HP bars (battle.mjs enemyCenters), so 1–3 presses instead of 5 guesses.
// `input swipe` returns after the 1.5 s hold, so the panel is usually up already: look after 600 ms and only
// wait longer when it is not (P15). An open panel with no rule text is a valid read: that enemy has no skills.
export async function readRules(xs = DEFAULT_XS, { y = 700, firstWaitMs = 0, retryWaitMs = 1200 } = {}) {
  if (!xs?.length) xs = DEFAULT_XS;
  const t0 = Date.now(), seen = new Map(), reads = [];
  let presses = 0, opened = 0;
  // Every press puts that enemy in the focus queue (P20). Note the red already in each enemy box, press, then clear.
  const base = baseline(capture(), xs);
  const press = async list => {
    for (const x of list) {
      presses++;
      adb('shell', 'input', 'swipe', String(x), String(y), String(x), String(y), String(HOLD_MS));
      await sleep(firstWaitMs);
      let f = capture();
      if (!panelOpen(f)) { await sleep(retryWaitMs); f = capture(); }
      if (panelOpen(f)) {
        opened++;
        const text = readPanel(f);
        seen.set(text.slice(0, 40), text);
        reads.push({ x, text });
        tap(300, 300);
        await sleep(500);
      } else reads.push({ x, text: null });
    }
  };
  await press(xs);
  // No panel opened from the bar-derived positions (bars misread in a bright scene, live 2026-12-17): an empty result
  // must not pass for "no rules", so try the fixed positions too.
  if (!opened && xs !== DEFAULT_XS) await press(FALLBACK_XS);
  const focus = await clearFocus([...new Set([...xs, ...(opened ? [] : FALLBACK_XS)])], base);
  const texts = [...seen.values()];
  return { texts, rules: mergeRules(texts.map(parseRules)), presses, ms: Date.now() - t0, unread: !opened, reads, focus };
}
