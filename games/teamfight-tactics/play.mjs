// The match loop, for Tocker's Trials (Fight button) and PvP (a new stage label starts one timed pass): read units,
// field and equip, shop, level, pick augments, loot. Coordinates are native 2340x1080 pixels.
import { execFileSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePlacement, summarize, readLog } from '../../shared/matchlog.mjs';
import { pruneRuns, pruneShots } from '../../shared/prune.mjs';
import { recordRuns } from '../../shared/evallog.mjs';
import { parseRaw } from './observe.mjs';
import { readGold } from './digits.mjs';
import { readHealth } from './health.mjs';
import { COMP, ITEMS, COST, TRAITS, useComp, chooseComp, carryStars, chooseBoard, wantBuy, sellList, nextCraft, isTank, pickItem, recordBuy, impossibleNames, toRelease, stranded, REMOVERS } from './planner.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// A spot with nothing on it: tapping there closes an open info panel or tooltip.
export const CLOSE = [1170, 100];
export const BTN = { gold: [2226, 966], action: [2226, 754], xp: [186, 966], accept: [1208, 824], start: [1990, 930] };
// The little legend walks to a tapped spot and picks up loot orbs on the way.
// Where the legend waits afterwards: left of the board, so its green bar is never read as a unit.
const LEGEND_PARK = [560, 700];
export const ROSTER = JSON.parse(readFileSync(join(here, 'data', 'set19-champions.json'))).champions.map(c => c.name);
// Board hexes (measured on the MI 9): front row for tanks and fillers, back row for carries.
export const FRONT = [[880, 520], [1030, 520], [1180, 520], [1330, 520], [1480, 520], [1100, 610], [1260, 610]];
export const BACK = [[830, 790], [980, 790], [1580, 790], [1430, 790]];
export const BENCH = i => [600 + i * 148, 950];
export const SELL = [2226, 966];
export const RECT = {
  panelName: [1975, 205, 260, 50], panelItem: i => [2002 + i * 117, 505, 58, 58], tooltip: [320, 90, 720, 640],
  action: [2160, 715, 135, 60], gold: [2215, 940, 90, 60], accept: [1080, 790, 260, 70],
  shop: i => [800 + i * 308, 346, 215, 46],
  // The armory opened by an anvil: five item cards, title further right than the augment screen's.
  armory: [1440, 24, 240, 50], // Cards are centred on x 1557, 309 apart: five for finished items, four for components.
  offerName: (i, n = 5) => [Math.round(1427 + (i - (n - 1) / 2) * 309), 246, 262, 42], offerCard: (i, n = 5) => [Math.round(1557 + (i - (n - 1) / 2) * 309), 210],
  loading: [1645, 1016, 72, 44],
  choose: [1060, 72, 295, 58], place: [990, 405, 440, 70], standings: [440, 45, 240, 42], exit: [1060, 650, 290, 52], again: [1830, 900, 340, 74], stage: [640, 0, 700, 70], level: [250, 992, 48, 44], rollCost: [2225, 764, 36, 36], card: i => [545 + i * 500, 540, 325, 180],
  // One column of five, then a second column to its right.
  item: i => [154 + (i >= 5 ? 116 : 0), 200 + (i % 5) * 107],
};

const norm = s => s.toLowerCase().replace(/[^a-z]/g, '');
// OCR drops or swaps a letter now and then; accept one edit for names of five letters or more.
export function matchName(text, names = ROSTER) {
  const t = norm(text);
  if (t.length < 3) return names.find(n => norm(n) === t) ?? null;
  // Noise from the row below can follow the name, so each word may also match alone.
  const words = [t, ...String(text).split(/\s+/).map(norm)];
  return names.find(n => t.includes(norm(n))) ?? names.find(n => { const m = norm(n); return m.length >= 5 && words.some(w => within1(w, m)); }) ?? null;
}
function within1(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; while (i < a.length && a[i] === b[i]) i++;
  const skipA = a.length > b.length ? 1 : 0, skipB = b.length > a.length ? 1 : 0, sub = a.length === b.length ? 1 : 0;
  return a.slice(i + skipA + sub) === b.slice(i + skipB + sub);
}
// Bright text on a dark or coloured button → black on white PGM, 3x, for tesseract.
export function toPgm({ w, px }, [x, y, cw, ch], cut = 150) {
  const k = 3, W = cw * k, H = ch * k, out = Buffer.alloc(W * H);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const p = ((y + (j / k | 0)) * w + x + (i / k | 0)) * 4;
    out[j * W + i] = 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2] > cut ? 0 : 255;
  }
  return Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), out]);
}
const ocr = (frame, rect, extra = [], cut = 150) =>
  execFileSync('tesseract', ['stdin', 'stdout', '--psm', '7', ...extra], { input: toPgm(frame, rect, cut), stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim();

// Item names of an open armory. The number of cards is not known, so the layout that names the most items wins.
export function readOffer(frame) {
  return [5, 4, 3, 2].map(n => ({ n, names: [...Array(n).keys()].map(k => matchItem(ocr(frame, RECT.offerName(k, n), [], 130)) ?? matchItem(ocr(frame, RECT.offerName(k, n), [], 100))) }))
    .reduce((a, b) => (b.names.filter(Boolean).length > a.names.filter(Boolean).length ? b : a));
}
// Augment text → score. Items and champions keep working without extra logic; losing interest does not.
export function scoreAugment(text) {
  const t = text.toLowerCase();
  let s = 0;
  if (/no longer/.test(t)) s -= 3;
  if (/item|component|anvil|heart|emblem|sword|bow|rod|tear|vest|cloak|belt|gloves/.test(t)) s += 3;
  if (/cost champion/.test(t)) s += 2;
  if (/gold/.test(t)) s += 2;
  const ours = [...COMP.core, ...COMP.carries.flatMap(n => TRAITS.get(n) ?? [])].map(norm);
  if (ours.some(n => norm(t).includes(n))) s += 4;
  return s;
}
// An item anvil on the bench has no health bar, so findBars never sees it. Compared with a saved picture per anvil
// type: the real one differs by 3 or less, anything else in 837 saved slots by 32 or more.
export const ANVILS = JSON.parse(readFileSync(join(here, 'data', 'anvil.json'))).pictures;
function anvilDiff({ w, px }, ANVIL, x0, y0, stop) {
  let sum = 0;
  for (let j = 0, k = 0; j < 33; j++) {
    for (let i = 0; i < 22; i++) for (let c = 0; c < 3; c++, k++) {
      let v = 0;
      for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) v += px[((y0 + j * 4 + y) * w + x0 + i * 4 + x) * 4 + c];
      sum += Math.abs(v / 16 - ANVIL[k]);
    }
    if (sum > stop * ANVIL.length) return Infinity;
  }
  return sum / ANVIL.length;
}
export function anvilSlots(frame, bars = []) {
  const used = benchSlots(bars);
  return [...Array(9).keys()].filter(i => !used.has(i) && [-32, -24, -16, -8, 0, 8].some(dx => [-8, 0, 8].some(dy =>
    ANVILS.some(a => anvilDiff(frame, a, BENCH(i)[0] - 20 + dx, 876 + dy, 20) < 20))));
}
// Centres of the green health bars in a frame (ours are green, enemies red). Small gaps are the bar's HP ticks.
export function findBars({ w, px }, [x0, y0, x1, y1] = [540, 330, 1850, 945]) {
  const found = [];
  const isGreen = (x, y) => { const p = (y * w + x) * 4; return px[p + 1] > 170 && px[p] < 110 && px[p + 2] < 110; };
  // Tallest green column around the bar's centre (HP ticks make single columns unreliable).
  const thickness = ([cx, cy]) => {
    let best = 0;
    for (let x = cx - 40; x <= cx + 40; x += 5) {
      let run = 0;
      for (let y = Math.max(0, cy - 20); y < cy + 30; y++) { run = isGreen(x, y) ? run + 1 : 0; best = Math.max(best, run); }
    }
    return best;
  };
  for (let y = y0; y < y1; y += 2) {
    let start = -1, last = -1;
    for (let x = x0; x <= x1; x++) {
      const p = (y * w + x) * 4, green = x < x1 && px[p + 1] > 170 && px[p] < 110 && px[p + 2] < 110;
      if (green) { if (start < 0) start = x; last = x; continue; }
      if (start < 0 || (x < x1 && x - last <= 5)) continue;
      const len = last - start + 1, c = [start + (len >> 1), y];
      // A damaged or one-star bar is shorter than a full one; anything under 40 px is scenery.
      // The little legend's own bar is thicker than a unit's (10 px against 6): items dropped on it go nowhere.
      // Left of x 760 only the bench (y 840 and below) has units; the legend waits above it.
      if (len >= 40 && len <= 150 && (c[0] >= 760 || y >= 840) && thickness(c) <= 8 && !found.some(([a, b]) => Math.abs(a - c[0]) < 80 && Math.abs(b - c[1]) < 30)) found.push(c);
      start = -1;
    }
  }
  return found;
}
// Star level from the badge left of a bar: 1-star is bronze (red over blue), 2-star silver-blue, 3-star bright gold.
export function starsAt({ w, px }, [cx, cy]) {
  const isGreen = x => { for (let y = cy; y < cy + 4; y++) { const p = (y * w + x) * 4; if (px[p + 1] > 170 && px[p] < 110 && px[p + 2] < 110) return true; } return false; };
  let left = cx;
  for (let gap = 0; left - gap > 0 && gap <= 6;) { if (isGreen(left - gap - 1)) { left -= gap + 1; gap = 0; } else gap++; }
  let r = 0, b = 0, n = 0;
  for (let y = cy - 4; y < cy + 14; y++) for (let x = left - 24; x < left - 4; x++) { const p = (y * w + x) * 4; r += px[p]; b += px[p + 2]; n++; }
  return r / n > 130 && r > b * 1.4 ? 3 : b > r ? 2 : 1;
}
// Bars under y 840 are the bench; the rest is the board.
export const benchSlots = bars => new Set(bars.filter(([x, y]) => y >= 840 && x >= 540)
  .map(([x]) => Math.round((x - 600) / 148)).filter(i => i >= 0 && i < 9));
export const boardUnits = bars => bars.filter(([, y]) => y < 840);
export const occupied = ([hx, hy], units) => units.some(([x, y]) => Math.abs(x - hx) < 90 && y > hy - 130 && y < hy - 5);
export const freeHex = (name, units) => (name && !isTank(name) && !COMP.melee.includes(name) ? [...BACK, ...FRONT] : [...FRONT, ...BACK]).find(h => !occupied(h, units));
// Units standing in the wrong half: tanks behind (a swap puts the new unit on the old one's hex), then ranged carries in front.
export function repositions(units) {
  const on = units.filter(u => u.where === 'board').map(u => ({ unit: u, at: u.at })), moves = [];
  const move = (o, hexes) => {
    const to = hexes.find(h => !occupied(h, on.map(x => [x.at[0], x.at[1] - 75])));
    if (to) { o.at = to; moves.push({ unit: o.unit, to }); }
  };
  for (const o of on) if (o.unit.name && isTank(o.unit.name) && o.at[1] >= 700) move(o, FRONT);
  for (const o of on) if (COMP.carries.includes(o.unit.name) && !COMP.melee.includes(o.unit.name) && o.at[1] < 700) move(o, BACK);
  return moves;
}
// Blue loot orbs and gold ones: round blobs about 50-100 px across. Grey ones: findGreyOrbs.
export function findOrbs({ w, px }, [x0, y0, x1, y1] = [600, 120, 1900, 900], step = 6) {
  const cols = Math.floor((x1 - x0) / step), rows = Math.floor((y1 - y0) / step), on = new Uint8Array(cols * rows);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const p = ((y0 + j * step) * w + x0 + i * step) * 4;
    const blue = px[p + 2] > 180 && px[p] < 110 && px[p + 1] > 60, gold = px[p] > 225 && px[p + 1] > 150 && px[p + 2] < 90;
    on[j * cols + i] = blue || gold ? 1 : 0;
  }
  const orbs = [];
  for (let k = 0; k < on.length; k++) {
    if (!on[k]) continue;
    const stack = [k]; on[k] = 0;
    let n = 0, a = cols, b = -1, c = rows, d = -1;
    while (stack.length) {
      const q = stack.pop(), i = q % cols, j = q / cols | 0;
      n++; a = Math.min(a, i); b = Math.max(b, i); c = Math.min(c, j); d = Math.max(d, j);
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const u = i + di, v = j + dj;
        if (u >= 0 && v >= 0 && u < cols && v < rows && on[v * cols + u]) { on[v * cols + u] = 0; stack.push(v * cols + u); }
      }
    }
    const bw = (b - a + 1) * step, bh = (d - c + 1) * step;
    if (bw >= 42 && bw <= 114 && bh >= 42 && bh <= 114 && n * step * step / (bw * bh) >= 0.35) orbs.push([x0 + (a + b) * step / 2 | 0, y0 + (c + d) * step / 2 | 0]);
  }
  return orbs;
}
// Grey "?" orbs have the floor's colour, so they are found by shape: normalised correlation with two saved orbs (far, near).
const ORB = JSON.parse(readFileSync(join(here, 'data', 'orbs.json')));
const ORB_SHAPES = ORB.pictures.map(t => { const m = t.reduce((a, b) => a + b) / t.length, d = t.map(v => v - m); return { d, norm: Math.sqrt(d.reduce((a, v) => a + v * v, 0)) }; });
export function findGreyOrbs({ w, px }, [x0, y0, x1, y1] = [600, 112, 1900, 896], min = 0.68) {
  const n = ORB.size, cols = (x1 - x0) >> 2, rows = (y1 - y0) >> 2, g = new Float32Array(cols * rows), hits = [];
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    let v = 0;
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { const p = ((y0 + j * 4 + y) * w + x0 + i * 4 + x) * 4; v += 0.299 * px[p] + 0.587 * px[p + 1] + 0.114 * px[p + 2]; }
    g[j * cols + i] = v / 16;
  }
  for (let j = 0; j + n <= rows; j++) for (let i = 0; i + n <= cols; i++) {
    let sum = 0, sq = 0;
    for (let y = 0; y < n; y++) for (let x = 0, q = (j + y) * cols + i; x < n; x++, q++) { sum += g[q]; sq += g[q] * g[q]; }
    const sd = Math.sqrt(Math.max(0, sq - sum * sum / (n * n)));
    if (sd < 60) continue;   // flat ground
    let best = 0;
    for (const { d, norm } of ORB_SHAPES) {
      let dot = 0;
      for (let y = 0, k = 0; y < n; y++) for (let x = 0, q = (j + y) * cols + i; x < n; x++, q++, k++) dot += g[q] * d[k];
      best = Math.max(best, dot / (sd * norm));
    }
    if (best >= min) hits.push([best, x0 + (i * 4 + n * 2), y0 + (j * 4 + n * 2)]);
  }
  const orbs = [];
  for (const [, x, y] of hits.sort((a, b) => b[0] - a[0])) if (!orbs.some(([a, b]) => Math.abs(a - x) < 40 && Math.abs(b - y) < 40)) orbs.push([x, y]);
  return orbs;
}
// Gold "?" orbs: a yellow glow about 110-170 px across around a dark orange core with a bright mark, so findOrbs' size limit
// (made for blue ones) drops them. Looks for the ring: yellow all around at one radius.
export function findGoldOrbs({ w, h, px }, [x0, y0, x1, y1] = [600, 130, 1900, 880]) {
  const glow = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const p = (y * w + x) * 4; return px[p] > 215 && px[p + 1] > 130 && px[p + 2] < 130 && px[p] - px[p + 2] > 110; };
  const hits = [];
  for (let y = y0; y < y1; y += 6) for (let x = x0; x < x1; x += 6) {
    let best = 0;
    for (const r of [40, 46, 52, 58]) {
      let n = 0;
      for (let k = 0; k < 24; k++) { const a = k * Math.PI / 12; if (glow(Math.round(x + r * Math.cos(a)), Math.round(y + r * Math.sin(a)))) n++; }
      best = Math.max(best, n);
    }
    if (best < 20) continue;
    // The core is darker than the glow: a plain yellow area (another arena's floor, a spell) is not an orb.
    let core = 0;
    for (let b = -24; b <= 24; b += 6) for (let a = -24; a <= 24; a += 6) if (glow(x + a, y + b)) core++;
    if (core < 41) hits.push([best, x, y]);
  }
  const orbs = [];
  for (const [, x, y] of hits.sort((a, b) => b[0] - a[0])) if (!orbs.some(([a, b]) => Math.abs(a - x) < 60 && Math.abs(b - y) < 60)) orbs.push([x, y]);
  return orbs;
}
export const allOrbs = frame => {
  const orbs = findGoldOrbs(frame);
  for (const o of [...findOrbs(frame), ...findGreyOrbs(frame)]) if (!orbs.some(([x, y]) => Math.abs(x - o[0]) < 70 && Math.abs(y - o[1]) < 70)) orbs.push(o);
  return orbs;
};
// Which orb to walk to first: never tried before tried, and a spot on one of our units last (a blue champion passes for a blue
// orb, and two taps on it used up the whole 5 s turn while real orbs waited).
export function orderOrbs(orbs, bars, tried = () => 0) {
  const onUnit = ([x, y]) => bars.some(([bx, by]) => Math.abs(bx - x) < 70 && y > by && y < by + 150);
  const rank = o => tried(o) * 2 + (onUnit(o) ? 1 : 0);
  return [...orbs].sort((a, b) => rank(a) - rank(b));
}
export function crop({ w, px }, [x, y, cw, ch]) {
  const out = [];
  for (let j = y; j < y + ch; j += 3) for (let i = x; i < x + cw; i += 3) { const p = (j * w + i) * 4; out.push(px[p], px[p + 1], px[p + 2]); }
  return out;
}
export const cropDiff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;

const ocrBlock = (frame, rect) =>
  execFileSync('tesseract', ['stdin', 'stdout', '--psm', '6'], { input: toPgm(frame, rect), stdio: ['pipe', 'pipe', 'ignore'] }).toString().trim();

// "2-5" → the stage label in the top bar; null when there is none.
export const parseStage = t => { const m = String(t).match(/(?<!\d)([1-7])\s*[-–—]\s*([1-7])(?!\d)/); return m && !(m[1] === '1' && m[2] > '4') ? `${m[1]}-${m[2]}` : null; };
// PvP level plan (BunnyMuffins, patch 19): 4 at 2-1, 5 at 2-5, 6 at 3-2, 7 at 4-1, 8 at 5-1.
export const parseGold = t => { const n = parseInt(t, 10); return Number.isFinite(n) ? (n >= 100 ? n % 100 : n) : null; };
// PvP gold to keep before rolling: full interest early, less once health matters more than income.
// A two-cost comp (roll level 6) digs at once for its two-star carry, then only spends what is above full interest.
// A three-cost comp digs until both carries have two stars, then also spends only the surplus (STRATEGY.md).
export function rollFloor(stage, { rollLevel = 7, stars = 0, low = false } = {}) {
  const a = Number(stage[0]);
  if (low) return 2;
  if (rollLevel === 7 && (a === 4 || a === 5) && stars >= 2) return 52;
  if (rollLevel <= 6 && a === 3) return stars >= 2 ? 52 : 20;
  if (rollLevel <= 6 && a === 4) return stars >= 3 ? 50 : stars >= 2 ? 32 : 10;
  return { 1: 54, 2: 54, 3: 54, 4: 20, 5: 10 }[a] ?? 4;
}
// Our own number, not from a guide: at this health one or two lost fights end the match, so saved gold is worth nothing.
export const LOW_HEALTH = 30;
export const isLow = hp => hp != null && hp <= LOW_HEALTH;
// Rolling waits for the comp's roll level (35 gold once went into rolls at level 6 instead of level 7), except when health is
// low or from stage 5, where waiting longer costs more.
export const mayRoll = (level, stage, { rollLevel = 7, low = false } = {}) => low || level >= rollLevel || (level >= 6 && Number(stage[0]) >= 5);
// Gold that must stay after paying for a level: early interest is worth more than a level a round sooner. Four gold is always
// fine, and from stage 4 the level itself matters more.
// Low health: the level only when enough is left to roll as well.
export const keepAfterXp = (stage, cost, low = false) => (low ? 10 : cost <= 4 ? 0 : { 1: 0, 2: 10, 3: 20 }[stage[0]] ?? 0);
// Would this buy drop an interest step (10, 20 ... 50) in stages 2 and 3?
export const losesInterest = (stage, money, cost) => /^[23]/.test(stage) && money != null && Math.floor(Math.min(money, 50) / 10) > Math.floor(Math.min(money - cost, 50) / 10);
// Should XP be bought ahead of rolling? Up to 8 the plan is paid from any gold; 9 costs too much for that and comes from
// the surplus only. A level never read (restart mid-match, OCR miss) buys nothing.
export const owesXp = (level, wanted, money) => level != null && level < Math.min(wanted, 8) && money >= 4;
// The level badge reads right whenever it is drawn; before the HUD appears the same spot is scenery and still gives a digit.
// Two brightness cuts must agree, and the result must be possible for the stage. null = not read, keep the old value.
export function trustLevel([a, b], stage) {
  const cap = { 1: 3, 2: 6, 3: 8, 4: 9 }[String(stage)[0]] ?? 10;
  return a === b && a >= 1 && a <= cap ? a : null;
}
// Four brightness cuts, some of them blank on some arenas: two equal readings are enough when no other number has as many.
export function agreedLevel(reads, stage) {
  const n = {};
  for (const v of reads) if (Number.isFinite(v)) n[v] = (n[v] ?? 0) + 1;
  const [[v, a] = [], [, b] = [, 0]] = Object.entries(n).sort((x, y) => y[1] - x[1]);
  return a >= 2 && a > b ? trustLevel([Number(v), Number(v)], stage) : null;
}
// Field again after shopping when a card came or the level rose since the last time units were fielded.
export const mustField = (bought, level, fieldedAt) => bought > 0 || level > fieldedAt;
export function targetLevel(stage, { rollLevel = 7, stars = 0 } = {}) {
  const [a, b] = String(stage).split('-').map(Number), at = a * 10 + b;
  // Two-cost cards are most common at level 6: stay there until the carry has three stars or stage 5 forces the board wider.
  if (rollLevel <= 6 && at >= 41 && at < 51 && stars < 3) return 6;
  if (rollLevel <= 6 && at >= 51 && at < 61 && stars < 3) return 7;
  // Three-cost cards are most common at level 7.
  if (rollLevel === 7 && at >= 51 && at < 61 && stars < 3) return 7;
  return at >= 61 ? 9 : at >= 51 ? 8 : at >= 41 ? 7 : at >= 32 ? 6 : at >= 25 ? 5 : at >= 21 ? 4 : 0;
}
// Stages only move forward, a few rounds at a time. A read that goes back or far ahead is a misread until a lossless
// screencap says the same (the video stream read 5-1 as 2-1).
export function plausibleStage(last, read) {
  const at = s => { const [a, b] = s.split('-').map(Number); return a === 1 ? b : 4 + (a - 2) * 7 + b; };
  return !last || (at(read) >= at(last) && at(read) - at(last) <= 3);
}
// The normal next label: the same round or the one after it. Anything else (a skipped round) needs a second look: at 1-4 the
// stream gave 1-5, 2-3 and 2-4 in a row, and the loop then waited for a round that was minutes away.
export const nextStage = (last, read) => !last || read === last || roundIndex(read) === roundIndex(last) + 1;
// The remembered stage is wrong when the screen keeps showing a slightly earlier one. Far back is the 5-for-2 misread instead.
export const wentTooFar = (last, read) => !!last && roundIndex(read) < roundIndex(last) && roundIndex(last) - roundIndex(read) <= 6;
// A stage that still reads backwards after the re-read: the leading 5 is misread as 2, the round number is right.
export function repairStage(last, read) {
  if (plausibleStage(last, read)) return read;
  const [a, b] = last.split('-').map(Number), r = Number(read.split('-')[1]);
  return [`${a}-${r}`, `${a + 1}-${r}`].find(s => s !== last && plausibleStage(last, s)) ?? null;
}
// XP label "22/60" → { have, need }. The need is fixed per level, so anything else is a misread.
const XP_NEED = { 2: 2, 3: 6, 4: 10, 5: 20, 6: 36, 7: 60, 8: 68, 9: 68 };
export function parseXp(text, level) {
  const m = String(text).match(/^(\d{1,2})\/(\d{1,2})$/), need = XP_NEED[level];
  return m && Number(m[2]) === need && Number(m[1]) < need ? { have: Number(m[1]), need } : null;
}
const roundIndex = s => { const [a, b] = s.split('-').map(Number); return a === 1 ? b : 4 + (a - 2) * 7 + b; };
// Least XP the bar can hold when its label is unread (white on a pale sky at 2-1): the last value plus 2 per round since,
// none for a carousel. Level 3 starts empty at 1-4, so it is also known without an earlier read.
export function xpFloor(seen, level, stage) {
  const from = seen?.level === level ? seen : level === 3 && stage[0] === '2' ? { have: 0, stage: '1-4' } : null;
  if (!from || !XP_NEED[level]) return null;
  let have = from.have;
  for (let i = roundIndex(from.stage) + 1; i <= roundIndex(stage); i++) if (i < 5 || (i - 4) % 7 !== 4) have += 2;
  return { have: Math.min(have, XP_NEED[level] - 2), need: XP_NEED[level] };
}
// Has the game moved on to a later round than the one this pass is for?
export const laterStage = (stage, read) => !!read && read !== stage && plausibleStage(stage, read);
// Far fewer units on screen than remembered: combat is still running, or units are not drawn yet. Hexes then look free that are not.
export const boardPartial = (known, bars) => known >= 3 && boardUnits(bars).length < known - 1;
// Gold to finish the current level; an unread label counts as an empty bar.
export const levelCost = (level, xp) => 4 * Math.ceil(((xp?.need ?? XP_NEED[level] ?? 99) - (xp?.have ?? 0)) / 4);
export const isCarousel = stage => /^[2-7]-4$/.test(stage) || stage === '1-1';

// Name of the item in a tooltip, matched against the known components and recipes.
export const ITEM_NAMES = [...ITEMS.components, ...Object.keys(ITEMS.recipes)];
export function matchItem(text) {
  const t = norm(text);
  return [...ITEM_NAMES].sort((a, b) => b.length - a.length).find(n => t.includes(norm(n))) ?? null;
}
// An item tile has a gold-brown frame on both sides; the badge number above the column is not read reliably.
export function hasItemTile({ w, px }, [cx, cy]) {
  const edge = (from, to) => {
    let best = 0;
    for (let x = from; x <= to; x++) {
      let n = 0, t = 0;
      for (let y = cy - 32; y <= cy + 32; y += 2, t++) { const p = (y * w + x) * 4; if (px[p] > 80 && px[p] >= px[p + 1] && px[p + 1] > px[p + 2] && px[p] - px[p + 2] > 30) n++; }
      best = Math.max(best, n / t);
    }
    return best;
  };
  // A warm sky passes the colour test alone: a real frame also has a black outline around the gold.
  const outline = (from, to) => {
    for (let x = from; x <= to; x++) {
      let n = 0, t = 0;
      for (let y = cy - 32; y <= cy + 32; y += 2, t++) { const p = (y * w + x) * 4; if (Math.max(px[p], px[p + 1], px[p + 2]) < 60) n++; }
      if (n / t > 0.8) return true;
    }
    return false;
  };
  return edge(cx - 53, cx - 44) > 0.8 && edge(cx + 43, cx + 52) > 0.8 && outline(cx - 60, cx - 46) && outline(cx + 46, cx + 60);
}
// The tooltip's title is its first line naming an item; its height on screen depends on the slot tapped.
export const itemFromTooltip = text => String(text).split('\n').map(matchItem).find(Boolean) ?? null;
// What to do with a tooltip that names no recipe item. A reforger changes items at random: leave it alone.
export function specialItem(text) {
  const t = String(text), emblem = t.match(/([A-Z][\w/.' -]*?)\s+Emblem/);
  if (/champion duplicator/i.test(t)) return 'Champion Duplicator';
  const title = t.split('\n').slice(0, 3).join(' '), remover = title.match(/(golden\s+)?item\s+remover/i);
  if (remover) return remover[1] ? 'Golden Item Remover' : 'Item Remover';
  if (/remover|reforger/i.test(t.split('\n').slice(0, 3).join(' '))) return null;
  if (emblem) return `${emblem[1].trim()} Emblem`;
  return /item chest/i.test(t) ? 'Item Chest' : null;
}
// Bench units have no health bar during combat: an empty read right after a full one says nothing about the bench.
export const benchHidden = (known, bars) => known >= 2 && benchSlots(bars).size === 0;
// An empty item box on the unit panel is flat and dark; an equipped one is bright in places.
export function filledSlot({ w, px }, [x, y, cw, ch]) {
  let bright = 0, n = 0;
  for (let j = y; j < y + ch; j += 3) for (let i = x; i < x + cw; i += 3) { const p = (j * w + i) * 4; n++; if (Math.max(px[p], px[p + 1], px[p + 2]) > 110) bright++; }
  return bright / n > 0.2;
}

// Seconds into a PvP pass: nothing can be fielded after the planning timer.
const PLAN_SECONDS = 27;
// The shop also works during combat: rolling runs on into it, looting gets what is left before the next round.
const ROLL_SECONDS = 40, LOOT_SECONDS = 54;

export async function play({ adb, capture, input, maxSteps = 400, games = 1, pvp = false }) {
  const runDir = join(here, 'screenshots', 'runs', new Date().toISOString().replace(/[:.]/g, '-'));
  mkdirSync(runDir, { recursive: true });
  pruneRuns(dirname(runDir));
  pruneShots(join(here, 'screenshots'));
  const match = basename(runDir);
  const log = rec => { appendFileSync(join(here, 'runlog.jsonl'), JSON.stringify({ t: new Date().toISOString(), match, ...rec }) + '\n'); console.log(JSON.stringify(rec)); };
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const tap = async ([x, y], wait = 300) => { if (input) await input.tap(x, y); else adb('shell', 'input', 'swipe', ...[x, y, x, y, 80].map(String)); await sleep(wait); };
  const drag = async ([x1, y1], [x2, y2]) => { if (input) await input.drag([x1, y1], [x2, y2]); else adb('shell', 'input', 'swipe', ...[x1, y1, x2, y2, 700].map(String)); await sleep(350); };
  const save = name => { const f = join(runDir, `${name}.png`); writeFileSync(f, adb.raw('exec-out', 'screencap', '-p')); return f; };
  const digits = ['-c', 'tessedit_char_whitelist=0123456789'];
  // An unclear glyph is read again from a lossless frame, never guessed.
  const gold = f => readGold(f) ?? readGold(parseRaw(adb.raw('exec-out', 'screencap')));
  const button = f => {
    // During combat the Fight button is greyed: only the bright label (cut 150) means planning.
    for (const cut of [150, 95]) { const t = norm(ocr(f, RECT.action, [], cut)); if (cut === 150 && t.includes('fight')) return 'fight'; if (t.includes('rol')) return 'shop'; }
    return null;
  };
  const readLevel = (f, stage) => agreedLevel([100, 120, 140, 170].map(cut => parseInt(execFileSync('tesseract', ['stdin', 'stdout', '--psm', '10', ...digits], { input: toPgm(f, RECT.level, cut), stdio: ['pipe', 'pipe', 'ignore'] }).toString(), 10)), stage);
  const readStage = (f, cut = 170) => parseStage(execFileSync('tesseract', ['stdin', 'stdout', '--psm', '11'], { input: toPgm(f, RECT.stage, cut), stdio: ['pipe', 'pipe', 'ignore'] }).toString());

  // The furthest stage seen in this match. lastStage is cleared to repeat a pass, so it cannot guard the reads.
  let seenStage = null, back = { stage: null, n: 0 };
  const trustedStage = frame => {
    let stage = readStage(frame);
    if (stage && !nextStage(seenStage, stage)) {
      // Lossless frame, two cuts, then a narrow crop: it tells 2 from 5 but reads 3 as 5, so it only counts when plausible.
      const f = parseRaw(adb.raw('exec-out', 'screencap'));
      const narrow = parseStage(ocr(f, [915, 8, 75, 40], ['-c', 'tessedit_char_whitelist=0123456789-'], 140));
      const reads = [readStage(f), readStage(f, 140), narrow].filter(Boolean);
      const [first, second] = reads;
      if (first && first === second && wentTooFar(seenStage, first)) {
        back = { stage: first, n: back.stage === first ? back.n + 1 : 1 };
        if (back.n < 3) return null;
        log({ stageBack: first, was: seenStage });
        back = { stage: null, n: 0 }; seenStage = first;
        return first;
      }
      // A skipped round counts only when two lossless reads agree on it.
      const agreed = r => nextStage(seenStage, r) || reads.filter(x => x === r).length >= 2;
      stage = reads.find(r => plausibleStage(seenStage, r) && agreed(r)) ?? (reads[0] && !plausibleStage(seenStage, reads[0]) ? repairStage(seenStage, reads[0]) : null);
      // Really far ahead (the loop was held up): believe it when both reads agree.
      if (!stage && reads[0] && reads[0] === reads[1] && reads[0] > seenStage) stage = reads[0];
    }
    if (stage) seenStage = stage;
    return stage;
  };
  // Keep the first few frames where a tapped unit could not be named: unnamed units cannot be sold.
  let unnamed = 0;

  // XP in the current level. Unreadable about one time in three: the last value for the same level is then a safe minimum.
  let xpSeen = null;
  const readXp = (f, level, stage) => {
    const reads = [230, 215, 170].map(cut => parseXp(ocr(f, [136, 836, 112, 32], ['-c', 'tessedit_char_whitelist=0123456789/'], cut), level)).filter(Boolean);
    if (reads.length) xpSeen = { level, stage, ...reads.reduce((a, b) => (b.have > a.have ? b : a)) };
    return reads.length ? xpSeen : xpFloor(xpSeen, level, stage);
  };

  // One row in the match log and one eval row per finished match.
  const finish = (placement, round, level) => {
    log({ done: 'game over', placement, round, level, shot: save(`result-${games}`) });
    const s = summarize(readLog(join(here, 'runlog.jsonl')).filter(r => r.match === match));
    if (pvp && placement) recordRuns({ game: 'teamfight-tactics', task: 'pvp-normal', policy: 'planner', runs: [{ score: placement, top4: placement <= 4 ? 1 : 0, medianMs: s.medianMs ?? 0 }] });
  };

  // --- who is where ---------------------------------------------------------------------------------------------
  // What has been read so far: bench by slot, board by screen position. A unit is tapped only the first time it shows.
  let bench = new Map(), board = [], blank = [], taken = new Set(), lastUnits = [], hidden = false;
  // Bench slots whose object could not be named, with the number of passes in a row.
  const mute = new Map();
  const inspect = async at => {
    await tap(at, 300);
    // The panel sometimes opens later than this: look again before calling the unit nameless.
    let f = capture(), name = matchName(ocr(f, RECT.panelName, [], 140));
    for (let k = 0; k < 3 && !name; k++) { await sleep(200); f = capture(); name = matchName(ocr(f, RECT.panelName, [], 140)); }
    const items = name ? [0, 1, 2].filter(i => filledSlot(f, RECT.panelItem(i))).length : 0;
    if (!name && unnamed < 5) writeFileSync(join(runDir, `unnamed-${++unnamed}-${at.join('x')}.png`), adb.raw('exec-out', 'screencap', '-p'));
    await tap(CLOSE, 200);
    return { name, items };
  };
  const near = (a, b) => Math.abs(a[0] - b[0]) < 70 && Math.abs(a[1] - b[1]) < 55;
  // Reading units must not eat the planning timer: after 14 s new ones stay unread until the next pass.
  let passStart = 0, rushed = false, ghosts = [];
  const inspectOnce = async at => {
    if (pvp && Date.now() - passStart > 14000) { rushed = true; return { name: null, items: 0 }; }
    if (blank.some(b => near(b, at))) return { name: null, items: 0 };
    // A summon never shows a name: after two passes its spot is no longer tapped.
    const ghost = at[1] < 900 && ghosts.find(g => near(g.at, at));
    if (ghost && ghost.n >= 2) return { name: null, items: 0 };
    const info = await inspect(at);
    if (!info.name) { blank.push(at); if (ghost) ghost.n++; else if (at[1] < 900) ghosts.push({ at, n: 1 }); }
    return info;
  };
  // The round of the first short board read; after two more rounds the memory is what is wrong, so the screen is believed.
  let partialSince = null;
  const readUnits = async (again = true) => {
    let frame = capture(), found = findBars(frame);
    const units = [], nextBench = new Map(), nextBoard = [];
    if (pvp) for (let k = 0; k < 3 && boardPartial(board.length, found); k++) { await sleep(400); frame = capture(); found = findBars(frame); }
    const partial = pvp && boardPartial(board.length, found);
    if (partial) partialSince ??= round; else partialSince = null;
    hidden = benchHidden(bench.size, found) || (partial && round - partialSince < 2);
    if (hidden) return lastUnits.filter(u => u.where === 'board' || bench.has(u.slot));
    // Highest stars first: when the reading time runs out, a two-star unit must not be the one left unread.
    for (const { bar, stars } of found.map(bar => ({ bar, stars: starsAt(frame, bar) })).sort((a, b) => b.stars - a.stars)) {
      if (bar[1] >= 840) {
        const slot = Math.round((bar[0] - 600) / 148);
        if (slot < 0 || slot > 8 || nextBench.has(slot)) continue;
        const info = bench.get(slot) ?? await inspectOnce(BENCH(slot));
        if (info.name) nextBench.set(slot, info);
        units.push({ ...info, stars, where: 'bench', slot, at: BENCH(slot) });
      } else {
        const at = [bar[0], bar[1] + 75];
        const info = board.find(b => near(b.at, at)) ?? await inspectOnce(at);
        if (info.name) nextBoard.push({ name: info.name, items: info.items, at });
        units.push({ name: info.name, items: info.items, stars, where: 'board', at });
      }
    }
    bench = nextBench; board = nextBoard;
    // Wrong names from a missed merge or a lost drag: forget them and look again, once and only while there is time.
    const wrong = again && Date.now() - passStart < 14000 ? impossibleNames(units) : [];
    if (wrong.length) {
      log({ renamed: wrong });
      for (const [slot, b] of bench) if (wrong.includes(b.name)) bench.delete(slot);
      board = board.filter(b => !wrong.includes(b.name));
      return readUnits(false);
    }
    taken = new Set([...units.filter(u => u.where === 'bench').map(u => u.slot), ...anvilSlots(frame, found)]);
    lastUnits = units;
    return units;
  };
  const boardNames = () => board.map(b => b.name ?? '?');
  let dropped = 0;
  const forget = u => { if (u.where === 'bench') bench.delete(u.slot); else board = board.filter(b => !near(b.at, u.at)); };

  let compId = null, column0 = [], lent = [];
  const arrange = async (level, stage, late = () => false, release = false) => {
    await tap(CLOSE, 200);
    await closeShop();
    let units = await readUnits();
    // In combat nothing can be fielded, and a sale would aim at slots that cannot be checked.
    if (hidden) return { team: [] };
    const next = chooseComp(units, column0, stage, compId);
    if (next !== compId) { log({ comp: next, was: compId, stage }); compId = next; useComp(next); }
    // Before crafting: sell a stand-in whose items a carry can use now, so they come back to the column.
    // With an item remover in the column nobody is sold: craft() takes the items off instead.
    const sells = release && !removerIn(column0);
    let returned = 0;
    if (sells) for (const u of toRelease(units, lent)) {
      if (late() || column0.length + returned > 6) break;
      await drag(u.at, SELL);
      forget(u); taken.delete(u.slot); lent = lent.filter(l => l.name !== u.name); units = units.filter(o => o !== u);
      returned += u.items;
      log({ released: u.name, items: u.items, stage });
    }
    // Nameless objects (summons, anvils) are not champions: they take a hex, not a place in the team.
    const named = units.filter(u => u.name), team = chooseBoard(named, level, stage);
    const out = named.filter(u => u.where === 'board' && !team.includes(u));
    let onBoard = units.filter(u => u.where === 'board');
    const fielded = () => onBoard.filter(u => u.name).length;
    for (const u of team.filter(u => u.where === 'bench')) {
      if (late()) break;
      const swap = out.shift();
      let hex = swap?.at;
      if (!swap) { if (fielded() >= level) break; hex = freeHex(u.name, onBoard.map(o => [o.at[0], o.at[1] - 75])); }
      if (!hex) break;
      await drag(u.at, hex);
      bench.delete(u.slot);
      if (swap) { board = board.filter(b => !near(b.at, hex)); bench.set(u.slot, { name: swap.name, items: swap.items }); onBoard = onBoard.filter(o => o !== swap); }
      board.push({ name: u.name, items: u.items, at: hex });
      onBoard.push({ ...u, at: hex, where: 'board' });
    }
    const after = await readUnits();
    if (hidden) return { team: team.map(u => u.name) };
    for (const { unit: u, to: hex } of repositions(after)) {
      if (late()) break;
      await drag(u.at, hex);
      board = board.filter(b => !near(b.at, u.at));
      board.push({ name: u.name, items: u.items, at: hex });
      u.at = hex;
    }
    const best = chooseBoard(after.filter(u => u.name), level, stage);
    if (sells && Number(stage[0]) >= 3) for (const u of stranded(after, best)) {
      if (late() || column0.length + returned > 6) break;
      await drag(u.at, SELL); forget(u); taken.delete(u.slot); lent = lent.filter(l => l.name !== u.name);
      returned += u.items; after.splice(after.indexOf(u), 1);
      log({ released: u.name, items: u.items, stage, benched: true });
    }
    for (const u of sellList(after, best, stage)) { await drag(u.at, SELL); forget(u); taken.delete(u.slot); }
    // Nameless for two passes on a crowded bench: selling opens an anvil and frees the slot of anything else.
    if (taken.size >= 7) for (const u of after.filter(u => u.where === 'bench' && !u.name && (mute.get(u.slot) ?? 0) >= 2)) {
      await drag(u.at, SELL); taken.delete(u.slot); mute.delete(u.slot); dropped++;
    }
    return { team: team.map(u => u.name ?? '?') };
  };

  // --- items ----------------------------------------------------------------------------------------------------
  // Icon → name, so each item icon is opened once.
  const known = [];
  const readItems = async () => {
    const names = [];
    for (let slot = 0; slot < 10; slot++) {
      const [x, y] = RECT.item(slot), frame = capture();
      if (!hasItemTile(frame, [x, y])) break;
      const sig = crop(frame, [x - 30, y - 30, 60, 60]);
      let hit = known.find(k => cropDiff(k.sig, sig) < 12);
      if (!hit) {
        await tap([x, y], 450);
        let text = ocrBlock(capture(), RECT.tooltip);
        for (let k = 0; k < 2 && !itemFromTooltip(text) && !specialItem(text); k++) { await sleep(250); text = ocrBlock(capture(), RECT.tooltip); }
        await tap(CLOSE, 200);
        hit = { sig, name: itemFromTooltip(text) ?? specialItem(text) };
        if (!hit.name) log({ unknownItem: text.replace(/\s+/g, ' ').slice(0, 160) });
        // A consumable has a title but no recipe name: remember it too, so it is opened once.
        // Noise read off a tooltip that was not open yet must not be remembered as the item's name.
        if (hit.name || /remover|reforger/i.test(text)) known.push(hit);
      }
      names.push(hit.name);
    }
    return names;
  };
  const tileCount = () => { const f = capture(); let n = 0; while (n < 10 && hasItemTile(f, RECT.item(n))) n++; return n; };
  // An anvil (and, not seen yet, a chest) opens the armory: read the card names and take the most useful item.
  const pickOffer = async tag => {
    let f, open = false;
    for (let k = 0; k < 4 && !open; k++) { await sleep(700); f = capture(); open = norm(ocr(f, RECT.armory)).includes('choose'); }
    if (!open) { log({ offer: null, tag, shot: save(`offer-${tag}-r${round}`) }); return false; }
    await sleep(500); f = capture();
    const { names, n } = readOffer(f);
    const best = pickItem(names, board);
    log({ offer: names, took: names[best], tag, shot: save(`offer-${tag}-r${round}`) });
    await tap(RECT.offerCard(best, n), 1200);
    return true;
  };
  // An emblem or chest that twice stayed in the column is left there for the rest of the match.
  const refused = new Map(), special = i => i === 'Item Chest' || i === 'Champion Duplicator' || i.endsWith(' Emblem');
  const removerIn = column => column.find(i => REMOVERS.includes(i) && (refused.get(i) ?? 0) < 2);
  // Take the items off one unit that wastes them. True when they came off, so the column must be read again.
  const strip = async (column, units, stage, level) => {
    const tool = removerIn(column);
    if (!tool || column.length > 7) return false;
    // A carry still on the bench cannot use the items yet.
    const ready = units.filter(u => u.where === 'board' || !COMP.carries.includes(u.name));
    const unit = [...toRelease(ready, lent), ...(Number(stage[0]) >= 3 ? stranded(units, chooseBoard(units.filter(u => u.name), level, stage)) : [])][0];
    if (!unit) return false;
    await drag(RECT.item(column.indexOf(tool)), unit.at);
    await sleep(400);
    const now = await inspect(unit.at), ok = now.name === unit.name && now.items < unit.items;
    log({ stripped: unit.name, items: unit.items, left: now.items, ok, stage });
    if (!ok) { refused.set(tool, (refused.get(tool) ?? 0) + 1); return false; }
    const memo = unit.where === 'bench' ? bench.get(unit.slot) : board.find(b => near(b.at, unit.at));
    if (memo) memo.items = now.items;
    lent = lent.filter(l => l.name !== unit.name);
    return true;
  };
  const craft = async (stage, late = () => false, level = 9, strips = 2) => {
    const made = [];
    const column = await readItems(); column0 = column.filter(Boolean);
    const left = column.map(i => ((refused.get(i) ?? 0) >= 2 ? null : i));
    if (!column.some(Boolean)) return { made, items: column.map(() => '?') };
    const all = await readUnits(), fielded = all.filter(u => u.where === 'board' && u.name);
    // In combat the units move: a drop would miss.
    if (hidden) return { made, items: column.map(x => x ?? '?') };
    if (strips > 0 && !late() && await strip(column, all, stage, level)) return craft(stage, late, level, strips - 1);
    for (let n = 0; n < 5 && !late(); n++) {
      const plan = nextCraft(left.filter(Boolean), fielded, stage);
      if (!plan) break;
      const had = tileCount(), kept = [...left];
      for (const part of plan.parts) {
        const slot = left.indexOf(part);
        await drag(RECT.item(slot), plan.unit.at);
        left.splice(slot, 1);
      }
      const holder = board.find(b => near(b.at, plan.unit.at));
      // Nothing left the column: the unit is full or the drop missed. Skip this unit, try the next one.
      if (tileCount() >= had && plan.parts.length === 1 && special(plan.item)) { refused.set(plan.item, (refused.get(plan.item) ?? 0) + 1); left.splice(0, left.length, ...kept.map(i => (i === plan.item ? null : i))); continue; }
      if (tileCount() >= had) { plan.unit.items = 3; left.splice(0, left.length, ...kept); continue; }
      if (plan.item !== 'Item Chest' && plan.item !== 'Champion Duplicator') {
        plan.unit.items = (plan.unit.items ?? 0) + 1;
        if (holder) holder.items += 1;
        // Carries too: after a change of comp the old carry is only a stand-in (toRelease skips the comp's own core).
        if (ITEMS.recipes[plan.item] && !isTank(plan.unit.name)) lent.push({ name: plan.unit.name, item: plan.item });
      }
      if (plan.item === 'Item Chest') await pickOffer('chest');
      made.push(`${plan.item}→${plan.unit.name ?? '?'}`);
    }
    return { made, items: column.map(x => x ?? '?') };
  };

  // --- loot -----------------------------------------------------------------------------------------------------
  // The open shop covers the upper half of the board. One tap is sometimes swallowed, so look again.
  const closeShop = async () => {
    for (let k = 0; k < 3; k++) { if (button(capture()) !== 'shop') return true; await tap(BTN.gold, 800); }
    const closed = button(capture()) !== 'shop';
    if (!closed) log({ shopStuck: true, shot: save(`shop-r${round}`) });
    return closed;
  };
  // An orb can lie where a tap hits a unit or ground the legend cannot reach (between the front bench edge and the units).
  // Each orb gets two taps per pass, and the next pass goes on with the next spot around it; then the other orbs follow.
  const AROUND = [[0, 0], [-90, -20], [90, -20], [0, -100], [-60, -70], [60, -70]];
  let stubborn = [];
  const loot = async (outOfTime = () => false) => {
    let got = 0;
    const skip = [], same = (a, b) => Math.abs(a[0] - b[0]) < 40 && Math.abs(a[1] - b[1]) < 40;
    for (let n = 0; n < 9 && !outOfTime(); n++) {
      const f = capture(), orb = orderOrbs(allOrbs(f), findBars(f), o => stubborn.find(m => same(m.at, o))?.tries ?? 0).find(o => !skip.some(s => same(s, o)));
      if (!orb) break;
      let memo = stubborn.find(m => same(m.at, orb)), left = true, used = null;
      for (let a = 0; a < 2 && left && !outOfTime(); a++) {
        const [dx, dy] = used = AROUND[((memo?.tries ?? 0) + a) % AROUND.length];
        await tap([orb[0] + dx, orb[1] + dy], 300);
        for (let t = 0; t < 9 && left && !outOfTime(); t++) { await sleep(300); left = allOrbs(capture()).some(o => same(o, orb)); }
      }
      if (left) { skip.push(orb); if (memo) memo.tries += 2; else stubborn.push({ at: orb, tries: 2 }); }
      else { got++; if (memo) log({ orb, freedBy: used }); stubborn = stubborn.filter(m => m !== memo); }
    }
    if (skip.length) log({ orbsLeft: skip });
    if (got || skip.length) await tap(LEGEND_PARK, 300);
    return got;
  };
  // An anvil opens when it is dragged to the shop area ("Drag this to the Shop to open an Armory"), outside combat only.
  let anvilTries = 0;
  const openAnvils = async () => {
    for (let k = 0; k < 2; k++) {
      const f = capture(), bars = findBars(f), [slot] = benchHidden(bench.size, bars) ? [] : anvilSlots(f, bars);
      if (slot == null || anvilTries >= 10) return;
      anvilTries++;
      await drag(BENCH(slot), SELL);
      if (!await pickOffer('anvil')) return;
      anvilTries = 0; taken.delete(slot);
    }
  };

  // Health only falls, so the last value stands in for an unread one.
  let hp = null;
  const readHp = () => { hp = (f => readHealth(f, (rect, cut) => ocr(f, rect, digits, cut)))(capture()) ?? hp; };
  // Players are let go in pairs, the healthiest last: keep walking until the round label changes. Twelve seconds of taps were
  // over before our turn when health was high. The middle and the near edge, so the legend crosses the ring of champions.
  const carousel = async stage => {
    const start = Date.now(); let next = null, taps = 0;
    while (Date.now() - start < 50000) {
      await tap(taps++ % 2 ? [1170, 520] : [1200, 400], 1200);
      if (taps % 3 === 0) { const read = readStage(capture()); if (read && read !== stage && nextStage(stage, read)) { next = read; break; } }
    }
    log({ stage, carouselTaps: taps, seconds: Math.round((Date.now() - start) / 1000), next });
  };
  let lastStage = null, round = 0, level = 1, levelRead = false, unknownSince = null, unreadShot = false;
  for (let step = 0; step < maxSteps; step++) {
    let frame = capture();
    let state = button(frame);
    // Knocked out or won: the stage label stays readable behind this screen, so it is checked first.
    if (pvp && norm(ocr(frame, RECT.exit)).includes('exit')) {
      // The dialog fades in: "Exit Now" can be readable before the place is.
      let place = parsePlacement(ocr(frame, RECT.place, [], 140));
      for (let k = 0; k < 6 && !place; k++) { await sleep(800); const f = capture(); place = [140, 180, 110].map(c => parsePlacement(ocr(f, RECT.place, [], c))).find(Boolean) ?? null; }
      finish(place, round, level);
      await tap([1207, 676], 3000);
      return 0;
    }
    if (pvp) {
      // No Fight button and a round timer: a new stage label starts one planning pass.
      const stage = trustedStage(frame);
      if (stage) { unknownSince = null; unreadShot = false; }
      const choosing = stage && norm(ocr(frame, RECT.choose)).includes('choose');
      if (stage && stage !== lastStage && !choosing) {
        lastStage = stage;
        if (isCarousel(stage)) { log({ stage, carousel: true, shot: save(`s${stage}`) }); await carousel(stage); continue; }
        state = state ?? 'plan';
      } else if (stage && stage === lastStage && !choosing) {
        // Waiting for the next round: orbs drop when monsters die, so keep looking, in short turns.
        if (!isCarousel(stage) && round > 0) {
          if (state === 'shop') await closeShop();
          else if (allOrbs(frame).length) { const until = Date.now() + 5000, got = await loot(() => Date.now() > until); if (got) log({ stage, idleLoot: got }); }
        }
        await sleep(700); continue;
      }
      else state = null;
    }
    if (!state) {
      if (norm(ocr(frame, RECT.accept)).includes('accept')) { await tap(BTN.accept, 3000); continue; }
      const corner = norm(ocr(frame, RECT.again));
      if (corner.includes('again')) {
        // Only a result screen reached after playing counts as a finished game.
        if (round > 0) { finish(parsePlacement(ocr(frame, RECT.standings)), round, level); if (--games <= 0) return 0; round = 0; level = 1; levelRead = false; bench = new Map(); board = []; lastStage = null; seenStage = null; lastUnits = []; xpSeen = null; anvilTries = 0; stubborn = []; ghosts = []; hp = null; compId = null; column0 = []; lent = []; partialSince = null; mute.clear(); refused.clear(); }
        await tap(BTN.start, 3000); unknownSince = null; continue;
      }
      if (corner.includes('start')) { await tap(BTN.start, 3000); unknownSince = null; continue; }
      if (norm(ocr(frame, RECT.choose)).includes('choose')) {
        await sleep(1500);
        frame = capture();
        const cards = [0, 1, 2].map(i => ocrBlock(frame, RECT.card(i)));
        const scores = cards.map(scoreAugment), best = scores.indexOf(Math.max(...scores));
        log({ augment: cards[best].replace(/\s+/g, ' ').slice(0, 90), scores, shot: save(`augment-r${round}`) });
        await tap([706 + best * 500, 600], 2500);
        unknownSince = null; lastStage = null; continue;
      }
      unknownSince ??= Date.now();
      // The label is unreadable but the board is there (our gold is drawn): orbs can still be picked up.
      if (pvp && seenStage && !isCarousel(seenStage) && Date.now() - unknownSince > 2000 && readGold(frame) != null && allOrbs(frame).length) { const until = Date.now() + 5000, got = await loot(() => Date.now() > until); if (got) log({ after: seenStage, unreadLoot: got }); }
      // Whole rounds (2-7 in six of seven matches) passed here without a trace: keep one frame of what was on screen.
      if (pvp && seenStage && !unreadShot && Date.now() - unknownSince > 6000) { unreadShot = true; log({ unread: true, after: seenStage, shot: save(`unread-after-${seenStage}`) }); }
      // The match loading screen ("96%") can wait minutes for a slow player.
      const patience = /\d\s*%/.test(ocr(frame, RECT.loading, [], 190)) ? 480000 : 150000;
      if (Date.now() - unknownSince > patience) { log({ stop: 'unknown screen', round, shot: save(`stop-r${round}`) }); return 1; }
      await sleep(600); continue;
    }
    unknownSince = null;
    // The shop opens by itself after combat: close it first so the board can be seen and touched.
    if (state === 'shop') { await tap(BTN.gold, 600); if (!pvp && button(capture()) !== 'fight') { await sleep(2000); continue; } }
    const started = Date.now(), stage = lastStage ?? trustedStage(capture()) ?? seenStage ?? '1-1';

    round++;
    blank = []; dropped = 0; passStart = started; rushed = false;
    for (const k of [...mute.keys()]) if (bench.has(k)) mute.delete(k);
    await tap(CLOSE, 200);
    let looted = 0;
    // Orbs under units are missed: walk a fixed path on PvE rounds, where most drop.
    if (pvp && /^(1-[2-4]|[2-7]-7)$/.test(stage)) { for (const p of [[900, 450], [1400, 450], [1500, 720], [850, 720]]) await tap(p, 700); await tap(LEGEND_PARK, 200); }
    // The latest read wins, also downwards: a single high misread once stopped all XP buying for a match.
    const refreshLevel = async (tries = 1) => {
      for (let k = 0; k < tries; k++) { if (k) await sleep(400); const now = readLevel(capture(), stage); if (now) { level = now; levelRead = true; return; } }
    };
    // Never read yet: the default of 1 would field a single unit, so try harder.
    await refreshLevel(levelRead ? 2 : 5);
    const spent = () => (Date.now() - started) / 1000, at = {};
    // A pass that runs into the next round eats that round's planning time: look at the label every 1.5 s, twice before believing it.
    let overrun = null, looked = Date.now();
    const roundOver = () => {
      if (!pvp || overrun || Date.now() - looked < 1500) return !!overrun;
      const read = readStage(capture());
      if (laterStage(stage, read) && readStage(parseRaw(adb.raw('exec-out', 'screencap'))) === read) overrun = read;
      looked = Date.now();
      return !!overrun;
    };
    const late = () => pvp && (spent() > PLAN_SECONDS || roundOver());
    if (pvp) readHp();
    const low = isLow(hp);
    // Read every round, also when no XP is due: the value carries over to a round where the label is unreadable.
    if (pvp && levelRead) readXp(capture(), level, stage);
    // Field and equip what is already owned before shopping: those drags are lost once combat starts.
    await arrange(level, stage, late, true);
    // Still no bench at the start of planning: it really is empty (or combat ran on). Look once more, then believe it.
    if (hidden) { await sleep(1500); if (benchHidden(bench.size, findBars(capture()))) bench = new Map(); await arrange(level, stage, late, true); }
    const fieldedAt = level;
    at.field = Math.round(spent());
    if (!late()) await openAnvils();
    const { made: crafted, items: column } = late() ? { made: [], items: [] } : await craft(stage, late, level);
    at.craft = Math.round(spent());
    const units = await readUnits();
    if (!hidden && !rushed) for (let k = 0; k < 9; k++) { if (taken.has(k) && !bench.has(k)) mute.set(k, (mute.get(k) ?? 0) + 1); else mute.delete(k); }

    await tap(BTN.gold, 900);
    frame = capture();
    for (let k = 0; k < 3 && button(frame) !== 'shop'; k++) { await sleep(800); frame = capture(); if (button(frame) !== 'shop') await tap(BTN.gold, 900); }
    // In PvP the shop also opens by itself, so a tap can close it again: give up this pass, never the match.
    if (button(frame) !== 'shop') { if (pvp) { log({ noShop: true, stage }); lastStage = null; continue; } log({ stop: 'shop did not open', round, shot: save(`stop-r${round}`) }); return 1; }

    const bought = [], owned = [...units];
    let money = gold(frame), rolls = 0, merged = false;
    const before = money;
    let xp = 0;
    const plan = () => ({ rollLevel: COMP.rollLevel, stars: carryStars(owned), low });
    const wanted = pvp ? targetLevel(stage, plan()) : 9;
    const buyXp = async keepGoing => {
      while (money != null && xp < 24 && level < 9 && keepGoing()) {
        await tap(BTN.xp); xp++; money = gold(capture());
        if (readLevel(capture(), stage) === level + 1) level++;
      }
    };
    const buyCards = async () => {
      for (const i of [0, 1, 2, 3, 4]) {
        const name = matchName(ocr(frame, RECT.shop(i)));
        if (!name || (money != null && money < (COST.get(name) ?? 1))) continue;
        if (!wantBuy(name, owned, level, stage)) continue;
        // A lone card outside the core is not worth a step of interest once the board is full; a pair or a triple is.
        if (pvp && !low && owned.length >= level && !COMP.core.includes(name) && !owned.some(u => u.name === name) && losesInterest(stage, money, COST.get(name) ?? 1)) continue;
        if (taken.size >= 9 && owned.filter(u => u.name === name && u.stars === 1).length !== 2) continue;
        await tap([908 + i * 308, 220]);
        bought.push(name);
        const { slot, freed } = recordBuy(owned, taken, name);
        for (const k of freed) bench.delete(k);
        merged ||= freed.length > 0;
        // Which slot the merged unit kept is not known, so later cards stay unnamed until the next read opens them.
        if (slot != null && !merged) bench.set(slot, { name, items: 0 });
        money = money == null ? null : money - (COST.get(name) ?? 1);
      }
      money = gold(capture());
    };
    // The level plan is paid before rolling, but only when the gold finishes the level: half a level fields nobody.
    const finishLevel = async () => {
      while (levelRead && owesXp(level, wanted, money)) {
        const cost = levelCost(level, readXp(capture(), level, stage));
        if (money < cost + keepAfterXp(stage, cost, low)) return;
        for (let k = 0; k < cost / 4; k++) { await tap(BTN.xp, 120); xp++; }
        await sleep(500);
        const f = capture(), left = gold(f), lv = readLevel(f, stage);
        money = left ?? money - cost;
        if (lv !== level + 1) return;
        level = lv;
      }
    };
    // From stage 4 the level comes before cards: cards once left it 2 XP short with 3 gold.
    if (pvp && Number(stage[0]) >= 4) await finishLevel();
    await buyCards();
    if (pvp) await finishLevel(); else await buyXp(() => money >= 18);
    for (;;) {
      const free = /(^|\D)0($|\D)/.test(ocr(capture(), RECT.rollCost, digits));
      // PvP keeps interest and must finish inside the round timer.
      const spare = pvp ? money != null && money >= rollFloor(stage, plan()) && mayRoll(level, stage, plan()) : money != null && money >= 32 && level >= 5;
      if (rolls >= (pvp ? (low ? 24 : 14) : 8) || (pvp && (spent() > ROLL_SECONDS || roundOver())) || !(free || spare)) break;
      // The start of combat closes the shop.
      if (pvp && button(capture()) !== 'shop') { await tap(BTN.gold, 800); if (button(capture()) !== 'shop') break; }
      await tap(BTN.action, 600); rolls++;
      frame = capture();
      await buyCards();
    }
    // Gold above 50 earns nothing: turn it into levels.
    // Not while a comp waits at its roll level for three stars: that gold is for the next round's rolls.
    const holding = pvp && level >= targetLevel(stage, plan()) && level === COMP.rollLevel && carryStars(owned) < 3 && stage < '6';
    if (pvp && !holding) await buyXp(() => levelRead && money >= 54 && spent() < PLAN_SECONDS);
    at.shop = Math.round(spent());
    await closeShop();
    await refreshLevel();
    if (mustField(bought.length, level, fieldedAt) && !late()) await arrange(level, stage, late);
    const team = boardNames();
    at.done = Math.round(spent());
    // The legend can pick up orbs during combat, so looting goes last.
    await closeShop();
    looted += await loot(() => pvp && (spent() > LOOT_SECONDS || roundOver()));
    save(`r${String(round).padStart(3, '0')}-${stage}`);
    log({ round, stage, hp, comp: compId, ms: Date.now() - started, looted, gold: before, after: money, level, team, bench: [...bench.values()].map(b => b.name ?? '?'), benchUsed: taken.size, dropped, stars: units.filter(u => u.where === 'board').map(u => `${u.name ?? '?'}${u.stars}`), bought, crafted, column, rolls, xp, rushed, overrun, at });
    if (pvp) continue;   // the timer starts the fight
    if (button(capture()) !== 'fight') { log({ stop: 'no Fight button after arranging', round, shot: save(`stop-r${round}`) }); return 1; }
    // A tooltip or toast left by a drag swallows the first tap.
    for (let k = 0; k < 3; k++) { await tap(BTN.action, 900); if (button(capture()) !== 'fight') break; }
  }
  log({ stop: 'max steps', round });
  return 0;
}
