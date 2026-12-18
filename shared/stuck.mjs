// Generic "nothing is changing" detector. Feed it one observation per step; it says when the same
// observation key has repeated `limit` times in a row (borrowed from GamingAgent's
// max_unchanged_steps_for_termination). Games choose the key: a game clock, a board string, a dhash.
//   const stuck = stuckDetector({ limit: 10, key: s => s.now });
//   if (stuck.push(obs).stuck) stop('stuck');
// For fuzzy keys (image hashes) pass `same(a, b)`, e.g. (a, b) => hamming(a, b) <= 4.
export function stuckDetector({ limit = 10, key = (o) => JSON.stringify(o), same = (a, b) => a === b } = {}) {
  if (!Number.isInteger(limit) || limit < 1) throw new Error('stuckDetector needs limit >= 1');
  let last, seen = false, repeats = 0;
  return {
    push(obs) {
      const k = key(obs);
      repeats = seen && same(last, k) ? repeats + 1 : 0;
      last = k; seen = true;
      return { stuck: repeats >= limit, repeats };
    },
    reset() { seen = false; repeats = 0; last = undefined; },
    get repeats() { return repeats; },
  };
}
