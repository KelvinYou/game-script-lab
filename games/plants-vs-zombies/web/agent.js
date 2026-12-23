// In-page bot for the pvz.ee fan remake (https://pvz.ee/iframe.php). Injected by play.mjs.
// It only does what a player can: pick cards (SelectCard / LetsGO), pick a card (ChosePlant) and click a
// lawn cell (GroundOnmousedown), so the game's own sun cost, cooldown and occupancy rules apply.
// State is read from game globals (oZ.$ zombies, $P plants, oS level, ArCard cards). Nothing here writes game state.
(() => {
  const B = (window.__bot = window.__bot || {});
  if (B.timer) clearInterval(B.timer);
  Object.assign(B, { over: false, won: false, placed: 0, failedPlace: 0, ticks: 0, notes: [], bad: {}, failBy: {}, shoveled: 0 });
  // headless Chromium can leave these undefined; the game only needs the scroll roots (P5)
  if (typeof EBody === 'undefined') window.EBody = document.body;
  if (typeof EElement === 'undefined') window.EElement = document.documentElement;

  // Hook the game's own end-of-level calls; they run once per level.
  const wrap = (obj, name, flag) => {
    const f = obj[name];
    if (typeof f !== 'function' || f.__botWrapped) return;
    const w = function () { B[flag] = true; return f.apply(this, arguments); };
    w.__botWrapped = true;
    obj[name] = w;
  };
  wrap(window, 'GameOver', 'over');
  wrap(window, 'GetNewCard', 'won');
  if (window.oP) wrap(oP, 'FlagToEnd', 'won');

  // ---- plant knowledge (original PvZ roles) ----
  const SUN = ['oTwinSunflower', 'oSunFlower', 'oSunShroom'];
  const SHOOTERS = ['oGatlingPea', 'oRepeater', 'oSnowRepeater', 'oSnowPea', 'oPeashooter', 'oThreepeater', 'oSplitPea', 'oFumeShroom', 'oCactus', 'oStarfruit', 'oScaredyShroom', 'oPuffShroom'];
  const WALLS = ['oTallNut', 'oWallNut', 'oPumpkinHead'];
  const BOMBS = ['oCherryBomb', 'oJalapeno', 'oDoomShroom'];
  const AQUATIC = ['oLilyPad', 'oLilyPad1', 'oTangleKlep', 'oSeaShroom', 'oOxygen'];
  const PADS = ['oLilyPad', 'oLilyPad1', 'oOG', 'oOxygen'];   // base-layer objects other plants can stand on over water/ocean
  const SCORE = {
    oLilyPad: 100, oTwinSunflower: 96, oSunFlower: 95, oGatlingPea: 91, oRepeater: 90, oSnowRepeater: 89, oSnowPea: 88, oPeashooter: 85,
    oThreepeater: 84, oTallNut: 81, oWallNut: 80, oCherryBomb: 78, oJalapeno: 75, oSquash: 70, oPotatoMine: 65, oPumpkinHead: 60,
    oSpikeweed: 55, oChomper: 50, oDoomShroom: 45, oIceShroom: 40,
  };
  const night = () => oS.DKind === 0;
  const scoreOf = (n) => {
    if (n === 'oSunShroom') return night() ? 94 : 30;
    if (n === 'oFumeShroom') return night() ? 89 : 25;
    if (n === 'oPuffShroom') return night() ? 60 : 10;
    if (n === 'oLilyPad') return hasWater() ? 100 : 0;
    if (n === 'oOxygen') return hasOcean() ? 100 : 0;
    return SCORE[n] ?? 1;
  };

  const off = () => EDAlloffsetLeft;
  // Click points come from the game's own pixel->cell mapping (ChosePlantX/Y, what GroundOnmousedown uses),
  // not from sprite positions: GetY(r) is a row's bottom edge (P7) and sprites can sit one cell off the click zone (P9).
  const zones = (fn) => {
    const m = {};
    for (let v = 0; v <= 1100; v += 2) { const t = fn(v); if (t && t[1] !== undefined) (m[t[1]] = m[t[1]] || []).push(v); }
    return m;
  };
  const mid = (arr) => (arr[0] + arr[arr.length - 1]) / 2;
  let ZX, ZY;
  const cellX = (c) => { ZX = ZX || zones(ChosePlantX); return ZX[c] ? mid(ZX[c]) : 180 + 80 * c; };
  const cellY = (r) => { ZY = ZY || zones(ChosePlantY); return ZY[r] ? mid(ZY[r]) : 125 + 100 * (r - 1); };
  const lf = () => (window.oGd && oGd.$LF) || oS.LF || [];
  const rowsAll = () => { const out = []; for (let r = 1; r <= oS.R; r++) if (lf()[r] === 1 || lf()[r] === 2 || lf()[r] === 3) out.push(r); return out; };
  const isWater = (r) => lf()[r] === 2;
  const isOcean = (r) => lf()[r] === 3;
  const hasOcean = () => rowsAll().some(isOcean);
  const hasWater = () => rowsAll().some(isWater);

  // Card choice for levels with a selection screen: best 10 by score. Called by the runner before LetsGO.
  B.pickCards = () => oS.PName.map((p) => p.prototype.EName).sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 10);

  const cardIdx = (list) => {
    const names = ArCard.map((c) => c.PName.prototype.EName);
    return list.map((n) => names.indexOf(n)).filter((i) => i >= 0);
  };
  const ready = (i) => ArCard[i] && ArCard[i].CDReady && ArCard[i].SunReady;
  const byScore = (a, b) => scoreOf(ArCard[b].PName.prototype.EName) - scoreOf(ArCard[a].PName.prototype.EName);

  function plantsNow() {
    return Object.values($P).filter((p) => p && p.C >= 0 && p.EName !== 'oBrains' && p.EName !== 'oLawnCleaner' && p.HP > 0);
  }
  // oZ.$ is indexed by lawn row; each row holds that row's zombies sorted by AttackedLX (P6).
  function zombiesNow() {
    const out = [];
    for (let r = 1; r <= oS.R; r++) for (const z of (oZ.$[r] || [])) if (z && z.PZ && z.HP > 0) out.push({ r, x: z.AttackedLX, hp: z.HP, name: z.EName });
    return out;
  }
  const colOf = (x) => GetC(x);

  function tryPlant(i, r, c) {
    if (!ready(i) || (B.bad[r * 100 + c] || 0) > Date.now()) return false;
    const sun = oS.SunNum;
    ChosePlant({ clientX: off() + 30, clientY: 60, button: 0, which: 1 }, i);
    GroundOnmousedown({ clientX: cellX(c) + off(), clientY: cellY(r), button: 0, which: 1 });
    if (oS.Chose) { try { CancelPlant(); } catch (e) {} }
    if (oS.SunNum < sun) { B.placed++; return true; }   // the game charged us: it really planted
    B.failedPlace++;
    B.bad[r * 100 + c] = Date.now() + 3000;   // tombstone, crater, wrong terrain: stop retrying this cell for a while
    return false;
  }

  // Conveyor-belt levels: cards arrive over time, cost nothing, have no cooldown (ArCard entries have no CDReady),
  // and a planted card leaves ArCard. The belt's ChosePlant reads oS.ChoseCard, which the card's own click handler sets (P10).
  const isBelt = () => ArCard.length > 0 && ArCard.every((c) => c.CDReady === undefined);
  function beltPlant(i, r, c) {
    if ((B.bad[r * 100 + c] || 0) > Date.now()) return false;
    const n = ArCard.length, np = plantsNow().length;
    oS.ChoseCard = i;
    ChosePlant({ clientX: off() + 30, clientY: 60, button: 0, which: 1 }, i);
    GroundOnmousedown({ clientX: cellX(c) + off(), clientY: cellY(r), button: 0, which: 1 });
    if (oS.Chose) { try { CancelPlant(); } catch (e) {} }
    if (ArCard.length < n || plantsNow().length > np) { B.placed++; return true; }
    B.failedPlace++;
    const nm = ArCard[i] && ArCard[i].PName.prototype.EName;
    (B.failBy = B.failBy || {})[nm] = (B.failBy[nm] || 0) + 1;
    B.bad[r * 100 + c] = Date.now() + 3000;
    return false;
  }
  function beltTick() {
    const R = rowsAll();
    const ps = plantsNow();
    const occ = new Set(ps.map((p) => p.R * 100 + p.C));
    const free = (r, c) => c >= 0 && c <= 8 && !occ.has(r * 100 + c);
    const zs = zombiesNow();
    const zRow = {};
    for (const z of zs) (zRow[z.r] = zRow[z.r] || []).push(z);
    const nearest = (r) => Math.min(99, ...(zRow[r] || []).map((z) => colOf(z.x)));
    const shooters = (r) => ps.filter((p) => p.R === r && SHOOTERS.includes(p.EName)).length;
    const byDanger = R.slice().sort((a, b) => nearest(a) - nearest(b));
    for (let i = 0; i < ArCard.length; i++) {
      const name = ArCard[i].PName.prototype.EName;
      const totalZ = zs.length;
      if (name === 'oGraveBuster') {   // only legal on a tombstone: keys are "row_col" (P12)
        for (const k of Object.keys(oGd.$Tombstones || {})) { const [r, c] = k.split('_').map(Number); if (free(r, c) && beltPlant(i, r, c)) return; }
      } else if (name === 'oIceShroom') {   // freezes everything on screen: wait for a crowd
        if (totalZ >= 8 && Math.min(...byDanger.map(nearest)) <= 6) for (const r of R) for (const c of [1, 2, 0, 3]) if (free(r, c) && beltPlant(i, r, c)) return;
      } else if (name === 'oDoomShroom') {   // huge blast: use on the busiest lane once there is a crowd
        if (totalZ >= 6) { const busiest = R.slice().sort((a, b) => (zRow[b] || []).length - (zRow[a] || []).length)[0]; for (const c of [5, 6, 4, 7]) if (free(busiest, c) && beltPlant(i, busiest, c)) return; }
      } else if (name === 'oHypnoShroom') {   // a zombie that eats it turns around: put it in front of the nearest zombie
        for (const r of byDanger) if (nearest(r) < 99) { const c = Math.max(2, Math.min(8, nearest(r) - 1)); if (free(r, c) && beltPlant(i, r, c)) return; }
      } else if (SHOOTERS.includes(name)) {
        const order = R.slice().sort((a, b) => shooters(a) - shooters(b) || nearest(a) - nearest(b));
        for (const r of order) for (const c of [2, 3, 1, 4, 5]) if (free(r, c) && beltPlant(i, r, c)) return;
      } else if (WALLS.includes(name)) {
        for (const r of byDanger) if (nearest(r) < 99) for (const c of [6, 5, 7, 4]) if (free(r, c) && beltPlant(i, r, c)) return;
      } else if (BOMBS.includes(name)) {
        for (const r of R) {
          const dense = (zRow[r] || []).filter((z) => colOf(z.x) <= 7);
          if (dense.length >= 2 || (dense.length && nearest(r) <= 3)) { const c = Math.max(1, Math.min(8, colOf(dense[0].x) - 1)); if (free(r, c) && beltPlant(i, r, c)) return; }
        }
      } else if (name === 'oPotatoMine' || name === 'oSquash' || name === 'oChomper') {
        for (const r of byDanger) if (nearest(r) < 99) for (const c of [Math.max(2, Math.min(8, nearest(r) - 2)), 4, 5, 3]) if (free(r, c) && beltPlant(i, r, c)) return;
      } else {
        for (const r of byDanger) for (const c of [4, 3, 5]) if (free(r, c) && beltPlant(i, r, c)) return;   // unknown card: just plant it
      }
    }
    if (ArCard.length >= 9) {   // belt is full: don't waste the slot, plant the oldest card anywhere free
      for (const r of byDanger) for (const c of [3, 4, 5, 2, 6]) if (free(r, c) && beltPlant(0, r, c)) return;
    }
  }

  // Tutorial levels that ask for the shovel ("Tap to pick up the shovel!"): dig every plant that is on the lawn.
  function shovelStep() {
    if (!/shovel|remove a plant|digging/i.test(document.body.innerText || '')) return false;
    const ps = plantsNow();
    if (!ps.length) return false;
    if (oS.Chose !== -1) {
      const el = document.getElementById('imgShovel') || document.getElementById('dShovel');
      if (el) el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: off() + 270, clientY: 15 }));   // the icon listens to mousedown
      return true;
    }
    const p = ps[0];
    const [xl, xr] = [Math.max(p.pixelLeft, ZX && ZX[p.C] ? ZX[p.C][0] : p.pixelLeft), Math.min(p.pixelRight, ZX && ZX[p.C] ? ZX[p.C][ZX[p.C].length - 1] : p.pixelRight)];
    cellX(0); cellY(0);
    const x = xl <= xr ? (xl + xr) / 2 : cellX(p.C);
    GroundOnmousedown({ clientX: x + off(), clientY: cellY(p.R), button: 0, which: 1 });
    B.shoveled = (B.shoveled || 0) + 1;
    return true;
  }

  function tick() {
    B.ticks++;
    if (B.ticks % 8 === 0 && shovelStep()) return;
    if (!B.over && !B.won && !oS.Chose && isBelt()) { beltTick(); return; }
    if (B.over || B.won || oS.Chose) return;
    const R = rowsAll();
    if (!R.length) return;
    const ps = plantsNow();
    const solid = new Set(ps.filter((p) => !PADS.includes(p.EName)).map((p) => p.R * 100 + p.C));
    const lily = new Set(ps.filter((p) => PADS.includes(p.EName)).map((p) => p.R * 100 + p.C));
    const free = (r, c) => c >= 0 && c <= 8 && !solid.has(r * 100 + c);
    const zs = zombiesNow();
    const zRow = {};
    for (const z of zs) (zRow[z.r] = zRow[z.r] || []).push(z);
    const count = (names) => ps.filter((p) => names.includes(p.EName)).length;
    const rowHas = (names, r) => ps.some((p) => p.R === r && names.includes(p.EName));
    const lilyIdx = cardIdx(['oLilyPad'])[0], oxyIdx = cardIdx(['oOxygen'])[0];
    const sunIdx = cardIdx(SUN).sort(byScore);
    const shooterIdx = cardIdx(SHOOTERS).sort(byScore);
    const wallIdx = cardIdx(WALLS), bombIdx = cardIdx(BOMBS);
    const bestShooter = shooterIdx.find(ready);
    const sunflowers = count(SUN);

    // Plant card i at (r,c); on a water cell a lily pad has to go first (one placement per tick).
    const put = (i, r, c) => {
      if (!free(r, c)) return false;
      const aquatic = AQUATIC.includes(ArCard[i].PName.prototype.EName);
      if (isWater(r) && !aquatic && !lily.has(r * 100 + c)) return lilyIdx !== undefined && tryPlant(lilyIdx, r, c);
      if (isOcean(r) && !aquatic && !lily.has(r * 100 + c)) return oxyIdx !== undefined && tryPlant(oxyIdx, r, c);
      return tryPlant(i, r, c);
    };
    const firstFree = (i, r, cols) => { for (const c of cols) if (free(r, c) && put(i, r, c)) return true; return false; };

    // 1. a bomb on a dense group
    for (const bi of bombIdx) {
      if (!ready(bi)) continue;
      for (const r of R) {
        const row = zRow[r] || [];
        const dense = row.filter((z) => colOf(z.x) <= 6);
        const near = (zRow[r - 1] || []).length + (zRow[r + 1] || []).length + row.length;
        if (dense.length >= 2 && near >= 3) {
          const c = Math.max(1, Math.min(8, colOf(dense[0].x) - 1));
          if (put(bi, r, c)) return;
        }
      }
    }
    // 2. a shooter in every lane that has a zombie, nearest zombie first
    if (bestShooter !== undefined) {
      const need = R.filter((r) => (zRow[r] || []).length && !rowHas(SHOOTERS, r))
        .sort((a, b) => Math.min(...zRow[a].map((z) => z.x)) - Math.min(...zRow[b].map((z) => z.x)));
      for (const r of need) if (firstFree(bestShooter, r, [2, 3, 1, 4, 5])) return;
    }
    // 3. economy first: sunflowers up to a floor
    const floor = Math.min(3, R.length + 1);
    if (sunIdx.length && sunflowers < floor && ready(sunIdx[0])) {
      const order = R.slice().sort((a, b) => ps.filter((p) => p.R === a && SUN.includes(p.EName)).length - ps.filter((p) => p.R === b && SUN.includes(p.EName)).length);
      for (const r of order) if (firstFree(sunIdx[0], r, [0, 1])) return;
    }
    // 4. a shooter in every lane
    if (bestShooter !== undefined) for (const r of R) if (!rowHas(SHOOTERS, r) && firstFree(bestShooter, r, [2, 3, 1])) return;
    // 5. more sunflowers, walls in front of lanes with zombies, then second shooters
    if (sunIdx.length && sunflowers < 2 * R.length + 2 && ready(sunIdx[0])) for (const r of R) if (firstFree(sunIdx[0], r, [0, 1, 2])) return;
    if (wallIdx.length && ready(wallIdx[0])) for (const r of R) if ((zRow[r] || []).length && !rowHas(WALLS, r) && firstFree(wallIdx[0], r, [6, 5, 7])) return;
    if (bestShooter !== undefined) for (const r of R) if (firstFree(bestShooter, r, [3, 4, 5])) return;
  }

  B.status = () => ({
    over: B.over, won: B.won, lvl: oS.Lvl, name: oS.LevelName, sun: oS.SunNum, now: oSym.Now,
    plants: plantsNow().length, zombies: zombiesNow().length, placed: B.placed, failedPlace: B.failedPlace, ticks: B.ticks,
    notes: B.notes.slice(0, 3), shoveled: B.shoveled || 0, failBy: B.failBy, chose: oS.Chose, cards: ArCard.map((c) => c.PName.prototype.EName.slice(1)),
    flag: window.oP && { flag: oP.FlagNum, done: oP.FlagZombies },
  });
  B.timer = setInterval(() => { try { tick(); } catch (e) { B.notes.push(String(e).slice(0, 120)); } }, 60);
})();
