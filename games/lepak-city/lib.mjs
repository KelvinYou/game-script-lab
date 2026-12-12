// Shared helpers for the Lepak City bot. Read-only on game state; all input is touch/tap like a finger.
// See PITFALLS.md for why each helper exists.
import { execFileSync } from 'node:child_process';

export const WS_PORT = 9333;   // P1: 9222 is taken on the Mac
export const sleep = ms => new Promise(r => setTimeout(r, ms));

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

export async function pageWs() {
  ensureForward();
  const list = await (await fetch(`http://localhost:${WS_PORT}/json`)).json();
  const pg = list.find(p => /mylepakcity/.test(p.url));
  if (!pg) throw new Error('Lepak City tab not open in Chrome on the phone');
  return pg.webSocketDebuggerUrl;
}

export async function connect() {
  const ws = new WebSocket(await pageWs());
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let id = 0; const pend = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); } };
  const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async (expression, awaitPromise = false) => {
    const d = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise });
    if (d.result?.exceptionDetails) throw new Error(d.result.exceptionDetails.exception?.description || 'eval error');
    return d.result?.result?.value;
  };
  const c = { ws, send, ev, close: () => ws.close() };
  await install(c);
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
    const els=[...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>e.offsetParent && !e.classList.contains('tracker'));   // P11: tracker repeats quest text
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
  return c.ev(`(()=>{ const t=document.body.innerText; const rm=(t.match(/RM ([\\d,.]+)/)||[])[1];
    const stars=[...document.querySelectorAll('#hudStars i')].filter(i=>i.className.trim()).length;
    const hp=(t.match(/HP\\n(\\d+) \\/ (\\d+)/)||[]).slice(1,3).join('/');
    return {rm:+String(rm).replace(/,/g,''), stars, hp, q:MGC.questState(), tracker:document.querySelector('.tracker')?.innerText, inCar:!!document.querySelector('.car-lock')?.offsetParent,
      prompts:[...document.querySelectorAll('.pk')].filter(e=>e.offsetParent).map(e=>e.innerText.replace(/\\n/g,' '))} })()`);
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
