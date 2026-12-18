// Why did a turn do no damage? Classifies runlog battle turns (P26). No phone needed.
//   overlap        another battle process drove the same phone at the same time (turns interleave)
//   rule-unmet     the move did not satisfy the parsed rules, so a shield ate it (expected)
//   misplay        the next board does not keep the orbs the solver said would survive: the drag or the board read
//                  went wrong. Weak signal: skyfall cascades also move survivors (damaging turns keep 0.25–1.0), so
//                  only a ratio under 0.3 counts
//   hidden-rule    rules satisfied, move played as predicted, still nothing: a shield or defence the rules missed
//   noise          |dmgPct| <= 2: bar jitter, not a reading
// Only turns with dmgPct <= 0 are classified; dmgPct null (wave changed) and positive damage are 'ok'.
import { readFileSync } from 'node:fs';

export const loadTurns = (file = new URL('./runlog.jsonl', import.meta.url)) => readFileSync(file, 'utf8').split('\n')
  .filter(Boolean).map(l => { try { return JSON.parse(l); } catch { return null; } })
  .filter(r => r?.cmd === 'battle' && r.turn != null && r.board);

// Fraction of orbs the solver said would survive that are still in place on the next turn's board.
export function keptRatio(prev, next) {
  const res = prev?.predicted?.residual;
  if (!res || !next?.board) return null;
  let kept = 0, same = 0;
  [...res].forEach((c, i) => { if (c !== '.') { kept++; if (next.board[i] === c) same++; } });
  return kept ? same / kept : null;
}

// Runs whose turns overlap in time with another run's turns (two processes on one phone).
export function overlappingRuns(turns) {
  const span = new Map();
  for (const t of turns) {
    const ms = Date.parse(t.t), s = span.get(t.runId) ?? [ms, ms];
    span.set(t.runId, [Math.min(s[0], ms), Math.max(s[1], ms)]);
  }
  const ids = [...span.keys()], out = new Set();
  for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
    const a = span.get(ids[i]), b = span.get(ids[j]);
    if (a[0] < b[1] && b[0] < a[1]) { out.add(ids[i]); out.add(ids[j]); }
  }
  return out;
}

export function classifyTurns(turns, { misplayBelow = 0.3 } = {}) {
  const overlap = overlappingRuns(turns);
  const byRun = new Map();
  for (const t of turns) (byRun.get(t.runId) ?? byRun.set(t.runId, []).get(t.runId)).push(t);
  const out = [];
  for (const list of byRun.values()) {
    list.sort((a, b) => a.turn - b.turn);
    list.forEach((t, k) => {
      const d = t.enemy?.dmgPct;
      const kept = keptRatio(t, list[k + 1]);   // this turn's prediction against the board the next turn saw
      let why = 'ok';
      if (d != null && d <= 0) {
        if (overlap.has(t.runId)) why = 'overlap';
        else if (Math.abs(d) <= 2 && d !== 0) why = 'noise';
        else if (t.satisfied === false) why = 'rule-unmet';
        else if (kept != null && kept < misplayBelow) why = 'misplay';
        else why = 'hidden-rule';
      }
      out.push({ runId: t.runId, wave: t.wave, turn: t.turn, dmgPct: d, combos: t.predicted?.combos, satisfied: t.satisfied, kept, why, rules: t.rules });
    });
  }
  return out;
}

export function summarise(rows) {
  const count = {};
  for (const r of rows) count[r.why] = (count[r.why] ?? 0) + 1;
  return count;
}
