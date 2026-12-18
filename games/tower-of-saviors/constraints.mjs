// Turn parsed enemy rules into a score bonus for the solver. All rules apply to the FIRST wave of the move.
import { findCombos, ROWS, COLS } from './solve.mjs';

const PLUS = [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]];
const PLUS_KEY = new Set(PLUS.map(([r, c]) => r * 100 + c));
export function isPlus(g) {
  if (g.length !== 5) return false;
  const r0 = Math.min(...g.map(i => i / COLS | 0)), c0 = Math.min(...g.map(i => i % COLS));
  return g.every(i => PLUS_KEY.has(((i / COLS | 0) - r0) * 100 + (i % COLS - c0)));
}
function plusHint(b, only = null) {
  let best = 0;
  for (let dr = 0; dr + 2 < ROWS; dr++) for (let dc = 0; dc + 2 < COLS; dc++) for (const col of only ?? 'WFELDH') {
    let n = 0; for (const [r, c] of PLUS) if (b[(r + dr) * COLS + c + dc] === col) n++;
    if (n > best) best = n;
  }
  return best;
}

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
  if (rules.attrs && new Set(cols.filter(c => c !== 'H')).size < rules.attrs) return false;
  if (rules.firstCombos && gs.length < rules.firstCombos) return false;
  if (rules.needColors?.some(c => !cols.includes(c))) return false;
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
    if (rules.accum) s += e.waves.flat().filter(g => g.color === rules.accum.color).reduce((n, g) => n + g.size, 0) * 15000;   // cumulative shield: clear as many as possible
    if (rules.attrs) s += Math.min(rules.attrs, new Set(cols.filter(c => c !== 'H')).size) * 80000;
    // 首消N Combo: at least N groups in the first wave, exactly N preferred (the wiki says the first batch must make N).
    if (rules.firstCombos) s += gs.length === rules.firstCombos ? 3.2e5 : gs.length > rules.firstCombos ? 3e5 : gs.length * 20000;
    if (rules.needColors?.length) s += rules.needColors.filter(c => cols.includes(c)).length * 1e5;
    for (const c of rules.softClear ?? []) { const need = total[c] ?? 0, got = gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0); s += need && got === need ? 2500 : got * 150; }   // 化血: worth about 2.5 combos when every one goes
    for (const c of rules.soft ?? []) s -= gs.filter(g => nb[g[0]] === c).reduce((n, g) => n + g.length, 0) * 400;   // 弱化鎖定: a bit under half a combo per orb
    return s;
  };
}
