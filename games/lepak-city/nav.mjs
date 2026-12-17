// Walk along the in-game GPS arrows (read-only) by holding the touch joystick via CDP.
// usage: node nav.mjs [stopDist=2.5] [timeoutSec=90] [run=0]
import { joystickBounds, sleep } from './lib.mjs';

const WS = process.env.LEPAK_WS;
const stopDist = +(process.argv[2] || 2.5), timeout = +(process.argv[3] || 90) * 1000, RUN = process.argv[4] === '1';
const TARGET = process.env.LEPAK_TARGET ? process.env.LEPAK_TARGET.split(',').map(Number) : null;
const QUEST = process.env.LEPAK_QUEST_WALK;
const PLAYER = process.env.LEPAK_PLAYER;
const STOP_PROMPT = process.env.LEPAK_STOP_PROMPT;
const ws = new WebSocket(WS);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
const evalv = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true }))?.result?.value;
const STATE = `(()=>{const {s,c}=window.__cap; let gm=null; s.children.forEach(o=>{ if(o.isInstancedMesh&&o.material&&o.material.color&&o.material.color.getHexString()==='ffd34d'&&(!gm||o.count>gm.count)) gm=o}); window.__gpsMesh=gm;
 const pts=[]; if(gm){const M=new THREE.Matrix4(),v=new THREE.Vector3(); for(let i=0;i<gm.count;i++){gm.getMatrixAt(i,M); v.setFromMatrixPosition(M); pts.push([v.x,v.z])}}
 const dir=new THREE.Vector3(); c.getWorldDirection(dir);
 /* P17/P25: the player is the character the camera aims at, at head height (3D distance from the view ray; the true player scores
    about 0.03-0.1). Keep the same object between ticks (window.__meObj) unless it stops matching: positions jumped between NPCs otherwise */
 const w=new THREE.Vector3(); const aim=o=>{ let b=1e9; for(const h of [1.0,1.25,1.5,1.75]){ w.copy(o.position); w.y+=h; w.sub(c.position); const al=w.dot(dir); if(al<0.3||al>45) continue; const pp=w.addScaledVector(dir,-al).length(); if(pp<b) b=pp; } return b; };
 let pl=null,best=1e9; s.children.forEach(o=>{ const u=o.userData; if(u&&u.actor&&u.rig&&!u.pet&&o.visible){ const sc=aim(o); if(sc<best){best=sc;pl=o} }});
 const prev=window.__meObj; if(prev&&prev.parent===s&&prev.visible&&prev!==pl){ const ps=aim(prev); if(ps<0.6||ps<best+0.3) {pl=prev; best=ps;} }
 if(pl&&best<1.5) window.__meObj=pl; else pl=null;
 const playerId=${JSON.stringify(PLAYER)};
 if(playerId) pl=s.children.find(o=>o.uuid===playerId&&o.visible&&o.userData?.actor&&o.userData.rig&&!o.userData.pet)||null;
 /* P26: traffic threat. Vehicles = visible non-rig, non-pet actors (cars, motors). Velocity comes from the previous tick (window.__vp).
    If one will pass within 2 m of us in the next 1.6 s, return a dodge direction perpendicular to its path, away from it */
 let dodge=null; if(pl){ const now=performance.now(), vp=window.__vp||(window.__vp={}), nv={}; let worst=1e9;
   s.children.forEach(o=>{ const u=o.userData; if(!u||!u.actor||u.rig||u.pet||!o.visible||o===pl) return; const rx=pl.position.x-o.position.x, rz=pl.position.z-o.position.z; if(rx*rx+rz*rz>400) return;
     const pr=vp[o.uuid]; nv[o.uuid]=[o.position.x,o.position.z,now]; if(!pr) return; const dt=(now-pr[2])/1000; if(dt<0.03||dt>1.5) return;
     const vx=(o.position.x-pr[0])/dt, vz=(o.position.z-pr[1])/dt, sp=Math.hypot(vx,vz); if(sp<1.5) return;
     const tc=(rx*vx+rz*vz)/(sp*sp); if(tc<0||tc>1.6) return; const cx=rx-vx*tc, cz=rz-vz*tc, cd=Math.hypot(cx,cz); if(cd>2.0||tc>=worst) return;
     worst=tc; let nx=cx, nz=cz; if(cd<0.2){ nx=-vz; nz=vx; } const nl=Math.hypot(nx,nz)||1; dodge=[nx/nl,nz/nl,+tc.toFixed(2),+sp.toFixed(1)]; });
   window.__vp=nv; }
 /* P27: HP probe: an unexplained −28 HP had no toast. Report each drop with what was near us */
 const hp=+((document.body.innerText.match(/HP\\n(\\d+)/)||[])[1]||0); let near=null; if(pl){ near=[]; s.children.forEach(o=>{ const u=o.userData; if(u&&u.actor&&o.visible&&o!==pl){ const d=Math.hypot(o.position.x-pl.position.x,o.position.z-pl.position.z); if(d<4) near.push((u.rig?'npc':u.pet?'pet':'veh'+o.children.length)+'@'+d.toFixed(1)); } }); }
 const match=${JSON.stringify(STOP_PROMPT)};
 const prompt=match&&[...document.querySelectorAll('.pk')].some(e=>e.offsetParent&&e.innerText.replace(/\\s+/g,' ').includes(match));
 return {p:pl?[pl.position.x,pl.position.z]:null, yaw:Math.atan2(dir.x,dir.z), pts, dodge, hp, near, prompt, tracker:document.querySelector('#trkStep')?.innerText};})()`;
// P22: CDP touch can silently stop reaching the page (after mixing adb taps with CDP touches): drive the stick with CDP mouse events.
// The stick's pointerdown takes any pointer type; mouse pointerId is 1. Body keeps its 'touch' layout.
let __lx = 0, __ly = 0;
const touch = async (type, x, y) => {
  if (type === 'touchStart') { __lx = x; __ly = y; await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }); return send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }); }
  if (type === 'touchMove') { __lx = x; __ly = y; return send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 }); }
  return send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: __lx, y: __ly, button: 'left', buttons: 0, clickCount: 1 });
};

// Judge progress toward the point the stick is aiming for, even when that point
// leads away from the final destination. Finish the detour before chasing GPS again.
class WalkRecovery {
  sample = null;
  wall = null;
  waypoints = [];

  direction(position, target, now, log) {
    const nearby = point => Math.hypot(point[0] - position[0], point[1] - position[1]);
    if (this.waypoints.length && nearby(this.waypoints[0]) < 0.7) {
      this.waypoints.shift();
      this.sample = null;
    }

    const [x, z] = this.waypoints[0] ?? target;
    const length = Math.hypot(x - position[0], z - position[1]) || 1;
    const heading = [(x - position[0]) / length, (z - position[1]) / length];
    const sample = this.sample;
    if (!sample || heading[0] * sample.heading[0] + heading[1] * sample.heading[1] < 0.5) {
      this.sample = { position, heading, time: now };
      return heading;
    }
    if (now - sample.time < 1400) return heading;

    const gained = (position[0] - sample.position[0]) * sample.heading[0]
      + (position[1] - sample.position[1]) * sample.heading[1];
    this.sample = { position, heading, time: now };
    if (gained >= 0.6) return heading;

    if (!this.wall || (!this.waypoints.length && nearby(this.wall.position) > 12)) {
      this.wall = { position, heading, tries: 0 };
    }
    const offset = [4.5, -4.5, 7, -7][this.wall.tries++];
    const where = position.map(value => value.toFixed(1)).join(',');
    if (offset === undefined) { log.push(`stuck at ${where}`); return null; }

    const [px, pz] = this.wall.position;
    const [dx, dz] = this.wall.heading;
    const retreat = [px - 2 * dx, pz - 2 * dz];
    const side = [retreat[0] - offset * dz, retreat[1] + offset * dx];
    const clear = [side[0] + 9 * dx, side[1] + 9 * dz];
    this.waypoints = [retreat, side, clear];
    this.sample = null;
    log.push(`detour ${offset > 0 ? 'left' : 'right'} at ${where}`);
    return this.direction(position, target, now, log);
  }
}

ws.onopen = async () => {
  const t0 = Date.now(); let down = false, log = [], gpsGone = 0, lastEnd = null, lastHp = 0;
  const recovery = new WalkRecovery();
  let playerMisses = 0;
  let sprinting = false;
  try {
    // P31: browser chrome and fullscreen change the joystick's position.
    const stick = await evalv(joystickBounds);
    if (!stick) { log.push('no visible joystick'); return; }
    const [CX, CY, R] = stick;
    while (Date.now() - t0 < timeout) {
      const st = await evalv(STATE);
      if (st?.prompt) { log.push(`interaction available: ${STOP_PROMPT}`); break; }
      if (!st?.p) {
        if (down) { await touch('touchEnd'); down = false; }
        recovery.sample = null;
        if (++playerMisses >= 5) { log.push('no state'); break; }
        await sleep(200); continue;
      }
      playerMisses = 0;
      if (QUEST && st.tracker !== QUEST) { log.push('quest advanced'); break; }
      const [px, pz] = st.p; let pts = st.pts;
      if (st.hp && lastHp && st.hp < lastHp) log.push(`hp -${lastHp - st.hp} at ${px.toFixed(1)},${pz.toFixed(1)} near ${st.near.join(' ')}`);
      if (st.hp) lastHp = st.hp;
      // P14: a quest target in another district gives no arrows at all → walk straight to a known point (LEPAK_TARGET="x,z")
      // P16: an explicit target always wins over the quest GPS (indoors the GPS leads back out of the door)
      if (TARGET) pts = [TARGET];
      if (!pts.length) {   // P14/P30: the game can clear arrows well outside the interaction radius.
        const remaining = lastEnd ? Math.hypot(lastEnd[0] - px, lastEnd[1] - pz) : Infinity;
        if (remaining < stopDist) { log.push('arrived (gps cleared)'); break; }
        if (QUEST && remaining < 10) {
          pts = [lastEnd];
          if (!log.includes('approaching last quest arrow')) log.push('approaching last quest arrow');
        } else {
          if (down) { await touch('touchEnd'); down = false; }
          recovery.sample = null;
          if (++gpsGone > 8) { log.push('gps lost'); break; }
          await sleep(400); continue;
        }
      }
      gpsGone = 0; lastEnd = pts[pts.length - 1];
      const end = pts[pts.length - 1]; const dEnd = Math.hypot(end[0] - px, end[1] - pz);
      if (dEnd < stopDist) { log.push('arrived ' + dEnd.toFixed(1)); break; }
      const shouldSprint = RUN && dEnd > 10;
      if (shouldSprint !== sprinting) {
        await send('Input.dispatchKeyEvent', {
          type: shouldSprint ? 'rawKeyDown' : 'keyUp', key: 'Shift', code: 'ShiftLeft',
          windowsVirtualKeyCode: 16, modifiers: shouldSprint ? 8 : 0,
        });
        sprinting = shouldSprint;
      }
      // nearest arrow, then aim a couple ahead
      let ni = 0, nd = 1e9; pts.forEach((q, i) => { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < nd) { nd = d; ni = i; } });
      let ti = ni; while (ti < pts.length - 1 && Math.hypot(pts[ti][0] - px, pts[ti][1] - pz) < 3) ti++;
      if (st.dodge) {
        recovery.sample = null;
        if (!log.includes('dodged')) log.push('dodged');
      }
      const direction = st.dodge ?? recovery.direction(st.p, pts[ti], Date.now(), log);
      if (!direction) break;
      const [dx, dz] = direction, y = st.yaw;
      const fwd = dx * Math.sin(y) + dz * Math.cos(y);
      const right = dx * -Math.cos(y) + dz * Math.sin(y);
      const sx = CX + right * R, sy = CY - fwd * R;
      if (!down) { await touch('touchStart', CX, CY); down = true; }
      await touch('touchMove', sx, sy);
      if (process.env.LEPAK_DEBUG) console.error(JSON.stringify({p:[+px.toFixed(2),+pz.toFixed(2)],yaw:+y.toFixed(2),fwd:+fwd.toFixed(2),right:+right.toFixed(2),dEnd:+dEnd.toFixed(1)}));
      await sleep(120);
    }
  } finally {
    if (down) await touch('touchEnd');
    if (sprinting) await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
    const st = await evalv(STATE);
    console.log(JSON.stringify({ log, lastEnd: lastEnd && lastEnd.map(v => +v.toFixed(1)), p: st?.p?.map(v => +v.toFixed(1)), gpsLeft: st?.pts?.length, end: st?.pts?.slice(-1)[0]?.map(v => +v.toFixed(1)), secs: ((Date.now() - t0) / 1000).toFixed(0) }));
    ws.close();
  }
};
