// One driving process per phone, across every game (Tower of Saviors P26): two runs once dragged the same board
// at once and seven turns of 7–8 combos did no damage. The lock lives in ~/.phone-locks (PHONE_LOCK_DIR overrides),
// shared with ~/Documents/dev/social-lab (scripts/phone.py, same pid-in-file protocol), so a game bot and a
// posting flow never drive the same phone at once. Key it by deviceId(): the same phone over USB and Wi-Fi
// has two adb serials but one ro.serialno.
import { openSync, writeSync, closeSync, readFileSync, unlinkSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const lockDir = () => process.env.PHONE_LOCK_DIR || join(homedir(), '.phone-locks');
export const lockFile = (id = 'default') => join(lockDir(), `${String(id).replace(/[^\w.-]/g, '_')}.lock`);
// Hardware serial of the phone behind an adb wrapper from shared/adb.mjs; falls back to the adb serial.
export const deviceId = (adb, serial) => { try { return String(adb('shell', 'getprop', 'ro.serialno')).trim() || serial(); } catch { return serial(); } };
const alive = pid => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// Take the lock or throw with the holder's pid. A lock left by a dead process is taken over.
export function acquire(file = lockFile(), pid = process.pid) {
  mkdirSync(join(file, '..'), { recursive: true });
  for (let tries = 0; tries < 2; tries++) {
    try {
      const fd = openSync(file, 'wx'); writeSync(fd, String(pid)); closeSync(fd);
      const release = () => { try { if (readFileSync(file, 'utf8') === String(pid)) unlinkSync(file); } catch {} };
      process.once('exit', release);
      return release;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const holder = Number(readFileSync(file, 'utf8')) || 0;
      if (holder && holder !== pid && alive(holder)) throw new Error(`another run (pid ${holder}) is driving this phone; stop it first (lock ${file})`);
      try { unlinkSync(file); } catch {}
    }
  }
  throw new Error(`could not take ${file}`);
}
