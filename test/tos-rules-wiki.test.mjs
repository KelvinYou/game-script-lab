// In-game enemy skill descriptions as the zh wiki 敵人技能 pages quote them (archived copies, read 2026-12-17).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseRules, mergeRules } from '../games/tower-of-saviors/rules.mjs';
import { satisfied, buildBonus } from '../games/tower-of-saviors/constraints.mjs';
import { parseBoard, evaluate } from '../games/tower-of-saviors/solve.mjs';

const P = t => parseRules(t);

test('單次N+X符石盾 → minOrbs', () => {
  assert.deepEqual(P('召喚師需消除 6 粒或以上光符石，才會對敵人造成攻擊傷害').minOrbs, [{ color: 'L', n: 6 }]);
  assert.deepEqual(P('召喚師需要消除 9 粒或以上火符石，才會對敵人造成攻擊傷害').minOrbs, [{ color: 'F', n: 9 }]);
});

test('首消全X盾 → clear', () => {
  assert.deepEqual(P('消除場上所有光符石才能對敵人造成攻擊傷害 (需消除光符石及只計算首批消除的符石)').clear, ['L']);
});

test('追擊零化 and 傷害吸收 → avoid that colour in the first wave, hearts included', () => {
  assert.deepEqual(P('消除水屬性的連擊 (Combo) 會令全隊攻擊無效，消除的水屬性連擊 (Combo) 愈多，敵人的連擊次數愈多。').avoid, ['W']);
  assert.deepEqual(P('消除心符石的連擊 (Combo) 會令全隊攻擊無效').avoid, ['H']);
  assert.deepEqual(P('首批消除暗屬性的連擊 (Combo) 及對敵人發動攻擊，敵人會回復相等於該回合召喚師所造成傷害的血量').avoid, ['D']);
  assert.deepEqual(P('消除暗屬性的連擊 (Combo) 時，敵人會回復相等於該回合召喚師所造成傷害的血量 (只計算首批消除的符石)').avoid, ['D']);
});

test('combo shields: N+ → minCombos (two digits too), 首消N Combo → firstCombos', () => {
  assert.equal(P('7 連擊 (Combo) 或以上才會對敵人造成攻擊傷害').minCombos, 7);
  assert.equal(P('12 連擊 (Combo) 或以上才會對敵人造成攻擊傷害').maxOut, true);   // over the 10 a board holds (P68)
  assert.equal(P('5 連擊 (Combo) 才會對敵人造成攻擊傷害，連擊 (Combo) 只計算首批消除的符石').firstCombos, 5);
});

test('同時消除 colours → needColors; 隨機三屬 → any 3 attributes', () => {
  assert.deepEqual(P('同時消除光符石及暗符石才會對敵人造成攻擊傷害').needColors, ['L', 'D']);
  assert.deepEqual(P('同時消除水符石，木符石及火強化符石，才能對敵人造成攻擊傷害').needColors, ['W', 'E', 'F']);
  assert.equal(P('同時消除指定的 3 種屬性符石，才會對敵人造成攻擊傷害').attrs, 3);
});

test('始終盾 → startEnd; 拼圖盾 wording → shape; 心禁消 → noClear', () => {
  assert.equal(P('每回合以指定位置 (綠色漩渦) 的符石開始轉珠及在指定位置 (紅色漩渦) 結束轉珠，才會發動攻擊和回復。').startEnd, true);
  assert.equal(P('符石需以指定的形狀消除 (不可連同形狀外旁邊的符石消除) 才會對敵人造成攻擊傷害').shape, true);
  assert.deepEqual(P('98 回合內，心符石無法被消除。').noClear, ['H']);
});

test('shields that need nothing from the drag, and unsupported ones, are known (never unknown)', () => {
  for (const t of ['需對敵人進行 15 次攻擊後，才能對其造成攻擊傷害', '每回合攻擊最多只能造成敵人生命力 25% 的傷害 (主動技除外)',
    '敵人會令光屬性的攻擊傷害無效。', '只有暗屬性的攻擊才會對敵人造成攻擊傷害。', '敵人只會受到相剋屬性的攻擊傷害。',
    '敵人只會受到強化符石的攻擊傷害', '每回合移動符石前，敵人會隨機電擊 2 粒符石；如有符石被電擊而未被消除時，該回合無法對敵人造成攻擊傷害。'])
    assert.deepEqual(P(t).unknown, [], t);
  assert.deepEqual(P('敵人只會受到強化符石的攻擊傷害').unsupported, ['enhanced-only']);
});

test('constraints: firstCombos and needColors are checked on the first wave', () => {
  const nb = parseBoard('WWWFFF' + 'EEELLL' + 'DHDHDH' + 'HDHDHD' + 'WFEWFE');   // first wave: W F E L = 4 groups
  const rules = mergeRules([P('5 連擊 (Combo) 才會對敵人造成攻擊傷害，連擊 (Combo) 只計算首批消除的符石')]);
  assert.equal(satisfied(rules, nb, evaluate(nb), {}), false);
  assert.equal(satisfied(mergeRules([P('同時消除光符石及暗符石才會對敵人造成攻擊傷害')]), nb, evaluate(nb), {}), false);
  assert.equal(satisfied(mergeRules([P('同時消除水符石，木符石才能對敵人造成攻擊傷害')]), nb, evaluate(nb), {}), true);
  const bonus = buildBonus(mergeRules([P('同時消除光符石及暗符石才會對敵人造成攻擊傷害')]), nb.join(''));
  assert.ok(bonus(nb, evaluate(nb)) > 0);   // light present: partial credit toward the pair
});

test('multi-colour combo nullifying, soft lock penalty, and drag-independent effects', () => {
  assert.deepEqual(P('首批消除水、火或木屬性的連擊 (Combo) 及對敵人發動攻擊，敵人會回復相等於該回合召喚師所造成傷害的血量').avoid, ['W', 'F', 'E']);
  const lock = P('每回合移動符石前，敵人會鎖定場上的水符石；每消除 1 粒被鎖定的符石，全隊攻擊力減少 20%');
  assert.deepEqual(lock.soft, ['W']);
  assert.deepEqual(lock.unknown, []);
  for (const t of ['每回合敵人發動攻擊時會扣除召喚師 40% 生命力 (無視所有減傷效果和意志技能)', '首回合敵人會永久封鎖所有成員的主動技能',
    '每回合敵人會將光符石轉化為敵人屬性的符石', '敵人每回合會完全回復生命力', '每回合移動符石前，隨機凍結場上 2 粒符石'])
    assert.deepEqual(P(t).unknown, [], t);
});

test('化血 prefers clearing locked hearts (soft), random-combo and first-kill are known but unsupported', () => {
  assert.deepEqual(P('首回合及當受到敵人攻擊時，敵人會鎖定場上的心符石及暗符石；如有鎖定的符石未被消除時，敵人回復相等於該回合召喚師所造成傷害的血量').softClear, ['H', 'D']);
  assert.deepEqual(P('每回合移動符石前，鎖定場上的心符石；如有鎖定的心符石未被消除時，敵人回復自身生命力 50%').softClear, ['H']);
  assert.deepEqual(P('首回合敵人會對召喚師施加永久的負面狀態：每回合消除暗符石時，全隊攻擊力減少 50%').soft, ['D']);
  assert.deepEqual(P('首批消除 指定的連擊 (Combo) 才會對敵人造成攻擊傷害。').unsupported, ['random-combo']);
  assert.deepEqual(P('召喚師必需先擊斃此敵人，才可以對其他敵人造成傷害').unsupported, ['first-kill']);
  assert.deepEqual(P('攻前盾：敵人無視任何攻擊傷害，直至敵人第 1 次攻擊').unknown, []);
});
