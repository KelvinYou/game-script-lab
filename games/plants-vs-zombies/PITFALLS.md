# Plants vs Zombies pitfalls

Record every unexpected result here: symptom, root cause, fix, enforcement tag.

## Entries

### P1: `pygame` fails to build on Python 3.14

- **Symptom:** `pip install -r requirements.txt` stops with "Failed to build installable wheels: pygame".
- **Fix:** `sim/requirements.txt` uses `pygame-ce` (same `import pygame`). Training never needs it; only `replay.py` does.
- **Enforced by:** [code] `sim/requirements.txt`.

### P2: the bundled scripted baseline is worse than random

- **Symptom:** 200 episodes, normal difficulty: random -67.7 reward, scripted -89.8, both 0% wins.
- **Cause:** `ScriptedBaselinePolicy` in `sim/pvz_env/env.py` is a weak heuristic, not a fixed formation. Do not cite it as a baseline.
- **Fix:** write a real fixed-formation baseline (sunflowers, peashooters, wall-nuts) before claiming the agent beats a script.
- **Enforced by:** [note] not fixed yet; README lists it as open work.

### P3: a win is just surviving 90 seconds

- **Symptom:** 0% win rate looked like a broken win check.
- **Cause:** `sim.py` sets `win` when `step_idx >= EPISODE_STEPS` (900 ticks at 0.1 s) and nobody lost earlier. Losing early at about step 530 is a real loss.
- **Fix:** read `ep_len_mean` next to win rate; length near 900 means the agent is close to winning.
- **Enforced by:** [text] README "Reading results".

### P4: the simulator is not the real game

- **Symptom:** a policy trained here cannot be pointed at the real game.
- **Cause:** actions are high-level (`econ_lane_N`, `defend_lane_N`, `panic_lane_N`), the episode is 90 s, and only 3 plants and 3 zombies exist.
- **Fix:** before any live run, add a per-cell action space and calibrate speeds, HP and cooldowns against the real game.
- **Enforced by:** [text] README "Gap to the real game".

### P5: headless Chromium leaves `EBody` undefined, so `ChosePlant` throws

- **Symptom:** the bot ran but placed 0 plants; `notes` showed `ReferenceError: EBody is not defined`.
- **Cause:** the pvz.ee engine sets `EBody`/`EElement` from browser sniffing; the default headless UA is not recognised.
- **Fix:** `play.mjs` sends a normal Chrome user agent and `agent.js` defines `EBody`/`EElement` if missing.
- **Enforced by:** [code] `openGame` in `web/play.mjs`, top of `web/agent.js`.

### P6: zombies are in `oZ.$[row]`, not `$Z`

- **Symptom:** the bot saw 0 zombies on a lawn full of them and lost with no defence.
- **Cause:** `$Z` is not the zombie list. `oZ.$` is indexed by lawn row, each row sorted by `AttackedLX`.
- **Fix:** `zombiesNow()` reads `oZ.$[r]` and keeps entries with `PZ` and `HP`.
- **Enforced by:** [code] `zombiesNow` in `web/agent.js`.

### P7: `GetY(r)` is a row's bottom edge; clicking `GetY(r)+10` plants in the wrong row

- **Symptom:** the middle lane never got a plant (thousands of failed placements) and level 1-3 was lost about half the time.
- **Fix:** click fixed cell centres (`XC`, `YC` in `agent.js`). A placement counts only if the game charged sun for it.
- **Enforced by:** [code] `tryPlant` in `web/agent.js`.

### P8: special levels need their own handling (dialogs, shovel tutorial, conveyor belt)

- **Symptom:** 1-5 timed out with 0 plants; 1-10 was lost with 0 plants.
- **Cause:** 1-5 is a dialog plus shovel tutorial with pre-placed plants and no zombies; 1-10 is a conveyor-belt level.
- **Fix:** the runner also clicks the dialog bubble (not only Skip). `shovelStep()` in `agent.js` digs every plant (see P9, P10). `beltTick()` handles belt levels (see P11).
- **Enforced by:** [code] `playLevel` in `web/play.mjs`, `shovelStep`/`beltTick` in `web/agent.js`.

### P9: sprites sit one cell off the click zone, so click points come from the game's own mapping

- **Symptom:** the shovel was picked up but clicking a plant's sprite removed nothing on 1-5.
- **Cause:** `GroundOnmousedown` maps pixels to cells with `ChosePlantX/Y`; a plant sprite drawn at `GetX(c)` can lie in the previous cell's zone.
- **Fix:** `cellX/cellY` in `agent.js` scan `ChosePlantX/Y` at runtime and use the middle of each cell's zone. This also covers the 6-row pool lawn.
- **Enforced by:** [code] `cellX`, `cellY` in `web/agent.js`; [test] `test/pvz-web.test.mjs`.

### P10: the shovel icon listens to `mousedown`, not `click`

- **Symptom:** `element.click()` on the shovel did nothing; `ChoseShovel` threw `stopPropagation is not a function` when called with a fake event.
- **Fix:** dispatch a real `MouseEvent('mousedown')` on `#imgShovel`. The tutorial text changes ("Tap to pick up the shovel", "Click to remove a plant", "Just keep digging"), so match on `shovel|remove a plant|digging`.
- **Enforced by:** [code] `shovelStep` in `web/agent.js`.

### P11: conveyor-belt cards have no cost and no `CDReady`; the belt's `ChosePlant` reads `oS.ChoseCard`

- **Symptom:** on 1-10 the bot saw `cards` but placed nothing (`ready()` was always falsy) and lost.
- **Fix:** `isBelt()` is true when no card has `CDReady`. `beltPlant` sets `oS.ChoseCard = i` first and counts a placement when the card leaves `ArCard` or a plant appears.
- **Enforced by:** [code] `isBelt`, `beltPlant`, `beltTick` in `web/agent.js`.


### P12: night belt level 2-10 lost: belt cards DO cost sun there, and `failedPlace` hid it

- **Symptom:** 2-10 lost with 69 placed, 56 failed; `failBy` was `oDoomShroom` 24, `oIceShroom` 23, `oHypnoShroom` 6, `oFumeShroom` 3. Sun sat at 50 the whole level.
- **Cause (partly verified):** belt cards carry `SunNum` (Ice 75, Doom 125) and placement fails when `oS.SunNum` is below it. Sun stays 50 all level (no sky sun, `sunEls` 0, 6 probes over 40 s). With `oS.SunNum` forced to 500, failures fell from 56 to 4 and sun stayed 500 after 11 placements: it is a gate, not a charge.
- **Wrong first fix:** skipping unaffordable cards in `beltTick` made it lose faster (39 s, 22 placed), so it was reverted.
- **Still open:** how the real level lets mushrooms be placed at 50 sun is unknown; with free sun the level was still lost (37 zombies left). Do not call 2-10 solved.
- **Enforced by:** [note] not fixed. Probe: `setInterval(()=>oS.SunNum=Math.max(oS.SunNum,500),200)` before `playLevel`.

### P13: day/night levels win with sun hoarded (2-1 to 2-9)

- **Symptom:** every level 2-1 to 2-9 won, but the bot ends with 500-2500 unused sun and `failedPlace` 90-300; 2-4 stalled at `placed` 15 for ~600 ticks while sun climbed to 3000.
- **Cause (unverified):** the lawn fills at about 30 plants and the planner keeps retrying occupied or unaffordable cells instead of upgrading (replace sunflowers, add Repeaters).
- **Impact:** wins are slow (2-2 and 2-7 took about 100 s at 5x); not a loss yet, but later levels with stronger waves will expose it.
- **Enforced by:** [note] none.

### P14: pool levels 3-1 and 3-7 never end: the game itself throws while spawning some zombies

- **Symptom:** 3-1 and 3-7 stay `timeout` even at `--timeout 300`, with 0 zombies in `oZ.$` and all flags done (10/10, 30/30). The other eight pool levels won.
- **Cause (verified on 3-1):** a page error fires at the start of waves (game time 12275, 14275, 16267, 20275 ...): `TypeError: Cannot read properties of undefined (reading 'push')` in `Object.add` <- `Zombie.Birth` (`CZombie.js`). That zombie is never born, but `oP.NumZombies` already counted it, so `MonPrgs` never reaches 0 and `FlagToEnd` never runs. Sampling per zombie showed `NumZombies` ending at 5-13 with an empty lawn.
- **Not caused by the bot (likely):** the bot never touches spawning; the stack is entirely inside pvz.ee code. Not tested with the bot off.
- **Unverified:** 3-7 shows the same symptom but I did not capture its stack.
- **Not a fix:** calling `MonPrgs` or `FlagToEnd` by hand would fake the win; do not.
- **Options:** treat these two as "game bug, unwinnable here", or find which spawn (row/pool type) throws and whether another card choice avoids it.
- **Enforced by:** [note] none. Probe: add a `window` `error` listener before `playLevel` and compare `oP.NumZombies` with the live zombie count.

### P15: sea levels (4-x) all lost; the card list has `Oxygen` and the bot ignores it

- **Symptom (5x, 1 run each, 200 s cap):** 4-1, 4-2, 4-3, 4-4, 4-6, 4-7, 4-8, 4-9 lost, with sun 0-50 at the end and only 5-36 plants; 4-4 placed 2 plants. Cards include `Oxygen`, `TwinSunflower`, `SunShroom`.
- **Cause (unverified):** no per-level-type logic for the sea world; sun runs dry (0-50) so the economy never starts. `Oxygen` looks like a water-lane plant the planner has no rule for. Not diagnosed.
- **Next:** run 4-1 alone with `--verbose`, read the sun trace and what the bot tries to place first.
- **Enforced by:** [note] none.

### P16: `asked` level numbers drift (asked 35 = "3-5 Mini Game", asked 40 = "3-10 Battle of the Dragon King")

- **Symptom:** `StartAdventure(n)` for 35 and 40 loaded mini-game levels, so "asked 31-40" is not 4-1 to 4-10. Asked 35 (Starfish Rolling) won with 0 plants.
- **Fix:** key results by `lvl`/`name` from the log, not by the number asked; do not read "4-5" or "4-10" as tested.
- **Enforced by:** [note] none.

### P17: `failBy` is not reset between levels in one `--keep-going` run

- **Symptom:** from asked 36 on, every record carries `ostar1: 45`, later `oPumpkinHead`/`oSnowRepeater` counts that belong to earlier levels.
- **Cause:** `B.failBy` survives `playLevel` calls in the same page. Per-level failure counts after the first mini-game are wrong.
- **Fix (2026-12-22):** `agent.js` init resets `failBy` and `shoveled`.
- **Enforced by:** [test] `test/pvz-web.test.mjs`.

### P18: roof levels (5-x): 5-1 to 5-4 and 5-6 won; 5-5, 5-7, 5-8, 5-9, 5-10 lost

- **Symptom:** 5-5 (belt, "传送带") placed 4 plants, ended 1 plant, sun 50. 5-7/5-8 survived all flags (35/35) but left 10 and 3 zombies. 5-9 had 45 zombies at the end. 5-10 lost in 23 s. `failBy` also shows `oPumpkinHead` and `oSnowRepeater` failing hundreds of times, but see P17 for how reliable that is.
- **Cause (unverified):** belt level 5-5 probably shares the P12 problem; roof levels need flower pots and the bot's retry spam suggests pumpkin/upgrade plants are placed on cells that cannot take them. Not diagnosed.
- **Enforced by:** [note] none.
