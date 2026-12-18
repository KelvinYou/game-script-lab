import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sheetArgs, contactSheet, ocrKeywords } from '../shared/sheet.mjs';

test('sheetArgs tiles row-major and quotes paths for the concat list', () => {
  const { list, args, rows } = sheetArgs(["/a/1.png", "/a/it's.png", '/a/3.png'], '/o.png', { cols: 2, width: 100 });
  assert.equal(rows, 2);
  assert.match(list, /file '\/a\/it'\\''s\.png'/);
  assert.ok(args.includes('scale=100:-2,tile=2x2:padding=4:color=white'));
  assert.throws(() => sheetArgs([], '/o.png'));
});

test('ocrKeywords keeps readable words and drops repeated-stroke noise', () => {
  assert.deepEqual(ocrKeywords('一一\n二二\n體力值已滿\nBATTLE\nWi\n體力值已滿'), ['體力值已滿', 'BATTLE']);
});

test('contactSheet writes one image from several frames', { skip: (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return false; } catch { return 'no ffmpeg'; } })() }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'sheet-test-'));
  const frames = [1, 2, 3].map(i => {
    const f = join(dir, `f${i}.png`);
    execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=red:s=60x120`, '-frames:v', '1', f]);
    return f;
  });
  const out = contactSheet(frames, join(dir, 'sheet.png'), { width: 30, cols: 2 });
  assert.ok(existsSync(out));
});
