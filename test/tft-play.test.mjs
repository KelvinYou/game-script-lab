import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { xpFloor, laterStage, boardPartial, matchName, toPgm, scoreAugment, findBars, benchSlots, boardUnits, freeHex, matchItem, parseStage, targetLevel, isCarousel, plausibleStage, rollFloor, anvilSlots, ANVILS, findGreyOrbs, RECT, findGoldOrbs, keepAfterXp, losesInterest, repairStage, parseXp, levelCost, hasItemTile, trustLevel, specialItem, benchHidden, findOrbs, starsAt, FRONT, BACK } from '../games/teamfight-tactics/play.mjs';

test('matchName tolerates one OCR error and ignores other champions', () => {
  assert.equal(matchName("Kai'Sa"), "Kai'Sa");
  assert.equal(matchName('Dravem'), 'Draven');
  assert.equal(matchName('Twisted Fate'), 'Twisted Fate');
  for (const t of ['Buy XP', 'Reroll', '']) assert.equal(matchName(t), null);
});
test('toPgm turns bright text black at 3x scale', () => {
  const px = Buffer.from([255, 255, 255, 255, 0, 0, 0, 255]);
  const out = toPgm({ w: 2, px }, [0, 0, 2, 1]);
  assert.match(out.toString('latin1', 0, 12), /^P5\n6 3\n255\n/);
  assert.equal(out[out.length - 6], 0);
  assert.equal(out[out.length - 1], 255);
});
test('scoreAugment prefers items over losing interest', () => {
  assert.ok(scoreAugment('Gain a Steadfast Heart') > scoreAugment('You no longer gain interest but gain 3 gold'));
});
const bar = (w, h, spots, thick = 6) => {
  const px = Buffer.alloc(w * h * 4);
  for (const [cx, cy] of spots) for (let y = cy; y < cy + thick; y++) for (let x = cx - 50; x < cx + 50; x++)
    if ((x - cx + 50) % 25 > 2) px[(y * w + x) * 4 + 1] = 220;
  return { w, h, px };
};
test('findBars joins HP ticks and splits bench from board', () => {
  const bars = findBars(bar(2000, 1000, [[1200, 620], [896, 893]]));
  assert.equal(bars.length, 2);
  assert.deepEqual([...benchSlots(bars)], [2]);
  assert.equal(boardUnits(bars).length, 1);
});
test('carries go to the back row, others to the front, skipping taken hexes', () => {
  assert.deepEqual(freeHex('Draven', []), BACK[0]);
  assert.deepEqual(freeHex(null, []), FRONT[0]);
  assert.deepEqual(freeHex(null, [[FRONT[0][0], FRONT[0][1] - 80]]), FRONT[1]);
});
test('the little legend bar is thicker than a unit bar and is ignored', () => {
  assert.equal(findBars(bar(2000, 1000, [[1400, 570]], 10)).length, 0);
});
test('starsAt reads the badge colour left of the bar', () => {
  const f = bar(400, 100, [[200, 40]]);
  const paint = (r, g, b) => { for (let y = 36; y < 54; y++) for (let x = 126; x < 146; x++) f.px.set([r, g, b, 255], (y * 400 + x) * 4); };
  paint(89, 68, 51); assert.equal(starsAt(f, [200, 40]), 1);
  paint(80, 108, 120); assert.equal(starsAt(f, [200, 40]), 2);
  paint(200, 160, 60); assert.equal(starsAt(f, [200, 40]), 3);
});
test('findOrbs sees a round blue blob and ignores flat mana bars', () => {
  const w = 2000, px = Buffer.alloc(w * 1000 * 4);
  const paint = (x, y) => px.set([40, 130, 230, 255], (y * w + x) * 4);
  for (let y = -34; y <= 34; y++) for (let x = -34; x <= 34; x++) if (x * x + y * y <= 34 * 34) paint(900 + x, 600 + y);
  for (let y = 400; y < 406; y++) for (let x = 1200; x < 1300; x++) paint(x, y);
  const orbs = findOrbs({ w, px });
  assert.equal(orbs.length, 1);
  assert.ok(Math.abs(orbs[0][0] - 900) < 8 && Math.abs(orbs[0][1] - 600) < 8);
});
test('stage label, level plan and carousel rounds', () => {
  assert.equal(parseStage('  2 - 5  '), '2-5');
  assert.equal(parseStage('Score 12,250'), null);
  assert.deepEqual(['1-4', '2-1', '2-5', '3-2', '4-1'].map(targetLevel), [0, 4, 5, 6, 7]);
  assert.equal(isCarousel('3-4'), true);
  assert.equal(isCarousel('3-5'), false);
});
test('tanks go to the front, others to the back, unread units front', () => {
  assert.deepEqual(freeHex('Braum', []), FRONT[0]);
  assert.deepEqual(freeHex('Draven', []), BACK[0]);
  assert.deepEqual(freeHex(null, [[FRONT[0][0], FRONT[0][1] - 80]]), FRONT[1]);
});
test('matchItem reads the tooltip title, longest name first', () => {
  assert.equal(matchItem('Recurve Bow  +10%'), 'Recurve Bow');
  assert.equal(matchItem("Guinsoo's Rageblade"), "Guinsoo's Rageblade");
  assert.equal(matchItem('Golden Item Remover'), null);
});

test('item tiles are found by their frame, and the tooltip title names the item', async () => {
  const { hasItemTile, itemFromTooltip } = await import('../games/teamfight-tactics/play.mjs');
  const w = 400, h = 400, px = Buffer.alloc(w * h * 4);
  assert.equal(hasItemTile({ w, h, px }, [200, 200]), false);
  for (let y = 150; y < 250; y++) for (const x of [151, 248]) px.set([135, 104, 41], (y * w + x) * 4);
  assert.equal(hasItemTile({ w, h, px }, [200, 200]), true);
  assert.equal(itemFromTooltip('+150 +20%\nMorellonomicon\nAttacks deal Burn'), 'Morellonomicon');
  assert.equal(itemFromTooltip('nothing here'), null);
});

test('gold drops the coin read as a digit; level 9 and a lower roll floor late', async () => {
  const { parseGold, rollFloor, targetLevel } = await import('../games/teamfight-tactics/play.mjs');
  assert.equal(parseGold('138'), 38);
  assert.equal(parseGold('52'), 52);
  assert.equal(parseGold(''), null);
  assert.equal(targetLevel('6-1'), 9);
  assert.deepEqual(['3-2', '4-1', '6-2'].map(rollFloor), [54, 20, 4]);
});

test('XP ahead of rolling: up to the plan below 9, never on an unread level', async () => {
  const { owesXp } = await import('../games/teamfight-tactics/play.mjs');
  assert.equal(owesXp(6, 7, 40), true);
  assert.equal(owesXp(8, 9, 60), false);
  assert.equal(owesXp(null, 8, 60), false);
  assert.equal(owesXp(6, 7, 3), false);
});
test('plausibleStage rejects a stage that goes back or far ahead', () => {
  assert.ok(plausibleStage(null, '5-1') && plausibleStage('1-4', '2-1') && plausibleStage('4-7', '5-1') && plausibleStage('5-1', '5-1'));
  assert.ok(!plausibleStage('4-7', '2-1'));
  assert.ok(!plausibleStage('3-2', '7-2'));
});
test('specialItem names emblems and chests, and leaves removers alone', () => {
  assert.equal(specialItem('Trickshot Emblem\nThe holder gains the Trickshot trait'), 'Trickshot Emblem');
  assert.equal(specialItem('Lucky Item Chest\nUse on a champion'), 'Item Chest');
  assert.equal(specialItem('Magnetic Remover\nRemoves all items, emblems too'), null);
});
test('benchHidden: no bench bars right after a known bench means combat', () => {
  assert.equal(benchHidden(5, [[1000, 700]]), true);
  assert.equal(benchHidden(5, [[600, 880]]), false);
  assert.equal(benchHidden(0, []), false);
});
test('matchName reads a two-letter champion only on an exact match', () => {
  assert.equal(matchName('Vi'), 'Vi');
  assert.equal(matchName('Xp'), null);
});
test('trustLevel needs two equal reads that fit the stage', () => {
  assert.equal(trustLevel([6, 6], '1-2'), null);
  assert.equal(trustLevel([8, NaN], '1-2'), null);
  assert.equal(trustLevel([NaN, NaN], '3-1'), null);
  assert.equal(trustLevel([5, 5], '3-1'), 5);
});
test('specialItem reads the duplicator from a noisy tooltip', () => {
  assert.equal(specialItem('Lesser Champion Duplicator oo a 3-cost champion or less to create a opy on your bench.'), 'Champion Duplicator');
});
test('repairStage turns a backwards 2-2 after 5-1 into 5-2', () => {
  assert.equal(repairStage('5-1', '2-2'), '5-2');
  assert.equal(repairStage('4-7', '2-1'), '5-1');
  assert.equal(repairStage('5-1', '5-2'), '5-2');
});
test('levelCost pays for a whole level; a misread label counts as an empty bar', () => {
  assert.equal(levelCost(7, parseXp('22/60', 7)), 40);
  assert.equal(levelCost(7, parseXp('4/50', 7)), 60);
  assert.equal(levelCost(3, parseXp('2/6', 3)), 4);
});
test('hasItemTile: a warm sky is not an item, a gold frame with a black outline is', () => {
  const w = 200, h = 120, px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([255, 210, 190, 255], i * 4);
  assert.equal(hasItemTile({ w, px }, [100, 60]), false);
  const box = (r, c) => { for (let y = 60 - r; y <= 60 + r; y++) for (let x = 100 - r; x <= 100 + r; x++) px.set(c, (y * w + x) * 4); };
  box(52, [10, 8, 5, 255]); box(48, [170, 130, 70, 255]); box(42, [20, 20, 30, 255]);
  assert.equal(hasItemTile({ w, px }, [100, 60]), true);
});
test('matchName finds a misread name before noise from the next row', () => {
  assert.equal(matchName('Illaol “Tir lisfseacre'), 'Illaoi');
  assert.equal(matchName('illao1 nom | aC'), 'Illaoi');
});
test('anvilSlots finds each saved anvil in its slot and nothing on an empty bench', () => {
  const w = 2340, h = 1080, px = Buffer.alloc(w * h * 4, 140);
  assert.deepEqual(anvilSlots({ w, px }), []);
  for (const a of ANVILS) {
    for (let j = 0; j < 132; j++) for (let i = 0; i < 88; i++) for (let c = 0; c < 3; c++) px[((876 + j) * w + 728 + i) * 4 + c] = a[((j >> 2) * 22 + (i >> 2)) * 3 + c];
    assert.deepEqual(anvilSlots({ w, px }), [1]);
  }
});
test('findGreyOrbs finds a saved grey orb and nothing on flat ground', () => {
  const w = 2340, h = 1080, px = Buffer.alloc(w * h * 4, 110), t = JSON.parse(readFileSync(new URL('../games/teamfight-tactics/data/orbs.json', import.meta.url))).pictures[0];
  assert.deepEqual(findGreyOrbs({ w, px }), []);
  for (let j = 0; j < 68; j++) for (let i = 0; i < 68; i++) px.fill(t[(j >> 2) * 17 + (i >> 2)], ((400 + j) * w + 1200 + i) * 4, ((400 + j) * w + 1200 + i) * 4 + 4);
  assert.deepEqual(findGreyOrbs({ w, px }), [[1234, 434]]);
});
test('early gold keeps its interest', () => {
  assert.deepEqual([keepAfterXp('2-1', 4), keepAfterXp('2-5', 8), keepAfterXp('3-2', 20), keepAfterXp('4-1', 32)], [0, 10, 20, 0]);
  assert.equal(losesInterest('3-1', 21, 2), true);
  assert.equal(losesInterest('3-1', 25, 2), false);
  assert.equal(losesInterest('4-1', 21, 2), false);
});
test('findGoldOrbs finds a glowing ring with a dark core, not a yellow area', () => {
  const w = 2340, h = 1080, disc = (r, inner) => {
    const px = Buffer.alloc(w * h * 4, 90);
    for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const d = Math.hypot(x, y); if (d <= r && d >= inner) px.set([250, 190, 40, 255], ((500 + y) * w + 1200 + x) * 4); }
    return { w, h, px };
  };
  const [[x, y], ...more] = findGoldOrbs(disc(62, 36));
  assert.ok(Math.abs(x - 1200) < 14 && Math.abs(y - 500) < 14 && !more.length);
  assert.deepEqual(findGoldOrbs(disc(62, 0)), []);
});
test('armory cards are centred for four and five cards', () => {
  assert.deepEqual([0, 4].map(i => RECT.offerCard(i, 5)[0]), [939, 2175]);
  assert.deepEqual([0, 3].map(i => RECT.offerCard(i, 4)[0]), [1094, 2021]);
});
test('a two-cost comp digs at level 6 and levels after its three-star', () => {
  const at = stars => ({ rollLevel: 6, stars });
  assert.deepEqual([rollFloor('3-2', at(1)), rollFloor('3-2', at(2)), rollFloor('4-1', at(1)), rollFloor('4-1', at(2))], [20, 52, 10, 32]);
  assert.deepEqual([targetLevel('3-2', at(1)), targetLevel('4-1', at(2)), targetLevel('4-1', at(3)), targetLevel('5-1', at(2))], [6, 6, 7, 7]);
});
test('an unread XP label at 2-1 still costs one buy, and a carousel adds nothing', () => {
  assert.equal(levelCost(3, xpFloor(null, 3, '2-1')), 4);
  assert.equal(xpFloor({ level: 6, have: 14, stage: '3-3' }, 6, '3-5').have, 16);
  assert.equal(xpFloor({ level: 5, have: 6, stage: '2-6' }, 5, '3-1').have, 10);
  assert.equal(xpFloor({ level: 5, have: 6, stage: '2-6' }, 6, '3-2'), null);
  assert.equal(xpFloor(null, 7, '4-2'), null);
});
test('a pass ends on a later round, not on a misread', () => {
  assert.equal(laterStage('3-7', '4-1'), true);
  assert.equal(laterStage('3-7', '3-7'), false);
  assert.equal(laterStage('5-1', '2-1'), false);
  assert.equal(laterStage('3-7', null), false);
});
test('two units on screen where six are known is not a board to rearrange', () => {
  const at = n => Array.from({ length: n }, (_, i) => [800 + i * 90, 500]);
  assert.equal(boardPartial(6, at(2)), true);
  assert.equal(boardPartial(6, at(5)), false);
  assert.equal(boardPartial(2, []), false);
});
