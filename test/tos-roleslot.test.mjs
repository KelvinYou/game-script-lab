import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules } from '../games/tower-of-saviors/rules.mjs';
import { lockedSlots, planPull } from '../games/tower-of-saviors/roleslot.mjs';
import { readFileSync } from 'node:fs';
import { decodePng } from '../games/tower-of-saviors/screen.mjs';
import { solve, parseBoard, applyPath, findCombos } from '../games/tower-of-saviors/solve.mjs';
import { satisfied } from '../games/tower-of-saviors/constraints.mjs';

test('角色符石地型盾 and 黏腐之軌 are read as playable rules', () => {
  assert.equal(parseRules('【角色符石地型盾】隨機鎖定4個位置角色符石需置於鎖定位置內').roleSlot, true);
  const sticky = parseRules('【黏腐之軌】敵人會黏附移動符石時所觸碰的符石，被黏附的符石一經觸碰，即時停止移動符石');
  assert.equal(sticky.noRevisit, true);
  assert.deepEqual(sticky.unsupported, []);
});
test('the gold frames of a live screen are found', () => {
  assert.deepEqual(lockedSlots(decodePng(readFileSync(new URL('../fixtures/tos-role-slots.png', import.meta.url)))), [[1, 0], [1, 5], [4, 2], [4, 3]]);
});
test('a pull plan starts under the card and ends matched on a framed cell', () => {
  const board = parseBoard('EFHWLEHHFDFELWLFWHFWDWDWLEEDEF'), plan = planPull(board, [[1, 0], [4, 3]], 4, 'F');
  assert.deepEqual(plan.path[0], [0, 4]);
  const at = plan.path.at(-1)[0] * 6 + plan.path.at(-1)[1];
  assert.ok(findCombos(applyPath(plan.board, plan.path)).some(g => g.includes(at)));
});
test('noRevisit paths never touch a cell twice', () => {
  const r = solve(parseBoard('WHHFEEFLFFEWHWFHLFHDHEDEDFWFDH'), { maxSteps: 14, noRevisit: true });
  assert.equal(new Set(r.path.map(String)).size, r.path.length);
});
test('五屬 with an avoided colour counts that colour from a later wave', () => {
  const rules = { avoid: ['W'], clear: [], attrs: 2 };
  const nb = parseBoard('EEEFFF' + 'LDLDLD'.repeat(1) + 'DLDLDL' + 'LDLDLD' + 'DLDLDL');
  const e = { combos: 2, waves: [[{ color: 'F', size: 3 }], [{ color: 'W', size: 3 }]] };
  assert.equal(satisfied({ ...rules, attrs: 3 }, nb, e, {}), false);
  assert.equal(satisfied(rules, nb, e, {}), true);
});

import { battleLoop } from '../games/tower-of-saviors/battle.mjs';
test('a one-hit wave change is taken from the pause menu, not read as no damage (P50)', async () => {
  const hp = { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] }, board = 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF';
  let drags = 0, t = 0;
  const logs = [], rules = parseRules('');
  const r = await battleLoop({
    capture: () => ({}), read: () => (drags >= 3 ? '?'.repeat(30) : board), hp: () => hp, team: () => 1,
    now: () => t, sleep: async ms => { t += ms; },
    touch: { drag: async () => { drags++; return { samples: 1 }; } },
    loadStage: async () => ({ current: drags + 1, total: 4, waves: Array.from({ length: 4 }, () => ({ enemies: [{ rules }] })) }),
    readRules: async () => ({ rules }), startEndCells: () => null, shapeCells: () => null,
    satisfied: () => true, buildBonus: () => () => 0, log: x => logs.push(x),
  }, { full: true, maxSteps: 4 });
  assert.match(r.stop, /board gone/);
  assert.equal(drags, 3);
});

test('turns that cannot meet 全消 (under 3 orbs on the board) do not count as stuck (P51)', async () => {
  const hp = { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] }, board = 'WFEWWELDHLDHWEWEWDHLDHLEWEWEWF';
  let drags = 0, t = 0;
  const rules = parseRules('【全消火盾】首批消除場上所有火符石');
  const r = await battleLoop({
    capture: () => ({}), read: () => board, hp: () => hp, team: () => 1, now: () => t, sleep: async ms => { t += ms; },
    touch: { drag: async () => { drags++; return { samples: 1 }; } },
    readRules: async () => ({ rules }), startEndCells: () => null, shapeCells: () => null,
    satisfied: () => false, buildBonus: () => () => 0, log: () => {},
  }, { full: true, maxSteps: 4, maxTurns: 20 });
  assert.match(r.stop, /fewer than 3 orbs/);
  assert.equal(drags, 6);
});

import { flickerCells } from '../games/tower-of-saviors/electric.mjs';
test('電擊: cells that change between frames are found, and the path never enters them', () => {
  const frame = lit => { const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4, 40); if (lit) for (let y = 1420; y < 1600; y++) px.fill(250, (y * w + 180) * 4, (y * w + 360) * 4); return { w, h, px }; };
  assert.deepEqual(flickerCells([frame(false), frame(true), frame(true)]), [7]);
  const r = solve(parseBoard('WWEHEDLEFDEEFELHWFLDHWWHLFHWFD'), { maxSteps: 20, blocked: [7, 28] });
  assert.ok(r.path.every(([a, b]) => ![7, 28].includes(a * 6 + b)));
  assert.equal(parseRules('【電擊符石】每回合隨機將2粒符石添加為電擊符石').electric, true);
  assert.deepEqual(parseRules('【電擊符石】電擊符石一經觸碰即時停止移動符石').unsupported, []);
});

test('全消盾-光、暗 needs both colours (P55)', () => {
  assert.deepEqual(parseRules('【全消盾-光、暗】首批消除場上所有光及暗符石才能對敵人造成攻擊傷害').clear.sort(), ['D', 'L']);
});

import { isEll } from '../games/tower-of-saviors/constraints.mjs';
test('L字限盾 and 淡化印記 are read; an L is a corner, not a T (P59)', () => {
  const r = parseRules('【暗L字限盾(≥1組)】');
  assert.equal(r.ell, true); assert.equal(r.ellColor, 'D');
  assert.deepEqual(parseRules('【淡化印記-暗】每回合所有暗符石添加淡化印記').accum, { color: 'D', n: 5 });
  assert.equal(isEll([0, 6, 12, 13, 14]), true);
  assert.equal(isEll([0, 1, 2, 7, 13]), false);
});

test('N次受擊護盾 is an accumulating shield, so early 1-damage turns are expected (P60)', () => {
  assert.deepEqual(parseRules('【20次受擊護盾】敵人受到20次傷害後,才能對其造成傷害').accum, { color: null, n: 20 });
});

test('X符石加護 keeps at least one orb of that colour on the board (P61)', () => {
  const r = parseRules('【木符石加護】每回合將木符石添加為加護符石‧場上沒有加護符石無法對敵人造成傷害');
  assert.equal(r.keep, 'E');
  const rules = { avoid: [], clear: [], keep: 'E' }, nb = parseBoard('EEEFDFDWDWDWWDWDWDFDFDFDDFDFDF');
  assert.equal(satisfied(rules, nb, { combos: 1, waves: [], board: ['.', 'F'] }, {}), false);
  assert.equal(satisfied(rules, nb, { combos: 1, waves: [], board: ['E'] }, {}), true);
});
