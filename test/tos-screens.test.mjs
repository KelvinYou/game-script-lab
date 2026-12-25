import test from 'node:test';
import assert from 'node:assert/strict';
import { SCREENS } from '../games/tower-of-saviors/screens.mjs';
import { decide } from '../games/tower-of-saviors/auto.mjs';

const obs = (text, { lines = [], hashes = [], black = false } = {}) => ({
  text, lines, has: re => re.test(text), line: re => lines.find(l => re.test(l.text)) ?? null,
  hashNear: (rect, hash) => hashes.includes(hash), colorNear: () => black,
});

test('every screen rule has an id, a when() and an act(), ids are unique', () => {
  assert.ok(SCREENS.length > 10);
  assert.equal(new Set(SCREENS.map(s => s.id)).size, SCREENS.length);
  for (const s of SCREENS) { assert.equal(typeof s.when, 'function', s.id); assert.equal(typeof s.act, 'function', s.id); }
});

test('stage list: taps the top row unless it is CLEAR', async () => {
  const taps = [];
  const io = { tap: (x, y) => taps.push([x, y]) };
  const fresh = obs('選擇關卡 第十三話', { lines: [{ text: '第十三話', center: [400, 556] }, { text: 'CLEAR', center: [900, 700] }] });
  const d = decide(fresh);
  assert.equal(d.id, 'stage-list');
  assert.match(await d.rule.act(fresh, io), /open newest/);
  assert.deepEqual(taps, [[585, 556]]);
  const done = obs('選擇關卡', { lines: [{ text: 'CLEAR', center: [900, 560] }] });
  assert.match(await decide(done).rule.act(done, io), /^top stage CLEAR/);
});

test('confirm-enter beats stage-list when the dialog is up; black frame waits; story skip taps the skip key', async () => {
  assert.equal(decide(obs('選擇關卡 是否進入劇情副本 確定')).id, 'confirm-enter');
  assert.equal(decide(obs('', { black: true })).id, 'black-transition');
  const taps = [];
  const d = decide(obs('x', { hashes: ['07315acac6ca7a1b'] }));
  assert.equal(d.id, 'story-dialogue');
  await d.rule.act(null, { tap: (x, y) => taps.push([x, y]) });
  assert.deepEqual(taps, [[1025, 1294]]);
});

test('battle prep flow: dialog beats prep, friend card beats friend list', () => {
  assert.equal(decide(obs('戰鬥準備 隊伍資訊 請先選擇戰友 確定')).id, 'need-friend');
  assert.equal(decide(obs('戰鬥準備 隊伍資訊 關卡資訊')).id, 'battle-prep');
  assert.equal(decide(obs('選擇戰友 官方戰友 World Guild')).id, 'friend-list');
  assert.equal(decide(obs('選擇戰友 官方戰友 個人紀錄 UID: 1036608833')).id, 'friend-card');
});

test('stage loading screen (正在前往) waits instead of stopping', () => {
  assert.equal(decide(obs('第十三話醜陋的成長戰鬥 正在前往')).id, 'loading');
});

test('battle result recognised during the Complete banner, before the loot lines', () => {
  assert.equal(decide(obs('第十三話醜陋的成長戰鬥 戰鬥結算 Complete')).id, 'battle-result');
});

test('friend request prompt is accepted (owner approved 2026-12-17)', async () => {
  const cancel = { text: '取消', center: [700, 1500] }, ok = { text: '確認', center: [300, 1500] };
  const o = obs('你剛從戰鬥獲得5友情點數 確定送出交友申請? 確認 取消', { lines: [ok, cancel] });
  const d = decide(o);
  assert.equal(d.id, 'friend-request-prompt');
  const taps = [];
  await d.rule.act(o, { tapLine: l => taps.push(l.text) });
  assert.deepEqual(taps, ['確認']);
});

test('battle intro banner waits', () => {
  assert.equal(decide(obs('0@0 ! if Battle01 /03 aPR)')).id, 'battle-intro');
  assert.equal(decide(obs('<0@0 he =~ att le01/0IN')).id, 'battle-intro');   // garbled OCR of the same banner
});

test('loot settling screen waits', () => {
  assert.equal(decide(obs('正在結算戰利品...')).id, 'loading');
});

test('dark unrecognised frame waits, but only after every other rule failed to match', () => {
  assert.equal(decide(obs('第一和 頹垣敗瓦的世界戰鬥', { black: true })).id, 'black-transition');   // truly black: first rule
  const o = obs('第一和 頹垣敗瓦的世界戰鬥');
  o.colorNear = (rect, rgb, max) => max >= 50;   // dark but not black
  assert.equal(decide(o).id, 'dark-wait');
});

test('chapter list: opens the top chapter unless it is CLEAR; never confused with the stage list', async () => {
  const taps = [], io = { tap: (x, y) => taps.push([x, y]) };
  const fresh = obs('日常與非日常 第一章 日常與非日常II NEW 第一章 日常與非日常I CLEAR', { lines: [{ text: '第一章日常與非日常II', center: [400, 556] }, { text: 'NEW', center: [900, 600] }, { text: 'CLEAR', center: [900, 780] }] });
  const d = decide(fresh);
  assert.equal(d.id, 'chapter-list');
  assert.match(await d.rule.act(fresh, io), /open newest chapter/);
  assert.deepEqual(taps, [[585, 556]]);
  const done = obs('第一章 日常與非日常II CLEAR', { lines: [{ text: 'CLEAR', center: [900, 600] }] });
  assert.match(await decide(done).rule.act(done, io), /^STOP/);
  assert.equal(decide(obs('選擇關卡 第一章 第零話')).id, 'stage-list');
});

test('full-auto screens: settings closes, revive is declined, empty stamina stops, defeat is left', async () => {
  // OCR of the real settings frame that stalled a run (2026-12-17).
  assert.equal(decide(obs('UID[1036642919) 影格幀數 畫面效果 HIGH 變更符石樣式 佳績顯示')).id, 'settings-page');
  const no = { text: '取消', center: [700, 1500] }, yes = { text: '確定', center: [300, 1500] };
  const o = obs('全隊陣亡 是否使用1粒魔法石復活? 確定 取消', { lines: [yes, no] });
  const d = decide(o);
  assert.equal(d.id, 'revive-offer');
  const taps = [];
  await d.rule.act(o, { tapLine: l => taps.push(l.text), back: () => taps.push('back') });
  assert.deepEqual(taps, ['取消']);   // never 確定: that spends 魔法石
  const st = decide(obs('體力不足 是否使用魔法石回復體力?'));
  assert.equal(st.id, 'stamina-empty');
  assert.match(st.rule.act(), /^STOP/);
  assert.equal(decide(obs('戰鬥失敗 確定')).id, 'battle-failed');
});

test('a 魔法石 stamina refill offer is never taken for the free stamina reward', () => {
  assert.notEqual(decide(obs('是否使用1粒魔法石回復體力? 確定 取消')).id, 'stamina-reward');
  assert.equal(decide(obs('回復體力 獲得10點體力 體力已回復至140點')).id, 'stamina-reward');
});

// P25: rules loosened from the replay of 94 saved stop frames.
import { encodePng, decodePng } from '../games/tower-of-saviors/screen.mjs';
import { findBlueButton } from '../games/tower-of-saviors/screens.mjs';
import { score } from '../games/tower-of-saviors/replay.mjs';

const frame = (w, h, fill) => { const px = Buffer.alloc(w * h * 4); for (let i = 0; i < w * h; i++) px.set([...fill, 255], i * 4); return { w, h, px }; };

test('decodePng reads back what encodePng wrote, scaled to 1080 wide', () => {
  const f = frame(540, 1170, [10, 20, 30]);
  f.px.set([200, 100, 50, 255], (5 * 540 + 7) * 4);
  const g = decodePng(encodePng(f));
  assert.equal(g.w, 1080); assert.equal(g.h, 2340);
  assert.deepEqual([...g.px.subarray(0, 3)], [10, 20, 30]);
  assert.deepEqual([...g.px.subarray((10 * 1080 + 14) * 4, (10 * 1080 + 14) * 4 + 3)], [200, 100, 50]);
});

test('findBlueButton finds the dark-blue 確定 button by colour, none on a plain dialog', () => {
  const f = frame(1080, 2340, [25, 24, 25]);
  assert.equal(findBlueButton(f), null);
  for (let y = 1440; y < 1520; y++) for (let x = 300; x < 780; x++) f.px.set([4, 60, 90, 255], (y * 1080 + x) * 4);
  const b = findBlueButton(f);
  assert.equal(b[0], 540); assert.ok(Math.abs(b[1] - 1480) <= 4, String(b[1]));
});

test('stage list without its header: two 劇情 tags are enough', () => {
  const lines = [{ text: '劇情', center: [319, 629] }, { text: '劇情', center: [319, 839] }];
  assert.equal(decide(obs('口上過 劇情 劇情', { lines })).id, 'stage-list');
});

test('battle prep with a split or hidden title', () => {
  assert.equal(decide(obs('戰鬥\n準備\nye卡資訊\n©隊伍空間')).id, 'battle-prep');
  assert.equal(decide(obs('ye卡資訊 ©隊伍空間 9,035©回復力 戰友技能 首批消除1組符石')).id, 'battle-prep');
});

test('fallback taps: friend request left of 取消, bonus stage and orb hint at fixed spots', async () => {
  const taps = [], io = { tap: (x, y) => taps.push([x, y]), tapLine: l => taps.push(l.text) };
  const fr = obs('你剛從戰鬥獲得5友情點數 確定送出交友申請? 取消', { lines: [{ text: '取消', center: [740, 1430] }] });
  await decide(fr).rule.act(fr, io);
  const bonus = obs('BONUS STAGE 挑戰關卡 人天0品挑1次');
  assert.equal(decide(bonus).id, 'bonus-stage');
  await decide(bonus).rule.act(bonus, io);
  const hint = obs('此關卡設有轉珠提示,需要使用嗎?');
  await decide(hint).rule.act(hint, io);
  assert.deepEqual(taps, [[390, 1430], [275, 1445], [720, 1296]]);
  assert.notEqual(decide(obs('BONUS STAGE 挑戰關卡 今天仍可挑戰 0 次')).id, 'bonus-stage');
});

test('home opens 新故事; story map opens the NEW seal; carousel and NEW row tap', async () => {
  const home = obs('召喚師基地 時光旅塔 新故事 BATTLE', { lines: [{ text: 'BATTLE', center: [539, 2174] }] });
  const taps = [];
  const io = { tap: (x, y) => taps.push([x, y]) };
  assert.equal(decide(home).id, 'home');
  await decide(home).rule.act(home, io);
  assert.deepEqual(taps.pop(), [570, 1466]);
  const map = obs('故事 嶄新第1封印 副線 BATTLE NEW', { lines: [{ text: 'BATTLE', center: [539, 2174] }, { text: 'NEW', center: [362, 1215] }] });
  assert.equal(decide(map).id, 'story-map');
  await decide(map).rule.act(map, io);
  assert.deepEqual(taps.pop(), [362, 1330]);
  const bare = obs('故事 封印 BATTLE', { lines: [{ text: 'BATTLE', center: [539, 2174] }] });
  assert.match(await decide(bare).rule.act(bare, io), /^STOP: story map/);
  const car = obs('突破第一層 完成度', { lines: [{ text: 'NEXT', center: [536, 786] }] });
  assert.equal(decide(car).id, 'episode-carousel');
});

test('replay score counts matches and lists misses', () => {
  const s = score({ a: 'x', b: 'y', c: 'z' }, { a: 'x', b: 'q', d: 'w' });
  assert.equal(s.ok, 1); assert.equal(s.n, 2);
  assert.deepEqual(s.miss, [{ file: 'b', want: 'q', got: 'y' }]);
});

test('a dimmed battle board between waves waits instead of stopping (P28)', async () => {
  const { HEART, HEART_RGB } = await import('../games/tower-of-saviors/battle.mjs');
  const f = frame(1080, 2340, [80, 30, 25]);   // dim red board area, v≈0.31
  const [hx, hy, hw, hh] = HEART;
  for (let y = hy; y < hy + hh; y++) for (let x = hx; x < hx + hw; x++) f.px.set([...HEART_RGB, 255], (y * 1080 + x) * 4);
  const o = { f, text: '', lines: [], has: () => false, line: () => null, hashNear: () => false, colorNear: () => false };
  assert.equal(decide(o).id, 'battle-dim');
});

test('battle prep picks the friend first, then starts; opening a stage resets it', async () => {
  const { prepState } = await import('../games/tower-of-saviors/screens.mjs');
  prepState.friendPicked = false;
  const prep = obs('戰鬥準備 隊伍資訊 回復力');
  const taps = [];
  const io = { tap: (x, y) => taps.push([x, y]) };
  assert.equal(decide(prep).id, 'battle-prep');
  await decide(prep).rule.act(prep, io);
  await decide(prep).rule.act(prep, io);
  assert.deepEqual(taps, [[966, 629], [893, 2239]]);
});

test('the stage-category menu is left with back, not read as a dimmed board (P39)', () => {
  assert.equal(decide(obs('育成訓練 古神遺跡 大型活動 遺跡特許 育成訓練')).id, 'stage-category');
});

test('unfinished-battle dialog resumes and never taps 放棄 (P65)', async () => {
  const o = obs('戰鬥尚未結束 你有還未結束的戰鬥 繼續 放棄', { black: false, lines: [{ text: '繼續', center: [335, 1415] }, { text: '放棄', center: [740, 1415] }] });
  const d = decide(o);
  assert.equal(d.id, 'resume-battle');
  const taps = [];
  await d.rule.act(o, { tapLine: l => taps.push(l.text), tap: () => taps.push('xy') });
  assert.deepEqual(taps, ['繼續']);
});

test('the news notice is closed with 確定 (P67)', () => {
  assert.equal(decide(obs('系統訊息 你有新情報! 確定', { black: false })).id, 'news-notice');
  assert.equal(decide(obs('簽到獎賞 確定', { black: false })).id, 'news-notice');
});
