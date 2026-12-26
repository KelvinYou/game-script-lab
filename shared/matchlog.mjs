// One match as a few lines of text, so an agent reviews a run without reading screenshots or the raw log.
import { readFileSync, existsSync } from 'node:fs';

// OCR reads the big 5 as S and the 1 as I or l, so those count as digits.
export const parsePlacement = t => {
  const m = String(t).match(/([1-8SIl])\s*(?:ST|ND|RD|TH)\s*PLACE/i);
  return m ? Number({ S: 5, s: 5, I: 1, l: 1 }[m[1]] ?? m[1]) : null;
};

export const readLog = file => (existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);

// Rows of the newest match: the `match` id of the last row. Rows written before ids existed are cut at the last end row.
export function lastMatch(rows) {
  const id = rows.at(-1)?.match;
  if (id) return rows.filter(r => r.match === id);
  const before = rows.slice(0, -1).findLastIndex(r => r.done || r.stop);
  return rows.slice(before + 1);
}

export function summarize(rows, slowMs = 30000) {
  const passes = rows.filter(r => r.ms != null), ms = passes.map(r => r.ms).sort((a, b) => a - b);
  const end = rows.find(r => r.done || r.stop), last = passes.at(-1);
  return {
    match: rows[0]?.match ?? null,
    end: end ? end.done ?? `stopped: ${end.stop}` : 'running',
    placement: end?.placement ?? null,
    passes: passes.length,
    lastStage: last?.stage ?? null,
    level: last?.level ?? null,
    medianMs: ms.length ? ms[ms.length >> 1] : null,
    slow: passes.filter(r => r.ms > slowMs).map(r => r.stage),
    overrun: passes.filter(r => r.overrun).map(r => `${r.stage}>${r.overrun}`),
    unread: rows.filter(r => r.unread).map(r => `after ${r.after}`),
    emptyTeam: passes.filter(r => Array.isArray(r.team) && !r.team.length).map(r => r.stage),
    crafted: passes.flatMap(r => r.crafted ?? []),
  };
}

export const formatSummary = s => Object.entries(s)
  .map(([k, v]) => `${k}: ${Array.isArray(v) ? (v.length ? v.join(', ') : '-') : v ?? '-'}`).join('\n');
