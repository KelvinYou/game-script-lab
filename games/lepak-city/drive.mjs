// Drive the current vehicle along the GPS arrows by holding the touch joystick (x = steer, y = throttle).
// usage: node drive.mjs [stopDist=4] [timeoutSec=120] [maxThr=0.6]
import { joystickBounds } from './lib.mjs';

const WS = process.env.LEPAK_WS;
const VEHICLE = process.env.LEPAK_VEHICLE;
const stopDist = +(process.argv[2] || 4), timeout = +(process.argv[3] || 120) * 1000, MAXT = +(process.argv[4] || 0.6);
const ws = new WebSocket(WS);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
const evalv = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true }))?.result?.value;
const STATE = `(()=>{const {s,c}=window.__cap; let gm=null; s.children.forEach(o=>{ if(o.isInstancedMesh&&o.material&&o.material.color&&o.material.color.getHexString()==='ffd34d'&&(!gm||o.count>gm.count)) gm=o}); window.__gpsMesh=gm;
 const pts=[]; if(gm){const M=new THREE.Matrix4(),v=new THREE.Vector3(); for(let i=0;i<gm.count;i++){gm.getMatrixAt(i,M); v.setFromMatrixPosition(M); pts.push([v.x,v.z])}}
 const vehicleId=${JSON.stringify(VEHICLE)};
 const vehicles=s.children.filter(o=>o.userData?.actor&&o.visible&&o.children.length>=2&&!o.userData.rig&&!o.userData.pet);
 const car=vehicleId?vehicles.find(o=>o.uuid===vehicleId):vehicles.filter(o=>o.children.length>=4).sort((a,b)=>a.position.distanceTo(c.position)-b.position.distanceTo(c.position))[0];
 const hp=+((document.body.innerText.match(/HP\\n(\\d+)/)||[])[1]||0);
 const stars=[...document.querySelectorAll('#hudStars i')].filter(e=>e.className.trim()).length;
 const toasts=(window.__toasts||[]).filter(([,msg])=>msg.startsWith('BANG! your')).length;
 const traffic=car?vehicles.filter(v=>v!==car&&v.position.distanceTo(car.position)<16).map(v=>[v.uuid,v.position.x,v.position.z]):[];
 return {p:car?[car.position.x,car.position.z]:null, id:car?.uuid, narrow:car?.children.length<4, ry:car?.rotation.y, hp, stars, toasts, pts, traffic};})()`;
// P22: CDP touch can silently stop reaching the page (after mixing adb taps with CDP touches): drive the stick with CDP mouse events.
// The stick's pointerdown takes any pointer type; mouse pointerId is 1. Body keeps its 'touch' layout.
let __lx = 0, __ly = 0;
const touch = async (type, x, y) => {
  if (type === 'touchStart') { __lx = x; __ly = y; await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none' }); return send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 }); }
  if (type === 'touchMove') { __lx = x; __ly = y; return send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 }); }
  return send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: __lx, y: __ly, button: 'left', buttons: 0, clickCount: 1 });
};
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const sleep = ms => new Promise(r => setTimeout(r, ms));

function trafficAhead(state, oldTraffic, elapsed, speed) {
  const [x, z] = state.p;
  const dx = Math.sin(state.ry), dz = Math.cos(state.ry);
  const clearance = state.narrow ? 1.7 : 2.4;
  return state.traffic.some(([id, tx, tz]) => {
    const previous = oldTraffic.get(id);
    const vx = previous && elapsed ? (tx - previous[0]) / elapsed : 0;
    const vz = previous && elapsed ? (tz - previous[1]) / elapsed : 0;
    if ((tx - x) * dx + (tz - z) * dz < -1) return false;
    return [0, 0.6, 1.2].some(time => {
      const rx = tx - x + (vx - dx * speed) * time;
      const rz = tz - z + (vz - dz * speed) * time;
      const ahead = rx * dx + rz * dz;
      return ahead >= -1 && ahead < 6 && Math.abs(rx * dz - rz * dx) < clearance;
    });
  });
}

ws.onopen = async () => {
  const t0 = Date.now(); let down = false, prev = null, stuck = 0, log = [], gpsGone = 0, lastEnd = null, prevT = 0, spd = 0;
  let initial = null;
  let oldTraffic = new Map(), blockedSince = null, braking = false;
  const setBrake = async active => {
    if (active === braking) return;
    await send('Input.dispatchKeyEvent', { type: active ? 'rawKeyDown' : 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 });
    braking = active;
  };
  try {
    const stick = await evalv(joystickBounds);
    if (!stick) { log.push('no visible joystick'); return; }
    const [CX, CY, R] = stick;
    while (Date.now() - t0 < timeout) {
      const st = await evalv(STATE);
      if (!st || !st.p) { log.push('no car'); break; }
      initial ??= st;
      if (st.id !== initial.id) { log.push('lost tracked car'); break; }
      if ((st.hp && st.hp < initial.hp) || st.stars > initial.stars || st.toasts > initial.toasts) {
        log.push('stopped after collision or wanted star');
        break;
      }
      const [px, pz] = st.p, pts = st.pts;
      const now = Date.now();
      const elapsed = prev ? Math.max(0.05, (now - prevT) / 1000) : 0;
      if (elapsed) spd = Math.hypot(px - prev[0], pz - prev[1]) / elapsed;
      prev = [px, pz]; prevT = now;
      const occupied = trafficAhead(st, oldTraffic, elapsed, spd);
      oldTraffic = new Map(st.traffic.map(([id, x, z]) => [id, [x, z]]));
      if (occupied) {
        if (down) { await touch('touchEnd'); down = false; }
        await setBrake(true);
        if (blockedSince === null) { blockedSince = now; log.push('waiting for traffic'); }
        if (now - blockedSince >= 4500) { log.push('blocked by traffic'); break; }
        stuck = 0;
        await sleep(150);
        continue;
      }
      if (blockedSince !== null) { blockedSince = null; await setBrake(false); }
      if (!pts.length) {
        if (down) { await touch('touchEnd'); down = false; await setBrake(true); }
        const near = lastEnd && Math.hypot(lastEnd[0] - px, lastEnd[1] - pz) < stopDist;
        if (near || ++gpsGone > 8) { log.push(near ? 'arrived (gps cleared)' : 'gps lost'); break; }
        await sleep(400); continue;
      }
      await setBrake(false);
      gpsGone = 0; lastEnd = pts[pts.length - 1];
      const end = pts[pts.length - 1]; const dEnd = Math.hypot(end[0] - px, end[1] - pz);
      if (dEnd < stopDist) { log.push('arrived ' + dEnd.toFixed(1)); break; }
      let ni = 0, nd = 1e9; pts.forEach((q, i) => { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < nd) { nd = d; ni = i; } });
      let ti = ni; while (ti < pts.length - 1 && Math.hypot(pts[ti][0] - px, pts[ti][1] - pz) < 7) ti++;
      let [tx, tz] = pts[ti];
      if (ti > 0 && ti < pts.length - 1) {
        const dx = tx - pts[ti - 1][0], dz = tz - pts[ti - 1][1];
        const length = Math.hypot(dx, dz) || 1;
        tx += dz / length * 2.6;
        tz -= dx / length * 2.6;
      }
      const want = Math.atan2(tx - px, tz - pz);
      const err = wrap(want - st.ry);
      const x = Math.max(-1, Math.min(1, -err * 2.0));
      let y = spd > 5 ? 0 : MAXT * (Math.abs(err) > 0.6 ? 0.55 : 1);
      if (dEnd < 15) y = Math.min(y, 0.25);
      if (spd < 0.3 && Date.now() - t0 > 3000) stuck++; else stuck = 0;
      if (stuck > 8) { log.push(`blocked near ${px.toFixed(1)},${pz.toFixed(1)}`); break; }
      if (!down) { await touch('touchStart', CX, CY); down = true; }
      await touch('touchMove', CX + x * R, CY - y * R);
      await sleep(150);
    }
  } finally {
    if (down) {
      await touch('touchEnd');
      await setBrake(true);
    }
    if (braking) await sleep(500);
    await setBrake(false);
    const st = await evalv(STATE);
    console.log(JSON.stringify({ log: log.slice(-6), p: st?.p?.map(v => +v.toFixed(1)), gpsLeft: st?.pts?.length, end: st?.pts?.slice(-1)[0]?.map(v => +v.toFixed(1)), secs: ((Date.now() - t0) / 1000).toFixed(0) }));
    ws.close();
  }
};
