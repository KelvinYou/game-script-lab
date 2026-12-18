// One adb wrapper for every phone experiment. Each rule below was learned the hard way in one game:
// - pin one serial, USB first, Wi-Fi fallback (Lepak City P13: "more than one device" with USB + Wi-Fi attached)
// - every call has a deadline, one retry, then a loud failure (Tower of Saviors: a hung screencap once blocked a run
//   for 20 min with no output; Lepak City had no deadline at all before this module)
import { execFileSync } from 'node:child_process';

export const ADB_TIMEOUT_MS = 25000;
const base = { timeout: ADB_TIMEOUT_MS, killSignal: 'SIGKILL' };

// Retry a timed-out call once, then throw a message that says what to do. Other errors pass through untouched.
export function guarded(call, { tries = 2, label = 'adb' } = {}) {
  for (let i = 1; ; i++) {
    try { return call(); } catch (e) {
      if (e.code !== 'ETIMEDOUT') throw e;
      if (i >= tries) throw Object.assign(new Error(`${label} timed out after ${tries} tries of ${ADB_TIMEOUT_MS / 1000}s: the phone or adb is hung (unplug and replug USB, then \`adb kill-server\`)`), { code: 'ADB_HUNG' });
    }
  }
}

export function parseDevices(out) {
  return out.split('\n').slice(1).filter(l => /\tdevice$/.test(l)).map(l => l.split('\t')[0]);
}
export const preferUsb = devices => devices.find(s => !s.includes(':')) || devices[0];

// serialEnv pins a device; wifiEnv is an optional `<ip>:5555` tried when no device is listed.
// repickOnError: after a failed call, pick the device again and retry once (the link may have switched USB ↔ Wi-Fi).
export function createAdb({ serialEnv, wifiEnv, repickOnError = false } = {}) {
  let SERIAL = (serialEnv && process.env[serialEnv]) || null;
  const devices = () => parseDevices(guarded(() => execFileSync('adb', ['devices'], { ...base, encoding: 'utf8' }), { label: 'adb devices' }));
  function pickSerial() {
    let dev = devices();
    const wifi = wifiEnv && process.env[wifiEnv];
    if (!dev.length && wifi) {
      try { execFileSync('adb', ['connect', wifi], { ...base, encoding: 'utf8' }); } catch {}
      dev = devices();
    }
    if (!dev.length) {
      const hint = wifiEnv && !wifi ? ` For a Wi-Fi fallback, set ${wifiEnv}=<phone-ip>:5555 after \`adb tcpip 5555\`.` : '';
      throw new Error(`PHONE NOT CONNECTED: no ${wifi ? 'USB or Wi-Fi ' : ''}adb device. Re-plug USB, unlock the phone, accept the USB-debugging prompt.${hint}`);
    }
    return preferUsb(dev);
  }
  const serial = () => (SERIAL ??= pickSerial());
  const repick = () => (SERIAL = (serialEnv && process.env[serialEnv]) || pickSerial());   // a pinned serial stays pinned
  const run = (args, opts) => guarded(() => execFileSync('adb', ['-s', serial(), ...args], { ...base, ...opts }), { label: `adb ${args.slice(0, 2).join(' ')}` });
  const withRepick = fn => {
    try { return fn(); } catch (e) {
      if (!repickOnError || e.code === 'ADB_HUNG') throw e;
      repick();
      return fn();
    }
  };
  function adb(...args) { return withRepick(() => run(args, { encoding: 'utf8' })); }
  adb.raw = (...args) => withRepick(() => run(args, { maxBuffer: 64 << 20 }));   // binary output (screencap)
  return { adb, serial, repick, pickSerial };
}
