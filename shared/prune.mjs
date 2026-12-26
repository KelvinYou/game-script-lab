// Keep the newest run folders of screenshots and delete the rest. Folder names are ISO times, so name order is age order.
import { readdirSync, rmSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export function pruneRuns(dir, keep = 5) {
  if (!existsSync(dir)) return [];
  const runs = readdirSync(dir, { withFileTypes: true }).filter(e => e.isDirectory() && /^\d{4}-\d{2}-\d{2}T/.test(e.name)).map(e => e.name).sort();
  const old = runs.slice(0, Math.max(0, runs.length - keep));
  for (const name of old) rmSync(join(dir, name), { recursive: true, force: true });
  return old;
}

// Loose debug shots (`look`, `shot`) next to the run folders: keep the newest by modification time.
export function pruneShots(dir, keep = 10) {
  if (!existsSync(dir)) return [];
  const shots = readdirSync(dir).filter(f => f.endsWith('.png')).sort((a, b) => statSync(join(dir, a)).mtimeMs - statSync(join(dir, b)).mtimeMs);
  const old = shots.slice(0, Math.max(0, shots.length - keep));
  for (const f of old) rmSync(join(dir, f), { force: true });
  return old;
}
