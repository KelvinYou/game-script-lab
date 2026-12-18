import test from 'node:test';
import assert from 'node:assert/strict';
import { enemyHp, waveChanged, noDamage, enemyCenters, waitSettled, battleLoop, teamHp } from '../games/tower-of-saviors/battle.mjs';

// Synthetic 1080x2340 RGBA frame, grey background.
function frame(fill = [90, 90, 90]) {
  const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([...fill, 255], i * 4);
  return { w, h, px };
}
const paint = (f, x0, y0, w, h, rgb) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f.px.set([...rgb, 255], (y * f.w + x) * 4);
};
// A bar as on the MI 9: dark frame, flat green fill from x0, 8 px tall.
const bar = (f, x0, len, y = 898) => { paint(f, x0 - 6, y - 2, len + 12, 12, [10, 10, 10]); paint(f, x0, y, len, 8, [49, 210, 49]); };

test('enemyHp finds bars and their slots', () => {
  const f = frame();
  bar(f, 114, 245); bar(f, 418, 120); bar(f, 722, 245);
  const e = enemyHp(f);
  assert.equal(e.bars.length, 3);
  assert.equal(e.px, 245 + 120 + 245);
  assert.deepEqual(e.bars.map(b => b.x0), [114, 418, 722]);
});

test('enemyHp ignores art that crosses the band (too tall, too thin, or pale)', () => {
  const f = frame();
  paint(f, 300, 850, 100, 60, [230, 120, 20]);   // enemy art: same colour but far taller than a bar
  paint(f, 450, 880, 120, 3, [40, 220, 220]);    // glare streak: thinner than a bar
  paint(f, 600, 894, 200, 8, [180, 186, 107]);   // pale background band
  assert.equal(enemyHp(f).px, 0);
});

test('waveChanged: new slot or HP jump; deaths are not a new wave', () => {
  const a = { px: 600, bars: [{ x0: 114, len: 245 }, { x0: 418, len: 245 }, { x0: 722, len: 110 }] };
  const dead = { px: 490, bars: [{ x0: 114, len: 245 }, { x0: 418, len: 245 }] };
  const next = { px: 681, bars: [{ x0: 200, len: 681 }] };
  assert.equal(waveChanged(a, dead), false);
  assert.equal(waveChanged(dead, next), true);
  assert.equal(noDamage(a, { ...a, px: 598 }), true);
  assert.equal(noDamage(a, dead), false);
  assert.deepEqual(enemyCenters(a), [237, 541, 777]);
});

test('teamHp reads the fill fraction and null when the bar is covered', () => {
  const f = frame([8, 8, 8]);
  paint(f, 100, 1205, 465, 20, [255, 105, 90]);
  assert.equal(teamHp(f), 0.5);
  assert.equal(teamHp(frame([25, 24, 120])), null);
});

const fakeClock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };

test('waitSettled returns after two identical polls and times out when the board never reads', async () => {
  const seq = ['?'.repeat(30), 'A'.repeat(30), 'B'.repeat(30), 'B'.repeat(30)];
  const c = fakeClock();
  let i = 0;
  const r = await waitSettled({ capture: () => seq[Math.min(i++, seq.length - 1)], read: f => f, hp: () => ({ px: 100, bars: [] }), ...c });
  assert.equal(r.board, 'B'.repeat(30));
  assert.equal(r.polls, 4);
  const gone = await waitSettled({ capture: () => '?'.repeat(30), read: f => f, hp: () => ({ px: 0, bars: [] }), timeoutMs: 2000, ...c });
  assert.equal(gone.board, null);
});

test('battleLoop: reads rules once per wave, logs damage per turn, stops when the board is gone', async () => {
  const B1 = 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF', B2 = 'FEWFEWDHLDHLEWFEWFLDHLDHWFEWFE';
  // capture() returns a state object; read/hp take what they need from it.
  const states = [
    { b: B1, hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } },
    { b: B2, hp: { px: 300, bars: [{ x0: 200, y: 898, len: 300 }] } },   // after turn 1
    { b: B1, hp: { px: 681, bars: [{ x0: 114, y: 898, len: 681 }] } },   // after turn 2: wave 2 (new slot)
    { b: null },                                                          // after turn 3: battle over
  ];
  let k = 0, ruleReads = 0;
  const logs = [];
  const c = fakeClock();
  const r = await battleLoop({
    capture: () => states[k], read: s => s.b ?? '?'.repeat(30), hp: s => s.hp, team: () => 0.9, ...c,
    touch: { drag: async pts => { k++; return { samples: pts.length, ms: 1 }; } },
    readRules: async () => { ruleReads++; return { rules: { clear: [], avoid: [], minCombos: 0, plus: false, attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, unknown: [] } }; },
    satisfied: () => true, buildBonus: () => () => 0, log: rec => logs.push(rec),
  }, { maxSteps: 6 });
  assert.match(r.stop, /board gone/);
  assert.equal(r.turns, 3);
  assert.equal(ruleReads, 2);                              // wave 1 and wave 2
  assert.deepEqual(logs.map(l => l.wave), [1, 1, 2]);
  assert.equal(logs[0].enemy.dmgPct, 50);
  assert.equal(logs[1].enemy.dmgPct, null);                // wave changed: no damage figure
  assert.ok(logs.every(l => l.ms.solveMs >= 0 && 'dragMs' in l.ms && 'waitMs' in l.ms));
});

test('battleLoop stops for a human on start/end or shape rules without dragging', async () => {
  let dragged = false;
  const c = fakeClock();
  const r = await battleLoop({
    capture: () => 0, read: () => 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF', hp: () => ({ px: 600, bars: [{ x0: 200, y: 898, len: 600 }] }), team: () => 1, ...c,
    touch: { drag: async () => { dragged = true; return {}; } },
    readRules: async () => ({ rules: { clear: [], avoid: [], minCombos: 0, plus: false, attrs: 0, startEnd: true, shape: false, ignore: false, accum: null, unknown: [] } }),
    startEndCells: () => null,   // no vortex found on this frame
    satisfied: () => true, buildBonus: () => () => 0, log: () => {},
  });
  assert.match(r.stop, /start\/end/);
  assert.equal(dragged, false);
});

test('unreadable bars (px 0) never count as a turn without damage', () => {
  assert.equal(noDamage({ px: 0, bars: [] }, { px: 0, bars: [] }), false);
});

test('a board with up to 6 unreadable orbs (one fogged column) is still readable; 7 is not', async () => {
  const { readable } = await import('../games/tower-of-saviors/battle.mjs');
  assert.equal(readable('W'.repeat(24) + '??????'), true);
  assert.equal(readable('W'.repeat(23) + '???????'), false);
});

test('waitSettled accepts a steady board while the enemy bar reading jitters', async () => {
  const c = fakeClock();
  let n = 0;
  const r = await waitSettled({ capture: () => 0, read: () => 'W'.repeat(30), hp: () => ({ px: 300 + (n++ % 2) * 40, bars: [] }), ...c });
  assert.equal(r.board, 'W'.repeat(30));
  assert.ok(r.ms < 5000, `settled in ${r.ms} ms`);
});
