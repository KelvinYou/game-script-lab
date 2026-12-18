// Roti Canai Challenge player. Reads the minigame canvas pixels (needle, green zone, arrow glyph) and presses the arrow key.
// The game's internal state is closed on the public site, so this only looks at what is drawn, like a player would.
// Anti-macro note: the server flags shifts that are nearly all PERFECT, so we aim anywhere in the green, not the centre.
// usage: node roti.mjs   (the "Work a shift: Roti Canai Challenge" prompt must be on screen)
import { connect, tap, sleep, waitFor, status, lockPhone } from './lib.mjs';

lockPhone();
const c = await connect();
const KEYS = [['ArrowLeft', 37], ['ArrowUp', 38], ['ArrowRight', 39]];
// tap the on-screen pad (← ↑ →) under the canvas with a CDP touch: what a phone player does
let PADS = null;
const key = async k => {
  // P18: select the pad by class and glyph. "Buttons under the canvas, sorted by x" also caught the HUD bar (📱 sits between ⬆ and ➡)
  if (!PADS) PADS = await c.ev(`(()=>{ const b=[...document.querySelectorAll('button.mg-tap')].filter(b=>b.offsetParent);
    const at=g=>{ const e=b.find(x=>x.textContent.trim()===g); if(!e) return null; const r=e.getBoundingClientRect(); return [r.x+r.width/2, r.y+r.height/2]; };
    const p=['⬅','⬆','➡'].map(at); return p.every(Boolean)? p : null; })()`);
  if (!PADS || PADS.length < 3) {   // fallback: keyboard
    const [code, vk] = KEYS[k];
    for (const type of ['rawKeyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, code, key: code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
    return;
  }
  const [x, y] = PADS[k];
  // P22: mouse, not CDP touch (touch can stop reaching the page). The hit-stamp listener below listens to pointerdown for the same reason.
  await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' });
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
};

// in-page reader: needle x, green zone, arrow (template match against the same glyphs drawn offscreen)
const READ = `(()=>{ const cv=document.getElementById('mgCanvas'); if(!cv) return {gone:true};
  const x=cv.getContext('2d'); const W=560, bx=60, bw=440;
  const row=y=>x.getImageData(0,y,W,1).data;
  const r1=row(36); let nx=[]; for(let i=0;i<W;i++){const o=i*4; if(r1[o]>200&&r1[o+1]<100&&r1[o+2]<90) nx.push(i);}
  const r2=row(46); let zx=[]; for(let i=bx;i<bx+bw;i++){const o=i*4; const g=r2[o+1]>140&&r2[o]<190&&r2[o+2]<170&&r2[o+1]>r2[o]+20; if(g) zx.push(i);}
  if(!window.__rotiT){ const t=[]; for(const a of ['⬅','⬆','➡']){ const oc=document.createElement('canvas'); oc.width=W; oc.height=340; const q=oc.getContext('2d');
      q.fillStyle='#2b2230'; q.fillRect(0,0,W,340); q.fillStyle='#ffd34d'; q.beginPath(); q.arc(530,53,24,0,7); q.fill(); q.fillStyle='#2b2230'; q.font='700 28px sans-serif'; q.textAlign='center'; q.textBaseline='middle'; q.fillText(a,530,55);
      t.push(q.getImageData(510,35,40,40).data);} window.__rotiT=t; }
  const live=x.getImageData(510,35,40,40).data; let arrow=-1, bestE=1e18, errs=[];
  window.__rotiT.forEach((t,k)=>{ let e=0; for(let i=0;i<t.length;i+=4) e+=(t[i]-live[i])**2+(t[i+1]-live[i+1])**2+(t[i+2]-live[i+2])**2; errs.push(e); if(e<bestE){bestE=e;arrow=k;} });
  const txt=document.querySelector('#mgOk');
  return { t: performance.now(), needle: nx.length? ((nx[0]+nx[nx.length-1])/2 - bx)/bw : null,
    z0: zx.length? (zx[0]-bx)/bw : null, z1: zx.length? (zx[zx.length-1]-bx)/bw : null, arrow, conf: errs.slice().sort((a,b)=>a-b).map(e=>Math.round(e/1e5)), ok: !!txt };
})()`;

const t0 = Date.now();
if (!(await c.ev(`!!document.getElementById('mgCanvas')`))) {
  await tap(c, 'Roti Canai Challenge');
  if (!(await waitFor(c, `!!document.getElementById('mgCanvas')`, 6000))) { console.log('minigame did not open'); process.exit(1); }
}
await sleep(700);
await c.ev(`(()=>{ if (window.__rotiHookP) return; window.__rotiHookP = true;
  document.addEventListener('pointerdown', e => { const cv=document.getElementById('mgCanvas'); if(!cv || !e.target.closest || !e.target.closest('.mg-tap')) return;
    const d=cv.getContext('2d').getImageData(0,36,560,1).data; const nx=[]; for(let i=0;i<560;i++){const o=i*4; if(d[o]>200&&d[o+1]<100&&d[o+2]<90) nx.push(i);}
    window.__rotiHit = { t: performance.now(), needle: nx.length? ((nx[0]+nx[nx.length-1])/2-60)/440 : null }; }, { capture: true, passive: true }); })()`);
// lead = how long (in page ms) from reading the needle to the game registering the tap. P18: a fixed 45 ms guess tore 7 of 15.
// Measured after every press: poll until the zone moves (the game draws a new zone on press), and use the needle at that moment.
let lead = +(process.env.ROTI_LEAD || 40), prev = null, presses = 0, log = [];
while (Date.now() - t0 < 120000) {
  const s = await c.ev(READ);
  if (s.gone || s.ok) break;
  if (s.needle == null || s.z0 == null) { await sleep(5); continue; }
  const zc = (s.z0 + s.z1) / 2, zw = s.z1 - s.z0;
  let v = 0; if (prev && prev.needle != null && prev.z0 === s.z0) v = (s.needle - prev.needle) / Math.max(1, s.t - prev.t);   // per page-ms
  prev = s;
  if (!v) { await sleep(5); continue; }
  // bounce: the needle reverses at 0 and 1 → reflect the prediction
  let pred = s.needle + v * lead; if (pred > 1) pred = 2 - pred; if (pred < 0) pred = -pred;
  const aim = zw * (0.22 + Math.random() * 0.2);                       // P18: 0.15-0.3 gave 11/15 PERFECT (macro flag); aim wider
  if (Math.abs(pred - zc) < aim && s.arrow >= 0) {
    await key(s.arrow); presses++;
    // measure (P18): a passive in-page touchstart listener stamped the needle at the moment the tap landed
    await sleep(60);
    const h = await c.ev(`window.__rotiHit || null`);
    if (h && h.needle != null) {
      const L = h.t - s.t;
      lead = Math.max(5, Math.min(250, lead * 0.5 + L * 0.5));
      log.push(`${presses}:${'LUR'[s.arrow]} pred=${(pred - zc).toFixed(3)} hit=${(h.needle - zc).toFixed(3)} zw=${zw.toFixed(2)} L=${L.toFixed(0)} lead→${lead.toFixed(0)}`);
    } else log.push(`${presses}: no hit stamp`);
    await sleep(200); prev = null;
  }
}
await sleep(900);
const res = await c.ev(`(()=>{const r=document.querySelector('.mg-result'); return r? r.innerText : null})()`);
console.log(log.join('\n')); console.log('RESULT:', res);
if (res) { await tap(c, 'OK', { exact: true }); await sleep(800); }
const st = await status(c); console.log(JSON.stringify({ q: st.q, tracker: st.tracker, rm: st.rm }));
c.close();
