import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../games/tower-of-saviors/snap.mjs';

test('classify maps measured orb colours (MI 9, 2026-12-17) to orb letters', () => {
  assert.equal(classify([211, 64, 140]), 'H');
  assert.equal(classify([181, 34, 199]), 'D');
  assert.equal(classify([192, 36, 11]), 'F');
  assert.equal(classify([40, 170, 60]), 'E');
  assert.equal(classify([40, 120, 220]), 'W');
  assert.equal(classify([230, 190, 40]), 'L');
});

test('classify returns ? for dark or grey patches', () => {
  assert.equal(classify([20, 20, 20]), '?');
  assert.equal(classify([128, 128, 128]), '?');
});

// P28: pale hearts read as fire; dimmed boards (wave transition) read as wrong colours.
import { classify as classify28, readBoard as readBoard28 } from '../games/tower-of-saviors/snap.mjs';
import { scoreBoard } from '../games/tower-of-saviors/replay.mjs';

test('pale pink heart is H, saturated red is still F', () => {
  assert.equal(classify28([240, 166, 180]), 'H');   // h≈347 s≈0.31 v≈0.94, measured on 1797488199525
  assert.equal(classify28([230, 60, 30]), 'F');
  assert.equal(classify28([225, 186, 186]), 'H');   // near-white glowing heart, s≈0.18
});

test('a dimmed board reads as unreadable', () => {
  const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([80, 30, 25, 255], i * 4);   // dark red everywhere: v≈0.31
  assert.equal(readBoard28({ w, h, px }), '?'.repeat(30));
  for (let i = 0; i < w * h; i++) px.set([230, 60, 30, 255], i * 4);
  assert.equal(readBoard28({ w, h, px }), 'F'.repeat(30));
});

test('scoreBoard counts wrong colours apart from unknown cells and skips hidden labels', () => {
  assert.deepEqual(scoreBoard('FFH?', 'FW?H'), { cells: 3, right: 1, wrong: 1, unknown: 1 });
  assert.deepEqual(scoreBoard('?'.repeat(30), 'F'.repeat(30), true), { cells: 30, right: 0, wrong: 0, unknown: 30 });
});

test('monochrome orbs are read by symbol shape (P40)', async () => {
  const { readFileSync } = await import('node:fs');
  const { decodePng } = await import('../games/tower-of-saviors/screen.mjs');
  const { readBoard } = await import('../games/tower-of-saviors/snap.mjs');
  const f = decodePng(readFileSync(new URL('../fixtures/tos-gray-board.png', import.meta.url)));
  assert.equal(readBoard(f, { x: 0, y: 0, cell: 180 }), 'WFLEDWLFFDHEEDWLDHFEHLHFDHHEHD');
});
