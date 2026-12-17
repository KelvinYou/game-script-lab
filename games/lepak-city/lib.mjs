// Shared helpers for the Lepak City bot. Read-only on game state; all input is touch/tap like a finger.
// See PITFALLS.md for why each helper exists.
import { execFileSync } from 'node:child_process';

export const WS_PORT = 9333;   // P1: 9222 is taken on the Mac
export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const joystickBounds = `(()=>{
  const stick=document.querySelector('#stick');
  const b=stick?.getBoundingClientRect();
  if (!b?.width || !b.height) return null;
  const x=b.x+b.width/2, y=b.y+b.height/2;
  return stick.contains(document.elementFromPoint(x,y)) ? [x,y,Math.min(b.width,b.height)/2-5] : null;
})()`;

const rawAdb = args => execFileSync('adb', args, { encoding: 'utf8' });
// P13: USB and Wi-Fi (adb tcpip 5555) may both be attached → always pin one serial, USB first, Wi-Fi as fallback
let SERIAL = process.env.LEPAK_SERIAL || null;
function pickSerial() {
  const dev = rawAdb(['devices']).split('\n').slice(1).filter(l => /\tdevice$/.test(l)).map(l => l.split('\t')[0]);
  if (!dev.length) {
    const wifi = process.env.LEPAK_WIFI;
    if (wifi) { try { rawAdb(['connect', wifi]); } catch {} }
    const again = rawAdb(['devices']).split('\n').slice(1).filter(l => /\tdevice$/.test(l)).map(l => l.split('\t')[0]);
    if (!again.length) throw new Error('PHONE NOT CONNECTED: no USB or Wi-Fi adb device. Re-plug USB, unlock the phone, accept the USB-debugging prompt.');
    return again[0];
  }
  return dev.find(s => !s.includes(':')) || dev[0];
}
export function adb(...args) {
  if (!SERIAL) SERIAL = pickSerial();
  try { return rawAdb(['-s', SERIAL, ...args]); }
  catch (e) { SERIAL = pickSerial(); return rawAdb(['-s', SERIAL, ...args]); }  // link switched mid-run
}
// P13: fail fast with a clear message, not a fetch stack trace
export function ensureForward() {
  SERIAL = pickSerial();
  adb('forward', `tcp:${WS_PORT}`, 'localabstract:chrome_devtools_remote');
}

// P29: the phone sleeps or locks mid-session and Chrome DevTools disappears with it
const CHROME = 'com.android.chrome';
const GAME_URL = 'https://play.mylepakcity.com';
const CDP_TIMEOUT_MS = 15000;
const SCREEN_WAIT_S = 30;   // welcome screen and room picker: how long to wait for the game to become ready
export function phoneState(powerDump, focusDump) {
  return {
    awake: /mWakefulness=Awake/.test(powerDump),
    locked: /Keyguard|AOD|NotificationShade|Bouncer|StatusBar/i.test(focusDump),   // lock screen or always-on display has focus
  };
}
const readState = () => phoneState(adb('shell', 'dumpsys', 'power'), (adb('shell', 'dumpsys', 'window').match(/mCurrentFocus=.*/) || [''])[0]);   // only the focused window, the full dump always lists Keyguard/StatusBar
async function devtoolsTabs() {
  try { return await (await fetch(`http://localhost:${WS_PORT}/json`, { signal: AbortSignal.timeout(2000) })).json(); }
  catch { return null; }
}
// Wake, dismiss a non-secure lock screen, bring Chrome forward and open the game if its tab is missing.
// It never types a PIN: a secure lock screen needs the owner (throws PHONE LOCKED).
export async function wakePhone() {
  let st = readState();
  if (!st.awake) { adb('shell', 'input', 'keyevent', 'KEYCODE_WAKEUP'); await sleep(1000); }
  st = readState();
  if (st.locked) {
    adb('shell', 'wm', 'dismiss-keyguard'); await sleep(800);
    const [w, h] = (adb('shell', 'wm', 'size').match(/(\d+)x(\d+)/) || [, 1080, 2340]).slice(1).map(Number);
    adb('shell', 'input', 'swipe', String(w / 2 | 0), String(h * 0.77 | 0), String(w / 2 | 0), String(h * 0.26 | 0), '250'); await sleep(1000);
    st = readState();
    if (st.locked) throw new Error('PHONE LOCKED: a PIN or fingerprint is needed. Unlock the phone once, then retry.');
  }
  adb('shell', 'am', 'start', '-n', `${CHROME}/com.google.android.apps.chrome.Main`);
  adb('forward', `tcp:${WS_PORT}`, 'localabstract:chrome_devtools_remote');
  let tabs = null;
  for (let i = 0; i < 10 && !tabs; i++) { await sleep(1000); tabs = await devtoolsTabs(); }
  if (!tabs) throw new Error('Chrome opened but DevTools is still unavailable.');
  if (!tabs.some(t => /mylepakcity/.test(t.url))) {
    adb('shell', 'am', 'start', '-a', 'android.intent.action.VIEW', '-d', GAME_URL, CHROME);
    for (let i = 0; i < 20 && !tabs.some(t => /mylepakcity/.test(t.url)); i++) { await sleep(1000); tabs = (await devtoolsTabs()) ?? tabs; }
  }
  return 'phone ready';
}

export async function pageWs() {
  ensureForward();
  let list = await devtoolsTabs();
  // P29: DevTools still answers while the screen is off, but the game does not run, so check the screen too
  const asleep = !process.env.LEPAK_NO_WAKE && !readState().awake;
  if (asleep || !list || !list.some(p => /mylepakcity/.test(p.url))) {
    if (process.env.LEPAK_NO_WAKE) throw new Error(list ? 'Lepak City tab not open in Chrome on the phone' : 'Chrome DevTools is unavailable. Bring the existing Lepak City tab to the foreground on the phone and retry.');
    console.error('Game tab unavailable, waking the phone…');
    await wakePhone();
    list = await devtoolsTabs();
  }
  const pg = list?.find(p => /mylepakcity/.test(p.url));
  if (!pg) throw new Error('Lepak City tab not open in Chrome on the phone');
  // P29: a background tab accepts the socket but never answers Runtime.evaluate, so bring it to the front
  try { await fetch(`http://localhost:${WS_PORT}/json/activate/${pg.id}`, { signal: AbortSignal.timeout(2000) }); } catch {}
  return pg.webSocketDebuggerUrl;
}

// Taps `button` while `seen` is on the page, then waits until the screen is gone and the game API is ready.
async function passScreen(c, seen, button) {
  const here = () => c.ev(`/${seen.source}/.test(document.body.innerText)`);
  if (!(await here())) return;
  console.error(`Screen "${seen.source}" is showing, tapping "${button}"…`);
  if (!(await tap(c, button))) throw new Error(`Could not find the "${button}" button on the "${seen.source}" screen`);
  for (let i = 0; i < SCREEN_WAIT_S; i++) {
    await sleep(1000);
    if (!(await here()) && await c.ev(`typeof window.MGC?.questState === 'function'`)) return;
  }
}

export async function connect() {
  const ws = new WebSocket(await pageWs());
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const i = ++id;
    const timer = setTimeout(() => { pend.delete(i); reject(new Error(`CDP ${method} timed out after ${CDP_TIMEOUT_MS / 1000} s: the game tab may be in the background (P29)`)); }, CDP_TIMEOUT_MS);
    pend.set(i, d => { clearTimeout(timer); resolve(d); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expression, awaitPromise = false) => {
    const d = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'eval error');
    return d.result?.result?.value;
  };
  const c = { ws, send, ev, close: () => ws.close() };
  await install(c);
  // P29: after a sleep the page reloads to the welcome screen, then the room picker.
  // Quick join only picks a normal room with no fighting players, never a PvP room.
  if (!process.env.LEPAK_NO_WAKE) {
    await passScreen(c, /Jom main/, 'Jom main');
    await passScreen(c, /Choose your room/, 'Quick join');
  }
  return c;
}

// P6/P12: scene capture + toast log, re-installed after a page reload
export async function install(c) {
  await c.ev(`(()=>{ if(!window.__cap){ const R=MGC.mainRenderer, o=R.render.bind(R); window.__cap={}; R.render=function(s,cam){window.__cap.s=s;window.__cap.c=cam;return o(s,cam)}; }
    if(!window.__toasts){ window.__toasts=[]; new MutationObserver(ms=>{ for(const m of ms) for(const n of m.addedNodes){ if(n.nodeType===1 && /toast/i.test(n.className||'')) window.__toasts.push([new Date().toTimeString().slice(0,8), n.innerText.replace(/\\n/g,' ')]); } }).observe(document.body,{childList:true,subtree:true}); }
    return true })()`);
  await sleep(300);
}

// P3: synthetic DOM clicks sometimes don't register (the teh tarik order) → real adb tap on the element's centre
export async function tap(c, match, { exact = false, sel = 'button,.pk,[role=button]', scroll = true } = {}) {
  const r = await c.ev(`(()=>{ const q=${JSON.stringify(match)}, ex=${exact};
    const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>e.getClientRects().length && getComputedStyle(e).visibility==='visible' && !e.classList.contains('tracker'));   // P11: tracker repeats quest text
    const t=els.find(e=>{const s=e.innerText.replace(/\\s+/g,' ').trim(); return ex? s===q : s.includes(q)});
    if(!t) return null; ${scroll ? "t.scrollIntoView({block:'center'});" : ''} const b=t.getBoundingClientRect();
    return {dpr:devicePixelRatio, x:(b.x+b.width/2)*devicePixelRatio, y:(b.y+b.height/2)*devicePixelRatio, txt:t.innerText.replace(/\\n/g,' ')} })()`);
  if (!r) return null;
  // P22: Chrome's touch path can get stuck (no touch/pointer events at all, even from adb taps): click with a CDP mouse
  // event at the CSS centre instead. These are trusted events, unlike the element.click() of P3.
  const x = r.x / r.dpr, y = r.y / r.dpr;
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased'])
    await c.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', buttons: type === 'mousePressed' ? 1 : 0, clickCount: 1 });
  await sleep(700);
  return r.txt;
}

export async function waitFor(c, jsCond, ms = 30000, every = 1000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) { if (await c.ev(jsCond)) return true; await sleep(every); }
  return false;
}

// P4: the tracker chip TOGGLES the GPS; only tap it when it's off
export async function gpsOn(c) {
  const on = await c.ev(`document.querySelector('.tracker')?.classList.contains('gps-on')`);
  if (!on) { await c.ev(`document.querySelector('.tracker').click()`); await sleep(1200); }
  // P19: count the arrows from the scene itself. window.__gpsMesh is only set by nav.mjs and is lost on a page reload (district change)
  return c.ev(`(()=>{ const s=window.__cap&&window.__cap.s; if(!s) return -1; let n=0; s.children.forEach(o=>{ if(o.isInstancedMesh&&o.material&&o.material.color&&o.material.color.getHexString()==='ffd34d') n=Math.max(n,o.count); }); return n; })()`);
}

// P20: trigger a prompt by its hotkey (E/F/R/B/L…), not by tapping: a tap can land on a 3D player behind the prompt
export async function press(c, k) {
  const code = /^[a-z]$/i.test(k) ? 'Key' + k.toUpperCase() : k, vk = /^[a-z]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : ({ Escape: 27 }[k] || 0);
  await c.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', code, key: k, windowsVirtualKeyCode: vk }); await sleep(80);
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', code, key: k, windowsVirtualKeyCode: vk }); await sleep(900);
}

// P8: snapshot money / stars / hp / quest so every action can be diffed and post-mortemed
export async function status(c) {
  const snapshot = await c.ev(`(()=>{ const t=document.body.innerText; const rm=(t.match(/RM ([\\d,.]+)/)||[])[1];
    const stars=[...document.querySelectorAll('#hudStars i')].filter(i=>i.className.trim()).length;
    const hp=(t.match(/HP\\n(\\d+) \\/ (\\d+)/)||[]).slice(1,3).join('/');
    if (!hp || !rm || typeof window.MGC?.questState !== 'function') return null;
    return {district:MGC.DISTRICT, rm:+String(rm).replace(/,/g,''), stars, hp, q:MGC.questState(), tracker:document.querySelector('#trkStep')?.innerText, inCar:!!document.querySelector('.car-lock')?.offsetParent,
      prompts:[...document.querySelectorAll('.pk')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n/g,' '))} })()`);
  if (!snapshot) throw new Error('Lepak City is not ready for input. If the welcome screen shows Jom main, tap it. During a district transfer, wait for cash and HP to return.');
  return snapshot;
}
export async function toasts(c, since = 0) { return c.ev(`(window.__toasts||[]).slice(${since})`); }

export function diff(a, b) {
  const out = [];
  if (a.rm !== b.rm) out.push(`RM ${a.rm} → ${b.rm} (${(b.rm - a.rm).toFixed(2)})`);
  if (a.stars !== b.stars) out.push(`stars ${a.stars} → ${b.stars}`);
  if (a.hp !== b.hp) out.push(`HP ${a.hp} → ${b.hp}`);
  if (JSON.stringify(a.q) !== JSON.stringify(b.q)) out.push(`quest ${a.q.cur}#${a.q.step} → ${b.q.cur}#${b.q.step}`);
  return out;
}
