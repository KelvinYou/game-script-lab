// Play rules found wrong in the audit of saved matches (PITFALLS P46-P50).
import test from 'node:test';
import assert from 'node:assert/strict';
import { useComp, carryStars, nextCraft } from '../games/teamfight-tactics/planner.mjs';
import { repositions, rollFloor, targetLevel, mayRoll, isLow, keepAfterXp, FRONT, BACK } from '../games/teamfight-tactics/play.mjs';
import { rings, ownRow, healthOf, readHealth } from '../games/teamfight-tactics/health.mjs';

const u = (name, at, stars = 1, items = 0) => ({ name, at, stars, items, where: 'board' });
const YELLOW = [235, 180, 40, 255], RED = [230, 50, 45, 255];
// A player list: one [colour, share] per row, drawn as arcs.
const list = rows => {
  const w = 2340, h = 1080, px = Buffer.alloc(w * h * 4, 20);
  rows.forEach(([colour, share], k) => {
    for (let a = 0; a < share * 2 * Math.PI; a += 0.005) for (let d = 29; d <= 36; d += 0.5)
      px.set(colour, (Math.round(165 + 80.3 * k + d * Math.sin(a)) * w + Math.round(2284 + d * Math.cos(a))) * 4);
  });
  return { w, h, px };
};
test('P46: our health comes from the yellow ring; a number that does not fit the ring is refused', () => {
  const f = list([[RED, 0.8], [RED, 0.5], [YELLOW, 0.31], [RED, 0.1]]);
  assert.equal(ownRow(rings(f)).row, 2);
  assert.equal(readHealth(f, () => '34'), 34);
  assert.equal(readHealth(f, (r, cut) => (cut === 150 ? '93' : '39')), 39);
  assert.ok(Math.abs(readHealth(f, () => '') - 36) <= 3);
  assert.equal(readHealth(list([]), () => '15'), null);
  assert.equal(readHealth(list([[YELLOW, 0.85]]), () => '15'), null);
  assert.equal(healthOf(0.85), 100);
});
test('P46: low health spends everything, unread health changes nothing', () => {
  assert.deepEqual([null, 31, 30, 1].map(isLow), [false, false, true, true]);
  assert.equal(rollFloor('4-7', { rollLevel: 7, stars: 2, low: true }), 2);
  assert.equal(mayRoll(6, '4-1', { rollLevel: 7, low: true }), true);
  assert.equal(keepAfterXp('4-1', 36, true), 10);
});
test('P47: a tank behind goes to the front, a ranged carry in front goes back', () => {
  useComp('draven-kaisa');
  const olaf = u('Olaf', [830, 765]), draven = u('Draven', [880, 495]), gnar = u('Gnar', [980, 765]);
  const moves = repositions([olaf, draven, gnar]);
  assert.deepEqual(moves.map(m => m.unit.name), ['Olaf', 'Draven']);
  assert.ok(FRONT.includes(moves[0].to) && BACK.includes(moves[1].to));
  assert.deepEqual(repositions([u('Olaf', [880, 495]), u('Draven', [830, 765])]), []);
});
test('P48: a two-carry comp counts both carries, then rolls the surplus only and stays at level 7', () => {
  useComp('draven-kaisa');
  const stars = (a, b) => carryStars([u('Draven', [0, 0], a), ...(b ? [u("Kai'Sa", [0, 0], b)] : [])]);
  assert.deepEqual([stars(2), stars(2, 1), stars(2, 2), stars(3, 2)], [0, 1, 2, 2]);
  const at = n => ({ rollLevel: 7, stars: n });
  assert.deepEqual([rollFloor('4-5', at(1)), rollFloor('4-5', at(2)), rollFloor('5-1', at(2))], [20, 52, 52]);
  assert.deepEqual([targetLevel('5-1', at(2)), targetLevel('5-1', at(3)), targetLevel('6-1', at(2))], [7, 8, 9]);
});
test('P49: no rolling below the roll level in stage 4', () => {
  assert.deepEqual([mayRoll(6, '4-1', { rollLevel: 7 }), mayRoll(7, '4-1', { rollLevel: 7 }), mayRoll(6, '3-2', { rollLevel: 6 }), mayRoll(6, '5-1', { rollLevel: 7 })], [false, true, true, true]);
});
test('P50: damage items do not go to a tank while a damage unit is there', () => {
  useComp('qiyana');
  const board = [u('Qiyana', [0, 0]), u('Gragas', [0, 0], 2), u('Graves', [0, 0])];
  for (const item of ["Kraken's Fury", "Nashor's Tooth"]) {
    assert.equal(nextCraft([item], board, '4-1').unit.name, 'Graves');
    assert.equal(nextCraft([item], board.slice(0, 2), '4-1').unit.name, 'Qiyana');
  }
  assert.equal(nextCraft(['Ionic Spark'], board, '4-1').unit.name, 'Gragas');
  useComp('draven-kaisa');
});
