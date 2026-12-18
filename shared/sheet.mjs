// Many saved frames → one small contact sheet, so the agent reads one image instead of one per frame.
// Every image an agent reads stays in its context for the rest of the session and is re-read on each later
// step (personal-os agent_cost: 48 separate stop-frame reads in one ToS session). Read text first, then this.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// ffmpeg concat list + arguments: scale every frame to `width`, tile row by row, `cols` per row.
export function sheetArgs(files, out, { width = 200, cols = 6 } = {}) {
  if (!files.length) throw new Error('contact sheet needs at least one frame');
  const rows = Math.ceil(files.length / cols);
  const list = files.map(f => `file '${f.replaceAll("'", "'\\''")}'\nduration 1`).join('\n') + '\n';
  const args = ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', '<list>',
    '-vf', `scale=${width}:-2,tile=${Math.min(cols, files.length)}x${rows}:padding=4:color=white`,
    '-frames:v', '1', out];
  return { list, args, cols, rows };
}

// Writes `out` and returns it. Order is row-major, the same as `files`, so a printed legend can number them.
export function contactSheet(files, out, opts = {}) {
  const { list, args } = sheetArgs(files, out, opts);
  const dir = mkdtempSync(join(tmpdir(), 'sheet-'));
  try {
    const listFile = join(dir, 'list.txt');
    writeFileSync(listFile, list);
    execFileSync('ffmpeg', args.map(a => (a === '<list>' ? listFile : a)), { timeout: 60_000, stdio: ['ignore', 'ignore', 'pipe'] });
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The readable words in noisy OCR text: lines with 2+ distinct CJK characters or a 4+ letter word, deduplicated.
export function ocrKeywords(text = '', max = 8) {
  const keep = [];
  for (const line of String(text).split('\n').map(l => l.trim())) {
    const cjk = new Set(line.match(/[\u3400-\u9fff]/g) ?? []);
    if ((cjk.size >= 2 || /\b[A-Za-z]{4,}\b/.test(line)) && !keep.includes(line)) keep.push(line);
    if (keep.length >= max) break;
  }
  return keep;
}
