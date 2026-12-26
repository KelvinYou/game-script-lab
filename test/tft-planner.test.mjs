import test from 'node:test';
import assert from 'node:assert/strict';
import { COMP, COMPS, useComp, chooseComp, ITEMS, TRAITS, COST, chooseBoard, wantBuy, sellList, nextCraft, isTank, pickItem, recordBuy, impossibleNames, toRelease } from '../games/teamfight-tactics/planner.mjs';

const u = (name, stars = 1, where = 'bench', items = 0) => ({ name, stars, where, items });
test('data files agree: comp names are champions and listed items have recipes', () => {
  for (const c of COMPS) {
    for (const n of [...c.core, ...c.flex, ...c.tanks, ...c.melee]) assert.ok(COST.has(n) && TRAITS.has(n), n);
    for (const i of Object.values(c.items).flat()) assert.ok(ITEMS.recipes[i], `${c.id}: ${i}`);
    for (const n of c.carries) assert.ok(c.core.includes(n) && c.items[n].length === 3, n);
  }
});
test('the board takes core and upgraded units over fillers and avoids duplicates', () => {
  const units = [u('Zoe'), u('Draven'), u('Braum'), u('Olaf', 2), u('Olaf'), u('Kayn')];
  const board = chooseBoard(units, 3).map(x => x.name);
  assert.deepEqual([...board].sort(), ['Braum', 'Draven', 'Olaf']);
});
test('buying: core always, stray fillers only while the board is short', () => {
  const full = [u('Zoe'), u('Kayn'), u('Sett')];
  assert.equal(wantBuy('Draven', full, 3, '3-1'), true);
  assert.equal(wantBuy('Ziggs', full, 3, '3-1'), false);
  assert.equal(wantBuy('Ziggs', full, 4, '3-1'), true);
});
test('late game sells fillers but never comp units or item holders', () => {
  const units = [u('Zoe'), u('Draven'), u('Kayn', 1, 'bench', 1), u('Sett')];
  assert.deepEqual(sellList(units, [], '3-2').map(x => x.name).sort(), ['Sett', 'Zoe']);
});
test('components combine into the carry and tank items, and are held otherwise', () => {
  const board = [u("Kai'Sa", 1, 'board'), u('Braum', 2, 'board')];
  const c = nextCraft(['Recurve Bow', 'Needlessly Large Rod'], board, '2-2');
  assert.equal(c.item, "Guinsoo's Rageblade"); assert.equal(c.unit.name, "Kai'Sa");
  assert.equal(nextCraft(['Chain Vest', 'Negatron Cloak'], board, '2-2').unit.name, 'Braum');
  assert.equal(nextCraft(['Giants Belt', 'Spatula'], board, '2-2'), null);
  assert.equal(isTank('Braum'), true); assert.equal(isTank('Draven'), false);
});

test('late with a crowded bench, non-core copies go and core copies stay', async () => {
  const { sellList } = await import('../games/teamfight-tactics/planner.mjs');
  const units = ['Ekko', 'Ekko', 'Gragas', 'Gragas', 'Draven', 'Braum', "Kai'Sa", 'Ekko'].map(name => ({ name, stars: 1, items: 0, where: 'bench' }));
  const sold = sellList(units, [], '5-1');
  assert.equal(sold.length, 3);
  assert.ok(sold.every(u => u.name === 'Ekko' || u.name === 'Gragas'));
});

test('late game: components do not rot in the column, and a late empty read buys no strays', async () => {
  const { nextCraft, wantBuy } = await import('../games/teamfight-tactics/planner.mjs');
  const board = [{ name: "Kai'Sa", items: 0 }, { name: 'Braum', items: 0 }];
  assert.equal(nextCraft(['B.F. Sword', 'Needlessly Large Rod'], board, '4-1').item, 'Hextech Gunblade');
  assert.deepEqual(nextCraft(['Chain Vest'], board, '5-1'), { parts: ['Chain Vest'], unit: board[1], item: 'Chain Vest' });
  assert.equal(nextCraft(['Spatula'], board, '6-1'), null);
  assert.equal(wantBuy('Lux', [], 8, '5-2'), false);
});
test('an emblem goes to a non-carry without the trait; a chest is opened first', () => {
  const board = [{ name: 'Draven', stars: 2, items: 0 }, { name: 'Braum', stars: 2, items: 0 }];
  assert.equal(nextCraft(['Trickshot Emblem'], board).unit.name, 'Braum');
  assert.equal(nextCraft(['Trickshot Emblem', 'Item Chest'], board).item, 'Item Chest');
});
test('a duplicator waits for a core unit below 3-star', () => {
  assert.equal(nextCraft(['Champion Duplicator'], [{ name: 'Jax', stars: 1 }]), null);
  assert.equal(nextCraft(['Champion Duplicator'], [{ name: 'Draven', stars: 1 }, { name: 'Braum', stars: 2 }]).unit.name, 'Braum');
});
test("Draven gets his own item while Kai'Sa still has room", () => {
  const board = [{ name: "Kai'Sa", stars: 2, items: 0 }, { name: 'Draven', stars: 2, items: 0 }];
  assert.equal(nextCraft(['B.F. Sword', 'Tear of the Goddess'], board, '3-2').unit.name, 'Draven');
  assert.equal(nextCraft(['Spear of Shojin'], board, '3-2').unit.name, 'Draven');
});
test('Ionic Spark goes to the tank, not the carry', () => {
  const board = [{ name: 'Draven', stars: 2, items: 0 }, { name: 'Braum', stars: 2, items: 0 }];
  assert.equal(nextCraft(['Ionic Spark'], board, '4-1').unit.name, 'Braum');
});
test('pickItem takes the carry item from a real armory', () => {
  assert.equal(pickItem(['Adaptive Helm', "Protector's Vow", "Warmog's Armor", 'Bloodthirster', "Kraken's Fury"]), 4);
  assert.equal(pickItem([null, 'Adaptive Helm', "Protector's Vow", null, null]), 2);
});
test('items are built early on a stand-in, never on a tank', () => {
  const board = [{ name: 'Gnar', stars: 1, items: 0 }, { name: 'Olaf', stars: 2, items: 0 }];
  assert.equal(nextCraft(["Guinsoo's Rageblade"], board, '2-2').unit.name, 'Gnar');
  assert.equal(nextCraft(['Recurve Bow', 'Chain Vest', 'Frying Pan'], board, '2-1').item, "Titan's Resolve");
  assert.equal(nextCraft(['Needlessly Large Rod', 'Recurve Bow'], board, '3-6').unit.name, 'Gnar');
  assert.equal(nextCraft(["Guinsoo's Rageblade"], [board[1]], '2-2'), null);
});
test('a stand-in gives its items back once their carry is owned, core units never', () => {
  const lent = [{ name: 'Gnar', item: "Guinsoo's Rageblade" }, { name: 'Braum', item: "Guinsoo's Rageblade" }];
  const gnar = u('Gnar', 2, 'board', 1), braum = u('Braum', 2, 'board', 1);
  assert.deepEqual(toRelease([gnar, braum], lent), []);
  assert.deepEqual(toRelease([gnar, braum, u("Kai'Sa")], lent), [gnar]);
  assert.deepEqual(toRelease([gnar, u("Kai'Sa", 1, 'board', 3)], lent), []);
  assert.deepEqual(toRelease([gnar, u('Draven')], lent), []);
});
test('a third copy merges: its bench slots are free again and their names forgotten', () => {
  const on = (name, slot) => ({ ...u(name), slot });
  const owned = [on('Braum', 0), on('Braum', 1), on('Olaf', 2)], taken = new Set([0, 1, 2]);
  const r = recordBuy(owned, taken, 'Braum');
  assert.equal(r.slot, null); assert.deepEqual([...new Set(r.freed)].sort(), [0, 1, 3]);
  assert.deepEqual([...taken].sort(), [0, 2]);
  assert.deepEqual(owned.map(x => x.name + x.stars), ['Braum2', 'Olaf1']);
  assert.deepEqual(recordBuy(owned, taken, 'Ekko'), { slot: 1, freed: [] });
});
test('a merge with a board copy keeps the board unit; three two-stars make a three-star', () => {
  const owned = [u('Jax', 2, 'board', 1), { ...u('Jax', 2), slot: 0 }, { ...u('Jax'), slot: 1 }, { ...u('Jax'), slot: 2 }], taken = new Set([0, 1, 2]);
  recordBuy(owned, taken, 'Jax');
  assert.equal(owned.length, 1); assert.equal(owned[0].stars, 3); assert.equal(owned[0].where, 'board'); assert.equal(taken.size, 0);
});
test('three equal units cannot exist, so their names are read again', () => {
  assert.deepEqual(impossibleNames([u('Braum'), u('Braum'), u('Braum'), u('Olaf')]), ['Braum']);
  assert.deepEqual(impossibleNames([u('Braum', 2), u('Braum'), u('Braum'), u(null), u(null), u(null)]), []);
});
test('the comp follows the units owned, and gets harder to leave each stage', () => {
  assert.equal(chooseComp([u('Jax', 2), u('Nasus')], [], '2-2', 'draven-kaisa'), 'jax');
  assert.equal(chooseComp([u('Qiyana'), u('Qiyana'), u('Ekko')], [], '2-5', 'draven-kaisa'), 'qiyana');
  assert.equal(chooseComp([u('Kennen'), u('Draven')], [], '3-1', 'jax'), 'jax');
  assert.equal(chooseComp([u('Kennen'), u('Draven'), u('Draven')], [], '3-1', 'jax'), 'draven-kaisa');
  assert.equal(chooseComp([u('Kennen'), u('Draven'), u('Draven')], [], '3-2', 'jax'), 'jax');
  assert.equal(chooseComp([u('Jax'), u('Draven')], [], '3-2', 'draven-kaisa'), 'draven-kaisa');
  assert.equal(chooseComp([u('Jax', 2), u('Draven')], [], '4-1', 'draven-kaisa'), 'draven-kaisa');
  assert.equal(chooseComp([u('Jax', 2), u('Braum')], [], '4-1', 'draven-kaisa'), 'jax');
  assert.equal(chooseComp([u('Jax', 2)], [], '4-5', null), 'jax');
});
test('buying and items follow the active comp', () => {
  const full = [u('Zoe'), u('Kayn'), u('Sett')];
  try {
    useComp('jax');
    assert.equal(wantBuy('Nasus', full, 3, '3-1'), true);
    assert.equal(wantBuy('Draven', full, 3, '3-1'), false);
    assert.equal(wantBuy('Draven', full, 3, '2-1'), true);
    assert.equal(nextCraft(['Spear of Shojin'], [u('Jax', 2, 'board'), u('Nasus', 2, 'board')], '3-1').unit.name, 'Jax');
    assert.equal(isTank('Jax'), false); assert.equal(isTank('Nasus'), true);
  } finally { useComp('draven-kaisa'); }
});
