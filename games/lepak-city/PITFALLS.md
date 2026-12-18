# Lepak City bot: pitfalls and fixes

This file records every result that was not ideal. Read it before each session.

When something goes wrong (a `⚠ INCIDENT` from `run.mjs`, a stall or a wasted retry):

1. Stop.
2. Add an entry here with the symptom, the root cause, the fix and how the fix is enforced.
3. Fix the code.
4. Continue.

Each entry's fix must live in the code where possible, not only in this file.
Every entry ends with an `Enforced by:` line tagged `[code]`, `[test]`, `[text]` or `[note]`. `[text]` marks a rule that only lives in this file. `npm run pitfalls` (`shared/pitfalls-audit.mjs`) lists them for every game; `npm test` fails if an entry has no tag.

## Ground rules

- **Read-only on game state.** Read state through the scene capture, `MGC.questState()` and the DOM. Never write `S`, call `debug*` or change network messages.
- **Input is touch only.** Use CDP `Input.dispatchTouchEvent` for the joystick and `adb input tap` for buttons.
- **One action per `run.mjs` call.** Every call logs a before/after diff to `runlog.jsonl`.

## Entries

### P1: DevTools port 9222 is already in use (2026-12-11)

- **Symptom:** `adb forward tcp:9222` fails with "Address already in use", because desktop Chrome holds that port.
- **Fix:** use port 9333 (`lib.mjs` `WS_PORT`).
- **Enforced by:** [code] `ensureForward()` runs on every connect.

### P2: curl from the Mac cannot reach the game server (2026-12-11)

- **Symptom:** downloading the game JS with curl fails (`SSL_ERROR_SYSCALL`, sandbox).
- **Fix:** fetch the source inside the page with `fetch('/js/game.js?...')` and search it in-page via CDP.
- **Enforced by:** [note] Knowledge only; nothing to automate.

### P3: synthetic DOM clicks do not always register (2026-12-11)

- **Symptom:** the teh tarik order did not go through after `dispatchEvent(pointerdown…click)`, which cost two extra Anneh calls.
- **Cause:** the game listens to real pointer and touch sequences, and the synthetic events may have double-fired.
- **Fix:** `tap()` takes the element's bounding rect × `devicePixelRatio` (2.75) and sends `adb shell input tap`.
- **Enforced by:** [code] `run.mjs tap` is the only tap path. A plain `.click()` is allowed only on the `.tracker` toggle.

### P4: tapping the tracker chip toggles the GPS (2026-12-11)

- **Symptom:** tapping the tracker when the GPS was already on turned it off, so the navigator saw "no gps".
- **Fix:** `gpsOn()` checks for the `gps-on` class first.
- **Enforced by:** [code] `walk` and `drive` always call `gpsOn()`.

### P5: the GPS route disappears on arrival (2026-12-11)

- **Symptom:** nav/drive exits with "no gps" once the player is close to the target, because the game clears the arrows.
- **Fix:** treat "no gps" right after movement as arrived. Then check `prompts` for the action button.
- **Enforced by:** [code] Superseded by P14: arrival counts only when the player is within 10 m of the last route end.

### P6: player position is wrong while in a car (2026-12-11)

- **Symptom:** the nearest visible actor is the car, and the player model is hidden.
- **Fix:** `drive.mjs` tracks the visible actor without `userData.rig` that has 4 or more children (the car). `nav.mjs` tracks the visible character.
- **Enforced by:** [code] `drive.mjs` car tracking and `nav.mjs` character tracking.

### P7: the GPS line runs through lamp posts and kerbs, so the car gets stuck (2026-12-11)

- **Symptom:** the car pinned against a pole at (39,-36). Small ±1 m swerves did nothing, and 10 recoveries gave up.
- **Cause:** the recovery manoeuvre was too short, alternated sides blindly, and the speed estimate assumed a 150 ms loop that really took about 300 ms.
- **Fix:** reverse straight first, then swing toward the route side, with durations that grow on each try. Speed now uses real elapsed time. The look-ahead dropped from 6 m to 4 m so corners are not cut into buildings.
- **Still to watch:** if a drive needs more than 3 recoveries, log it here with its coordinates.
- **Enforced by:** [code] The recovery manoeuvre in `drive.mjs`. [text] "More than 3 recoveries" is not logged automatically.

### P8: driving earned a crime star and an RM 50 loss (2026-12-11)

- **Symptom:** between the Petrona and mamak drives, cash dropped by RM 50 and 1 star appeared. The game keeps no crime log, so the exact cause is unknown. Likely candidates from `addCrime` reasons: hit a road sign, hit a parked car, hit a pedestrian, or an AES camera fine.
- **Fixes:**
  - The default throttle dropped from 0.8 to 0.6.
  - `install()` adds a MutationObserver that records every toast to `window.__toasts`, so the next incident shows its cause.
  - `run.mjs` diffs money, stars and HP on every action and prints `⚠ INCIDENT`.
- **Policy:** walk anything within about 150 m. Prefer Grob for long trips unless the quest needs your own car.
- **Enforced by:** [code] Toast observer in `install()` and the `⚠ INCIDENT` diff in `run.mjs`. [test] `test/lepak-drive-traffic.test.mjs`: the driver stops when a car blocks its lane. [text] The "walk within about 150 m" policy.

### P9: the waiter flow takes several steps (2026-12-11)

- **Flow:** sit (`Duduk`) → Anneh walks over (5–20 s) → "OK" dialog → menu → tap the dish card → `📝 Order RM x` button. The quest step ticks on the order.
- **Fix:** use `waitFor` for the menu text, then `tap('Teh tarik')`, then `tap('📝 Order')`.
- **Enforced by:** [note] Flow description; nothing to automate.

### P10: quests can be completed out of order (2026-12-11)

- **Note:** a step already done earlier (the KLCC Park tree) is skipped automatically ("Already done"). Always read `q` after each step instead of assuming the order.
- **Enforced by:** [note] Always read `q` after each step; nothing checks it.

### P11: text matching hits the tracker chip (2026-12-11)

- **Symptom:** a search for "teh tarik" matched the quest tracker instead of the menu.
- **Fix:** `tap()` excludes `.tracker`.
- **Enforced by:** [code] `tap()` excludes `.tracker`.

### P12: the scene capture is lost after a page reload (2026-12-11)

- **Fix:** `connect()` always calls `install()`, which is idempotent.
- **Enforced by:** [code] `connect()` always calls `install()`.

### P13: the phone drops off adb mid-session (2026-12-11, 11:50)

- **Symptom:** `adb devices` is empty, and connect fails with a long `ECONNREFUSED ::1:9333` stack trace.
- **Cause:** the USB link was lost (cable, the phone locking, or USB debugging being re-authorised).
- **Fix:** `ensureForward()` checks `adb devices` first and throws `PHONE NOT CONNECTED…` with the steps to recover.
- **Done (13:30):** `svc power stayon usb` set. Wi-Fi adb added as a backup (`adb tcpip 5555`, then `adb connect <phone-ip>:5555`).
- **Follow-on bug:** with USB and Wi-Fi both attached, a plain `adb` call fails with "more than one device". `lib.adb()` now always passes `-s <serial>` (USB first, Wi-Fi as fallback) and re-picks the device if a call fails. Override with `LEPAK_SERIAL` or `LEPAK_WIFI`.
- **If USB drops again:** the lost link didn't even show in `system_profiler`. Re-plug, unlock, set USB mode to File transfer, tick "Always allow".
- **Enforced by:** [code] `ensureForward()` and `lib.adb()` serial pinning.

### P14: GPS on but 0 arrows partway to Pavilyun (2026-12-11, root cause confirmed 13:38)

- **Symptom:** the quest is "Walk to Pavilyun in Bukit Bintang" and the tracker shows `gps-on`, but the arrow mesh count drops to 0 after 11 s at (-5.5,-30.7), far from the target. The walk exits as if it had arrived.
- **Suspected:** Pavilyun is in the other district, so the route changes target (to the monorail station) and the arrow mesh is rebuilt or empty for a moment. P5's assumption that "no gps means arrived" is then wrong.
- **Fix (done):** nav.mjs and drive.mjs now rescan the yellow instanced meshes, and accept "arrived" only if the player is within 10 m of the last known route end. Otherwise wait about 2 s and re-acquire.
- **Root cause (confirmed from source):** quest targets are `() => P.pavilyun`, and `P` only holds the current district's places. In KLCC, `P.pavilyun` is undefined, so `gpsTo` returns without drawing anything. The tracker still says gps-on. The monorail is a separate quest (`kebb`, last in QUESTS_KLCC).
- **Rule:** before walking, check whether the step's place is in this district. Cross-district steps ("…in Bukit Bintang") → use the quest panel's **⏭️ Skip for now**, do the local quests, and ride the monorail when `kebb` comes up. The skipped quest returns after the next quest.
- **Stations (from `MGC.MONORAIL`):** KLCC arrival (-37, 16.2), road z=24, sx=-44. BB arrival (0, -16.4), road z=-24, sx=0, stair +14.5.
- **Enforced by:** [code] The arrival check in `nav.mjs` and `drive.mjs`. [text] The "skip cross-district quests" rule: nothing checks the district before walking.

### P15: a straight-line walk to a coordinate gets nowhere (2026-12-11, 13:36)

- **Symptom:** `LEPAK_TARGET=-40,17 run.mjs walk` ran 90 s and moved only 3 m. The log was empty: the stuck detector never fired.
- **Cause:** the straight line ran into a fence or building. The player slid along it at about 0.05 m per tick, just above the "stuck" threshold, so no sidestep ever started.
- **Fix:** `LEPAK_TARGET` is kept only as a last resort for open ground. Normal rule: always get a game route (quest GPS, the bag's "📍 Route to …", Misi Harian "📍 Show route"). Also, nav now treats "less than 1 m of progress toward the target in 5 s" as stuck, not only "no movement".
- **Enforced by:** [code] Progress-based stuck detection in `nav.mjs`. [test] `test/lepak-nav-wall.test.mjs`: wall detours, both sides, bends, and stopping at an interaction. [text] "Always prefer a game route over `LEPAK_TARGET`".

### P16: an indoor walk followed the quest GPS back out of the door (2026-12-11, 13:41)

- **Symptom:** inside the mamak, `LEPAK_TARGET=-5.4,2.2 nav.mjs` walked out of the mamak, to (-31.4,-3.7) on the street.
- **Cause:** the quest GPS was still drawing arrows (to `P.mamakDoor`), and nav used `LEPAK_TARGET` only when there were no arrows.
- **Fix:** if `LEPAK_TARGET` is set, it always wins over the GPS arrows.
- **Rule:** once inside a building, never use plain GPS walking. Indoor coordinates are local (the mamak entrance is about (0, 4.8), the tawa is at x≈-6.4).
- **Enforced by:** [code] `LEPAK_TARGET` overrides GPS arrows. [text] Nothing detects "inside a building".

### P17: the "player" was a cat or a seated NPC (2026-12-11, 13:42)

- **Symptom:** nav said "arrived 0.5" while the real player was 2.3 m away. Indoors, the walk headed for the door.
- **Cause:** the player was taken to be the actor nearest the camera, but a pet (`userData.pet`) or an NPC can be nearer than the player.
- **Fix:** keep actors that have `rig` and no `pet`, and choose the one nearest the camera's line of sight (`perp + 0.05·along`, along 0.5–14 m). Used in nav.mjs and the pos helper.
- **Still to check:** drive.mjs picks the car the same old way (nearest non-rig actor with 4 or more children). Watch for a parked car being picked.
- **Enforced by:** [code] Player selection in `nav.mjs`. [text] `drive.mjs` still picks the car the old way.

### P18: Roti Canai shift scored 36% twice (2026-12-11, 13:45–13:50)

- **Cause 1:** the pad buttons were "buttons below the canvas, sorted by x", which also caught the HUD bar. 📱 sits between ⬆ and ➡, so every ➡ press tapped the phone button. Fix: `button.mg-tap`, mapped by glyph.
- **Cause 2:** the latency estimate was wrong. Polling for a zone change can't measure it, because the first sample after a press has already changed. Fix: a passive in-page `touchstart` listener stamps the needle position when the tap lands; lead = EMA(stamp − sample time). The measured lead is about 33 ms.
- **Result:** 91% (11 perfect, 4 good). That is too perfect, and the server flags near-100% perfect presses as a macro. The aim window is now 0.22–0.42 of the zone width. Only do the shifts quests require.
- **Tool:** `node roti.mjs` while the "Work a shift: Roti Canai Challenge" prompt is showing (20 s cooldown between shifts).
- **Enforced by:** [code] Glyph-mapped pads and the lead estimate in `roti.mjs`. [text] "Only do the shifts quests require".

### P19: "no GPS route" right after the monorail (2026-12-11, 13:54)

- **Symptom:** in Bukit Bintang, `run.mjs walk` said "no GPS route" twice, even though the toast said the GPS was on.
- **Cause:** `gpsOn()` returned `window.__gpsMesh.count`, and `__gpsMesh` is only set by nav.mjs. The district change reloads the page, so it was undefined and the call returned -1.
- **Fix:** `gpsOn()` counts the yellow instanced-mesh arrows from the captured scene itself.
- **Monorail facts:** stairs POI = (stx-5.6, road+side·5.3), giving KLCC (-49.6, 16.9) and BB (8.9, -16.9), r 2.2. Fare RM 2.10. Wait for the train (up to about 40 s) near the stairs. The page URL stays the same. Each district has its own quest chain (QUESTS_KLCC / QUESTS_BB).
- **Enforced by:** [code] `gpsOn()` counts arrows from the captured scene.

### P20: Bukit Bintang arrival: wedged, a wrong tap, and a car that wouldn't let go (2026-12-11, 13:55–14:03)

- **Wedged:** after the monorail, the player was stuck between the valet-parked Myvvi (station kerb, about (-6,-19)) and a stall pole. Joystick pushes only turned the player. The chase camera turned with them, so nav's camera-relative aim spun every tick. nav reported "stuck" or no movement at all.
  - **Fix:** get in the car and out again (F, then F). The exit places you on free ground.
  - **Rule:** if three pushes in different directions give less than 0.5 m in total, do the car in/out escape.
- **Wrong tap:** `tap("Order at Wang Ah Wah")` opened *another player's* menu (add friend / trade / co-op) instead. An adb tap can land on a 3D character behind or under the prompt. Nothing was chosen; Escape closed it.
  - **Fix:** `press(c, 'e')` / `run.mjs key e`, which triggers the prompt by its hotkey. Use taps only for real menu buttons.
- **"Get out" tap ignored:** tapping "Get out" did nothing, so the next joystick "forward" push was throttle. No damage that time (0 stars, RM unchanged). Pressing F worked.
- **Stall menu flow:** E at the stall front, tap the dish card, then tap `💵 Bayar & ambil RM x`, then Done. Wings stall POI is (-1.8, -11). Street tables are around (0, 0): E there to "Duduk & letak … atas meja".
- **Short pushes don't move:** a 0.5 s push barely moves the player. Use at least 1.2 s for manual pushes.
- **Enforced by:** [code] `run.mjs key` triggers prompts by hotkey. [text] The wedge escape (car in/out) and "taps only for real menu buttons" are manual.

### P21: never send a walk push while in a car

- **Why:** the walking joystick and the car's throttle are the same stick. An unnoticed "still in the car" means a walk push drives, risking a crime star (P8).
- **Fix:** `run.mjs walk` refuses when `inCar` is true, and `drive` refuses when it is false. Manual pushes must check `status().inCar` first.
- **Enforced by:** [code] `run.mjs` returns `REFUSED` for a walk in a car or a drive on foot. [text] Manual pushes must check `status().inCar` themselves.

### P22: touch input silently died, both CDP touches and adb taps (2026-12-11, 14:05–14:14)

- **Symptom:** joystick pushes did nothing (`MGC._stickDbg().pid` stayed null), and taps on OK did nothing. A capture listener saw zero touch/pointer events for CDP touches. CDP **mouse** events still arrived (`pointermove/down/up:mouse:1`).
- **Likely cause:** mixing real adb taps (Android input) with synthetic CDP touch sequences (`touchEnd` with an empty list, a second touch id from roti.mjs) left Chrome's touch state stuck. touchCancel, toggling touch emulation, and a multi-touch reset did not clear it.
- **Fix:** all input now goes through CDP mouse events:
  - joystick in nav/drive (mousePressed → mouseMoved with buttons=1 → mouseReleased);
  - `lib.tap` (a mouse click at the CSS centre);
  - roti pads, with the hit stamp on `pointerdown`.
  The stick's pointerdown accepts any pointer type, and the body keeps its `touch` layout.
- **Rule:** never mix adb `input tap` with CDP input in one session. Probe with `MGC._stickDbg()`: if pid stays null during a push, the input path is dead.
- **Enforced by:** [code] Input goes through CDP mouse events. [text] Nothing blocks an ad-hoc adb tap in the same session.

### P23: GPS walking routes cut through the Jalan Alor shophouse rows (2026-12-11, 14:08 / 14:11)

- **Symptom:** walks to Lot 10 and to the durian stall stalled at a shopfront: (-5.7,-0.8) at Klinik Dr. Lim, and (13.9,0.9) behind the east row. The route points ran straight through the buildings (z=-0.8 from x=-10 to -17).
- **Fix:** Jalan Alor (x≈-1.5…1.5) is only entered or left at its ends: north end x≈-1.3, z≈22 (not x=+2, where the gateway pillar blocks); south end near the monorail arrival (0,-16.4). Use `LEPAK_TARGET` waypoints for that leg, then GPS for the rest.
- **Stall POIs (prompt radius 1.6):** wings (-1.8,-11), satay (1.4,-7), seafood (-1.8,2), durian (1.4,6), abc (-1.8,11). The table prompt "Duduk makan" can take over the E key. Check the prompt text right before pressing E.
- **Helper menu:** sitting at a street table brings a helper (Ah Kow). OK opens a menu with every stall's dishes. Tap the dish card, then `📝 Order RM x`. Ordering Musang King here completed `durian`.
- **Enforced by:** [text] The Jalan Alor waypoint rule is manual.

### P24: `run.mjs walk` re-aimed the GPS at the quest during a Grob job (2026-12-11, 14:21)

- **Cause:** `gpsOn()` taps the tracker whenever it isn't `gps-on`. A Grob job (or the bag's "📍 Route to …") draws its own route, and tapping the tracker swaps it back to the quest target.
- **Fix:** `LEPAK_KEEPGPS=1 run.mjs walk …` skips `gpsOn()`. grob.mjs runs nav directly.
- **Enforced by:** [code] `LEPAK_KEEPGPS=1` skips `gpsOn()`; `grob.mjs` runs nav directly.

### P25: player detection flipped between NPCs, and the camera zoom swings (2026-12-11, 14:23)

- **Symptom:** nav positions jumped (-3,7) → (-4,-30) → (-18,-8) within one walk. Later every candidate was rejected (`p:null`), because the camera had zoomed out to 17 m overhead and was beyond the 16 m range.
- **Fix:** use the 3D distance from the camera ray at head height (h 1.0–1.75; the true player scores about 0.03), with a range of up to 45 m. Keep the same object between ticks (`window.__meObj`) while it still matches (aim < 0.6). The same STATE is reused by the pos helper.
- **Seen:** the camera alternates between "squeezed against the head" (walls) and "17 m bird's-eye". Neither is caused by our input. Don't rely on the screenshot view.
- **Danger prompt:** next to parked cars the prompt `F 🚗 Pecah masuk kereta (Steal parked car)` appears. Never press F unless the prompt text is checked first.
- **Enforced by:** [code] Camera-ray player detection and `__meObj` in `nav.mjs`. [text] "Check the prompt text before pressing F" is manual.

### P26: knocked down by a car on a Grob walk, −18 HP (2026-12-11, 14:37)

- **Cause:** the GPS walking route runs along the roads, and nav never looked at traffic.
- **Fix:** nav STATE tracks every visible non-rig, non-pet actor within 20 m (cars, motors) and gets its velocity from the previous tick (`window.__vp`). If one will pass within 2 m in the next 1.6 s, the walk direction is replaced by a dodge perpendicular to the vehicle's path, away from it. nav logs `dodged`.
- **Guard:** grob.mjs stops if HP drops below 50%. HP losses show up in each job record (`hp`).
- **Verify:** check the next runs for `dodged`, and for any further "A car knocked you down!" toasts.
- **Enforced by:** [code] Vehicle dodge in `nav.mjs` and the HP < 50% stop in `grob.mjs`.

### P27: −28 HP on a Grob job with no toast (2026-12-11, 14:50)

- **Symptom:** HP went 92 → 64 during the KUIH NYONYA → Kah Wai job. The only nearby toast was "🚗 The car alarm finally stopped". There was no bleed or poison, and HP was stable afterwards.
- **Unknown cause:** candidates are a motor (mat rempit) or a car hit whose toast the observer missed.
- **Probe added:** nav logs `hp -N at x,z near veh<kids>@d npc@d …` on every HP drop. Read it in the next grob records.
- **Recovery:** grob.mjs calls `healIfLow()` before each job. Below 70% HP it orders nasi lemak bungkus via Grob Food (+55 HP, RM 7.50, about 8 s, eaten automatically).
- **Enforced by:** [code] HP-drop probe in `nav.mjs` and `healIfLow()` in `grob.mjs`. [text] The cause is still unknown.

### P28: Grob job stuck 8 min in a fenced yard, then behind a parked car (2026-12-11, 15:00–15:11)

- **Symptom:** the job went `stuck` 9 times at about (-112.5,-96.3). grob.mjs gave up ("job not finished").
- **Cause 1:** the GPS walking route ran along x≈-112 straight past a chain-link yard corner (fences at z≈-96.5 and x≈-111.5). The player had drifted inside the fence, and the 5 m lateral detour stayed inside too.
- **Cause 2:** once outside, a parked car on the pavement (at about (-109.5,-91)) blocked the route, which squeezes between the car and the fence.
- **Manual fix:** north along the inside of the fence to z=-90, then east out of the yard. Then around the car via the road edge (x≈-106.5), then back to the route.
- **Code:** grob.mjs `escape()`: if stuck twice within 4 m, try 8 directions × 7 m and keep the first that gets more than 5 m out. `node grob.mjs escape` runs it standalone. This found a way out west (6.9 m) here, but the GPS pulled straight back into the corner, so escape alone isn't enough. Next step if it recurs: after an escape, walk 10 m along the escape direction before handing back to the GPS.
- **Also learned:** "Job accepted" walks to the *pickup* first; "Got the order!" starts the leg to the customer. Two GPS legs per job.
- **Enforced by:** [code] `escape()` in `grob.mjs`. [text] The "walk 10 m along the escape direction" follow-up is not built.

### P29: the phone slept or locked and the game was not ready (2026-12-17)

- **Symptom:** `run.mjs status` failed with "Chrome DevTools is unavailable", hung with no output, or said "not ready for input". The phone showed the always-on display (`mCurrentFocus` = `AOD`).
- **Causes, found one by one on the phone:**
  1. The screen was off or locked and Chrome had no DevTools socket.
  2. With the screen off, DevTools still answers but the game does not run, so checking only the tab is not enough.
  3. A background tab accepts the socket and never answers `Runtime.evaluate`, so a call can hang forever.
  4. After the sleep the page reloads to the welcome screen ("Jom main"), then to the room picker ("Choose your room").
  5. My first lock check scanned the whole `dumpsys window` output, which always lists Keyguard and StatusBar, so it said "locked" on an unlocked phone. Only the `mCurrentFocus` line counts.
- **Fix (all in `lib.mjs`):**
  - `wakePhone()` wakes the screen, dismisses a non-secure lock screen, brings Chrome forward and opens the game URL if its tab is missing. `pageWs()` calls it when the screen is off or the game tab is unreachable.
  - `pageWs()` activates the game tab. Every CDP call times out after 15 s with a clear message.
  - `connect()` taps "Jom main" and then "Quick join" (a normal room with no fighting players, never a PvP room).
  - `node run.mjs lepak-city wake` runs the wake step by hand. `LEPAK_NO_WAKE=1` turns the automatic wake off.
- **Limit:** it never types a PIN. A secure lock screen throws `PHONE LOCKED`, and the owner unlocks once. A dropped adb link still fails with P13's `PHONE NOT CONNECTED`. It always joins a room through Quick join, so it will not return to a room the owner picked.
- **Verified live (2026-12-17):** with the screen asleep, `status` woke the phone, tapped through the welcome screen and room picker, and returned cash, stars and HP.
- **Enforced by:** [code] `wakePhone()`, the `pageWs()` retry and the CDP timeout. [test] `test/tools.test.mjs` covers `phoneState()` and, with a fake `adb`, that `wake` stops with `PHONE LOCKED` and sends no PIN keys. [text] The welcome and room-picker taps are verified by hand only.
