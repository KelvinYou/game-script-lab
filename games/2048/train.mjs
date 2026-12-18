import { DIRS, move, evaluate, spawnFromRoll, initialRows, maxTile } from './engine.mjs';
import { makeRng } from './strategy.mjs';

function selectFrontier(candidates, width, diversity) {
  const ranked = [...candidates.values()].sort((a, b) => b.priority - a.priority || b.score - a.score);
  if (!diversity || ranked.length <= width) return ranked.slice(0, width);
  const frontier = [];
  const groups = new Map();
  const deferred = [];
  for (const node of ranked) {
    // Keep alternatives with the same large tiles from crowding out every other layout.
    const pattern = node.rows.map((row) => {
      let large = 0;
      for (let shift = 0; shift < 20; shift += 5) {
        const rank = (row >> shift) & 31;
        if (rank >= 9) large |= rank << shift;
      }
      return large;
    }).join(',');
    const count = groups.get(pattern) ?? 0;
    if (count >= diversity) {
      deferred.push(node);
      continue;
    }
    groups.set(pattern, count + 1);
    frontier.push(node);
    if (frontier.length === width) return frontier;
  }
  return frontier.concat(deferred.slice(0, width - frontier.length));
}

/** Explore alternate legal moves at each turn of a reproducibly seeded game. */
export function trainGame({ seed, width, maxMoves, prefix = [], diversity = 0, onProgress }) {
  const rng = makeRng(seed);
  let start = { rows: initialRows(rng), score: 0 };
  for (const dir of prefix) {
    const slide = move(start.rows, dir);
    if (!slide.moved) throw new Error('Illegal move in training prefix');
    start = {
      rows: spawnFromRoll(slide.rows, rng(), rng()), score: start.score + slide.score,
      parent: start, dir,
    };
  }
  let frontier = [start];
  let best = start;
  let branches = 0;
  for (let turns = prefix.length + 1; turns <= maxMoves; turns++) {
    // Each successful move consumes the same two rolls, regardless of direction.
    const position = rng(), value = rng();
    const candidates = new Map();
    for (const parent of frontier) {
      for (const dir of DIRS) {
        const next = move(parent.rows, dir);
        if (!next.moved) continue;
        branches++;
        const rows = spawnFromRoll(next.rows, position, value);
        const score = parent.score + next.score;
        const key = rows.join(',');
        const prior = candidates.get(key);
        if (prior && prior.score >= score) continue;
        const node = { rows, score, dir, parent, priority: evaluate(rows) };
        candidates.set(key, node);
        if (score >= best.score) best = node;
      }
    }
    if (!candidates.size) break;
    frontier = selectFrontier(candidates, width, diversity);
    if (turns % 5000 === 0) onProgress?.({ seed, turns, score: best.score, maxTile: maxTile(best.rows) });
  }
  const path = [];
  for (let node = best; node.parent; node = node.parent) path.push(node);
  return { seed, score: best.score, maxTile: maxTile(best.rows), branches, path: path.reverse() };
}
