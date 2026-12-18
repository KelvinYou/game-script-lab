import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseDevices, preferUsb } from '../shared/adb.mjs';
import { cdpClient } from '../shared/cdp.mjs';
import { lockFile, lockDir, deviceId } from '../shared/lock.mjs';
import { parsePitfalls, audit, pitfallFiles } from '../shared/pitfalls-audit.mjs';

test('every game has a PITFALLS.md, and every entry declares how it is enforced', () => {
  const games = readdirSync(fileURLToPath(new URL('../games', import.meta.url)), { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  const files = pitfallFiles();
  assert.deepEqual(files.map(f => basename(dirname(f))).sort(), games.sort(), 'each games/<id>/ needs a PITFALLS.md');
  for (const file of files) {
    const r = audit(parsePitfalls(readFileSync(file, 'utf8')));
    assert.deepEqual(r.missing.map(e => e.id), [], `${file}: add an "Enforced by:" line with [code]/[test]/[text]/[note]`);
  }
});

test('adb: USB is preferred over a Wi-Fi serial; offline devices are ignored', () => {
  const out = 'List of devices attached\n192.168.1.5:5555\tdevice\nABC123\tdevice\nDEF\toffline\n\n';
  assert.deepEqual(parseDevices(out), ['192.168.1.5:5555', 'ABC123']);
  assert.equal(preferUsb(parseDevices(out)), 'ABC123');
  assert.equal(preferUsb(['192.168.1.5:5555']), '192.168.1.5:5555');
});

test('lock: one file per phone in the shared lock dir, whatever game or repo asks', () => {
  assert.equal(lockFile('394682dc'), lockFile('394682dc'));
  assert.match(lockFile('192.168.1.5:5555'), /\/192\.168\.1\.5_5555\.lock$/);
  assert.equal(dirname(lockFile('x')), lockDir());
  assert.equal(deviceId(() => '394682dc\n', () => 'ip:5555'), '394682dc');   // USB and Wi-Fi share one lock
  assert.equal(deviceId(() => { throw new Error('offline'); }, () => 'ip:5555'), 'ip:5555');
});

class FakeSocket extends EventTarget {
  sent = [];
  send(m) { this.sent.push(JSON.parse(m)); }
  reply(msg) { this.dispatchEvent(Object.assign(new Event('message'), { data: JSON.stringify(msg) })); }
  close() { this.dispatchEvent(new Event('close')); }
}

test('cdp: result, page exception, protocol error', async () => {
  const ws = new FakeSocket(); const c = cdpClient(ws);
  const ok = c.evaluate('1+1');
  ws.reply({ id: 1, result: { result: { value: 2 } } });
  assert.equal(await ok, 2);
  const thrown = c.evaluate('boom()');
  ws.reply({ id: 2, result: { exceptionDetails: { exception: { description: 'ReferenceError: boom' } } } });
  await assert.rejects(thrown, /ReferenceError: boom/);
  const bad = c.send('Nope.method');
  ws.reply({ id: 3, error: { message: 'method not found' } });
  await assert.rejects(bad, /Nope.method: method not found/);
  assert.equal(ws.sent[0].sessionId, undefined);
});

test('cdp: a silent tab times out with the hint; a closed socket fails pending calls', async () => {
  const ws = new FakeSocket();
  await assert.rejects(cdpClient(ws, { timeoutMs: 20, hint: 'tab in background' }).send('Runtime.evaluate'), /timed out after 0.02 s: tab in background/);
  const pending = cdpClient(ws).send('Page.navigate', {}, 'S1');
  assert.equal(ws.sent.at(-1).sessionId, 'S1');
  ws.close();
  await assert.rejects(pending, /closed during Page.navigate/);
});
