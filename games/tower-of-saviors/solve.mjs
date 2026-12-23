// Orb-path solver for a 6×5 match-3 drag board. Pure functions, no device access.
// Board: 30 chars, row by row from the top. W 水  F 火  E 木  L 光  D 暗  H 心  ? unknown (never matches).
// A path holds one orb and swaps it with each neighbour it passes. Combos: runs of 3+ in a row or column;
// touching matched cells of one colour form one combo. Removed orbs let the rest fall; new orbs are unknown,
// so only cascades from orbs already on the board are counted.

export const ROWS = 5, COLS = 6;
export const COLORS = 'WFELDH';
const DIRS4 = [[-1, 0], [1, 0], [0, -1], [0, 1]];
const DIRS8 = [...DIRS4, [-1, -1], [-1, 1], [1, -1], [1, 1]];

export function parseBoard(text) {
  const s = text.replace(/[\s,/|]/g, '').toUpperCase();
  if (s.length !== ROWS * COLS) throw new Error(`board needs ${ROWS * COLS} orbs, got ${s.length}`);
  const bad = [...s].find(ch => !COLORS.includes(ch) && ch !== '?');
  if (bad) throw new Error(`unknown orb "${bad}"; use ${COLORS} or ?`);
  return [...s];
}
export const formatBoard = b => Array.from({ length: ROWS }, (_, r) => b.slice(r * COLS, r * COLS + COLS).join('')).join('\n');

// One clear step: returns the matched groups (arrays of indices) without changing the board.
export function findCombos(b) {
  const hit = new Uint8Array(ROWS * COLS);
  const ok = i => b[i] && b[i] !== '?' && b[i] !== '.' && b[i] !== 'x';   // x: an orb that cannot be cleared
  for (let r = 0; r < ROWS; r++) for (let c = 0; c + 2 < COLS; c++) {
    const i = r * COLS + c;
    if (ok(i) && b[i] === b[i + 1] && b[i] === b[i + 2]) hit[i] = hit[i + 1] = hit[i + 2] = 1;
  }
  for (let r = 0; r + 2 < ROWS; r++) for (let c = 0; c < COLS; c++) {
    const i = r * COLS + c;
    if (ok(i) && b[i] === b[i + COLS] && b[i] === b[i + 2 * COLS]) hit[i] = hit[i + COLS] = hit[i + 2 * COLS] = 1;
  }
  const seen = new Uint8Array(ROWS * COLS), groups = [];
  for (let i = 0; i < ROWS * COLS; i++) {
    if (!hit[i] || seen[i]) continue;
    const g = [], stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop(); g.push(j);
      const r = j / COLS | 0, c = j % COLS;
      for (const [dr, dc] of DIRS4) {
        const rr = r + dr, cc = c + dc, k = rr * COLS + cc;
        if (rr >= 0 && rr < ROWS && cc >= 0 && cc < COLS && hit[k] && !seen[k] && b[k] === b[i]) { seen[k] = 1; stack.push(k); }
      }
    }
    groups.push(g);
  }
  return groups;
}

// Clears repeatedly until stable. Empty cells are '.'.
export function evaluate(board) {
  const b = [...board];
  const waves = [];
  for (;;) {
    const groups = findCombos(b);
    if (!groups.length) break;
    waves.push(groups.map(g => ({ color: b[g[0]], size: g.length })));
    for (const g of groups) for (const i of g) b[i] = '.';
    for (let c = 0; c < COLS; c++) {
      const col = [];
      for (let r = ROWS - 1; r >= 0; r--) if (b[r * COLS + c] !== '.') col.push(b[r * COLS + c]);
      for (let r = ROWS - 1, k = 0; r >= 0; r--, k++) b[r * COLS + c] = col[k] ?? '.';
    }
  }
  return { combos: waves.reduce((n, w) => n + w.length, 0), firstWave: waves[0]?.length ?? 0, waves, board: b };
}

export function applyPath(board, path) {
  const b = [...board];
  for (let k = 1; k < path.length; k++) {
    const [r0, c0] = path[k - 1], [r1, c1] = path[k];
    const i = r0 * COLS + c0, j = r1 * COLS + c1;
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
}

// Pairs of same-colour neighbours: a weak hint that more combos are one swap away.
function pairs(b) {
  let n = 0;
  for (let i = 0; i < ROWS * COLS; i++) {
    if (b[i] === '?') continue;
    if (i % COLS < COLS - 1 && b[i] === b[i + 1]) n++;
    if (i + COLS < ROWS * COLS && b[i] === b[i + COLS]) n++;
  }
  return n;
}

// Beam search over drag paths. Returns { path: [[r,c],...], combos, firstWave, steps }.
// clearAll: a colour (e.g. 'L') that the FIRST wave must remove completely (enemy shield rule, PITFALLS P11).
// Shape shield (限制形狀盾): cells of the required shape, e.g. SHAPES.Z. Placement is free (any translation).
export const SHAPES = { Z: [[0, 2], [1, 0], [1, 1], [1, 2], [2, 2]] };
function shapeHint(b, shape, fixed = false) {
  // Best number of shape cells that already share one colour, over every translation, plus an exact-first-wave flag.
  const hR = Math.max(...shape.map(p => p[0])), hC = Math.max(...shape.map(p => p[1]));
  let best = 0;
  for (let dr = fixed ? 0 : 0; dr + hR < ROWS; dr++) for (let dc = 0; dc + hC < COLS; dc++) {
    if (fixed && (dr || dc)) continue;
    for (const col of COLORS) {
      let n = 0;
      for (const [r, c] of shape) if (b[(r + dr) * COLS + c + dc] === col) n++;
      if (n > best) best = n;
    }
  }
  const key = new Set(shape.map(([r, c]) => r * 100 + c));
  const exact = findCombos(b).some(g => g.length === shape.length && (() => {
    const r0 = fixed ? 0 : Math.min(...g.map(i => i / COLS | 0)), c0 = fixed ? 0 : Math.min(...g.map(i => i % COLS));
    return g.every(i => key.has(((i / COLS | 0) - r0) * 100 + (i % COLS - c0)));
  })());
  return { best, exact };
}

// pairsWeight, stepCost: score weights, tuned offline with sim.mjs (P29).
export function solve(board, { maxSteps = 20, beam = 600, diagonal = false, clearAll = null, shape = null, shapeFixed = false, bonusFn = null, start = null, end = null, maxCombos = 0, noRevisit = false, blocked = [], pairsWeight = 3, stepCost = 1 } = {}) {
  const dirs = diagonal ? DIRS8 : DIRS4;
  const total = clearAll ? board.filter(x => x === clearAll).length : 0;
  const score = (b, steps) => {
    const e = evaluate(b);
    let bonus = 0;
    if (clearAll && total) {
      const cleared = findCombos(b).flat().filter(i => b[i] === clearAll).length;
      bonus = cleared === total ? 100000 : cleared * 3000;   // all-or-nothing, with a hint toward it
    }
    if (bonusFn) bonus += bonusFn(b, e);
    if (shape) { const h = shapeHint(b, shape, shapeFixed); bonus += h.exact ? 200000 : h.best * h.best * 2000; }
    // maxCombos: count combos only up to the cap and charge a little for each one over it (animation time, P22).
    const c = maxCombos ? Math.min(e.combos, maxCombos) - Math.max(0, e.combos - maxCombos) * 0.2 : e.combos;
    return { e, s: bonus + c * (shape ? 100 : 1000) + pairs(b) * pairsWeight - steps * stepCost };
  };
  let best = { path: [], ...evaluate(board), s: -Infinity };
  let layer = [];
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
    if (board[r * COLS + c] === '?' || blocked.includes(r * COLS + c)) continue;
    if (start && (r !== start[0] || c !== start[1])) continue;
    layer.push({ b: board, path: [[r, c]], s: 0 });
  }
  for (let step = 1; step <= maxSteps && layer.length; step++) {
    const next = new Map();
    for (const st of layer) {
      const [r, c] = st.path.at(-1);
      const prev = st.path.at(-2);
      for (const [dr, dc] of dirs) {
        const rr = r + dr, cc = c + dc;
        if (rr < 0 || rr >= ROWS || cc < 0 || cc >= COLS) continue;
        if (prev && prev[0] === rr && prev[1] === cc) continue;   // stepping straight back undoes the last swap
        if (noRevisit && st.path.some(p => p[0] === rr && p[1] === cc)) continue;   // 黏腐之軌: a touched orb ends the drag (P48)
        const i = r * COLS + c, j = rr * COLS + cc;
        if (board[j] === '?' || blocked.includes(j)) continue;                              // blocked: an orb that ends the drag (P52)                              // unknown cell: do not move through it
        const b = [...st.b];
        [b[i], b[j]] = [b[j], b[i]];
        const key = b.join('') + j;
        const { e, s } = score(b, step);
        const cand = { b, path: [...st.path, [rr, cc]], s };
        const old = next.get(key);
        if (!old || old.s < s) next.set(key, cand);
        if (s > best.s && (!end || (rr === end[0] && cc === end[1]))) best = { path: cand.path, ...e, s };
      }
    }
    layer = [...next.values()].sort((a, b) => b.s - a.s).slice(0, beam);
  }
  return { path: best.path, combos: best.combos, firstWave: best.firstWave, waves: best.waves, steps: Math.max(0, best.path.length - 1) };
}

// Cell centres in screen pixels. geom = { x, y, cell } (board top-left and cell size, physical pixels).
export const cellCenter = ([r, c], geom) => [Math.round(geom.x + (c + 0.5) * geom.cell), Math.round(geom.y + (r + 0.5) * geom.cell)];
