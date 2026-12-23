// Beam search over action sequences for any deterministic simulator.
// expand(state, action) returns { state, score (higher is better), key (states sharing a key
// compete for one slot), done } or null to prune. Returns the first finished action list.
export function beamSearch({ start, actions, expand, width = 200, maxDepth = 1e5 }) {
  let nodes = [{ state: start, path: null }];
  const unwind = (p) => { const out = []; for (; p; p = p.prev) out.push(p.a); return out.reverse(); };
  for (let depth = 0; depth < maxDepth; depth++) {
    const cells = new Map();
    let finished = null;
    for (const n of nodes) {
      for (let a = 0; a < actions.length; a++) {
        const r = expand(n.state, actions[a]);
        if (!r) continue;
        const path = { a, prev: n.path };
        if (r.done) { if (!finished || r.score > finished.score) finished = { ...r, path }; continue; }
        const old = cells.get(r.key);
        if (!old || r.score > old.score) cells.set(r.key, { state: r.state, score: r.score, path });
      }
    }
    if (finished) return { state: finished.state, actions: unwind(finished.path) };
    nodes = [...cells.values()].sort((x, y) => y.score - x.score).slice(0, width);
    if (!nodes.length) break;
  }
  throw new Error('beam search did not finish');
}
