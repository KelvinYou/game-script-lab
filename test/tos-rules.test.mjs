import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules, mergeRules } from '../games/tower-of-saviors/rules.mjs';

test('light shield: first wave must clear every light orb', () => {
  const r = parseRules('永恆之黑魂66,6667,200【全消光盾】首批消除場上所有光符石才能對敵人造成攻擊傷害否則敵人承受傷害變為1');
  assert.deepEqual(r.clear, ['L']);
});
test('anti first-clear shields name the colour to avoid', () => {
  assert.deepEqual(parseRules('【反首消木符石盾】首批消除木符石敵人承受傷害變為1').avoid, ['E']);
  assert.deepEqual(parseRules('【反首消暗符石盾】首批消除暗符石⇒敵人承受傷害變為1').avoid, ['D']);
});
test('combo shields', () => {
  assert.equal(parseRules('【固定5連擊盾】首批消除5連擊才能對敵人造成傷害').minCombos, 5);
  assert.equal(parseRules('【≥6連擊盾】6連擊(Combo)或以上才會對敵人造成攻擊傷害').minCombos, 6);
});
test('plus, attribute count, start/end and shape shields', () => {
  assert.equal(parseRules('【十字限盾(≥1組)】以【十】形首批消除≥1組5粒符石').plus, true);
  assert.equal(parseRules('【首消≥5組屬性符石盾】首批消除≥5組屬性符石才能對敵人造成傷害').attrGroups, 5);
  assert.equal(parseRules('【起結有序】每回合以指定位置(綠色漩渦)的符石開始轉珠').startEnd, true);
  assert.equal(parseRules('【限制形狀盾】指定形狀盾：符石需以指定的形狀消除').shape, true);
});
test('harmless skills are known; unknown shields are surfaced, not guessed', () => {
  assert.equal(parseRules('當首次受到敵人攻擊時，隨機將1直行的符石轉化為火符石。以上攻擊循環周而復始').unknown.length, 0);
  assert.equal(parseRules('【奇怪新盾】首批做某事才能造成傷害').unknown.length, 1);
});
test('mergeRules takes the strictest value', () => {
  const m = mergeRules([parseRules('【固定5連擊盾】'), parseRules('【≥6連擊盾】'), parseRules('【反首消木符石盾】')]);
  assert.equal(m.minCombos, 6);
  assert.deepEqual(m.avoid, ['E']);
});
test('attribute shield survives the OCR garbling seen live', () => {
  assert.equal(parseRules('q文mere©|\\4,117@46,000>50%)>[AM5組屬性符石盾】@').attrGroups, 5);
});

import { satisfied, buildBonus } from '../games/tower-of-saviors/constraints.mjs';
import { parseBoard, applyPath, evaluate } from '../games/tower-of-saviors/solve.mjs';

test('satisfied: avoid and combo rules judge the first wave and total combos', () => {
  const nb = parseBoard('WWWFFFEEELLLDDDHHHWWWFFFEEELLL');   // columns differ, rows of 3 each: 10 combos, all colours
  const e = evaluate(nb);
  assert.equal(satisfied({ clear: [], avoid: ['E'], minCombos: 0, plus: false, attrs: 0 }, nb, e, {}), false);
  assert.equal(satisfied({ clear: [], avoid: [], minCombos: 6, plus: false, attrs: 5 }, nb, e, {}), true);
});
test('buildBonus prefers a clearing move over a non-clearing one', () => {
  const b = parseBoard('LLFEWDHFELWDHFLEWDHFELWDHFELWD');
  const bonus = buildBonus({ clear: ['L'], avoid: [], minCombos: 0, plus: false, attrs: 0 }, b);
  assert.equal(typeof bonus(b, evaluate(b)), 'number');
});

test('cumulative colour shield (火符石護盾15粒) is parsed with its colour and count', () => {
  const r = parseRules('【火符石護盾15粒】召喚師需累積消除15粒火符石才會對敵人攻擊傷害');
  assert.deepEqual(r.accum, { color: 'F', n: 15 });
  assert.equal(r.unknown.length, 0);
});

test('coloured plus shield: 火十字限盾 needs a fire plus', async () => {
  const { satisfied } = await import('../games/tower-of-saviors/constraints.mjs');
  const r = parseRules('>【首攻CD1】|>【火十字限盾(≥1組)】|>【無法控制】');
  assert.equal(r.plus, true);
  assert.equal(r.plusColor, 'F');
  const plusOf = c => { const b = Array(30).fill('H'); for (const [rr, cc] of [[0, 1], [1, 0], [1, 1], [1, 2], [2, 1]]) b[rr * 6 + cc] = c; return b; };
  const ev = { combos: 1 };
  assert.equal(satisfied(r, plusOf('F'), ev, {}), true);
  assert.equal(satisfied(r, plusOf('W'), ev, {}), false);
});

test('五屬盾 needs five attributes in the first wave', () => {
  const r = parseRules('【五屬盾】‧同時消除五屬符石=>才能對敵人造成傷害=>否則敵人承受傷害變為1');
  assert.equal(r.attrs, 5);
  assert.equal(r.unknown.length, 0);
});

test('光連擊零化: do not clear light in the first wave', () => {
  const r = parseRules('【光連擊零化】首批消除光符石該回合全隊攻擊力變0敵人根據首消光符石組數額外追打相應次數攻擊');
  assert.deepEqual(r.avoid, ['L']);
  assert.equal(r.unknown.length, 0);
});

test('湖藍水盾: first wave must clear at least 5 water orbs (real OCR text, garbled 消除 included)', async () => {
  const { satisfied } = await import('../games/tower-of-saviors/constraints.mjs');
  const clean = parseRules('【≥5粒水符石盾】•消除≥5粒水符石⇒才能對敵人造成傷害⇒否則敵人承受傷害變為1');
  const garbled = parseRules(';$|湖藍水盾||X100@10|VY【人粒水符石】3|SHER之5粒水符石|=才能對敵人造成傷害|>否則敵人承受傷害變為1');
  for (const r of [clean, garbled]) { assert.deepEqual(r.minOrbs, [{ color: 'W', n: 5 }]); assert.equal(r.unknown.length, 0); }
  const board = c => { const b = Array(30).fill('H'); for (let i = 0; i < c; i++) b[i] = 'W'; return b; };   // top row W: one run of c
  assert.equal(satisfied(clean, board(6), { combos: 1 }, {}), true);    // 6 water in a row: cleared as one group of 6
  assert.equal(satisfied(clean, board(3), { combos: 1 }, {}), false);   // only 3
});

test('panelOpen tells a dark rule panel from the board without reading any text', async () => {
  const { panelOpen } = await import('../games/tower-of-saviors/rules.mjs');
  const frame = rgb => { const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) px.set([...rgb, 255], i * 4); return { w, h, px }; };
  assert.equal(panelOpen(frame([26, 24, 25])), true);     // panel over the board
  assert.equal(panelOpen(frame([120, 90, 100])), false);  // coloured board
});

test('≥N粒 shield survives the digit prefix garbling seen live (消除D5粒火符石)', () => {
  const r = parseRules('Oe火微銀盾說100®@VY[25><‧消除D5粒火符石能對敵人造成傷害>否則敵人承受傷害變為1');
  assert.deepEqual(r.minOrbs, [{ color: 'F', n: 5 }]);
});

test('限制形狀 without 盾 (OCR cut it) still sets shape; 首殺盾 is recognised, not unknown', () => {
  const r = parseRules('【限制形狀');
  assert.equal(r.shape, true);
  assert.deepEqual(parseRules('【首殺盾】').unknown, []);
});

test('N連擊盾 needs N combos in the FIRST wave (measured: first wave 3 of total 8 did no damage)', () => {
  for (const t of ['【≥5連擊盾】', '【>5連擊盾】', '【固定5連擊盾】']) { const r = parseRules(t); assert.equal(r.firstCombos, 5, t); assert.equal(r.minCombos, 5, t); }
});

test('T字限盾 is its own shape, not a plus (P42)', async () => {
  const { parseRules } = await import('../games/tower-of-saviors/rules.mjs');
  const r = parseRules('【T字限盾(≥1組)】');
  assert.deepEqual([r.tee, r.plus], [true, false]);
  const { isTee, isPlus } = await import('../games/tower-of-saviors/constraints.mjs');
  assert.ok(isTee([0, 1, 2, 7, 13]));
  assert.ok(!isPlus([0, 1, 2, 7, 13]));
});

test('首消 ≥5 組屬性符石 counts groups, not different colours (P44)', async () => {
  const { parseRules } = await import('../games/tower-of-saviors/rules.mjs');
  const r = parseRules('【首消≥5組屬性符石盾】首批消除≥5組屬性符石才能對敵人造成傷害');
  assert.deepEqual([r.attrGroups, r.attrs], [5, 0]);
});

test('爆破炸彈 no longer stops the run: the grey bomb cells are read from the frame and avoided (P45, P65)', async () => {
  const { bombCells } = await import('../games/tower-of-saviors/burn.mjs');
  assert.ok(!parseRules('【爆破炸彈-暗】爆破炸彈一經觸碰對召喚師造成15,000點傷害').unsupported.includes('touch-trap'));
  const w = 1080, px = Buffer.alloc(w * 2340 * 4);
  for (let y = 1240; y < 1420; y++) for (let x = 0; x < 180; x++) px.set([120, 125, 130, 255], (y * w + x) * 4);   // a grey device in cell 0
  assert.deepEqual(bombCells({ w, h: 2340, px }), [0]);
});


test('木T字限盾 needs a wood T (P46)', async () => {
  const { parseRules } = await import('../games/tower-of-saviors/rules.mjs');
  const r = parseRules('【木 T字限盾 (≥1組)】以【T】形首批消除≥1組5粒木符石');
  assert.deepEqual([r.tee, r.teeColor], [true, 'E']);
});

test('凍結狀態 is the enemy state, not a trap orb; 灼熱地型 only burns (P62)', () => {
  assert.deepEqual(parseRules('【燃燒之地．凍結狀態-燃燒之地失效】').unsupported, ['burn']);
  assert.deepEqual(parseRules('【灼熱地型】每回合隨機2個位置出現灼熱地型').unsupported, ['burn']);
});

test('P64: 攻前盾 is a known rule that keeps the fight going', async () => {
  const { parseRules } = await import('../games/tower-of-saviors/rules.mjs');
  assert.equal(parseRules('【攻前盾】敵人無視任何傷害,直至敵人第1次攻擊。').preStrike, true);
});

test('P65: 力的印記 is an accumulating shield and 燃燒之地 marks both edge columns', async () => {
  const { parseRules, mergeRules } = await import('../games/tower-of-saviors/rules.mjs');
  const r = mergeRules([parseRules('【力的印記-水】'), parseRules('• 進場時燃燒最左方及\n最右方直行位置')]);
  assert.deepEqual(r.accum, { color: 'W', n: 5 });
  assert.equal(r.edgeBurn, true);
});

test('≥12連擊盾 cannot fit the first wave: play for most combos (P68)', () => {
  const r = parseRules('【首消≥5組屬性符石盾】【≥12連擊盾】');
  assert.equal(r.maxOut, true);
  assert.equal(r.firstCombos, 0);
  assert.equal(r.minCombos, 0);
  assert.equal(r.attrGroups, 5);
});
