// Drive the current vehicle along the GPS arrows by holding the touch joystick (x = steer, y = throttle).
// usage: node drive.mjs [stopDist=4] [timeoutSec=120] [maxThr=0.8]
const WS = process.env.LEPAK_WS;
const stopDist = +(process.argv[2] || 4), timeout = +(process.argv[3] || 120) * 1000, MAXT = +(process.argv[4] || 0.6);
const ws = new WebSocket(WS);
let id = 0; const pend = new Map();
const send = (method, params = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
ws.onmessage = m => { const d = JSON.parse(m.data); if (pend.has(d.id)) { pend.get(d.id)(d.result); pend.delete(d.id); } };
const evalv = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true }))?.result?.value;
const STATE = `(()=>{const {s,c}=window.__cap; let gm=null; s.children.forEach(o=>{ if(o.isInstancedMesh&&o.material&&o.material.color&&o.material.color.getHexString()==='ffd34d'&&(!gm||o.count>gm.count)) gm=o}); window.__gpsMesh=gm;
 const pts=[]; if(gm){const M=new THREE.Matrix4(),v=new THREE.Vector3(); for(let i=0;i<gm.count;i++){gm.getMatrixAt(i,M); v.setFromMatrixPosition(M); pts.push([v.x,v.z])}}
 let car=null,best=1e9; s.children.forEach(o=>{ if(o.userData&&o.userData.actor&&o.visible&&o.children.length>=4&&!o.userData.rig){const d=o.position.distanceTo(c.position); if(d<best){best=d;car=o}}});
 return {p:car?[car.position.x,car.position.z]:null, ry:car?car.rotation.y:0, pts};})()`;
const CX = 83, CY = 316, R = 50;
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
ws.onopen = async () => {
  const t0 = Date.now(); let down = false, prev = null, hdg = null, stuck = 0, tries = 0, log = [], gpsGone = 0, lastEnd = null, prevT = 0, spd = 0, sign = null;
  try {
    while (Date.now() - t0 < timeout) {
      const st = await evalv(STATE);
      if (!st || !st.p) { log.push('no car'); break; }
      const [px, pz] = st.p, pts = st.pts;
      const now = Date.now(); if (prev) { const mv = Math.hypot(px - prev[0], pz - prev[1]); spd = mv / Math.max(0.05, (now - prevT) / 1000); if (mv > 0.15) { const h = Math.atan2(px - prev[0], pz - prev[1]); hdg = h; if (sign === null) sign = Math.abs(wrap(h - st.ry)) < 1.57 ? 0 : Math.PI; } }
      prev = [px, pz]; prevT = now;
      const heading = hdg !== null && spd > 1 ? hdg : st.ry + (sign || 0);
      if (!pts.length) {   // P14: 0 arrows is only 'arrived' if we were near the last route end; else the route is being rebuilt
        const near = lastEnd && Math.hypot(lastEnd[0] - (st.p[0]), lastEnd[1] - (st.p[1])) < 10;
        if (near || ++gpsGone > 8) { log.push(near ? 'arrived (gps cleared)' : 'gps lost'); break; }
        await sleep(400); continue;
      }
      gpsGone = 0; lastEnd = pts[pts.length - 1];
      const end = pts[pts.length - 1]; const dEnd = Math.hypot(end[0] - px, end[1] - pz);
      if (dEnd < stopDist) { log.push('arrived ' + dEnd.toFixed(1)); break; }
      let ni = 0, nd = 1e9; pts.forEach((q, i) => { const d = Math.hypot(q[0] - px, q[1] - pz); if (d < nd) { nd = d; ni = i; } });
      let ti = ni; while (ti < pts.length - 1 && Math.hypot(pts[ti][0] - px, pts[ti][1] - pz) < 4) ti++;
      const want = Math.atan2(pts[ti][0] - px, pts[ti][1] - pz);
      const err = wrap(want - heading);            // + = target to the left (three.js yaw)
      let x = Math.max(-1, Math.min(1, -err * 2.0));
      let y = MAXT * (Math.abs(err) > 0.6 ? 0.4 : 1);
      if (dEnd < 15) y = Math.min(y, 0.45);
      if (spd < 0.3 && Date.now() - t0 > 3000) stuck++; else stuck = 0;
      if (stuck > 8) {   // reverse with steer, then swerve forward the other way (gets round poles / kerbs)
        tries++; if (tries > 10) { log.push('gave up @' + px.toFixed(0) + ',' + pz.toFixed(0)); break; }
        // P7: steer toward the route's side (err sign), alternate only after a failed try; escalate durations
        const side = (err >= 0 ? -1 : 1) * (tries % 2 ? 1 : -1) * (tries > 2 ? -1 : 1);
        const k = 1 + Math.min(tries, 4) * 0.25;
        log.push('recover' + side + '@' + px.toFixed(0) + ',' + pz.toFixed(0));
        if (!down) { await touch('touchStart', CX, CY); down = true; }
        await touch('touchMove', CX, CY + R); await sleep(1200 * k);                  // straight back first
        await touch('touchMove', CX - side * R, CY + R * 0.8); await sleep(700 * k);  // swing the nose toward `side`
        await touch('touchMove', CX + side * R, CY - R * 0.6); await sleep(1000 * k);
        stuck = 0; hdg = null; prev = null; continue;
      }
      if (!down) { await touch('touchStart', CX, CY); down = true; }
      await touch('touchMove', CX + x * R, CY - y * R);
      await sleep(150);
    }
    // brake to a stop
    if (down) { await touch('touchMove', CX, CY + R); await sleep(1200); }
  } finally {
    if (down) await touch('touchEnd');
    const st = await evalv(STATE);
    console.log(JSON.stringify({ log: log.slice(-6), p: st?.p?.map(v => +v.toFixed(1)), gpsLeft: st?.pts?.length, end: st?.pts?.slice(-1)[0]?.map(v => +v.toFixed(1)), secs: ((Date.now() - t0) / 1000).toFixed(0) }));
    ws.close();
  }
};
