// Enemy rule library: what each enemy's panel said, keyed by what the enemy looks like, so a repeat stage needs no
// long-press at all (P18). Entries without a recognised rule set are never cached; their text goes to unknownLog
// so the parser can be extended from real wording.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hamming } from './screen.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const DB_FILE = join(here, 'data', 'enemies.json');
export const MAX_BITS = 8;   // dhash distance that still counts as the same scene (idle animation moves a few bits)

// Human-readable list of what an enemy does to the first wave; '無技能' when its panel had no rule at all.
export function summarize(r) {
  const out = [];
  for (const c of r.clear ?? []) out.push(`全消${c}`);
  for (const c of r.avoid ?? []) out.push(`首消不可${c}`);
  if (r.minCombos) out.push(`≥${r.minCombos}連擊`);
  if (r.plus) out.push(r.plusColor ? `${r.plusColor}十字` : '十字');
  for (const o of r.minOrbs ?? []) out.push(`≥${o.n}粒${o.color}`);
  if (r.attrs) out.push(`${r.attrs}屬`);
  if (r.startEnd) out.push('起結有序');
  if (r.shape) out.push('限制形狀');
  if (r.ignore) out.push('不受傷害');
  if (r.accum) out.push(`累計${r.accum.n}粒${r.accum.color ?? ''}`);
  if (r.keep) out.push(`保留${r.keep}`);
  if (r.preStrike) out.push('攻前盾');
  if (r.unknown?.length) out.push(`未識別×${r.unknown.length}`);
  return out.length ? out : ['無技能'];
}

export function openDb(file = DB_FILE, now = () => new Date().toISOString()) {
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { version: 1, enemies: [], unknownLog: [] };
  const save = () => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 1)); };
  const nearest = hash => {
    let best = null, bits = Infinity;
    for (const e of data.enemies) { const d = hamming(e.hash, hash); if (d < bits) { bits = d; best = e; } }
    return bits <= MAX_BITS ? best : null;
  };
  return {
    data,
    lookup(hash) { return nearest(hash); },
    // Count a reuse (cache hit) so the file shows which enemies recur.
    hit(entry) { entry.seen++; entry.lastSeen = now(); save(); },
    store({ hash, text, rules }) {
      if (rules.unknown?.length) {
        if (!data.unknownLog.some(u => u.text === text.slice(0, 300))) data.unknownLog.push({ text: text.slice(0, 300), at: now() });
        save(); return null;
      }
      let e = nearest(hash);
      if (e) Object.assign(e, { rules, text: text.slice(0, 300), summary: summarize(rules), lastSeen: now(), seen: e.seen + 1 });
      else { e = { hash, rules, text: text.slice(0, 300), summary: summarize(rules), firstSeen: now(), lastSeen: now(), seen: 1 }; data.enemies.push(e); }
      save(); return e;
    },
  };
}
