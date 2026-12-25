// Battle loop: read the board, solve, drag, wait until the board settles, log one record per turn.
// Runs inside one process with one scrcpy session, so the agent is only called when a rule needs a human
// (start/end cells, shape outline, unknown shield) or the board disappears (battle over, popup). See PITFALLS P15.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pixel, savePng, colorDist, meanColor, dhash } from './screen.mjs';
import { mergeRules, parseRules } from './rules.mjs';
import { readElectric, FRAMES } from './electric.mjs';
import { burnCells, bombCells } from './burn.mjs';
import { lockedSlots, planPull, pullPoints, PULL_ORDER } from './roleslot.mjs';
import { readBoard, toHsv, GEOM } from './snap.mjs';
import { shapeCells } from './shape.mjs';
import { startEndCells } from './startend.mjs';
import { readTeam, teamColors, teamBonus } from './team.mjs';
import { parseBoard, solve, applyPath, evaluate, cellCenter, findCombos } from './solve.mjs';

// Geometry on the 1080x2340 MI 9, measured on saved battle frames (2026-12-17).
export const ENEMY_BAND = [850, 912];             // rows that hold the enemy HP bars (y ≈ 864 and 898)
export const HEART = [40, 1190, 40, 35];           // heart icon left of the team HP bar
export const HEART_RGB = [170, 107, 87];        // mean colour of HEART on every battle frame, panels open or not


// A real bar is one strongly saturated colour (sparkles over it keep the hue but pale it, P15), and the pixel left
// of it is not that colour (frame or ornament). Skill effects and enemy art crossing the band fail one of these
// (checked on 17 saved frames and one live frame, 2026-12-17).
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return Math.min(d, 360 - d); };
function isBar(f, x0, len, y) {
  if (x0 < 3) return false;
  const hs = Array.from({ length: 9 }, (_, k) => toHsv(pixel(f, x0 + Math.floor(len * (k + 1) / 10), y)));
  const flat = hs.filter(h => h.s >= 0.6);
  if (flat.length < 6) return false;
  const v = flat.map(h => h.v).sort((p, q) => p - q), med = v[v.length >> 1];
  if (flat.filter(h => Math.abs(h.v - med) <= 0.1 && hueGap(h.h, flat[0].h) <= 8).length < 6) return false;
  const left = toHsv(pixel(f, x0 - 3, y));
  return !(left.s > 0.45 && hueGap(left.h, flat[0].h) <= 15);
}

// Enemy HP bars: thin saturated runs inside ENEMY_BAND. Returns the filled pixels and one entry per bar.
// A bar empties from the right, so x0 stays put while len shrinks; x0 identifies the enemy slot.
export function enemyHp(f, band = ENEMY_BAND) {
  const runs = [];
  for (let y = band[0]; y <= band[1]; y += 2) {
    let x = 0;
    while (x < f.w) {
      const h0 = toHsv(pixel(f, x, y));
      if (!(h0.s > 0.45 && h0.v > 0.5)) { x++; continue; }
      let x1 = x + 1;
      for (; x1 < f.w; x1++) { const h = toHsv(pixel(f, x1, y)); if (!(h.s > 0.25 && h.v > 0.45 && hueGap(h.h, h0.h) <= 15)) break; }
      const run = x1 - x;
      if (run >= 40 && isBar(f, x, run, y) ) runs.push({ y, x0: x, len: run });
      x = x1;
    }
  }
  const bars = [];
  for (const r of runs) {
    const b = bars.find(b => Math.abs(b.x0 - r.x0) <= 12 && Math.abs(b.y - r.y) <= 8);
    if (b) { b.len = Math.max(b.len, r.len); b.y = r.y; b.rows++; } else bars.push({ ...r, rows: 1 });
  }
  // A bar is 8–10 px tall: 3–6 sampled rows. Effect streaks are thinner, same-colour art is taller.
  for (let i = bars.length - 1; i >= 0; i--) if (bars[i].rows < 3 || bars[i].rows > 6) bars.splice(i, 1);
  bars.sort((a, b) => a.x0 - b.x0 || a.y - b.y);
  return { px: bars.reduce((n, b) => n + b.len, 0), bars: bars.map(({ x0, y, len }) => ({ x0, y, len })) };
}

// Slots: distinct x0 values (two stacked bars of one enemy share x0).
export const slotsOf = hp => [...new Set(hp.bars.map(b => Math.round(b.x0 / 20) * 20))];

// Team HP as a bar fraction (0..1). The "cur/max" text is pink with a dark outline and tesseract cannot read it
// (P15), so measure the fill: red→pink→magenta from x=100, dark when empty. Gaps up to 12 px (letter outlines)
// are bridged; the text sits over x≈700–1000, so values above ~0.65 are approximate. Null when the bar is covered.
export const TEAM_BAR = { x0: 100, x1: 1030, y: 1214 };
export function teamHp(f, bar = TEAM_BAR) {
  const on = x => { const p = pixel(f, x, bar.y); const { s, v } = toHsv(p); return p[0] > 180 && s > 0.25 && v > 0.6; };
  if (!on(bar.x0 + 20) && !on(bar.x0 + 40)) return pixel(f, bar.x0 + 30, bar.y).every(c => c < 40) ? 0 : null;
  let end = bar.x0, gap = 0;
  for (let x = bar.x0; x <= bar.x1; x++) { if (on(x)) { end = x; gap = 0; } else if (++gap > 12) break; }
  return Math.round(100 * (end - bar.x0) / (bar.x1 - bar.x0)) / 100;
}

// Battle screen: the heart icon is there and all 30 cells read as orbs.
// Up to 6 unreadable orbs (a pale glowing heart, or a column hidden by fog, read as grey) still count as a board: the solver
// never starts on or moves through a '?' cell.
export const MAX_UNKNOWN = 6;   // a fog/cloud effect hides a whole column (5 cells, live 2026-12-17)
export const readable = b => (b.match(/\?/g) ?? []).length <= MAX_UNKNOWN;
export const isBattleFrame = (f, board = readBoard(f)) => readable(board) && colorDist(meanColor(f, HEART), HEART_RGB) <= 60;   // the heart pulses: 27 away on one frame, more on another

// Wait until the board has settled: two polls in a row with the same readable board and the same enemy bars.
// Enemy bars should be present (a wave intro draws them late); after `quietPolls` identical boards without bars,
// accept anyway, so an enemy whose bar does not read never stalls the loop.
export async function waitSettled({ capture, read = readBoard, hp = enemyHp, intervalMs = 350, timeoutMs = 15000, quietPolls = 5, boardPolls = 3, now = Date.now, sleep }) {
  const t0 = now();
  let prev = null, same = 0, boardSame = 0, polls = 0;
  for (;;) {
    const f = capture(); polls++;
    const board = read(f);
    const e = !readable(board) ? null : hp(f);
    // boardSame: the board alone held still. Bar readings can jitter (sparkles, bright scenes), and waiting for them
    // too ran into the 15 s timeout on 7 of 43 live turns (P17).
    boardSame = e && prev && prev.board === board ? boardSame + 1 : 0;
    if (e && prev && prev.board === board && Math.abs(prev.e.px - e.px) <= 4) same++; else same = 0;
    if (e && ((same >= 1 && e.px > 0) || same >= quietPolls || boardSame >= boardPolls)) return { f, board, enemy: e, polls, ms: now() - t0 };
    prev = e ? { board, e } : null;
    if (now() - t0 > timeoutMs) return { f, board: null, enemy: e, polls, ms: now() - t0 };
    await sleep(intervalMs);
  }
}

// What an enemy looks like at wave start: the scene around its bar (art and background, above the HP bars and the
// board), as a difference hash. Used as the key of the enemy rule library.
export const sceneHash = (f, cx) => dhash(f, [Math.max(0, Math.min(f.w - 400, cx - 200)), 430, 400, 420]);

// Wave tracking: a new wave when a bar appears in a slot that was empty, or total HP jumps up.
// Enemies dying only remove slots, so they never count as a new wave.
export function waveChanged(before, after) {
  if (!before) return false;
  const old = new Set(slotsOf(before));
  if (slotsOf(after).some(s => !old.has(s))) return true;
  return after.px > before.px * 1.15 + 10;
}
// A turn did nothing to the enemies (shield rule, wrong colour): no bar lost more than a few pixels.
export const noDamage = (before, after) => !!(before?.px && after) && !waveChanged(before, after) && before.px - after.px <= 6;   // px 0: bars unreadable, not evidence

// Long-press points for the rule panels: the middle of each bar at wave start (bars are full then).
export const enemyCenters = hp => {
  const bySlot = new Map();
  for (const b of hp.bars) { const k = Math.round(b.x0 / 20); if (!bySlot.has(k) || bySlot.get(k).len < b.len) bySlot.set(k, b); }
  return [...bySlot.values()].map(b => Math.round(b.x0 + b.len / 2));
};

// Rules for a wave straight from the stage info (pause menu): no long-press, no focus change (P21).
export const stageRules = (stage, wave) => {
  const w = stage?.waves?.[wave - 1];
  return w?.enemies?.length ? mergeRules(w.enemies.map(e => e.rules)) : null;
};

// Fewest combos that still finish the wave (P22: each combo costs ~1.3 s of animation). Damage per turn is modelled
// as k·c·(1 + 0.25·(c − 1)) (orbs grow with combos, plus the combo bonus); k comes from this wave's last turn
// that did damage. Needs 1.5× the remaining HP. Rules that ask for combos, colours or shapes are never capped.
const comboDmg = c => c * (1 + 0.25 * (c - 1));
export function comboCap(rules, history) {
  const constrained = rules && (rules.tee || rules.maxOut || rules.minCombos || rules.firstCombos || rules.needColors?.length || rules.attrs || rules.clear.length || rules.minOrbs?.length || rules.plus || rules.ell || rules.shape || rules.accum);
  const last = history?.turns?.findLast(t => t.dmgPct > 0 && t.combos > 0);
  if (constrained || !last || !(history.remainPct > 0)) return {};
  const k = last.dmgPct / comboDmg(last.combos);
  for (let c = 3; c < 12; c++) if (k * comboDmg(c) >= history.remainPct * 1.5) return { maxCombos: c };
  return {};
}

// Only an unknown rule needs a human now: start/end and shape are read from each frame. In `full` mode even that
// degrades to plain play (most combos) and is logged, so a run never waits for a person (P23).
const NEEDS_HUMAN = r => r.unknown.length ? `unknown rule: ${r.unknown[0]}` : null;
const compact = r => r && Object.fromEntries(Object.entries(r).filter(([, v]) => (Array.isArray(v) ? v.length : v)));

// One battle. deps: { capture, touch, readRules, satisfied, buildBonus, log, sleep, shotDir }; read/hp/team/now are test seams.
// Returns { stop, turns, wave } when the board is gone (battle over or a popup) or a turn needs a human.
export async function battleLoop(deps, { maxTurns = 60, rules: useRules = true, force = false, full = false, maxSteps = 30, diagonal = false, runId = Date.now().toString(36) } = {}) {
  const { capture, touch, log, sleep } = deps;
  const settle = () => waitSettled({ capture, sleep, read: deps.read, hp: deps.hp, now: deps.now });   // read/hp/now: test seams
  const teamHpOf = deps.team ?? teamHp;
  const shotDir = deps.shotDir && join(deps.shotDir, runId);
  if (shotDir) mkdirSync(shotDir, { recursive: true });
  let s = await settle();
  if (!s.board) return { stop: 'no battle board', turns: 0, wave: 0 };
  let accumTurns = 0, preStrikeTurns = 0, reshuffles = 0, short = 0, wave = 1, rules = null, waveStart = s.enemy, stuck = 0, rulesReadAt = -1, noProof = 0, rechecked = 0;
  // Team attributes once per fight (P27), logged on every turn. The colour bonus is off unless deps.teamWeight > 0:
  // the simulator found it costs damage under the plain formula (P29); colour-conditional leader skills need it.
  const team = (deps.readTeam ?? readTeam)(s.f), colors = teamColors(team);
  const attrBonus = deps.teamWeight > 0 ? teamBonus(colors, deps.teamWeight) : null;
  const history = { turns: [], remainPct: 0 };   // this wave's turns, for comboCap
  // Whole-stage rules once per fight (cached by stage title), so no wave needs a long-press (P21).
  if (useRules && deps.loadStage && deps.stage === undefined) {
    try { deps.stage = await deps.loadStage({ lazy: true }); } catch (e) { deps.stage = null; log({ cmd: 'battle', runId, event: 'stage info failed', error: String(e.message ?? e).slice(0, 200) }); }
    if (deps.stage) { wave = deps.stage.current ?? 1; log({ cmd: 'battle', runId, event: 'stage info', title: deps.stage.title, cached: deps.stage.cached, stable: deps.stage.stable, ms: deps.stage.ms, waves: deps.stage.waves.map(w => w.enemies.map(e => ({ hp: e.hp, atk: e.attack, def: e.defense, summary: e.summary }))) }); }
    s = await settle();
    if (!s.board) return { stop: 'board gone after reading stage info', turns: 0, wave };
    waveStart = s.enemy;
  }
  for (let turn = 1; turn <= maxTurns; turn++) {
    const t0 = Date.now(), times = { settleMs: s.ms };
    let before = s.enemy;
    const teamPct = teamHpOf(s.f);
    times.hpMs = Date.now() - t0;

    // Rules: once per wave, again after 2 turns without damage (P11).
    if (useRules && (!rules || (stuck >= 2 && rulesReadAt < turn - 2))) {
      // The stage is read one wave at a time, when the wave is reached (P66).
      if (!rules && deps.stage?.waves && !deps.stage.waves[wave - 1]?.enemies.length && deps.loadStage) {
        const got = (await deps.loadStage({ lazy: true }).catch(() => null))?.waves?.[wave - 1];
        if (got?.enemies.length) deps.stage.waves[wave - 1] = got;
        s = await settle();
        if (!s.board) return { stop: 'board gone after reading stage info', turns: turn - 1, wave };
        before = s.enemy;
      }
      const t = Date.now();
      const fromStage = !rules ? stageRules(deps.stage, wave) : null;
      if (fromStage) { rules = fromStage; times.rulesSource = 'stage'; times.rulesMs = 0; rulesReadAt = turn; }
      else {
      // Library first: enemies seen before need no long-press. A re-read after no damage ignores it (P11).
      if (!rules && !enemyCenters(waveStart).length) waveStart = s.enemy;
      const centers = enemyCenters(waveStart), db = deps.db, bypass = stuck >= 2;
      const hashes = db ? centers.map(cx => (deps.sceneHash ?? sceneHash)(s.f, cx)) : [];
      const hits = db && !bypass ? hashes.map(h => db.lookup(h)) : centers.map(() => null);
      const cached = hits.filter(Boolean), missX = centers.filter((_, i) => !hits[i]);
      let rr;
      if (db && centers.length && !missX.length) { cached.forEach(e => db.hit(e)); rr = { rules: mergeRules(cached.map(e => e.rules)), unread: false, ms: 0, presses: 0, source: 'cache' }; }
      else {
        rr = await deps.readRules(missX.length ? missX : centers);
        rr.source = cached.length ? 'mixed' : 'panel';
        if (cached.length) { cached.forEach(e => db.hit(e)); rr.rules = mergeRules([...cached.map(e => e.rules), rr.rules]); }
        if (db && !rr.unread) for (const rd of rr.reads ?? []) { const i = centers.indexOf(rd.x); if (i >= 0 && rd.text != null) db.store({ hash: hashes[i], text: rd.text, rules: parseRules(rd.text) }); }
      }
      rules = rr.rules; times.rulesUnread = !!rr.unread; times.rulesReadMs = rr.ms ?? null; times.rulesPresses = rr.presses ?? null; times.rulesSource = rr.source; times.focusCleared = rr.focus ? rr.focus.cleared : null;
      rulesReadAt = turn;
      // Panels closed and nothing moved: one frame is enough. A full settle only when that frame does not read.
      const f2 = capture(), b2 = (deps.read ?? readBoard)(f2);
      s = readable(b2) ? { f: f2, board: b2, enemy: (deps.hp ?? enemyHp)(f2), polls: 1, ms: 0 } : await settle();
      times.rulesMs = Date.now() - t;
      if (!s.board) return { stop: 'board gone after reading rules', turns: turn - 1, wave };
      before = s.enemy;
      }
      const why = NEEDS_HUMAN(rules);
      if (why && full) log({ cmd: 'battle', runId, wave, turn, event: 'unknown rule, playing on (full mode)', unknownRules: rules.unknown });
      else if (why) {
        log({ cmd: 'battle', runId, wave, turn, board: s.board, rules: compact(rules), stop: `needs a human: ${why}` });
        return { stop: `needs a human: ${why}`, turns: turn - 1, wave, rules };
      }
    }

    let t = Date.now();
    // A cleared wave leaves waveStart without bars; the first turn of the next wave that reads bars becomes its start.
    if (!(waveStart?.px > 0) && before?.px > 0) waveStart = before;
    history.remainPct = waveStart?.px > 0 && before?.px > 0 ? Math.min(100, 100 * before.px / waveStart.px) : 0;
    // X符石無法被消除: those orbs can move but never match; 'x' is such an orb for the solver.
    // 電擊符石 move every turn and animate, so they are read from several frames here (P52).
    let zap = [];
    if (rules?.electric) {
      const frames = [];
      for (let k = 0; k < FRAMES; k++) { frames.push(capture()); await sleep(120); }
      const e = (deps.readElectric ?? readElectric)(frames);
      zap = e.cells;
      if (zap.length > 4 || /\?/.test(e.board)) return { stop: `electric orbs not read: ${zap.length} cells, board ${e.board}`, turns: turn - 1, wave, rules };
      s = { ...s, board: e.board };
    }
    const edge = full && rules?.edgeBurn ? [0, 6, 12, 18, 24, 5, 11, 17, 23, 29] : [];   // never dragged through; they can still match (P65)
    const blocked = [...zap, ...edge];
    const turnRules = zap.length ? { ...rules, mustCells: zap } : rules;
    // Burning cells are read from the frame like the other board marks: '?' is never entered and never counted (P62).
    const fire = full && s.f?.px ? (deps.burnCells ?? burnCells)(s.f) : [];
    const bombs = full && s.f?.px ? (deps.bombCells ?? bombCells)(s.f) : [];
    const board = parseBoard(s.board).map((c, i) => fire.includes(i) || bombs.includes(i) ? '?' : rules?.noClear?.includes(c) ? 'x' : c);
    const ruleBonus = rules ? deps.buildBonus(turnRules, s.board) : null;
    const bonusFn = ruleBonus && attrBonus ? (b, e) => ruleBonus(b, e) + attrBonus(b, e) : ruleBonus ?? attrBonus;
    // Shape shield: the outline changes every turn, so read it from this frame (P19).
    const shape = rules?.shape || full ? (deps.shapeCells ?? shapeCells)(s.f) : null;   // the frame on the board is proof enough, even when the rule text was missed (P47)
    // 起結有序: the GO cell and the end marker move every turn, so read them from this frame too (P23).
    // full mode reads the GO/end marks from the frame even when the rule text was missed (P42); the detector is strict.
    const se = rules?.startEnd || full ? (deps.startEndCells ?? startEndCells)(s.f) : null;
    // Touch-trap orbs (電擊 etc.) end a drag or zero the attack; the answer is usually an active skill, so hand back (P43).
    if (full && rules?.unsupported?.includes('touch-trap')) return { stop: 'trap orbs: decide which card skill to cast before moving', turns: turn - 1, wave, rules };
    // No vortex found yet: keep one full-size frame per wave, the calibration material startend.mjs still lacks.
    if (rules?.startEnd && !se && shotDir && !rules.startEndShot) { rules.startEndShot = savePng(s.f, join(shotDir, `startend-w${wave}-t${turn}.png`)); }
    if (rules?.startEnd && !se && !full) {
      log({ cmd: 'battle', runId, wave, turn, board: s.board, rules: compact(rules), stop: 'needs a human: start/end cells not found' });
      return { stop: 'needs a human: start/end cells not found', turns: turn - 1, wave, rules };
    }
    if (rules?.shape && !shape && !full) {
      log({ cmd: 'battle', runId, wave, turn, board: s.board, rules: compact(rules), stop: 'needs a human: shape outline not found' });
      return { stop: 'needs a human: shape outline not found', turns: turn - 1, wave, rules };
    }
    const cap = comboCap(rules, history), comboCapUsed = cap.maxCombos ?? null;
    const noRevisit = !!rules?.noRevisit;
    // 角色符石地型盾: the move is a card pull that ends on a gold-framed cell; without one the hit is 0 (P48).
    let pull = null;
    if (rules?.roleSlot) {
      const slots = (deps.lockedSlots ?? lockedSlots)(s.f);
      const cols = PULL_ORDER.filter(c => 'WFELD'.includes(team[c]));
      for (let k = 0; k < cols.length && !pull && slots.length; k++) { const col = cols[(turn - 1 + k) % cols.length]; pull = planPull(board, slots, col, team[col], { noRevisit }); }
      if (!pull) return { stop: 'character orb shield: no framed cell, card or path found', turns: turn - 1, wave, rules };
    }
    // 五屬 + 反首消 needs a set-up cascade: a longer, wider search finds it, about 2 s (P49).
    const cascade = !!((rules?.attrs && rules.avoid?.length) || rules?.attrGroups >= 5 || rules?.clear?.length >= 2 || rules?.ell);
    const r = pull ?? solve(board, { blocked, maxSteps: cascade || zap.length ? Math.max(maxSteps, 42) : maxSteps, diagonal, noRevisit, bonusFn, beam: cascade ? 12000 : zap.length ? 5000 : ruleBonus || shape ? 2500 : 600, ...(shape ? { shape, shapeFixed: true } : {}), ...(se ? { start: se.start, end: se.end } : {}), ...cap });
    let ok = r.path.length >= 2;   // empty when no path within maxSteps reaches a required end cell
    if (rules && ok && !pull) {
      const nb = applyPath(board, r.path), tot = {};
      for (const c of s.board) tot[c] = (tot[c] ?? 0) + 1;
      ok = deps.satisfied(turnRules, nb, evaluate(nb), tot);
    }
    let reshuffle = false;
    if (!ok && (force || full)) {
      // No move can satisfy the rules this turn (e.g. fewer than 5 orbs of the shield colour). Reshuffle: most
      // combos, but keep the shield colour on the board so skyfall can top it up.
      // Also keep scarce shield colours (so they add up) and avoided ones (clearing them draws a counter-attack).
      const scarce = [...(rules.ell && board.filter(x => x === rules.ellColor).length < 5 ? [rules.ellColor] : []), ...(rules.clear ?? []), ...(rules.attrs === 5 ? 'WFELD' : '')].filter(c => board.filter(x => x === c).length < 3);
      const keep = new Set([rules.plusColor, ...scarce, ...(rules.clear?.length >= 2 ? rules.clear : []), ...(rules.avoid ?? [])].filter(Boolean));
      const resolve = solve(board, { maxSteps, diagonal, noRevisit, blocked, beam: 600, bonusFn: keep.size ? nb => -findCombos(nb).flat().filter(i => keep.has(nb[i])).length * 1e5 : null });
      Object.assign(r, resolve); reshuffle = true;
    }
    times.solveMs = Date.now() - t;
    if (!ok && !force && !full) {
      log({ cmd: 'battle', runId, wave, turn, board: s.board, rules: compact(rules), predicted: { combos: r.combos, firstWave: r.firstWave }, stop: 'no path satisfies the rules' });
      return { stop: 'no path satisfies the rules (rerun with force to reshuffle)', turns: turn - 1, wave, rules };
    }

    t = Date.now();
    const out = await touch.drag(pull ? pullPoints(pull) : r.path.map(p => cellCenter(p, GEOM)), { stepMs: pull ? 12 : 9 });
    times.dragMs = Date.now() - t;

    const shot = shotDir ? savePng(s.f, join(shotDir, `w${wave}-t${turn}.png`), null, 4) : null;
    const prevBoard = s.board;
    s = await settle();
    times.waitMs = s.ms;
    const after = s.enemy;
    const newWave = s.board && waveChanged(before, after);
    // 全消 or 五屬 with only 1 or 2 orbs of a needed colour on the board cannot be met by any move: waiting for skyfall is not a
    // failure to play the mechanic (P51). Give it a limit of its own.
    const orbs = c => [...prevBoard].filter(x => x === c).length;
    const starved = reshuffle && !!((rules?.ell && orbs(rules.ellColor) < 5) || rules?.clear?.length >= 2 || (rules?.unsupported?.includes('crack') && prevBoard.includes('?')) || zap.some(i => orbs(prevBoard[i]) < 3) || rules?.clear?.some(c => orbs(c) > 0 && orbs(c) < 3) || (rules?.attrs === 5 && [...'WFELD'].some(c => orbs(c) < 3)));
    short = starved ? short + 1 : 0;
    reshuffles = !reshuffle ? 0 : starved ? reshuffles : reshuffles + 1;
    stuck = !s.board || newWave ? 0 : reshuffle ? stuck : noDamage(before, after) ? stuck + 1 : 0;   // a reshuffle is expected to do nothing
    // Proof of damage = the bar read before AND after, and it shrank. Unreadable bars are not proof (P44).
    noProof = !s.board || (before.px > 0 && after.px > 0 && before.px - after.px > 6) ? 0 : starved ? noProof : noProof + 1;
    log({
      cmd: 'battle', runId, wave, turn, board: prevBoard, path: r.path,
      rules: compact(rules), shape, satisfied: ok, reshuffle, electric: zap,
      predicted: { combos: r.combos, firstWave: r.firstWave, steps: r.steps, residual: evaluate(applyPath(pull?.board ?? board, r.path)).board.join('') },
      pulledCard: pull ? pull.col + 1 : null,
      afterBoard: s.board || null,   // post-skyfall board: surviving orbs vs predicted.residual measures solver accuracy, new orbs measure skyfall
      enemy: { before: before.px, after: s.board ? after.px : null, bars: before.bars.length, dmgPct: s.board && !newWave && before.px ? Math.round(100 * (before.px - after.px) / before.px) : null },
      team, teamPct, stuck, reshuffles, maxCombos: comboCapUsed, startEnd: se, shot, samples: out.samples,
      ms: { ...times, totalMs: Date.now() - t0 },
    });
    history.turns.push({ combos: r.combos, dmgPct: s.board && !newWave && before.px && waveStart?.px > 0 ? 100 * (before.px - after.px) / waveStart.px : null });
    if (!s.board) return { stop: 'board gone (battle over or popup)', turns: turn, wave };
    // A wave killed in one hit is followed by an identical full bar, so it reads as "no damage". Before believing that,
    // ask the pause menu which wave this is; the old wave's rules on a new enemy cost a turn each (P50).
    if ((stuck || noProof >= 2) && deps.loadStage && deps.stage) {
      const now = await deps.loadStage({ currentOnly: true }).catch(() => null);
      s = await settle();
      if (now?.current > wave) {
        log({ cmd: 'battle', runId, turn, event: 'wave advanced (from the pause menu)', from: wave, wave: now.current });
        wave = now.current; rules = null; waveStart = s.enemy; stuck = 0; noProof = 0; reshuffles = 0; rulesReadAt = -1; history.turns = [];
        continue;
      }
      if (!s.board) return { stop: 'board gone after reading stage info', turns: turn, wave };
      // The skill OCR drops lines now and then (P54): add whatever this read saw that the first one missed.
      // Once per wave, and only this wave's cards: a full read took 14 minutes (P66).
      if (rules && rechecked !== wave) {
        rechecked = wave;
        const again = stageRules(await deps.loadStage({ onlyWave: true }).catch(() => null), wave);
        s = await settle();
        if (!s.board) return { stop: 'board gone after reading stage info', turns: turn, wave };
        if (again) rules = mergeRules([rules, again]);
      }
    }
    // Enemy bars gone after damage: the wave was cleared; the next wave's rules are unknown (P19).
    const cleared = s.board && before.px > 0 && after.px === 0;
    if (cleared || newWave) {
      // An effect over the enemy bar reads as "gone": the pause menu says which wave this really is (P55).
      const now = deps.stage && deps.loadStage ? await deps.loadStage({ currentOnly: true }).catch(() => null) : null;
      if (now) s = await settle();
      const next = now?.current ?? (deps.stage?.total ? Math.min(wave + 1, deps.stage.total) : wave + 1);
      if (next !== wave) { wave = next; rules = null; waveStart = s.enemy ?? after; stuck = 0; noProof = 0; rulesReadAt = -1; history.turns = []; }
      if (!s.board) return { stop: 'board gone after reading stage info', turns: turn, wave };
    }
    if (!useRules && stuck >= 2) return { stop: 'no damage for 2 turns; read the enemy rules', turns: turn, wave };
    // full mode plays through unknown rules, but 2 turns without damage (累積 shields build up, so they are exempt) means a mechanic it cannot do (skill, enhanced orbs): stop and say so (P41).
    accumTurns = rules?.accum ? accumTurns + 1 : 0;
    preStrikeTurns = rules?.preStrike ? preStrikeTurns + 1 : 0;
    const building = (!!rules?.accum && accumTurns <= 8) || (!!rules?.preStrike && preStrikeTurns <= 4);
    if (full && (stuck >= 2 || reshuffles >= 2) && !building) return { stop: 'no damage for 2 turns; check the enemy skills and the team active skills', turns: turn, wave, rules };
    if (short >= 6) return { stop: 'fewer than 3 orbs of a shield colour for 6 turns; needs a card skill', turns: turn, wave, rules };
    if (full && noProof >= 3 && !building) return { stop: 'no proof of damage for 3 turns (enemy bar unchanged or unreadable)', turns: turn, wave, rules };
    if (full) continue;
    if (reshuffles >= 8) return { stop: 'reshuffled 8 times and the shield rule is still not reachable; needs a human', turns: turn, wave, rules };
    if (stuck >= 4) return { stop: 'no damage for 4 turns even with the rules re-read; needs a human', turns: turn, wave, rules };
  }
  return { stop: 'max turns', turns: maxTurns, wave };
}
