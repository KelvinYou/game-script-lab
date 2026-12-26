// Our own health from the player list at the right edge. The ring around each portrait is drawn as far as health is left:
// ours is yellow, the others' are red, so no player name is needed.
const ROWS = 8, CX = 2284, CY = k => Math.round(165 + 80.3 * k), STEPS = 72;
export const HEALTH_LABEL = k => [2170, CY(k) + 4, 74, 34];

// Share of the ring that is yellow or red, per row.
export function rings({ w, px }) {
  return [...Array(ROWS).keys()].map(k => {
    let own = 0, other = 0;
    for (let s = 0; s < STEPS; s++) {
      const a = s * 2 * Math.PI / STEPS;
      let y = false, r = false;
      for (let d = 30; d <= 35; d++) {
        const p = (Math.round(CY(k) + d * Math.sin(a)) * w + Math.round(CX + d * Math.cos(a))) * 4, [R, G, B] = [px[p], px[p + 1], px[p + 2]];
        if (R > 190 && G > 135 && G < 205 && B < 90) y = true;
        if (R > 180 && G < 90 && B < 90) r = true;
      }
      if (y && !r) own++; else if (r) other++;
    }
    return { row: k, own: own / STEPS, other: other / STEPS };
  });
}
// Ring share against the printed number on 70 saved frames: the ring is not linear, so it only checks the number.
const CURVE = [[0, 0], [0.04, 10], [0.13, 20], [0.31, 36], [0.36, 51], [0.46, 66], [0.65, 77], [0.75, 83], [0.85, 100]];
export function healthOf(share) {
  const i = Math.max(1, CURVE.findIndex(([s]) => s >= share)), [a, x] = CURVE[i - 1], [b, y] = CURVE[i];
  return share >= 0.85 ? 100 : x + (y - x) * (share - a) / (b - a);
}
// Our row: some yellow and no red (a win streak's flames put yellow on red rings too).
export function ownRow(list) {
  const mine = list.filter(r => r.own > 0 && r.other === 0);
  // With the list hidden or a dialog over it the other rings are gone too: say nothing then.
  return mine.length === 1 && list.some(r => r.other > 0) ? mine[0] : null;
}
// Health now, or null. `read(rect, cut)` returns the printed digits. A number that does not fit the ring is a misread.
export function readHealth(frame, read) {
  const me = ownRow(rings(frame));
  if (!me) return null;
  const guess = healthOf(me.own);
  for (const cut of [150, 190]) {
    const text = read(HEALTH_LABEL(me.row), cut), n = /^\d{1,3}$/.test(text) ? Number(text) : 0;
    if (n >= 1 && Math.abs(n - guess) <= 15) return n;
  }
  return Math.max(1, Math.round(guess));
}
