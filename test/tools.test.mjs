import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { summarize, parseRunlog } from '../games/lepak-city/summary.mjs';
import { parsePitfalls, audit } from '../games/lepak-city/pitfalls-audit.mjs';

test('every real pitfall declares how it is enforced', () => {
  const md = readFileSync(fileURLToPath(new URL('../games/lepak-city/PITFALLS.md', import.meta.url)), 'utf8');
  const r = audit(parsePitfalls(md));
  assert.ok(r.total >= 28);
  assert.deepEqual(r.missing.map(e => e.id), [], 'add an "Enforced by:" line with [code]/[test]/[text]/[note]');
});

test('audit parses tags and flags untagged entries', () => {
  const md = '### P1: a (2026-12-11)\n- **Enforced by:** [code] x. [text] y.\n\n### P2: b\n- **Fix:** z\n';
  const r = audit(parsePitfalls(md));
  assert.deepEqual(r.missing.map(e => e.id), ['P2']);
  assert.deepEqual(r.debt.map(e => e.id), ['P1']);
});

const rec = (t, cmd, hp, rm, incident = [], cur = 'a') => ({ t, cmd, after: { hp, rm, q: { cur } }, incident });

test('summary counts incidents, HP loss and money per day', () => {
  const rows = summarize([
    rec('2026-12-11T01:00:00Z', 'status', '100/100', 10),
    rec('2026-12-11T01:05:00Z', 'walk', '100/100', 10),
    rec('2026-12-11T01:10:00Z', 'drive', '82/100', 5, ['HP lost', 'money lost during movement'], 'b'),
    rec('2026-12-12T01:00:00Z', 'walk', '90/100', 20),
  ]);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { day: '2026-12-11', calls: 3, moves: 2, incidents: 1, incidentTypes: { 'HP lost': 1, 'money lost during movement': 1 }, incidentsPer10Moves: 5, hpLost: 18, rmNet: -5, questsSeen: 2 });
  assert.equal(rows[1].hpLost, 0, 'HP change across days is not counted');
});

test('summary skips malformed lines and records without a timestamp', () => {
  assert.deepEqual(summarize(parseRunlog('not json\n{"cmd":"walk"}\n')), []);
});

import { phoneState } from '../games/lepak-city/lib.mjs';

test('phoneState tells sleeping, locked and ready apart', () => {
  assert.deepEqual(phoneState('mWakefulness=Asleep', 'mCurrentFocus=Window{1 u0 AOD}'), { awake: false, locked: true });
  assert.deepEqual(phoneState('mWakefulness=Awake', 'mCurrentFocus=Window{1 u0 NotificationShade}'), { awake: true, locked: true });
  assert.deepEqual(phoneState('mWakefulness=Awake', 'mCurrentFocus=Window{1 u0 com.android.chrome/org.chromium.chrome.browser.ChromeTabbedActivity}'), { awake: true, locked: false });
});

import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('wake refuses to continue on a secure lock screen and never types a PIN', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fake-adb-'));
  const log = join(dir, 'calls.log');
  writeFileSync(join(dir, 'adb'), `#!/bin/sh
echo "$@" >> "${log}"
case "$*" in
  devices*) printf 'List of devices attached\\nFAKE\\tdevice\\n' ;;
  *"dumpsys power"*) echo 'mWakefulness=Asleep' ;;
  *"dumpsys window"*) echo 'mCurrentFocus=Window{1 u0 NotificationShade}' ;;
  *"wm size"*) echo 'Physical size: 1080x2340' ;;
esac
`);
  chmodSync(join(dir, 'adb'), 0o755);
  const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [entry, 'lepak-city', 'wake'], { encoding: 'utf8', env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, timeout: 20000 });
  assert.equal(r.status, 1);
  assert.match(r.stderr, /PHONE LOCKED/);
  const calls = readFileSync(log, 'utf8');
  assert.match(calls, /KEYCODE_WAKEUP/);
  assert.doesNotMatch(calls, /input text|KEYCODE_\d|keyevent KEYCODE_ENTER/, 'must not enter a PIN');
});
