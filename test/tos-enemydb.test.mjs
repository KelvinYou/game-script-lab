import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDb, summarize } from '../games/tower-of-saviors/enemydb.mjs';
import { parseRules } from '../games/tower-of-saviors/rules.mjs';
import { battleLoop } from '../games/tower-of-saviors/battle.mjs';

const tmp = () => join(mkdtempSync(join(tmpdir(), 'tos-db-')), 'enemies.json');
const H1 = '0123456789abcdef', H1_NEAR = '0123456789abcdee', H2 = 'fedcba9876543210';

test('summarize: skills in plain words, 無技能 when the panel had no rule', () => {
  assert.deepEqual(summarize(parseRules('【全消光盾】首批消除場上所有光符石')), ['全消L']);
  assert.deepEqual(summarize(parseRules('【≥5粒水符石盾】消除≥5粒水符石才能對敵人造成傷害')), ['≥5粒W']);
  assert.deepEqual(summarize(parseRules('史萊姆 攻擊 100 防禦 10')), ['無技能']);
});

test('store/lookup: same scene within a few bits hits, another scene misses; skill-less enemies are cached too', () => {
  const file = tmp();
  const db = openDb(file);
  db.store({ hash: H1, text: '攻擊 100 防禦 10', rules: parseRules('攻擊 100 防禦 10') });
  assert.equal(db.lookup(H1_NEAR).summary[0], '無技能');
  assert.equal(db.lookup(H2), null);
  assert.ok(existsSync(file));
  assert.equal(openDb(file).data.enemies.length, 1);   // persisted
  db.store({ hash: H1_NEAR, text: 'x', rules: parseRules('x') });
  assert.equal(db.data.enemies.length, 1);              // same enemy updates, not duplicates
  assert.equal(db.data.enemies[0].seen, 2);
});

test('unrecognised rules are logged for the parser, never cached', () => {
  const db = openDb(tmp());
  const r = parseRules('【奇怪新盾】首批做某事才能造成傷害');
  assert.equal(db.store({ hash: H2, text: '【奇怪新盾】首批做某事才能造成傷害', rules: r }), null);
  assert.equal(db.data.enemies.length, 0);
  assert.equal(db.data.unknownLog.length, 1);
});

const clock = () => { let t = 0; return { now: () => t, sleep: async ms => { t += ms; } }; };
const B1 = 'WFEWFELDHLDHFEWFEWDHLDHLEWFEWF';
const emptyRules = parseRules('');

function harness(db, hashOf) {
  let reads = [], k = 0;
  const states = [{ hp: { px: 600, bars: [{ x0: 200, y: 898, len: 600 }] } }, { hp: { px: 300, bars: [{ x0: 200, y: 898, len: 300 }] } }, { b: null }];
  const logs = [];
  const run = () => battleLoop({
    capture: () => states[k], read: s => s.b === null ? '?'.repeat(30) : B1, hp: s => s.hp, team: () => 1, ...clock(), db, sceneHash: hashOf,
    touch: { drag: async () => { k++; return { samples: 1, ms: 1 }; } },
    readRules: async xs => { reads.push(xs); return { rules: emptyRules, unread: false, ms: 5, presses: xs.length, reads: xs.map(x => ({ x, text: '攻擊 100 防禦 10' })) }; },
    satisfied: () => true, buildBonus: () => () => 0, log: r => logs.push(r),
  }, { maxSteps: 4 });
  return { run, reads, logs };
}

test('battleLoop: first sight reads the panel and records it; the next time the library answers with no long-press', async () => {
  const db = openDb(tmp());
  const a = harness(db, () => H1);
  await a.run();
  assert.equal(a.reads.length, 1);
  assert.equal(db.data.enemies.length, 1);
  assert.equal(a.logs[0].ms.rulesSource, 'panel');

  const b = harness(db, () => H1_NEAR);
  await b.run();
  assert.equal(b.reads.length, 0);                       // library hit: nothing pressed
  assert.equal(b.logs[0].ms.rulesSource, 'cache');
  assert.equal(b.logs[0].ms.rulesPresses, 0);
  assert.equal(db.data.enemies[0].seen, 2);
});
