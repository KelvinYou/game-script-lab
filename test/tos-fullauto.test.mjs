import test from 'node:test';
import assert from 'node:assert/strict';
import { battleLoop, comboCap } from '../games/tower-of-saviors/battle.mjs';
import { solve, parseBoard } from '../games/tower-of-saviors/solve.mjs';

const NO_RULES = { clear: [], avoid: [], minCombos: 0, plus: false, attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, minOrbs: [], unknown: [] };
const clock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };
const BOARD = 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF';

function fight(rules, opts, { states } = {}) {
  let k = 0, drags = 0;
  const seq = states ?? [{ b: BOARD, hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } }, { b: null }];
  const logs = [];
  return battleLoop({
    capture: () => seq[Math.min(k, seq.length - 1)], read: s => s.b ?? '?'.repeat(30), hp: s => s.hp ?? { px: 0, bars: [] }, team: () => 1, ...clock(),
    touch: { drag: async () => { drags++; k++; return { samples: 1, ms: 1 }; } },
    readRules: async () => ({ rules: { ...NO_RULES, ...rules } }), startEndCells: () => null, shapeCells: () => null,
    satisfied: () => false, buildBonus: () => () => 0, log: r => logs.push(r),
  }, { maxSteps: 4, ...opts }).then(r => ({ r, drags: () => drags, logs }));
}

test('without full mode an unknown rule stops before any drag', async () => {
  const { r, drags } = await fight({ unknown: ['某種新盾'] }, {});
  assert.match(r.stop, /unknown rule/);
  assert.equal(drags(), 0);
});

test('full mode plays on through an unknown rule, a missing start/end and an unsatisfiable rule', async () => {
  const { r, drags, logs } = await fight({ unknown: ['某種新盾'], startEnd: true, minCombos: 9 }, { full: true });
  assert.match(r.stop, /board gone/);
  assert.equal(drags(), 1);
  assert.ok(logs.some(l => /unknown rule, playing on/.test(l.event ?? '')));
  assert.equal(logs.at(-1).reshuffle, true);   // no satisfying path: reshuffle instead of stopping
});

test('comboCap: fewest combos with 1.5x margin over the remaining HP, from the last damaging turn', () => {
  // last turn: 6 combos took 40% → k = 40 / (6 * 2.25); 18% left needs k·c(1+0.25(c−1)) >= 27 (5 combos give 29.6)
  assert.deepEqual(comboCap(null, { turns: [{ combos: 6, dmgPct: 40 }], remainPct: 18 }), { maxCombos: 5 });
  assert.deepEqual(comboCap(null, { turns: [{ combos: 6, dmgPct: 40 }], remainPct: 5 }), { maxCombos: 3 });
  assert.deepEqual(comboCap(null, { turns: [{ combos: 6, dmgPct: 10 }], remainPct: 90 }), {});      // cannot finish: no cap
  assert.deepEqual(comboCap(null, { turns: [], remainPct: 50 }), {});                                // no damage seen yet
  assert.deepEqual(comboCap({ ...NO_RULES, minCombos: 5 }, { turns: [{ combos: 6, dmgPct: 40 }], remainPct: 5 }), {});   // combo shield: never cap
});

test('solve with maxCombos prefers a short path that reaches the cap over a long one past it', () => {
  const b = parseBoard('WWFWWF' + 'FFWFFW' + 'EELEEL' + 'LLELLE' + 'DDHDDH');
  const free = solve(b, { maxSteps: 12 }), capped = solve(b, { maxSteps: 12, maxCombos: 3 });
  assert.ok(capped.combos >= 3);
  assert.ok(capped.steps <= free.steps);
});

test('a found start/end pair constrains the drag path to start and end on those cells', async () => {
  const logs = [];
  let k = 0;
  const seq = [{ b: BOARD, hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } }, { b: null }];
  await battleLoop({
    capture: () => seq[Math.min(k, 1)], read: s => s.b ?? '?'.repeat(30), hp: s => s.hp ?? { px: 0, bars: [] }, team: () => 1, ...clock(),
    touch: { drag: async () => { k++; return { samples: 1, ms: 1 }; } },
    readRules: async () => ({ rules: { ...NO_RULES, startEnd: true } }), startEndCells: () => ({ start: [0, 0], end: [4, 5] }),
    satisfied: () => true, buildBonus: () => () => 0, log: r => logs.push(r),
  }, { maxSteps: 12 });
  const path = logs.find(l => l.path).path;
  assert.deepEqual(path[0], [0, 0]);
  assert.deepEqual(path.at(-1), [4, 5]);
});

test('full mode stops after 2 turns that leave the enemy bar untouched (P41)', async () => {
  const hp = { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] };
  const states = [...Array(8)].map((_, i) => ({ b: i % 2 ? BOARD : [...BOARD].reverse().join(''), hp }));
  const { r, drags } = await fight({}, { full: true, maxTurns: 8 }, { states });
  assert.match(r.stop, /no damage for 2 turns/);
  assert.equal(drags(), 2);
});

test('full mode hands back before moving when trap orbs are in play (P43)', async () => {
  const { r, drags } = await fight({ unsupported: ['touch-trap'] }, { full: true });
  assert.match(r.stop, /card skill/);
  assert.equal(drags(), 0);
});

test('full mode stops when the enemy bar is unreadable for 3 turns (P44)', async () => {
  const states = [...Array(8)].map((_, i) => ({ b: i % 2 ? BOARD : [...BOARD].reverse().join(''), hp: { px: 0, bars: [] } }));
  const { r, drags } = await fight({}, { full: true, maxTurns: 8 }, { states });
  assert.match(r.stop, /no (proof of )?damage/);
  assert.ok(drags() <= 3, `dragged ${drags()} times`);
});
