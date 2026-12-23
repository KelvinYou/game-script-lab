// Turn parsed enemy rules into a score bonus for the solver. All rules apply to the FIRST wave of the move.
import { findCombos, ROWS, COLS } from './solve.mjs';

const PLUS = [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]];
const PLUS_KEY = new Set(PLUS.map(([r, c]) => r * 100 + c));
export function isPlus(g) {
  if (g.length !== 5) return false;
  const r0 = Math.min(...g.map(i => i / COLS | 0)), c0 = Math.min(...g.map(i => i % COLS));
  return g.every(i => PLUS_KEY.has(((i / COLS | 0) - r0) * 100 + (i % COLS - c0)));
}
// T of 5: a 3-long bar with 2 more down from its middle, in any of the four rotations.
const TEES = [[[0,0],[0,1],[0,2],[1,1],[2,1]], [[2,0],[2,1],[2,2],[1,1],[0,1]], [[0,0],[1,0],[2,0],[1,1],[1,2]], [[0,2],[1,2],[2,2],[1,1],[1,0]]];
const TEE_KEYS = TEES.map(t => new Set(t.map(([r, c]) => r * 100 + c)));
export function isTee(g) {
  if (g.length !== 5) return false;
  const r0 = Math.min(...g.map(i => i / COLS | 0)), c0 = Math.min(...g.map(i => i % COLS));
  return TEE_KEYS.some(k => g.every(i => k.has(((i / COLS | 0) - r0) * 100 + (i % COLS - c0))));
}
// L of 5: a corner of a 3x3, 3 along each arm, in any of the four rotations.
const ELLS = [[[0,0],[1,0],[2,0],[2,1],[2,2]], [[0,2],[1,2],[2,2],[2,1],[2,0]], [[0,0],[0,1],[0,2],[1,0],[2,0]], [[0,0],[0,1],[0,2],[1,2],[2,2]]];
const ELL_KEYS = ELLS.map(t => new Set(t.map(([r, c]) => r * 100 + c)));
export function isEll(g) {
  if (g.length !== 5) return false;
  const r0 = Math.min(...g.map(i => i / COLS | 0)), c0 = Math.min(...g.map(i => i % COLS));
  return ELL_KEYS.some(k => g.every(i => k.has(((i / COLS | 0) - r0) * 100 + (i % COLS - c0))));
}
function ellHint(b, only = null) {
  let best = 0;
  for (let dr = 0; dr + 2 < ROWS; dr++) for (let dc = 0; dc + 2 < COLS; dc++) for (const col of only ?? 'WFELDH') for (const t of ELLS) {
    let n = 0; for (const [r, c] of t) if (b[(r + dr) * COLS + c + dc] === col) n++;
    if (n > best) best = n;
  }
  return best;
}
function teeHint(b, only = null) {
  let best = 0;
  for (let dr = 0; dr + 2 < ROWS; dr++) for (let dc = 0; dc + 2 < COLS; dc++) for (const col of only ?? 'WFELDH') for (const t of TEES) {
    let n = 0; for (const [r, c] of t) if (b[(r + dr) * COLS + c + dc] === col) n++;
    if (n > best) best = n;
  }
  return best;
}
function plusHint(b, only = null) {
  let best = 0;
  for (let dr = 0; dr + 2 < ROWS; dr++) for (let dc = 0; dc + 2 < COLS; dc++) for (const col of only ?? 'WFELDH') {
    let n = 0; for (const [r, c] of PLUS) if (b[(r + dr) * COLS + c + dc] === col) n++;
    if (n > best) best = n;
  }
  return best;
}

// 五屬盾 + 反首消X: X must not be in the first wave, so the attributes are counted over the whole turn and X has
// to fall into a match afterwards (P49). Without an avoided colour the stricter first wave is kept.
const attrCount = (rules, cols, e) => new Set((rules.avoid.length ? e.waves.flat().map(g => g.color) : cols).filter(c => c !== 'H')).size;

// Does the board after the move satisfy every rule? (first wave only; total combos for minCombos)
export function satisfied(rules, nb, e, total) {
  const gs = findCombos(nb);
  const cols = gs.map(g => nb[g[0]]);
  if (rules.avoid.some(c => cols.includes(c))) return false;
  for (const c of rules.clear) {
    const left = total[c] ?? 0, cleared = gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0);
    if (left && cleared !== left) return false;
  }
  for (const { color, n } of rules.minOrbs ?? []) if (gs.filter(g => nb[g[0]] === color).reduce((a, g) => a + g.length, 0) < n) return false;
  if (rules.minCombos && e.combos < rules.minCombos) return false;
  if (rules.plus && !gs.some(g => isPlus(g) && (!rules.plusColor || nb[g[0]] === rules.plusColor))) return false;
  if (rules.tee && !gs.some(g => isTee(g) && (!rules.teeColor || nb[g[0]] === rules.teeColor))) return false;
  if (rules.keep && !e.board?.includes(rules.keep)) return false;
  if (rules.ell && !gs.some(g => isEll(g) && (!rules.ellColor || nb[g[0]] === rules.ellColor))) return false;
  if (rules.attrGroups && cols.filter(c => c !== 'H').length < rules.attrGroups) return false;
  if (rules.attrs && attrCount(rules, cols, e) < rules.attrs) return false;
  if (rules.firstCombos && gs.length < rules.firstCombos) return false;
  if (rules.needColors?.some(c => !cols.includes(c))) return false;
  if (rules.mustCells?.some(i => !gs.some(g => g.includes(i)))) return false;
  return true;
}

export function buildBonus(rules, board) {
  const total = {}; for (const c of board) total[c] = (total[c] ?? 0) + 1;
  return (nb, e) => {
    const gs = findCombos(nb);
    const cols = gs.map(g => nb[g[0]]);
    let s = 0;
    for (const c of rules.avoid) if (cols.includes(c)) s -= 1e6;
    for (const c of rules.clear) {
      const need = total[c] ?? 0;
      const cleared = gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0);
      s += need && cleared === need ? 3e5 : cleared * 3000;
    }
    for (const { color, n } of rules.minOrbs ?? []) { const c = gs.filter(g => nb[g[0]] === color).reduce((a, g) => a + g.length, 0); s += c >= n ? 3e5 : c * 20000; }
    if (rules.minCombos) s += e.combos >= rules.minCombos ? 3e5 : e.combos * 20000;
    if (rules.plus) s += gs.some(g => isPlus(g) && (!rules.plusColor || nb[g[0]] === rules.plusColor)) ? 4e5 : plusHint(nb, rules.plusColor) ** 2 * 2000;
    if (rules.tee) s += gs.some(g => isTee(g) && (!rules.teeColor || nb[g[0]] === rules.teeColor)) ? 4e5 : teeHint(nb, rules.teeColor) ** 2 * 2000;
    if (rules.keep && !e.board?.includes(rules.keep)) s -= 1e6;
    if (rules.ell) s += gs.some(g => isEll(g) && (!rules.ellColor || nb[g[0]] === rules.ellColor)) ? 4e5 : ellHint(nb, rules.ellColor) ** 2 * 2000;
    if (rules.attrGroups) { const n = cols.filter(c => c !== 'H').length; s += n >= rules.attrGroups ? 3e5 : n * 40000; }
    if (rules.accum && !rules.accum.color) s += new Set(cols.filter(c => c !== 'H')).size * 60000;   // hit counter: every attribute that attacks is a hit
    else if (rules.accum) s += e.waves.flat().filter(g => g.color === rules.accum.color).reduce((n, g) => n + g.size, 0) * 15000;   // cumulative shield: clear as many as possible
    if (rules.attrs) {
      const n = Math.min(rules.attrs, attrCount(rules, cols, e));
      s += n * 80000;
      // one colour short because it may only fall into a match later: reward pairs of it on the board left over (P49)
      if (n === rules.attrs - 1) for (const c of rules.avoid) for (let i = 0; i < ROWS * COLS; i++) if (e.board?.[i] === c) s += 5000 * ((i % COLS < COLS - 1 && e.board[i + 1] === c) + (e.board[i + COLS] === c));
    }
    // 首消N Combo: at least N groups in the first wave, exactly N preferred (the wiki says the first batch must make N).
    if (rules.firstCombos) s += gs.length === rules.firstCombos ? 3.2e5 : gs.length > rules.firstCombos ? 3e5 : gs.length * 20000;
    if (rules.mustCells?.length) s += rules.mustCells.filter(i => gs.some(g => g.includes(i))).length * 2e5;
    if (rules.needColors?.length) s += rules.needColors.filter(c => cols.includes(c)).length * 1e5;
    for (const c of rules.softClear ?? []) { const need = total[c] ?? 0, got = gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0); s += need && got === need ? 2500 : got * 150; }   // 化血: worth about 2.5 combos when every one goes
    for (const c of rules.soft ?? []) s -= gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0) * 400;   // 弱化鎖定: a bit under half a combo per orb
    return s;
  };
}
