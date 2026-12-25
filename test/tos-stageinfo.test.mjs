import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseEnemyCard, parseBasic, portraitXs, headerY, countPortraits, loadStage, openStageDb, sameView, GEAR, TAB_BASIC, TAB_STAGE, CLOSE } from '../games/tower-of-saviors/stageinfo.mjs';
import { redCount, markedXs, clearFocus, MARK_MIN } from '../games/tower-of-saviors/focus.mjs';
import { battleLoop, stageRules } from '../games/tower-of-saviors/battle.mjs';

function frame(fill = [20, 20, 24]) {
  const w = 1080, h = 2340, px = Buffer.alloc(w * h * 4);
  for (let i = 0; i < w * h; i++) px.set([...fill, 255], i * 4);
  return { w, h, px };
}
const paint = (f, x0, y0, w, h, rgb) => { for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) f.px.set([...rgb, 255], (y * f.w + x) * 4); };

// ---- card parsing (P21) ----
test('parseEnemyCard: HP, attack, defence in order; CD never fuses with the HP digits', () => {
  const c = parseEnemyCard('瀧甲女兵 CD 2 2,587,360 3,920 65,000 沒有技能');
  assert.deepEqual([c.hp, c.attack, c.defense, c.cd], [2587360, 3920, 65000, 2]);
  assert.deepEqual(c.summary, ['無技能']);
  const d = parseEnemyCard('X CD2 1,395,420 1,578 45,000 【火十字限盾】');
  assert.deepEqual([d.hp, d.attack, d.defense, d.cd], [1395420, 1578, 45000, 2]);
  assert.deepEqual(d.summary, ['F十字']);
});

test('parseBasic: current/total wave and a title key that ignores header noise', () => {
  const a = parseBasic('第一章日常與非日常II第六話召喚師的資格戰鬥Wave1/4Round3');
  const b = parseBasic('第一章日常與非日第六話召喚師的資格戰鬥|x Wave 2/4');
  assert.deepEqual([a.current, a.total, b.current, b.total], [1, 4, 2, 4]);
  assert.equal(a.title, b.title);
  assert.equal(parseBasic('???').total, null);
});

test('accordion geometry matches the measured screens', () => {
  assert.equal(headerY(0, 0), 344);
  assert.equal(headerY(1, 0), 1373);   // wave 2 header while wave 1 is open
  assert.equal(headerY(2, 1), 1478);   // wave 3 header while wave 2 is open
  assert.deepEqual(portraitXs(2), [392, 689]);   // 540 +/- 148.5, rounded
  assert.deepEqual(portraitXs(3), [243, 540, 837]);
});

test('countPortraits picks the largest n whose slots are all bright art', () => {
  for (const n of [1, 2, 3]) {
    const f = frame();
    for (const x of portraitXs(n)) paint(f, x - 85, 500, 170, 170, [150, 110, 80]);
    assert.equal(countPortraits(f, 585), n, `n=${n}`);
  }
  assert.equal(countPortraits(frame(), 585), 0);
});

// ---- focus marks (P20) ----
test('focus marks: a jump in crosshair red over the baseline counts, red art alone does not', () => {
  const f = frame();
  paint(f, 600, 650, 120, 120, [200, 30, 30]);           // fire enemy art: 14,400 red px already there
  const base = [redCount(f, 660)];
  assert.equal(markedXs(f, [660], base).length, 0);      // same frame, same art: no mark
  paint(f, 600, 650, 30, 30, [20, 20, 24]);              // art shifts a little: still under the threshold
  assert.equal(markedXs(f, [660], base).length, 0);
  const g = frame();
  paint(g, 610, 660, 100, 100, [210, 30, 30]);           // crosshair on a bare enemy
  assert.ok(redCount(g, 660) >= MARK_MIN);
  assert.equal(markedXs(g, [660], [0]).length, 1);
});

test('clearFocus presses a marked enemy once, stops when it is clear, and refuses to ping-pong', async () => {
  const marked = frame(), clear = frame();
  paint(marked, 610, 660, 100, 100, [210, 30, 30]);
  let state = marked; const taps = [];
  const r = await clearFocus([660], [0], { capture: () => state, tap: (x, y) => { taps.push([x, y]); state = clear; }, sleep: async () => {} });
  assert.deepEqual(r, { cleared: true, taps: 1 });
  assert.deepEqual(taps, [[660, 705]]);
  // A press that does not reduce the marks must not be repeated: another press could add focus back.
  const stuck = await clearFocus([660], [0], { capture: () => marked, tap: () => {}, sleep: async () => {} });
  assert.equal(stuck.cleared, false);
  assert.equal(stuck.taps, 1);
});

// ---- loadStage with a fake phone ----
const CARD = { n1: '瀧甲女兵 CD 2 2,587,360 3,920 65,000 沒有技能', n2: '劍輝騎軍 CD 2 2,672,750 3,904 66,000 沒有技能' };
function fakeIo({ cached = false } = {}) {
  const taps = [], calls = { ocr: 0 };
  let view = 'basic', open = 0;
  const f = frame();
  for (const x of portraitXs(2)) paint(f, x - 85, 560 - 85, 170, 170, [150, 110, 80]);   // wave 1 open, two portraits
  return {
    taps, calls,
    capture: () => f,
    tap: (x, y) => { taps.push([x, y]); },
    sleep: async () => {},
    ocr: (frm, rect) => {
      calls.ocr++;
      if (rect[1] < 400) return [{ text: '第一章日常與非日常II第六話召喚師的資格戰鬥' }, { text: 'Wave1/1' }];
      return [{ text: CARD[`n${calls.ocr % 2 ? 1 : 2}`] }];
    },
    db: openStageDb(join(mkdtempSync(join(tmpdir(), 'tos-stage-')), 'stages.json')),
  };
}

test('loadStage: opens the pause menu, goes to 基本資訊 first, reads every enemy, closes, caches by title', async () => {
  const io = fakeIo();
  const st = await loadStage(io);
  assert.deepEqual(io.taps[0], GEAR);
  assert.deepEqual(io.taps[1], TAB_BASIC);          // the menu reopens on the last tab: never assume 基本資訊
  assert.deepEqual(io.taps[2], TAB_STAGE);
  assert.deepEqual(io.taps.at(-1), CLOSE);
  assert.equal(st.total, 1);
  assert.equal(st.waves[0].enemies.length, 2);
  assert.ok(st.waves[0].enemies.every(e => e.hp > 2e6 && e.defense > 6e4));
  assert.equal(st.cached, false);
  const again = await loadStage({ ...io, taps: [], tap: () => {} });
  assert.equal(again.cached, true);                  // second fight of the same stage: no enemy reads
  assert.equal(again.waves[0].enemies.length, 2);
});

test('loadStage returns null (and closes the menu) when the page does not read', async () => {
  const io = { ...fakeIo(), ocr: () => [{ text: 'WAVE|CLEAR' }] };
  assert.equal(await loadStage(io), null);
  assert.deepEqual(io.taps.at(-1), CLOSE);
});

test('loadStage onlyWave reads the current wave once, ignoring and not writing the cache (P66)', async () => {
  const io = fakeIo();
  const base = io.ocr;
  io.ocr = (f, rect) => (rect[1] < 400 ? [{ text: '第六話' }, { text: 'Wave1/3' }] : base(f, rect));
  io.db.put('第六話', { title: '第六話', total: 3, waves: [] });
  const st = await loadStage({ ...io, onlyWave: true });
  assert.equal(st.cached, false);
  assert.deepEqual(st.waves.map(w => w.enemies.length), [2, 0, 0]);
  assert.deepEqual(io.db.get('第六話').waves, []);
  assert.deepEqual(io.taps.at(-1), CLOSE);
});

test('a skill panel that stopped moving ends the scroll even when OCR text keeps changing (P66)', async () => {
  const io = fakeIo();
  let n = 0, swipes = 0;
  io.ocr = (f, rect) => (rect[1] < 400 ? [{ text: '第六話' }, { text: 'Wave1/1' }] : [{ text: '【盾】', center: [300, 900] }, { text: `noise ${n++}` }]);
  await loadStage({ ...io, lazy: true, swipe: () => { swipes++; } });
  assert.equal(swipes, 2);   // one per enemy
  const a = frame(), b = frame([200, 200, 200]);
  assert.ok(sameView(a, a, [0, 0, 100, 100]) && !sameView(a, b, [0, 0, 100, 100]));
});

test('lazy loadStage reads only the current wave and reuses it from the cache', async () => {
  const io = fakeIo(), base = io.ocr;
  io.ocr = (f, rect) => (rect[1] < 400 ? [{ text: '第六話' }, { text: 'Wave1/3' }] : base(f, rect));
  const st = await loadStage({ ...io, lazy: true });
  assert.deepEqual(st.waves.map(w => w.enemies.length), [2, 0, 0]);
  assert.equal((await loadStage({ ...io, lazy: true })).cached, true);
});

// ---- battle loop uses stage rules: zero long-presses ----
test('battleLoop takes each wave\'s rules from the stage info and never calls readRules', async () => {
  const none = { clear: [], avoid: [], minCombos: 0, plus: false, plusColor: null, minOrbs: [], attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, unknown: [] };
  const stage = { title: 't', current: 1, total: 2, waves: [{ enemies: [{ rules: none }] }, { enemies: [{ rules: { ...none, clear: ['L'] } }] }] };
  assert.deepEqual(stageRules(stage, 2).clear, ['L']);
  assert.equal(stageRules(stage, 3), null);
  const B1 = 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF', B2 = 'FEWFEWDHLDHLEWFEWFLDHLDHWFEWFE';
  const states = [
    { b: B1, hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } },
    { b: B2, hp: { px: 300, bars: [{ x0: 200, y: 898, len: 300 }] } },
    { b: B1, hp: { px: 681, bars: [{ x0: 114, y: 898, len: 681 }] } },   // wave 2
    { b: null },
  ];
  let k = 0, reads = 0, stageCalls = 0, t = 0;
  const logs = [];
  const r = await battleLoop({
    capture: () => states[k], read: s => s.b ?? '?'.repeat(30), hp: s => s.hp, team: () => 0.9, now: () => t, sleep: async ms => { t += ms; },
    touch: { drag: async pts => { k++; return { samples: pts.length, ms: 1 }; } },
    readRules: async () => { reads++; return { rules: none }; },
    loadStage: async o => { if (o?.currentOnly) return { current: 2, total: 2 }; stageCalls++; return stage; },   // the menu says wave 2 after the kill (P55)
    satisfied: () => true, buildBonus: () => () => 0, log: rec => logs.push(rec),
  }, { maxSteps: 6 });
  assert.match(r.stop, /board gone/);
  assert.equal(reads, 0);
  assert.equal(stageCalls, 1);
  assert.deepEqual(logs.filter(l => l.turn).map(l => l.ms.rulesSource), ['stage', undefined, 'stage']);
  assert.equal(logs.find(l => l.event === 'stage info').title, 't');
});

test('a stage info that fails to load falls back to the long-press path', async () => {
  const none = { clear: [], avoid: [], minCombos: 0, plus: false, plusColor: null, minOrbs: [], attrs: 0, startEnd: false, shape: false, ignore: false, accum: null, unknown: [] };
  let reads = 0, t = 0, k = 0;
  const states = [{ b: 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF', hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } }, { b: null }];
  await battleLoop({
    capture: () => states[k], read: s => s.b ?? '?'.repeat(30), hp: s => s.hp, team: () => 1, now: () => t, sleep: async ms => { t += ms; },
    touch: { drag: async () => { k++; return {}; } },
    readRules: async () => { reads++; return { rules: none }; },
    loadStage: async () => { throw new Error('menu did not open'); },
    satisfied: () => true, buildBonus: () => () => 0, log: () => {},
  }, { maxSteps: 6 });
  assert.equal(reads, 1);
});

test('parseEnemyCard: two numbers are attack + defence (HP line lost); fixGluedHp drops an icon read as a digit (P26)', async () => {
  const { fixGluedHp } = await import('../games/tower-of-saviors/stageinfo.mjs');
  const c = parseEnemyCard('泉湖之鹿CD1 @1,725@5,200 沒有技能');
  assert.deepEqual([c.name, c.hp, c.attack, c.defense], ['泉湖之鹿', null, 1725, 5200]);
  const waves = [{ enemies: [parseEnemyCard('迅捷獵犬CD1 41,613,810%&1,522@4,600 沒有技能'), parseEnemyCard('迅捷獵犬CD1 @1,613,810%&1,522@4,600 沒有技能')] }];
  assert.equal(fixGluedHp(waves), 1);
  assert.deepEqual(waves[0].enemies.map(e => e.hp), [1613810, 1613810]);
});

test('parseEnemyCard: name digits are not stats, and a glued HP icon digit is dropped when another pass has it clean', () => {
  const t = '武裝機體序號5213GDl 610,395,1404,199@430,000 >【突擊10%】|武裝機體序號5213 G/B) 4 10,395,140 X 4,199 e 430,000 >【碎裂】 進場時隨機碎4個位置';
  const c = parseEnemyCard(t);
  assert.deepEqual([c.hp, c.attack, c.defense], [10395140, 4199, 430000]);
  assert.ok(c.rules.unsupported.includes('crack'));
});

test('collapsedTitles: a title with another title (or nothing) right below is collapsed; one with text below is open', async () => {
  const { collapsedTitles } = await import('../games/tower-of-saviors/stageinfo.mjs');
  const L = (text, y) => ({ text, center: [300, y] });
  const lines = [L('第1階段', 540), L('第2階段', 590), L('【突擊10%】', 700), L('突擊1次。', 740), L('【碎裂】', 800)];
  assert.deepEqual(collapsedTitles(lines).map(l => l.text), ['【碎裂】', '第1階段']);
});

test('mergeScans: noisy numbers lose to the majority, rules are the union of all scans', async () => {
  const { mergeScans, parseEnemyCard } = await import('../games/tower-of-saviors/stageinfo.mjs');
  const card = t => parseEnemyCard(t);
  const good = card('猛鐮行軍CD2 9,536,740 7,648 470,000 >【起結有序】');
  const bad = card('猛鐮行軍CD2 9,536,740 7,648 31');
  const noRule = card('猛鐮行軍CD2 9,536,740 7,648 470,000');
  const m = mergeScans([[{ enemies: [bad] }], [{ enemies: [good] }], [{ enemies: [noRule] }]]);
  const e = m[0].enemies[0];
  assert.deepEqual([e.hp, e.attack, e.defense], [9536740, 7648, 470000]);
  assert.equal(e.rules.startEnd, true);
});

test('HP printed in 億 keeps its unit (P41)', () => {
  const c = parseEnemyCard('亡命燭火 CD 1 320 億 7,524 7,200,000 【五屬強化盾】');
  assert.deepEqual([c.hp, c.attack, c.defense], [32000000000, 7524, 7200000]);
});

test('P63: OCR prints 【 as [ and a no-skill read is never reused', async () => {
  const { collapsedTitles, cacheable, parseEnemyCard } = await import('../games/tower-of-saviors/stageinfo.mjs');
  const L = (text, y) => ({ text, center: [300, y] });
  assert.equal(collapsedTitles([L('>【木符石加護】', 700), L('>[27連击盾】', 800)]).length, 2);
  const stage = text => ({ waves: [{ enemies: [parseEnemyCard(text)] }] });
  assert.equal(cacheable(stage('龍CD1 14,200,000 4,395 790,000')), false);
  assert.equal(cacheable(stage('龍CD1 14,200,000 4,395 790,000 【≥7連擊盾】')), true);
  assert.equal(parseEnemyCard('龍CD1 14,200,000 4,395 790,000 >[27連击盾】').rules.minCombos, 7);
});

test('P65: the red phase title read by one OCR mode beats the junk of the other on the same row', async () => {
  const { mergeLines, collapsedTitles } = await import('../games/tower-of-saviors/stageinfo.mjs');
  const L = (text, y) => ({ text, center: [300, y] });
  const lines = mergeLines([L('>1BAER', 1084), L('>第2階段', 1185)], [L('了第1階段', 1090), L('>第2階段', 1185)]);
  assert.deepEqual(collapsedTitles(lines).map(l => l.text), ['>第2階段', '了第1階段']);
});
