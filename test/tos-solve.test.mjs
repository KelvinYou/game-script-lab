import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseBoard, findCombos, evaluate, applyPath, solve, cellCenter } from '../games/tower-of-saviors/solve.mjs';
import { touchMessage, interpolate, ACTION } from '../games/tower-of-saviors/touch.mjs';

// A board with no matches: colours repeat every 3 columns and shift each row.
const NONE = 'WFEWFE' + 'LDHLDH' + 'FEWFEW' + 'DHLDHL' + 'EWFEWF';

test('parseBoard rejects wrong sizes and unknown orbs', () => {
  assert.throws(() => parseBoard('WFE'), /30 orbs/);
  assert.throws(() => parseBoard('X'.repeat(30)), /unknown orb/);
  assert.equal(parseBoard('wfewfe ldhldh fewfew dhldhl ewfewf').length, 30);
});

test('a starting board without runs has no combos', () => {
  assert.equal(findCombos(parseBoard(NONE)).length, 0);
});

test('touching runs of one colour count as one combo; separate runs count apart', () => {
  // L-shape of W (row 0 cols 0-2 + col 0 rows 0-2) is one combo; FFF on row 4 is another.
  const b = parseBoard('WWWLDH' + 'WDHLED' + 'WHLDEH' + 'DLHEDL' + 'FFFDLE');
  const g = findCombos(b);
  assert.equal(g.length, 2);
  assert.deepEqual(g.map(x => x.length).sort(), [3, 5]);
});

test('unknown orbs never match', () => {
  assert.equal(findCombos(parseBoard('???DLH' + NONE.slice(6))).length, 0);
});

test('cascades from falling orbs are counted, skyfall is not', () => {
  // Column 0 is H H F H L. Clearing FFF on row 2 drops the top two H onto the third: HHH.
  const b = parseBoard('HEDLWD' + 'HLWDEL' + 'FFFWDE' + 'HDELWD' + 'LWLELW');
  const e = evaluate(b);
  assert.equal(e.firstWave, 1);
  assert.equal(e.combos, 2);
  assert.deepEqual(e.waves.map(w => w.map(g => g.color)), [['F'], ['H']]);
});

test('applyPath carries the held orb and shifts the others back', () => {
  const b = parseBoard(NONE);
  const moved = applyPath(b, [[0, 0], [0, 1], [0, 2]]);
  assert.deepEqual(moved.slice(0, 3), ['F', 'E', 'W']);
});

test('solver finds a combo on a board that is one swap away', () => {
  // Row 0: W F W ... swapping (0,1) with (1,1)=W gives WWW.
  const b = parseBoard('WFWLDH' + 'DWHLEF' + 'HLDEHL' + 'EDLHFD' + 'LHEDLE');
  const r = solve(b, { maxSteps: 4, beam: 200 });
  assert.ok(r.combos >= 1, `expected a combo, got ${r.combos}`);
  assert.equal(evaluate(applyPath(b, r.path)).combos, r.combos);   // the reported score matches the path
});

test('solver respects maxSteps and never walks through unknown orbs', () => {
  const b = parseBoard('?' + NONE.slice(1));
  const r = solve(b, { maxSteps: 6, beam: 100 });
  assert.ok(r.steps <= 6);
  assert.ok(!r.path.some(([y, x]) => y === 0 && x === 0));
});

test('cell centres map rows to y and columns to x', () => {
  assert.deepEqual(cellCenter([0, 0], { x: 10, y: 100, cell: 20 }), [20, 110]);
  assert.deepEqual(cellCenter([4, 5], { x: 10, y: 100, cell: 20 }), [120, 190]);
});

test('touch message matches the scrcpy 5.1 layout', () => {
  const m = touchMessage(ACTION.MOVE, 540, 1200, [1080, 2340]);
  assert.equal(m.length, 32);
  assert.equal(m[0], 2);
  assert.equal(m[1], 2);
  assert.equal(m.readBigInt64BE(2), 1n);
  assert.equal(m.readInt32BE(10), 540);
  assert.equal(m.readInt32BE(14), 1200);
  assert.equal(m.readUInt16BE(18), 1080);
  assert.equal(m.readUInt16BE(20), 2340);
  assert.equal(m.readUInt16BE(22), 0xffff);
  assert.equal(touchMessage(ACTION.UP, 0, 0, [1, 1]).readUInt16BE(22), 0);
});

test('interpolate visits every corner and spaces samples', () => {
  const pts = interpolate([[0, 0], [100, 0], [100, 50]], 20);
  assert.deepEqual(pts[0], [0, 0]);
  assert.ok(pts.some(([x, y]) => x === 100 && y === 0), 'the corner itself is a sample');
  assert.deepEqual(pts.at(-1), [100, 50]);
  for (let i = 1; i < pts.length; i++) assert.ok(Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) <= 20.0001);
});

test('every Tower of Saviors pitfall declares how it is enforced', async () => {
  const { readFileSync } = await import('node:fs');
  const { parsePitfalls, audit } = await import('../games/lepak-city/pitfalls-audit.mjs');
  const r = audit(parsePitfalls(readFileSync(new URL('../games/tower-of-saviors/PITFALLS.md', import.meta.url), 'utf8')));
  assert.ok(r.total >= 1);
  assert.deepEqual(r.missing, []);
});

test('solve command works without a device', () => {
  const entry = fileURLToPath(new URL('../run.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [entry, 'tower-of-saviors', 'solve', 'WFWLDHDWHLEFHLDEHLEDLHFDLHEDLE', '4'], {
    encoding: 'utf8', env: { ...process.env, PATH: '' }, timeout: 20000,
  });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /combos [1-9]/);
});

test('guarded retries a timed-out adb call once, then fails with a clear message', async () => {
  const { guarded } = await import('../games/tower-of-saviors/touch.mjs');
  const timeout = () => Object.assign(new Error('spawnSync adb ETIMEDOUT'), { code: 'ETIMEDOUT' });
  let n = 0;
  assert.equal(guarded(() => { if (++n < 2) throw timeout(); return 'ok'; }), 'ok');
  assert.equal(n, 2);
  n = 0;
  assert.throws(() => guarded(() => { n++; throw timeout(); }, { label: 'adb exec-out screencap' }), /adb exec-out screencap timed out.*hung/);
  assert.equal(n, 2);
  assert.throws(() => guarded(() => { throw new Error('boom'); }), /boom/);   // other errors pass through untouched
});
