import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRaw, frameStats, looksBlocked } from '../games/teamfight-tactics/observe.mjs';

const raw = (w, h, fill, head = 16) => {
  const b = Buffer.alloc(head + w * h * 4);
  b.writeUInt32LE(w, 0); b.writeUInt32LE(h, 4); b.writeUInt32LE(1, 8);
  for (let i = head; i < b.length; i += 4) { b[i] = fill[0]; b[i + 1] = fill[1]; b[i + 2] = fill[2]; b[i + 3] = 255; }
  return b;
};

test('parseRaw reads 12 and 16 byte screencap headers', () => {
  for (const head of [12, 16]) {
    const f = parseRaw(raw(4, 3, [9, 9, 9], head));
    assert.equal(f.w, 4); assert.equal(f.h, 3); assert.equal(f.px.length, 48);
  }
});
test('parseRaw rejects a wrong pixel format and a truncated buffer', () => {
  const bad = raw(4, 3, [0, 0, 0]); bad.writeUInt32LE(4, 8);
  assert.throws(() => parseRaw(bad), /pixel format/);
  assert.throws(() => parseRaw(raw(4, 3, [0, 0, 0]).subarray(0, 40)), /size mismatch/);
});
test('an all-black frame is reported as blocked, a coloured one is not', () => {
  assert.equal(looksBlocked(frameStats(parseRaw(raw(40, 30, [0, 0, 0])))), true);
  const s = frameStats(parseRaw(raw(40, 30, [60, 40, 200])));
  assert.equal(looksBlocked(s), false);
  assert.ok(s.meanLuma > 50);
});
