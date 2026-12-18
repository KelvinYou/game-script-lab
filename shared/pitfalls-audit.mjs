// Lists how each pitfall is enforced, for every game. Exit 1 if any entry has no tagged "Enforced by:" line.
// usage: node shared/pitfalls-audit.mjs [path/to/PITFALLS.md ...]   (default: games/*/PITFALLS.md)
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TAGS = ['code', 'test', 'text', 'note'];
const gamesDir = fileURLToPath(new URL('../games', import.meta.url));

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

export const pitfallFiles = () => readdirSync(gamesDir).map(g => join(gamesDir, g, 'PITFALLS.md')).filter(existsSync);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = process.argv.length > 2 ? process.argv.slice(2) : pitfallFiles();
  let missing = 0;
  for (const file of files) {
    const r = audit(parsePitfalls(readFileSync(file, 'utf8')));
    missing += r.missing.length;
    console.log(`${file.replace(gamesDir + '/', '')}: ${r.total} pitfalls, ` + TAGS.map(t => `${t} ${r.count[t]}`).join(', '));
    if (r.missing.length) console.log('  No tag:\n' + r.missing.map(e => `    ${e.id} ${e.title}`).join('\n'));
    if (r.debt.length) console.log('  Still partly text-only:\n' + r.debt.map(e => `    ${e.id} ${e.title}`).join('\n'));
  }
  process.exit(missing ? 1 : 0);
}
