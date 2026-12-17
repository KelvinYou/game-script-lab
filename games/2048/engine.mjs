// Pure 2048 engine for the bot's own simulation. Rows are 16-bit ints of four
// exponent nibbles; nibble 0 is the leftmost cell. Tile 2 = exponent 1.
const SUM_POWER = 3.5, SUM_WEIGHT = 11, MONO_POWER = 4, MONO_WEIGHT = 47;
const MERGES_WEIGHT = 700, EMPTY_WEIGHT = 270, LOST_PENALTY = 200000;

export const DIRS = ['left', 'right', 'up', 'down'];
const LEFT = new Uint16Array(65536), RIGHT = new Uint16Array(65536);
const SCORE_L = new Float64Array(65536), SCORE_R = new Float64Array(65536);
const HEUR = new Float64Array(65536);

const unpack = (row) => [row & 15, (row >> 4) & 15, (row >> 8) & 15, (row >> 12) & 15];
const pack = (c) => c[0] | (c[1] << 4) | (c[2] << 8) | (c[3] << 12);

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

const reverseRow = (row) => pack(unpack(row).reverse());
for (let row = 0; row < 65536; row++) {
  const cells = unpack(row), l = slideLeft(cells);
  LEFT[row] = pack(l.cells);
  SCORE_L[row] = l.score;
  HEUR[row] = heuristic(cells);
}
for (let row = 0; row < 65536; row++) {
  const rev = reverseRow(row);
  RIGHT[row] = reverseRow(LEFT[rev]);
  SCORE_R[row] = SCORE_L[rev];
}

export function transpose(b) {
  const o = [0, 0, 0, 0];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) o[c] |= ((b[r] >> (4 * c)) & 15) << (4 * r);
  return o;
}

/** Slide in a direction. Returns { rows, score, moved } without spawning a tile. */
export function move(b, dir) {
  const horiz = dir === 'left' || dir === 'right';
  const src = horiz ? b : transpose(b);
  const table = dir === 'left' || dir === 'up' ? LEFT : RIGHT;
  const scores = dir === 'left' || dir === 'up' ? SCORE_L : SCORE_R;
  let score = 0;
  const out = src.map((row) => { score += scores[row]; return table[row]; });
  const rows = horiz ? out : transpose(out);
  return { rows, score, moved: rows.some((r, i) => r !== b[i]) };
}

export function evaluate(b) {
  const t = transpose(b);
  return HEUR[b[0]] + HEUR[b[1]] + HEUR[b[2]] + HEUR[b[3]]
    + HEUR[t[0]] + HEUR[t[1]] + HEUR[t[2]] + HEUR[t[3]];
}

export function emptyCells(b) {
  const out = [];
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) if (!((b[r] >> (4 * c)) & 15)) out.push([r, c]);
  return out;
}

export function place(b, r, c, exp) {
  const o = b.slice();
  o[r] |= exp << (4 * c);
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
