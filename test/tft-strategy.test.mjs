// Play rules found wrong in the audit of saved matches (PITFALLS P46-P50).
import test from 'node:test';
import assert from 'node:assert/strict';
import { COMPS, ITEMS, useComp, carryStars, nextCraft, chooseBoard, chooseComp, compScore, stranded, toRelease } from '../games/teamfight-tactics/planner.mjs';
import { repositions, rollFloor, targetLevel, mayRoll, isLow, keepAfterXp, specialItem, FRONT, BACK } from '../games/teamfight-tactics/play.mjs';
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
test('P51: three K/DA or Renegade units are fielded until Evelynn is owned; she does not hold up the roll plan', () => {
  try {
    useComp('qiyana');
    const on = [u('Qiyana'), u('Gragas'), u('Ekko', [0, 0], 2), u('Kennen', [0, 0], 2), u('Illaoi', [0, 0], 2), u('Lillia')];
    assert.ok(chooseBoard(on, 5).some(x => x.name === 'Lillia'));
    assert.ok(!chooseBoard([...on, u('Evelynn')], 5).some(x => x.name === 'Lillia'));
    assert.equal(carryStars([u('Qiyana', [0, 0], 3)]), 3);
  } finally { useComp('draven-kaisa'); }
});
test('P51: Jax loses a tie, because the bot does not unlock Seraphine', () => {
  const jax = COMPS.find(c => c.id === 'jax');
  assert.equal(compScore(jax, [u('Jax')]), 2.25);
  assert.equal(chooseComp([u('Jax'), u('Qiyana')], [], '2-2', null), 'qiyana');
});
test("P51: Evelynn's item goes to a stand-in, not to Qiyana", () => {
  try {
    useComp('qiyana');
    const q = u('Qiyana'), zoe = u('Zoe');
    assert.equal(nextCraft(["Rabadon's Deathcap"], [q, zoe], '3-2').unit, zoe);
    assert.equal(nextCraft(["Rabadon's Deathcap"], [q], '3-2'), null);
    assert.equal(nextCraft(["Rabadon's Deathcap"], [q, u('Evelynn')], '3-2').unit.name, 'Evelynn');
  } finally { useComp('draven-kaisa'); }
});
test('P52: items on a benched unit or on the carry of a comp left behind come back', () => {
  const olaf = { ...u('Olaf', [0, 0], 2, 3), where: 'bench' }, kaisa = { ...u("Kai'Sa", [0, 0], 1, 1), where: 'bench' };
  assert.deepEqual(stranded([u('Braum'), olaf, kaisa], []), [olaf]);
  assert.deepEqual(stranded([u('Braum'), olaf], [olaf]), []);
  assert.deepEqual(stranded([u('Braum', [0, 0], 2, 3), olaf], []), []);
  const qiyana = u('Qiyana', [0, 0], 2, 1);
  assert.deepEqual(toRelease([qiyana, u('Draven')], [{ name: 'Qiyana', item: 'Deathblade' }]), [qiyana]);
});
test('P52: item removers are known by name, a reforger is still left alone', () => {
  assert.equal(specialItem('~e Item Remover a champion to unequip all items.'), 'Item Remover');
  assert.equal(specialItem('BE Golden Item Remover a champion to unequip all items. Converts all future Removers to Reforgers.'), 'Golden Item Remover');
  assert.equal(specialItem('Reforger - Unequip all items and randomly transform them'), null);
});
test('P53: a Spatula or Frying Pan becomes team size, the comp emblem, or late any emblem', () => {
  for (const c of COMPS) for (const t of c.emblems) assert.ok(ITEMS.emblems[t], t);
  const board = [u('Draven', [0, 0], 2, 3), u('Braum', [0, 0], 2), u('Swain', [0, 0], 1, 3), u('Gnar', [0, 0], 1)];
  assert.equal(nextCraft(['Spatula', 'Frying Pan'], board, '2-2').item, "Tactician's Cape");
  const e = nextCraft(['Spatula', "Giant's Belt"], board, '3-2');
  assert.deepEqual([e.item, e.unit.name], ['Illbeats Emblem', 'Gnar']);
  assert.equal(nextCraft(['Frying Pan', "Giant's Belt"], board, '4-1'), null);
  assert.equal(nextCraft(['Frying Pan', "Giant's Belt"], board, '5-1').item, 'Frontman Emblem');
});
test('P54: stage 1 has four rounds, a skipped round needs proof, and a wrong jump ahead can be undone', async () => {
  const { parseStage, nextStage, wentTooFar } = await import('../games/teamfight-tactics/play.mjs');
  assert.deepEqual(['1-5', '1-4', '2-7'].map(parseStage), [null, '1-4', '2-7']);
  assert.deepEqual([nextStage(null, '3-2'), nextStage('1-4', '2-1'), nextStage('1-4', '1-4'), nextStage('1-4', '2-3')], [true, true, true, false]);
  assert.deepEqual([wentTooFar('2-4', '1-4'), wentTooFar('5-1', '2-1'), wentTooFar('2-4', '2-5'), wentTooFar(null, '1-2')], [true, false, false, false]);
});
test('P56: real orbs come before blue champions and before orbs already tried', async () => {
  const { orderOrbs } = await import('../games/teamfight-tactics/play.mjs');
  const zoe = [1137, 780], grey = [882, 314], old = [1662, 255], bars = [[1118, 736]];
  assert.deepEqual(orderOrbs([zoe, old, grey], bars, o => (o === old ? 2 : 0)), [grey, zoe, old]);
});
test('P57: a new level fields a unit even when no card was bought; the level is read from four cuts', async () => {
  const { mustField, agreedLevel } = await import('../games/teamfight-tactics/play.mjs');
  assert.deepEqual([mustField(0, 6, 5), mustField(0, 6, 6), mustField(1, 6, 6)], [true, false, true]);
  assert.deepEqual([agreedLevel([4, 4, NaN, 4], '2-3'), agreedLevel([NaN, NaN, 4, 4], '2-3'), agreedLevel([3, 3, 4, 4], '2-3'), agreedLevel([4], '2-3'), agreedLevel([9, 9, 9, 9], '2-3')], [4, 4, null, null, null]);
});
test('P59: early a two-star outsider fights ahead of a one-star comp unit, from stage 4 the comp comes first', async () => {
  useComp('draven-kaisa');
  const units = [u('Olaf'), u('Kayn', [0, 0], 2), u("Kai'Sa")];
  assert.deepEqual(chooseBoard(units, 2, '2-5').map(x => x.name).sort(), ["Kai'Sa", 'Kayn']);
  assert.deepEqual(chooseBoard(units, 2, '4-1').map(x => x.name).sort(), ["Kai'Sa", 'Olaf']);
});
