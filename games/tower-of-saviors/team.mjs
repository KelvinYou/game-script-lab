// Team attributes from the battle screen (P27): every card in the team row has a coloured stripe down its left edge.
// Only members whose attribute is cleared attack, so the solver should clear each team colour at least once.
// Measured on 13 saved battle frames (2026-12-17): median stripe hue 93–94 wood, 208 water, 281 dark, 13–27 and
// 349–350 fire; an empty slot has no saturated pixels at all. Light was not in any saved team: its 35–75 band is the
// usual yellow, not yet seen.
import { pixel } from './screen.mjs';
import { toHsv } from './snap.mjs';
import { findCombos } from './solve.mjs';

export const TEAM_ROW = { x: 14, w: 12, y0: 980, y1: 1100, slot: 180 };
const MIN_PIXELS = 30;

export function stripeColor(hue) {
  if (hue >= 330 || hue < 35) return 'F';
  if (hue < 75) return 'L';
  if (hue < 165) return 'E';
  if (hue < 255) return 'W';
  return 'D';
}

// Six characters, slot by slot ('.' = empty slot or unreadable).
export function readTeam(f, g = TEAM_ROW) {
  if (!f?.px || f.w < 6 * g.slot || f.h <= g.y1) return '......';   // not a full-size frame (tests, cropped shots)
  let out = '';
  for (let i = 0; i < 6; i++) {
    const hs = [];
    for (let x = i * g.slot + g.x; x <= i * g.slot + g.x + g.w; x += 2)
      for (let y = g.y0; y <= g.y1; y += 4) { const h = toHsv(pixel(f, x, y)); if (h.s > 0.6 && h.v > 0.45) hs.push(h.h); }
    hs.sort((a, b) => a - b);
    out += hs.length >= MIN_PIXELS ? stripeColor(hs[hs.length >> 1]) : '.';
  }
  return out;
}

// Distinct attack colours of a team string.
export const teamColors = team => [...new Set(team.replace(/[^WFELD]/g, ''))].join('');

// Solver bonus: `weight` for each team colour cleared in the first wave. Off by default: in sim.mjs (P29) any weight
// lowered modelled damage (600: −4.5 %, 2500: −9 % over 100 boards), because it trades combos for coverage. Use it
// (battleLoop deps.teamWeight) for a leader skill that needs particular colours cleared.
export const ATTR_WEIGHT = 600;
export function teamBonus(colors, weight = ATTR_WEIGHT) {
  if (!colors || colors.length < 1) return null;
  return b => {
    const hit = new Set(findCombos(b).map(g => b[g[0]]));
    let n = 0; for (const c of colors) if (hit.has(c)) n++;
    return n * weight;
  };
}
