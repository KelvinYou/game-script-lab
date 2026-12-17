// Solver accuracy and skyfall stats from runlog.jsonl battle records (needs afterBoard + predicted.residual).
// Residual: predicted board after clears, '.' = cell refilled by skyfall. A surviving orb that differs from the
// observed one means the solver mispredicted the clear (or a cascade came from new orbs).
import { readFileSync } from 'node:fs';
const recs = readFileSync(new URL('./runlog.jsonl', import.meta.url), 'utf8').split('\n').filter(Boolean)
  .map(l => { try { return JSON.parse(l); } catch { return null; } })
  .filter(r => r?.cmd === 'battle' && r.afterBoard && r.predicted?.residual);
let kept = 0, keptOk = 0, fresh = 0; const colors = {};
for (const r of recs) {
  [...r.predicted.residual].forEach((c, i) => {
    const a = r.afterBoard[i];
    if (c === '.') { fresh++; colors[a] = (colors[a] ?? 0) + 1; } else { kept++; if (c === a) keptOk++; }
  });
}
console.log(`turns ${recs.length}; surviving orbs matched ${keptOk}/${kept}; skyfall orbs ${fresh}`);
const tot = Object.values(colors).reduce((n, v) => n + v, 0) || 1;
console.log('skyfall colour share', Object.fromEntries(Object.entries(colors).map(([k, v]) => [k, +(v / tot).toFixed(2)])));
