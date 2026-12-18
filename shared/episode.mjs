// One trajectory format for every game: output/episodes/<game>/<id>.jsonl (gitignored).
// Line 1 {type:'start'}, then one {type:'step'} per observation/action, last {type:'end'}.
// Steps keep what the bot saw (obs), what it did (action), why (reason) and an optional screenshot path,
// so any run can be replayed later: `node run.mjs episode <game|file> [--html out.html]`.
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const episodesDir = join(fileURLToPath(new URL('..', import.meta.url)), 'output', 'episodes');

export function openEpisode({ game, task, policy, dir = episodesDir, id = `${Date.now().toString(36)}-${task ?? 'run'}`, meta = {} }) {
  if (!game) throw new Error('openEpisode needs a game');
  const folder = join(dir, game);
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${String(id).replace(/[^\w.-]+/g, '_')}.jsonl`);
  const write = (rec) => appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), ...rec }) + '\n');
  write({ type: 'start', game, task, policy, ...meta });
  let i = 0, ended = false;
  return {
    file,
    step({ obs, action, reason, shot } = {}) { if (!ended) write({ type: 'step', i: i++, obs, action, reason, shot }); },
    end(result = {}) { if (!ended) { ended = true; write({ type: 'end', steps: i, ...result }); } },
    get steps() { return i; },
  };
}

export function readEpisode(file) {
  const recs = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
  return { file, start: recs.find((r) => r.type === 'start') ?? null, steps: recs.filter((r) => r.type === 'step'), end: recs.find((r) => r.type === 'end') ?? null };
}

// A game id picks its newest episode; anything else is read as a path.
export function resolveEpisode(arg, dir = episodesDir) {
  if (arg && existsSync(arg) && statSync(arg).isFile()) return arg;
  const folder = join(dir, arg ?? '');
  if (!arg || !existsSync(folder)) return null;
  const files = readdirSync(folder).filter((f) => f.endsWith('.jsonl')).map((f) => join(folder, f));
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}

const brief = (v, n) => { const s = typeof v === 'string' ? v : JSON.stringify(v) ?? ''; return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Plain-text timeline: one line per step. Runs of identical observations collapse into one "×N" line.
export function renderTimeline(ep, { width = 100 } = {}) {
  const s = ep.start ?? {};
  const out = [`${s.game ?? '?'} / ${s.task ?? '?'} / ${s.policy ?? '?'}  (${ep.steps.length} steps)  ${ep.file ? basename(ep.file) : ''}`.trimEnd()];
  for (let k = 0; k < ep.steps.length; k++) {
    const st = ep.steps[k];
    const obs = brief(st.obs, width);
    let j = k;
    while (j + 1 < ep.steps.length && brief(ep.steps[j + 1].obs, width) === obs && ep.steps[j + 1].action === st.action) j++;
    const act = [st.action && `→ ${brief(st.action, 40)}`, st.reason && `(${brief(st.reason, 60)})`].filter(Boolean).join(' ');
    out.push(`${String(st.i).padStart(4)}${j > k ? `-${ep.steps[j].i} ×${j - k + 1}` : ''}  ${obs}${act ? '  ' + act : ''}`);
    k = j;
  }
  const e = ep.end;
  out.push(e ? `end: ${brief(Object.fromEntries(Object.entries(e).filter(([key]) => !['type', 't'].includes(key))), width)}` : 'end: (missing; run was cut off)');
  return out.join('\n');
}

const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

// Self-contained flipbook page: arrow keys step through obs/action/reason and the screenshot if the step had one.
export function renderHtml(ep, outFile) {
  const base = outFile ? dirname(outFile) : process.cwd();
  const steps = ep.steps.map((st) => ({ i: st.i, t: st.t, obs: JSON.stringify(st.obs, null, 1), action: st.action ?? '', reason: st.reason ?? '', shot: st.shot ? relative(base, st.shot) : '' }));
  const s = ep.start ?? {};
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(`${s.game} ${s.task} replay`)}</title>
<style>body{font:14px system-ui;margin:16px;background:#111;color:#ddd}pre{white-space:pre-wrap;background:#1c1c1c;padding:8px;max-height:45vh;overflow:auto}
img{max-width:100%;max-height:50vh}input{width:100%}#a{color:#7fd}#r{color:#fc7}</style></head><body>
<h3>${esc(`${s.game ?? '?'} / ${s.task ?? '?'} / ${s.policy ?? '?'}`)}</h3><div>end: <code>${esc(JSON.stringify(ep.end ?? 'missing'))}</code></div>
<input id="s" type="range" min="0" max="${Math.max(0, steps.length - 1)}" value="0"><div id="h"></div>
<div id="a"></div><div id="r"></div><img id="img"><pre id="o"></pre>
<script>const S=${JSON.stringify(steps).replace(/</g, '\\u003c')};const $=id=>document.getElementById(id);
function show(k){const st=S[k];if(!st)return;$('s').value=k;$('h').textContent='step '+st.i+' / '+(S.length-1)+'  '+st.t;
$('a').textContent=st.action?'action: '+st.action:'';$('r').textContent=st.reason?'reason: '+st.reason:'';$('o').textContent=st.obs;
$('img').style.display=st.shot?'':'none';if(st.shot)$('img').src=st.shot;}
$('s').oninput=e=>show(+e.target.value);document.onkeydown=e=>{const k=+$('s').value;if(e.key==='ArrowRight')show(k+1);if(e.key==='ArrowLeft')show(k-1);};show(0);</script></body></html>`;
}
