// Grob Rider loop: take the shortest delivery job, walk it with the job's GPS, repeat. Money only comes from the game's own pay.
// usage: node grob.mjs [jobs=3] [maxKm=6]
// Pitfalls applied: P22 (mouse input), P23/P20 (stuck → lateral detours), P24 (never touch the tracker during a job), P25 (player detection in nav).
import { connect, tap, sleep, status, toasts, lockPhone } from './lib.mjs';
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const ESC = process.argv[2] === 'escape';
const JOBS = ESC ? 0 : +(process.argv[2] || 3), MAXKM = +(process.argv[3] || 6);

lockPhone();
const c = await connect();
const wsUrl = async () => (await (await fetch('http://localhost:9333/json')).json()).find(p => /mylepakcity/.test(p.url)).webSocketDebuggerUrl;
const nav = async (stop, secs, target) => {
  const env = { ...process.env, LEPAK_WS: await wsUrl() }; if (target) env.LEPAK_TARGET = target.join(','); else delete env.LEPAK_TARGET;
  try { return JSON.parse(execFileSync('node', [join(here, 'nav.mjs'), String(stop), String(secs)], { encoding: 'utf8', env, timeout: (secs + 30) * 1000 }).trim().split('\n').pop()); }
  catch (e) { return { log: ['nav error ' + String(e.message).slice(0, 80)] }; }
};
const routePts = () => c.ev(`(()=>{const s=window.__cap.s; let gm=null; s.children.forEach(o=>{ if(o.isInstancedMesh&&o.material&&o.material.color&&o.material.color.getHexString()==='ffd34d'&&(!gm||o.count>gm.count)) gm=o}); const pts=[]; if(gm){const M=new THREE.Matrix4(),v=new THREE.Vector3(); for(let i=0;i<gm.count;i++){gm.getMatrixAt(i,M); v.setFromMatrixPosition(M); pts.push([v.x,v.z])}} return pts;})()`);
const closePhone = async () => { if (await c.ev(`!![...document.querySelectorAll('button[data-app=close]')].find(b=>b.offsetParent)`)) await tap(c, '✕ Close'); };

async function openRider() {
  if (!(await c.ev(`!![...document.querySelectorAll('button[data-app=grob]')].find(b=>b.offsetParent)`))) { await tap(c, '📱'); await sleep(800); }
  await tap(c, '🛵 Grob'); await sleep(800);
  await tap(c, '🛵 Rider', { exact: true }); await sleep(900);
  return c.ev(`[...document.querySelectorAll('button')].filter(b=>b.offsetParent && /→/.test(b.innerText) && /pays RM/.test(b.innerText)).map(b=>b.innerText.replace(/\\s+/g,' ').trim())`);
}

// P27: heal with Grob Food (nasi lemak bungkus +55 HP, RM 7.50, arrives in about 8 s and is eaten automatically) when HP < 70%
async function healIfLow() {
  const st = await status(c); const [h, m] = String(st.hp).split('/').map(Number); if (!h || !m || h >= m * 0.7) return;
  if (!(await c.ev(`!![...document.querySelectorAll('button[data-app=grob]')].find(b=>b.offsetParent)`))) { await tap(c, '📱'); await sleep(800); }
  await tap(c, '🛵 Grob'); await sleep(800); await tap(c, '🍜 Food', { exact: true }); await sleep(900);
  await tap(c, 'Nasi lemak bungkus'); await closePhone();
  const t0 = Date.now(); while (Date.now() - t0 < 60000) { await sleep(2000); const s2 = await status(c); const [h2] = String(s2.hp).split('/').map(Number); if (h2 > h) { console.log(`healed ${h} → ${h2}`); return; } }
  console.log('heal: no HP change after 60 s');
}

// P28: fenced plots (recycling yard etc.) trap a lateral detour. Radial escape: try 8 directions x 7 m, keep the best real displacement
async function escape(p0) {
  let best = null;
  for (let k = 0; k < 8; k++) {
    const a = k * Math.PI / 4, tgt = [p0[0] + Math.sin(a) * 7, p0[1] + Math.cos(a) * 7];
    const r = await nav(0.8, 6, tgt); const p = r.p || p0; const d = Math.hypot(p[0] - p0[0], p[1] - p0[1]);
    if (!best || d > best.d) best = { d, p, a };
    if (d > 5) return best;                   // got out in this direction
    await nav(0.8, 6, p0);                    // back to the start before the next probe
  }
  return best;
}

const log = [];
if (ESC) { const r = await nav(0.5, 2); console.log('escape from', r.p, JSON.stringify(await escape(r.p))); }
for (let j = 0; j < JOBS; j++) {
  await healIfLow();
  const st0 = await status(c);
  if (st0.inCar) { console.log('in a car: stopping (P21)'); break; }
  const jobs = (await openRider()).map(t => ({ t, km: +(t.match(/([\d.]+) km/) || [])[1], rm: +(t.match(/pays RM ([\d.]+)/) || [])[1] })).filter(x => x.km <= MAXKM).sort((a, b) => a.km - b.km);
  if (!jobs.length) { console.log('no job within', MAXKM, 'km'); await closePhone(); break; }
  const job = jobs[0];
  const toastCount = (await toasts(c)).length;
  await tap(c, job.t.slice(0, 30)); await sleep(1200);
  await closePhone();
  if ((await toasts(c, toastCount)).some(([, message]) => message.includes('Get on your own motor or car'))) {
    console.log('The accepted job requires an owned vehicle. Walk-only navigation stopped; the job is still active.');
    break;
  }
  const t0 = Date.now(); let done = false, legs = [];
  for (let leg = 0; leg < 16 && !done; leg++) {
    const r = await nav(2, 120);
    legs.push((r.log || []).join('|') + ' @' + (r.p || []).join(','));
    let st = await status(c);
    if (st.rm > st0.rm) { done = true; break; }
    const pts = await routePts();
    if (!pts.length && r.lastEnd) {            // GPS cleared near the drop-off: walk the last metres into the ring
      await nav(0.6, 15, r.lastEnd); await sleep(800);
      st = await status(c); if (st.rm > st0.rm) { done = true; break; }
      continue;
    }
    const stuckHere = /stuck/.test((r.log || []).join()) && r.p && legs.lastStuck && Math.hypot(r.p[0] - legs.lastStuck[0], r.p[1] - legs.lastStuck[1]) < 4;
    if (/stuck/.test((r.log || []).join())) legs.lastStuck = r.p;
    if (stuckHere) { const e = await escape(r.p); if (e && e.d > 3) { const a = e.a; await nav(1, 10, [e.p[0] + Math.sin(a) * 10, e.p[1] + Math.cos(a) * 10]); } legs.push(`escape ${e && e.d.toFixed(1)}m dir ${e && (e.a * 180 / Math.PI).toFixed(0)}`); legs.lastStuck = null; continue; }
    if (/stuck/.test((r.log || []).join())) {  // P23/P20: detour sideways from the route direction, then resume
      const p = r.p || [0, 0], q = pts[Math.min(3, pts.length - 1)] || p;
      const dx = q[0] - p[0], dz = q[1] - p[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L, side = leg % 2 ? -1 : 1;
      await nav(1, 10, [p[0] + side * nx * 5 - dx / L * 2, p[1] + side * nz * 5 - dz / L * 2]);
      await nav(1, 10, [p[0] + side * nx * 5 + dx / L * 4, p[1] + side * nz * 5 + dz / L * 4]);
    }
  }
  const st1 = await status(c);
  const rec = { t: new Date().toISOString(), job: job.t, done, earned: +(st1.rm - st0.rm).toFixed(2), secs: Math.round((Date.now() - t0) / 1000), stars: st1.stars, hp: st1.hp, legs };
  log.push(rec); appendFileSync(join(here, 'runlog.jsonl'), JSON.stringify({ cmd: 'grob', ...rec }) + '\n');
  console.log(JSON.stringify(rec));
  if (st1.stars > st0.stars) { console.log('⚠ INCIDENT: star gained, stopping'); break; }
  if (!done) { console.log('job not finished, stopping for a post-mortem'); break; }
  { const [h, m] = String(st1.hp).split('/').map(Number); if (h && m && h < m * 0.5) { console.log('⚠ HP below 50%, stopping (P26)'); break; } }
}
c.close();
