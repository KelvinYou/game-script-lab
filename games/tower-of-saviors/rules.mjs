// Enemy rule panel: long-press an enemy, OCR the panel, turn the text into first-wave constraints.
import { capture, ocr, meanColor } from './screen.mjs';
import { adb, tap, sleep } from './touch.mjs';
import { baseline, clearFocus } from './focus.mjs';

const COLOR = { 水: 'W', 火: 'F', 木: 'E', 光: 'L', 暗: 'D', 心: 'H' };
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
const colorOf = s => COLOR[s];

// Pure: one panel's text -> constraints. Unknown rule words go to `unknown` so a run never guesses.
export function parseRules(text) {
  const t = text.replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').replace(/，/g, ',');
  const r = { clear: [], avoid: [], minCombos: 0, plus: false, tee: false, plusColor: null, teeColor: null, minOrbs: [], attrs: 0, attrGroups: 0, startEnd: false, shape: false, ignore: false, accum: null, firstCombos: 0, needColors: [], noClear: [], soft: [], softClear: [], unsupported: [], unknown: [], noRevisit: false, roleSlot: false, electric: false, ell: false, ellColor: null, keep: null, preStrike: false, edgeBurn: false, maxOut: false };
  let m;
  if ((m = t.match(/全消([水火木光暗])盾/)) || (m = t.match(/首批消除場上所有([水火木光暗])符石/))) r.clear.push(colorOf(m[1]));
  // 全消盾-光、暗: several colours, all of them in the first wave (P55).
  for (const x of t.matchAll(/(?:首批消除場上所有|全消盾?[-－—]?)([水火木光暗](?:[、,及和][水火木光暗])+)/g)) r.clear.push(...[...x[1].matchAll(/[水火木光暗]/g)].map(c => colorOf(c[0])));
  if ((m = t.match(/反首消([水火木光暗])符石盾/))) r.avoid.push(colorOf(m[1]));
  if ((m = t.match(/([水火木光暗])連擊零化/))) r.avoid.push(colorOf(m[1]));   // 光連擊零化: clearing that colour in the first wave zeroes the team's attack
  if ((m = t.match(/[\[【](?:2|之)(\d{1,2})連[擊击]盾/))) { r.minCombos = Math.max(r.minCombos, +m[1]); r.firstCombos = Math.max(r.firstCombos, +m[1]); }   // a collapsed 【≥7連擊盾】 title OCRs as [27連击盾 (P63)
  if ((m = t.match(/固定(\d|[一二三四五六七八九十])連擊盾/))) { r.minCombos = Math.max(r.minCombos, +m[1] || CN_NUM[m[1]]); r.firstCombos = Math.max(r.firstCombos, +m[1] || CN_NUM[m[1]]); }
  if ((m = t.match(/[≥>=](\d+)連擊盾/)) || (m = t.match(/(\d+)連擊\(Combo\)或以上/))) { if (+m[1] > 10) r.maxOut = true; else { r.minCombos = Math.max(r.minCombos, +m[1]); r.firstCombos = Math.max(r.firstCombos, +m[1]); } }   // over 10 cannot fit 30 orbs: skyfall counts, so play for most combos (P68); measured 2026-12-18: damage only came when the FIRST wave had N combos (P32)
  if (/十字限盾|以【?十】?形首批消除/.test(t)) r.plus = true;
  if (/T字限盾|以【?T】?形首批消除/.test(t)) r.tee = true;
  if ((m = t.match(/([水火木光暗])T字限盾/))) r.teeColor = colorOf(m[1]);   // a T is its own shield, not an OCR slip for 十 (P42)
  if ((m = t.match(/([水火木光暗])十字限盾/))) r.plusColor = colorOf(m[1]);   // 火十字限盾: the plus must be that colour
  if ((m = t.match(/(\d)組屬性符石/))) r.attrGroups = +m[1];   // ≥N 組: N attribute GROUPS, colours may repeat (P44); OCR often garbles the 首消≥ prefix
  if ((m = t.match(/[≥>=]\s*(\d+)粒([水火木光暗])符石盾/)) || (m = t.match(/消除[^\d粒]{0,2}\s*(\d+)粒([水火木光暗])符石(?!護盾)/)) || (m = t.match(/(\d)粒([水火木光暗])符石[|=>⇒]{0,3}才能對敵人造成傷害/))) r.minOrbs.push({ color: colorOf(m[2]), n: +m[1] });   // 湖藍水盾: first wave must clear >= N orbs of a colour
  if (/五屬盾|同時消除五屬/.test(t)) r.attrs = Math.max(r.attrs, 5);   // 五屬盾: all five colours in the first wave
  if (/起結有序|始終盾|指定位置|綠色漩渦/.test(t)) r.startEnd = true;
  if (/限制形狀|拼圖盾|指定的?形狀/.test(t)) r.shape = true;
  if (/首殺盾/.test(t) && !r.unsupported.includes('first-kill')) r.unsupported.push('first-kill');
  if (/碎裂|隨機碎\d個位置/.test(t) && !r.unsupported.includes('crack')) r.unsupported.push('crack');   // cracked board positions: orbs there cannot be cleared
  if (/突擊\d*%?/.test(t)) r.ignore = r.ignore || false;   // 突擊 is an enemy attack, nothing for the drag to satisfy
  // Wordings below are the in-game descriptions as the zh wiki 敵人技能 pages quote them (P23).
  for (const x of t.matchAll(/(\d+)粒或以上([水火木光暗心])符石/g)) r.minOrbs.push({ color: colorOf(x[2]), n: +x[1] });   // 單次N+X符石盾
  if ((m = t.match(/消除場上所有([水火木光暗心])符石才/))) r.clear.push(colorOf(m[1]));                                     // 首消全X盾
  for (const x of t.matchAll(/消除([水火木光暗](?:[、或及和][水火木光暗])*)屬性的連擊\(Combo\)(?:會令全隊攻擊無效|時,?敵人會回復|及對敵人發動攻擊,?敵人會回復)/g)) r.avoid.push(...[...x[1].matchAll(/[水火木光暗]/g)].map(c => colorOf(c[0])));   // 追擊零化, 傷害吸收 (one colour or 水、火或木)
  for (const x of t.matchAll(/消除(心)符石的連擊\(Combo\)(?:會令全隊攻擊無效|時,?敵人會回復)/g)) r.avoid.push('H');
  if ((m = t.match(/(\d+)連擊\(Combo\)才會對敵人造成攻擊傷害,?連擊\(Combo\)只計算首批/)) || (m = t.match(/固定(\d+)連擊盾/))) r.firstCombos = Math.max(r.firstCombos, +m[1]);   // 首消N Combo盾
  if ((m = t.match(/同時消除((?:[水火木光暗心](?:強化)?符石[、,及和與]?)+)才/))) r.needColors = [...new Set([...m[1].matchAll(/([水火木光暗心])(?:強化)?符石/g)].map(x => colorOf(x[1])))];   // 光暗盾, 火強水木盾
  if ((m = t.match(/同時消除指定的(\d)種屬性符石/))) r.attrs = Math.max(r.attrs, +m[1]);   // 隨機N屬盾: the colours are icons; any N colours is the nearest rule
  for (const x of t.matchAll(/([水火木光暗心])符石無法被消除/g)) r.noClear.push(colorOf(x[1]));                              // X禁消: those orbs never match
  // X弱化鎖定: each locked X orb cleared cuts team attack; a soft rule (fewer is better), never a reason to reshuffle.
  for (const x of t.matchAll(/鎖定場上的([水火木光暗心])符石[;；:：,]?每消除1粒被鎖定的符石,?全隊攻擊力減少/g)) r.soft.push(colorOf(x[1]));
  // 化血: locked hearts (and colour) left on the board heal the enemy. Clearing them all is preferred, never required.
  if ((m = t.match(/鎖定場上(?:所有符石,?其後每回合會鎖定場上)?的((?:[水火木光暗心]符石[及和、]?)+)[;；]?如有鎖定的(?:[水火木光暗心])?符石未被消除時,?敵人回復/))) r.softClear.push(...[...m[1].matchAll(/([水火木光暗心])符石/g)].map(x => colorOf(x[1])));
  // 消X減攻: clearing that colour cuts team attack for the turn.
  for (const x of t.matchAll(/消除([水火木光暗心])符石時,?全隊攻擊力減少/g)) r.soft.push(colorOf(x[1]));
  if ((m = t.match(/累積消除(\d+)粒([水火木光暗心])符石/))) r.accum = { color: colorOf(m[2]), n: +m[1] };
  // Read, understood, but the solver cannot act on them (enhanced orbs and touch traps are not on the board read yet).
  if (/只會受到強化符石/.test(t)) r.unsupported.push('enhanced-only');
  if (/角色符石(?:地型|需置於)/.test(t)) r.roleSlot = true;   // 角色符石地型盾 (P48)
  if (/電擊/.test(t)) r.electric = true;   // 電擊符石: never touch them, clear them all (P52)
  if (/L字限盾|以【?L】?形首批消除/.test(t)) r.ell = true;   // 暗 L字限盾 (P59)
  if ((m = t.match(/([水火木光暗])L字限盾/))) r.ellColor = colorOf(m[1]);
  // 陽之氣 is removed one layer per 淡化印記 orb cleared; until then the enemy takes nothing (P59).
  if ((m = t.match(/淡化印記[-－—]?([水火木光暗])/))) r.accum = { color: colorOf(m[1]), n: 5 };
  // 力的印記-水: every water orb gets a mark, each mark cleared adds 2 of the 10 layers needed to damage (P65).
  if ((m = t.match(/力的印記[-－—一]?([水火木光暗])/))) r.accum = { color: colorOf(m[1]), n: 5 };
  if ((m = t.match(/(\d+)次受擊護盾/))) r.accum = { color: null, n: +m[1] };   // the first N hits deal 1: keep attacking (P60)
  // X符石加護: those orbs cannot be detonated, and with none left on the board the team cannot damage (P61).
  if ((m = t.match(/([水火木光暗])符石加護/))) r.keep = colorOf(m[1]);
  if (/黏附移動符石時所?觸碰/.test(t)) r.noRevisit = true;   // 黏腐之軌: playable with a path that never revisits a cell (P48)
  else if (/黏附/.test(t)) r.unsupported.push('touch-trap');
  if (/風化|射擊|石化|凍結(?!狀態)|致命步伐/.test(t)) r.unsupported.push('touch-trap');
  if (/攻前盾|直至敵人第\d次攻擊/.test(t)) r.preStrike = true;   // immune until the enemy first attacks: keep playing (P64)
  if (/燃燒|灼熱/.test(t)) r.unsupported.push('burn');   // only costs HP per burned cell touched: play on (P43)
  if (/燃燒最左方及最右方直行/.test(t)) r.edgeBurn = true;   // both edge columns burn, 10% HP per touch (P65)
  if (/隱藏符石|才會顯示場上的符石/.test(t)) r.unsupported.push('hidden-orbs');
  if (/隨機指定連擊|首批消除指定(?:的|或±\d)連擊/.test(t)) r.unsupported.push('random-combo');   // the target count is an icon
  if (/必需先擊斃此敵人/.test(t)) r.unsupported.push('first-kill');
  if (/不受任何攻擊傷害/.test(t)) r.ignore = true;
  if ((m = t.match(/護盾(\d+)粒|消除(\d+)粒([水火木光暗])符石/)) && (m = t.match(/([水火木光暗])符石護盾(\d+)粒/))) r.accum = { color: colorOf(m[1]), n: +m[2] };   // cumulative across turns
  // Old and new wordings can both match one panel: keep each rule once.
  r.clear = [...new Set(r.clear)]; r.avoid = [...new Set(r.avoid)]; r.noClear = [...new Set(r.noClear)]; r.unsupported = [...new Set(r.unsupported)]; r.soft = [...new Set(r.soft)]; r.softClear = [...new Set(r.softClear)];
  r.minOrbs = [...new Map(r.minOrbs.map(o => [o.color + o.n, o])).values()];
  const known = r.clear.length || r.minOrbs.length || r.avoid.length || r.minCombos || r.plus || r.tee || r.attrs || r.attrGroups || r.startEnd || r.shape || r.ignore || r.accum
    || r.firstCombos || r.maxOut || r.needColors.length || r.noClear.length || r.unsupported.length || r.noRevisit || r.roleSlot || r.electric || r.ell || r.keep || r.preStrike
    // shields that need nothing from the drag: hit-count, percent cap, attribute-only damage, stealth
    || r.soft.length || r.softClear.length
    // effects on the team or the enemy that no drag can change: HP drain, skill lock, conversions, full recovery
    || /扣除召喚師\d+%生命力|封鎖.{0,12}主動技能|轉化為.{0,8}符石|完全回復生命力|優先(?:突擊|攻擊)|直至敵人第\d+次攻擊|消除召喚師所有附加效果|增加[\d,]+點生命力|將所有符石隨機轉換|將符石轉換至|攻擊力及防禦力提升/.test(t)
    || /轉化為[水火木光暗]符石|攻擊循環|防禦盾|CD變0|次攻擊後,?才能|最多只能造成|屬性的攻擊傷害無效|只有[水火木光暗]屬性的攻擊|相剋屬性的攻擊|隱身/.test(t);
  if (!known && /盾|首批|首消|每回合|首回合/.test(t)) r.unknown.push(t.slice(0, 80));
  return r;
}

export function mergeRules(list) {
  const out = { clear: [], avoid: [], minCombos: 0, plus: false, tee: false, plusColor: null, teeColor: null, minOrbs: [], attrs: 0, attrGroups: 0, startEnd: false, shape: false, ignore: false, accum: null, firstCombos: 0, needColors: [], noClear: [], soft: [], softClear: [], unsupported: [], unknown: [], noRevisit: false, roleSlot: false, electric: false, ell: false, ellColor: null, keep: null, preStrike: false, edgeBurn: false, maxOut: false };
  for (const r of list) {
    if (r.accum) out.accum = r.accum;
    out.clear.push(...r.clear); out.avoid.push(...r.avoid); out.unknown.push(...r.unknown);
    out.minCombos = Math.max(out.minCombos, r.minCombos); out.attrs = Math.max(out.attrs, r.attrs); out.attrGroups = Math.max(out.attrGroups, r.attrGroups ?? 0);
    out.firstCombos = Math.max(out.firstCombos, r.firstCombos ?? 0);
    out.needColors.push(...(r.needColors ?? [])); out.soft.push(...(r.soft ?? [])); out.softClear.push(...(r.softClear ?? [])); out.noClear.push(...(r.noClear ?? [])); out.unsupported.push(...(r.unsupported ?? []));
    out.plus ||= r.plus; out.tee ||= r.tee; out.teeColor ||= r.teeColor; out.plusColor ||= r.plusColor; out.minOrbs.push(...r.minOrbs); out.startEnd ||= r.startEnd; out.shape ||= r.shape; out.ignore ||= r.ignore; out.noRevisit ||= r.noRevisit; out.roleSlot ||= r.roleSlot; out.electric ||= r.electric; out.ell ||= r.ell; out.keep ||= r.keep; out.preStrike ||= r.preStrike; out.edgeBurn ||= r.edgeBurn; out.maxOut ||= r.maxOut; out.ellColor ||= r.ellColor;
  }
  out.clear = [...new Set(out.clear)]; out.avoid = [...new Set(out.avoid)]; out.needColors = [...new Set(out.needColors)]; out.noClear = [...new Set(out.noClear)]; out.unsupported = [...new Set(out.unsupported)]; out.soft = [...new Set(out.soft)]; out.softClear = [...new Set(out.softClear)];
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
