// Offline replay of saved stop frames through the current classifiers (P25). No phone needed.
// Each frame in screenshots/stops is decoded back to 1080 px wide, then: battle board? else which screen rule?
// data/screen-labels.json holds the expected id per frame (a human looked at each one), so a rule change can be
// scored before it meets the phone: `node run.mjs tower-of-saviors replay [write]`.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from './screen.mjs';
import { isBattleFrame } from './battle.mjs';
import { observe, decide } from './auto.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const LABELS = join(here, 'data', 'screen-labels.json');
const STOPS = join(here, 'screenshots', 'stops');

export function classifyFrame(f, { ocr = observe } = {}) {
  if (isBattleFrame(f)) return 'battle';
  return decide(ocr(f)).id;
}

// Score predictions against labels: per-label hits, and the frames that disagree.
export function score(pred, labels) {
  const miss = [], per = {};
  let ok = 0, n = 0;
  for (const [file, want] of Object.entries(labels)) {
    if (!(file in pred)) continue;
    n++; per[want] ??= [0, 0]; per[want][1]++;
    if (pred[file] === want) { ok++; per[want][0]++; } else miss.push({ file, want, got: pred[file] });
  }
  return { ok, n, per, miss };
}

export function replay({ write = false, log = console.log } = {}) {
  const labels = existsSync(LABELS) ? JSON.parse(readFileSync(LABELS, 'utf8')) : {};
  const files = existsSync(STOPS) ? readdirSync(STOPS).filter(f => f.endsWith('.png')).sort() : [];
  const pred = {};
  for (const file of files) {
    pred[file] = classifyFrame(decodePng(readFileSync(join(STOPS, file))));
    log(`${file}  ${pred[file]}${labels[file] && labels[file] !== pred[file] ? `   (label: ${labels[file]})` : ''}`);
  }
  if (write) {   // add new frames with their predicted id; a human then corrects the file by looking at the frames
    for (const f of files) labels[f] ??= pred[f];
    writeFileSync(LABELS, JSON.stringify(Object.fromEntries(Object.entries(labels).sort()), null, 1) + '\n');
  }
  const s = score(pred, labels);
  log(`\n${s.ok}/${s.n} frames match their label; ${files.length - s.n} unlabelled`);
  for (const m of s.miss) log(`  MISS ${m.file}: want ${m.want}, got ${m.got}`);
  return s;
}

// Board recognition against hand-read boards (data/board-labels.json, P28). A wrong colour is the costly error (the
// solver plans on it); an unknown cell only narrows the search. Dim boards must come back unreadable.
export const BOARD_LABELS = join(here, 'data', 'board-labels.json');
export function scoreBoard(got, want, dim = false) {
  if (dim) return { cells: 30, right: 0, wrong: got === '?'.repeat(30) ? 0 : [...got].filter((c, i) => c !== '?' && c !== want[i]).length, unknown: [...got].filter(c => c === '?').length };
  let right = 0, wrong = 0, unknown = 0, cells = 0;
  [...want].forEach((w, i) => { if (w === '?') return; cells++; if (got[i] === '?') unknown++; else if (got[i] === w) right++; else wrong++; });
  return { cells, right, wrong, unknown };
}
export async function snapEval({ log = console.log } = {}) {
  const { readBoard } = await import('./snap.mjs');
  const labels = JSON.parse(readFileSync(BOARD_LABELS, 'utf8'));
  const tot = { cells: 0, right: 0, wrong: 0, unknown: 0 };
  for (const [file, { board, dim }] of Object.entries(labels)) {
    if (file.startsWith('_')) continue;
    const p = join(here, 'screenshots', file);
    if (!existsSync(p)) { log(`${file}  (frame not on this machine)`); continue; }
    const got = readBoard(decodePng(readFileSync(p)));
    const s = scoreBoard(got, board, dim);
    for (const k in tot) tot[k] += s[k];
    log(`${file}  ${got.match(/.{6}/g).join(' ')}  wrong ${s.wrong} unknown ${s.unknown}${dim ? ' (dim)' : ''}`);
  }
  log(`cells ${tot.cells}: right ${tot.right}, wrong ${tot.wrong}, unknown ${tot.unknown}`);
  return tot;
}
