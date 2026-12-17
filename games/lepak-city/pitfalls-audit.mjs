// Lists how each pitfall is enforced. Exit 1 if any entry has no tagged "Enforced by:" line.
// usage: node pitfalls-audit.mjs [path/to/PITFALLS.md]
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const TAGS = ['code', 'test', 'text', 'note'];

export function parsePitfalls(md) {
  return md.split(/^(?=### P\d+:)/m).filter(b => /^### P\d+:/.test(b)).map(block => {
    const id = block.match(/^### (P\d+):\s*(.*)/);
    const line = block.match(/\*\*Enforced by:\*\*\s*(.*)/);
    const tags = line ? [...new Set([...line[1].matchAll(/\[(\w+)\]/g)].map(m => m[1]).filter(t => TAGS.includes(t)))] : [];
    return { id: id[1], title: id[2].replace(/\s*\(\d{4}-.*$/, ''), tags };
  });
}

export function audit(entries) {
  const missing = entries.filter(e => !e.tags.length);
  const debt = entries.filter(e => e.tags.includes('text'));
  const count = Object.fromEntries(TAGS.map(t => [t, entries.filter(e => e.tags.includes(t)).length]));
  return { total: entries.length, count, missing, debt };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const file = process.argv[2] || join(dirname(fileURLToPath(import.meta.url)), 'PITFALLS.md');
  const r = audit(parsePitfalls(readFileSync(file, 'utf8')));
  console.log(`${r.total} pitfalls: ` + TAGS.map(t => `${t} ${r.count[t]}`).join(', '));
  if (r.missing.length) console.log('\nNo tag:\n' + r.missing.map(e => `  ${e.id} ${e.title}`).join('\n'));
  if (r.debt.length) console.log('\nStill partly text-only (rule not enforced by code or test):\n' + r.debt.map(e => `  ${e.id} ${e.title}`).join('\n'));
  process.exit(r.missing.length ? 1 : 0);
}
