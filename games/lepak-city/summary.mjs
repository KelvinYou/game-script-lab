// Summarises runlog.jsonl per day so a fix can be judged by its effect on incidents.
// usage: node summary.mjs [path/to/runlog.jsonl]
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const MOVES = new Set(['walk', 'drive', 'grob']);
const hpNow = hp => +String(hp ?? '').split('/')[0] || null;

export function parseRunlog(text) {
  return text.split('\n').filter(Boolean).flatMap(l => { try { return [JSON.parse(l)]; } catch { return []; } });
}

export function summarize(records) {
  const days = new Map();
  let prev = null;
  for (const r of records) {
    if (!r.t) continue;
    const day = r.t.slice(0, 10);
    const d = days.get(day) ?? { day, calls: 0, moves: 0, incidents: 0, incidentTypes: {}, hpLost: 0, rmNet: 0, quests: new Set(), _first: null, _last: null };
    days.set(day, d);
    d.calls++;
    if (MOVES.has(r.cmd)) d.moves++;
    const inc = Array.isArray(r.incident) ? r.incident : [];
    if (inc.length) d.incidents++;
    for (const t of inc) d.incidentTypes[t] = (d.incidentTypes[t] || 0) + 1;
    const a = r.after;
    if (a) {
      if (a.q?.cur) d.quests.add(a.q.cur);
      if (prev?.after && prev.t.slice(0, 10) === day) {
        const dh = hpNow(a.hp) - hpNow(prev.after.hp);
        if (Number.isFinite(dh) && dh < 0) d.hpLost -= dh;
      }
      if (typeof a.rm === 'number') { d._first ??= a.rm; d._last = a.rm; }
      prev = r;
    }
  }
  return [...days.values()].map(d => ({
    day: d.day, calls: d.calls, moves: d.moves, incidents: d.incidents, incidentTypes: d.incidentTypes,
    incidentsPer10Moves: d.moves ? +(d.incidents / d.moves * 10).toFixed(2) : null,
    hpLost: d.hpLost, rmNet: d._first == null ? 0 : +(d._last - d._first).toFixed(2), questsSeen: d.quests.size,
  }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'runlog.jsonl');
  if (!existsSync(file)) { console.error(`No runlog at ${file}. Pass a path, or run an action first.`); process.exit(1); }
  const rows = summarize(parseRunlog(readFileSync(file, 'utf8')));
  console.table(rows.map(({ incidentTypes, ...r }) => ({ ...r, types: Object.entries(incidentTypes).map(([k, v]) => `${k}×${v}`).join('; ') })));
}
