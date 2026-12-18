// Pure 2048 engine for the bot's own simulation. Rows pack four 5-bit
// exponents, with the leftmost cell in the low bits. Tile 2 = exponent 1.
const SUM_POWER = 3.5, SUM_WEIGHT = 11, MONO_POWER = 4, MONO_WEIGHT = 47;
const MERGES_WEIGHT = 700, EMPTY_WEIGHT = 270, LOST_PENALTY = 200000;

export const DIRS = ['left', 'right', 'up', 'down'];
const ROW_COUNT = 1 << 20;
const LEFT = new Uint32Array(ROW_COUNT), RIGHT = new Uint32Array(ROW_COUNT);
const SCORE_L = new Int32Array(ROW_COUNT), SCORE_R = new Int32Array(ROW_COUNT);
const HEUR = new Float64Array(ROW_COUNT);
const EMPTY_MASK = new Uint8Array(ROW_COUNT), EMPTY_COUNT = new Uint8Array(ROW_COUNT);
const WIDE = (16 << 15) | (16 << 10) | (16 << 5) | 16;

const unpack = (row) => [row & 31, (row >> 5) & 31, (row >> 10) & 31, row >> 15];
const pack = (c) => c[0] | (c[1] << 5) | (c[2] << 10) | (c[3] << 15);

function slideLeft(cells) {
  const tiles = cells.filter(Boolean), out = [];
  let score = 0;
  for (let i = 0; i < tiles.length; i++) {
    if (tiles[i] === tiles[i + 1]) { out.push(tiles[i] + 1); score += 2 ** (tiles[i] + 1); i++; }
    else out.push(tiles[i]);
  }
  while (out.length < 4) out.push(0);
  return { cells: out, score };
}

function heuristic(c) {
  let sum = 0, empty = 0, merges = 0, prev = 0, counter = 0;
  for (const rank of c) {
    sum += rank ** SUM_POWER;
    if (!rank) { empty++; continue; }
    if (prev === rank) counter++;
    else if (counter) { merges += 1 + counter; counter = 0; }
    prev = rank;
  }
  if (counter) merges += 1 + counter;
  let monL = 0, monR = 0;
  for (let i = 1; i < 4; i++) {
    if (c[i - 1] > c[i]) monL += c[i - 1] ** MONO_POWER - c[i] ** MONO_POWER;
    else monR += c[i] ** MONO_POWER - c[i - 1] ** MONO_POWER;
  }
  return LOST_PENALTY + EMPTY_WEIGHT * empty + MERGES_WEIGHT * merges
    - MONO_WEIGHT * Math.min(monL, monR) - SUM_WEIGHT * sum;
}

function fillRow(row) {
  const cells = unpack(row);
  const left = slideLeft(cells);
  const right = slideLeft(cells.slice().reverse());
  LEFT[row] = pack(left.cells);
  SCORE_L[row] = left.score;
  RIGHT[row] = pack(right.cells.reverse());
  SCORE_R[row] = right.score;
  HEUR[row] = heuristic(cells);
  for (let c = 0; c < 4; c++) {
    if (cells[c]) continue;
    EMPTY_MASK[row] |= 1 << c;
    EMPTY_COUNT[row]++;
  }
}

for (let row = 0; row < ROW_COUNT; row++) {
  if (!(row & WIDE)) fillRow(row);
}

export function transpose([a, b, c, d]) {
  return [
    (a & 31) | ((b & 31) << 5) | ((c & 31) << 10) | ((d & 31) << 15),
    ((a >> 5) & 31) | (b & (31 << 5)) | ((c & (31 << 5)) << 5) | ((d & (31 << 5)) << 10),
    ((a >> 10) & 31) | ((b >> 5) & (31 << 5)) | (c & (31 << 10)) | ((d & (31 << 10)) << 5),
    (a >> 15) | ((b >> 10) & (31 << 5)) | ((c >> 5) & (31 << 10)) | (d & (31 << 15)),
  ];
}

/** Slide in a direction. Returns { rows, score, moved } without spawning a tile. */
export function move(b, dir) {
  const horiz = dir === 'left' || dir === 'right';
  const src = horiz ? b : transpose(b);
  const table = dir === 'left' || dir === 'up' ? LEFT : RIGHT;
  const scores = dir === 'left' || dir === 'up' ? SCORE_L : SCORE_R;
  let score = 0;
  const out = src.map((row) => {
    if (row && !LEFT[row]) fillRow(row);
    score += scores[row];
    return table[row];
  });
  const rows = horiz ? out : transpose(out);
  return { rows, score, moved: rows.some((r, i) => r !== b[i]) };
}

export function evaluate(b) {
  const t = transpose(b);
  return evaluateRows(b) + evaluateRows(t);
}

function evaluateRows([a, b, c, d]) {
  if ((a | b | c | d) & WIDE) {
    for (const row of [a, b, c, d]) if (row && !LEFT[row]) fillRow(row);
  }
  return HEUR[a] + HEUR[b] + HEUR[c] + HEUR[d];
}

/** Spawn using the same two rolls and row-major order as the seeded page. */
export function spawnFromRoll(rows, position, value) {
  const [a, b, c, d] = rows;
  if ((a | b | c | d) & WIDE) {
    for (const row of rows) if (row && !LEFT[row]) fillRow(row);
  }
  const count = EMPTY_COUNT[a] + EMPTY_COUNT[b] + EMPTY_COUNT[c] + EMPTY_COUNT[d];
  if (!count) return rows;
  let cells = EMPTY_MASK[a] | (EMPTY_MASK[b] << 4) | (EMPTY_MASK[c] << 8) | (EMPTY_MASK[d] << 12);
  for (let remaining = Math.floor(position * count); remaining > 0; remaining--) cells &= cells - 1;
  const cell = 31 - Math.clz32(cells & -cells);
  return place(rows, cell >> 2, cell & 3, value < 0.9 ? 1 : 2);
}

export function initialRows(rng) {
  const first = spawnFromRoll([0, 0, 0, 0], rng(), rng());
  return spawnFromRoll(first, rng(), rng());
}

export function emptyCells(b) {
  const out = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!((b[r] >> (5 * c)) & 31)) out.push([r, c]);
  return out;
}

export function place(b, r, c, exp) {
  const o = b.slice();
  o[r] |= exp << (5 * c);
  return o;
}

export const legalMoves = (b) => DIRS.filter((d) => move(b, d).moved);
export const isOver = (b) => legalMoves(b).length === 0;

/** grid[row][col] of tile values (0 = empty) -> rows. */
export function fromGrid(grid) {
  return grid.map((row) => pack(row.map((v) => (v ? Math.log2(v) : 0))));
}
export function toGrid(b) {
  return b.map((row) => unpack(row).map((e) => (e ? 2 ** e : 0)));
}
export const maxTile = (b) => Math.max(...toGrid(b).flat());
