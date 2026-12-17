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
  assert.match(await decide(done).rule.act(done, io), /^STOP/);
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

test('friend request prompt is declined, never confirmed', async () => {
  const cancel = { text: '取消', center: [700, 1500] }, ok = { text: '確認', center: [300, 1500] };
  const o = obs('你剛從戰鬥獲得5友情點數 確定送出交友申請? 確認 取消', { lines: [ok, cancel] });
  const d = decide(o);
  assert.equal(d.id, 'friend-request-prompt');
  const taps = [];
  await d.rule.act(o, { tapLine: l => taps.push(l.text) });
  assert.deepEqual(taps, ['取消']);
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
