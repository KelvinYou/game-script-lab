# Tower of Saviors: pitfalls and fixes

This file records every result that was not ideal. Read it before each session.
Same process as [Lepak City](../lepak-city/PITFALLS.md#lepak-city-bot-pitfalls-and-fixes): stop, write the entry, fix the code, continue.
Every entry ends with an `Enforced by:` line tagged `[code]`, `[test]`, `[text]` or `[note]`.

## Entries

### P1: sendevent cannot write the touchscreen (2026-12-17)

- **Symptom:** `sendevent /dev/input/event4 …` prints "Permission denied", even though the shell user is in the `input` group and the node is `crw-rw---- root input`.
- **Cause:** SELinux is enforcing on Android 10; the `shell` domain may not write `input_device`. `input swipe` only draws straight lines and Android 10 has no `input motionevent`.
- **Fix:** inject touches through the scrcpy server (`touch.mjs`), which runs as shell and calls InputManager. Any path works: DOWN, MOVEs, UP.
- **Enforced by:** [code] `drag` only uses `openTouch()`.

### P2: Node fetch fails behind the TLS-inspecting network (2026-12-17)

- **Symptom:** downloading the scrcpy server with `fetch` failed with `SELF_SIGNED_CERT_IN_CHAIN`.
- **Cause:** Node ships its own CA list and ignores the macOS keychain, where the proxy's root certificate lives.
- **Fix:** download with `curl -fsSL`, then check the pinned SHA-256 before use.
- **Enforced by:** [code] `ensureServerFile()` in `touch.mjs`.

### P3: the connect timeout closed a working socket (2026-12-17)

- **Symptom:** the first drag crashed with `ERR_STREAM_DESTROYED` on the first write.
- **Cause:** the 400 ms retry timer still fired after the server's dummy byte arrived, and destroyed the connected socket.
- **Fix:** clear the timer on success and on failure.
- **Enforced by:** [code] `openTouch()` connect loop.

### P11: fought a shielded enemy without reading its rules (2026-12-17)

- **Symptom:** story stage 8, a purple enemy with a rune shield kept full HP for about 9 turns while the other two died; its periodic attack cut the team to 10,850/77,516.
- **Cause:** the script and I maximised combos without opening the enemy info. The shield rule is shown when the enemy is tapped.
- **Fix:** before the first drag of a fight, and whenever an enemy bar does not move for 2 turns, tap the enemy, screenshot the panel and play by it.
- **Enforced by:** [note] read the enemy panel first; no code check yet.

### P12: story 8 rules and what the solver cannot do yet (2026-12-17)

- **Rules read from the enemy panel:** 永恒之黑魂 has 全消光盾 (the first wave must remove every light orb, else damage is 1). 煉獄恐靈 turns a row or column to fire when attacked. 天軸握殺·畸異生命 has 限制形狀盾 (orbs must clear in the marked 5-cell Z shape, no extra neighbours).
- **Fix done:** `solve ... clear=L` found a path that cleared all 8 light orbs in one wave and killed the shielded enemy.
- **Shape shield:** the outline on the board is the required placement and it changes every turn (turn 1 Z, turn 2 V). Free-placement search (`shape=Z`) did no damage; fixed placement (`cells=2.3;3.3;4.3;4.4;4.5`) killed the boss. Read the outline from a full-size `shot` crop each turn.
- **Enforced by:** [code] `clearAll`, `shape`, `cells=` in `solve.mjs`/`run.mjs`.

### P13: stage 9 shields, all read from the enemy panel (2026-12-17)

- **Rules met:** 信仰囚徒 loses 50% HP a turn (just keep dragging). 固定5連擊盾 (first wave ≥5 combos). 十字限盾 (first wave must include a 5-orb plus shape). 反首消木/暗符石盾 (first wave must not clear that colour). 起結有序 (drag must start on the GO cell and end on the red-spark cell; both move each turn). ≥6連擊盾 (≥6 combos).
- **Fix:** `solve` now takes `start`, `end` and `bonusFn`; the per-fight constraint scripts lived in the scratchpad, not the repo. Combine every enemy's constraint in one search and check the printed first wave before dragging.
- **Enforced by:** [code] `start`/`end`/`bonusFn` in `solve.mjs`; [note] read each enemy panel every wave.

### P14: board read failed mid-animation (2026-12-17)

- **Symptom:** `turn` stopped with "unreadable cells" right after a move, although the board read fine a few seconds later.
- **Cause:** a frame taken while orbs fell or glowed has cells outside the hue bands.
- **Fix:** `turn` re-reads up to 4 times, 1.5 s apart, before giving up; it never moves on a `?` cell.
- **Enforced by:** [code] retry loop in `run.mjs` `turn`; [code] `classify` returns `?` for dark or grey patches.

### P15: about 48 s per turn, and the log could not say why (2026-12-17)

- **Symptom:** live turns came about every 48 s although solving takes under 0.5 s and a drag 2–4 s. In the first hour `auto` stopped 67 times out of 107 steps on "unknown screen". `runlog.jsonl` had no stage, wave, rules, prediction, result or timings, so a turn that did no damage could not be found afterwards.
- **Cause:** the battle board was not a screen `auto` knew, and `turn` played one move per call, so every turn went back to the agent (20–40 s each). Each call also started a new scrcpy server, `turn rules` long-pressed 5 guessed positions with 1.8 s waits every turn, and fixed sleeps stood in for "the board has settled".
- **Fix:** `battle.mjs` plays the fight in one process with one scrcpy session. It waits until the board and the enemy bars stop changing, reads rules once per wave at the enemy centres taken from the HP bars, re-reads after 2 turns without damage, and writes one record per turn with enemy HP before and after, team HP and per-step timings. `auto` starts it when it sees a board.
- **Measurements behind the pixel rules:** the team HP text is pink with a dark outline and tesseract reads nothing, so team HP is the bar fill. Enemy bars sit at y≈864–870 and 894–904, 8–10 px tall. Skill sparkles over a bar keep its hue but lower its saturation, and enemy art crossing the band is taller or thinner than a bar. The heart icon left of the team bar has a mean colour of (170, 107, 87) on every battle frame.
- **Enforced by:** [code] `battleLoop`, `waitSettled`, `enemyHp`, `isBattleFrame` in `battle.mjs`; `readRules(xs)` in `rules.mjs`; [test] `test/tos-battle.test.mjs`.

### P16: first live runs of the battle loop, story 11 → 14 (2026-12-17)

- **Measured:** about 15–20 s per turn (was 48 s): solve 0.4 s, drag 2.4 s, wait for the board to settle 10–13 s (mostly the game's own clear and skyfall animation), rules about 6 s once per wave.
- **Rule panels:** tesseract drops lines that carry an icon (火十字限盾 vanished under psm 6). `readRules` now reads with psm 6, 4 and 11 and joins them. When the bar-derived press positions read no panel (bright scene, bars misread), it presses the fixed positions too; an empty read is never "no rules".
- **Rules added from live panels:** coloured plus shield (火十字限盾), 五屬盾 (5 attributes), 光連擊零化 (do not clear light first), ≥6 combos. A shield colour that the board cannot supply (fewer than 5 orbs) cannot be solved: `force` reshuffles with a move that never clears that colour, and reshuffles do not count as "no damage" (stop after 8).
- **Screens added:** black transition, stage list (top row, stop when it is CLEAR), confirm enter, story skip, battle prep, friend list and card, 正在前往 loading, battle result during the Complete banner, friend-request prompt (always 取消).
- **Board with a pale glowing orb** reads as `?`; up to 2 are tolerated and the solver never moves through them.
- **Known gaps:** enemy HP bars are unreliable on bright backgrounds (yellow bar on a yellow floor), so `dmgPct` and wave detection can be wrong there; each new shield text still stops the run once until a parser line is added; stamina-empty has not been seen yet.
- **Enforced by:** [test] `test/tos-screens.test.mjs`, `test/tos-rules.test.mjs`, `test/tos-battle.test.mjs`; [code] `readRules`, `readable`, reshuffle in `battleLoop`.

### P17: long waits inside the battle loop (2026-12-17)

- **Symptom:** 17 rule reads averaged 20 s (max 60 s) and 7 of 43 turns waited the full 15 s settle timeout, on top of the game's own 6–10 s animation.
- **Cause:** `rulesMs` included a full settle after the panels closed, and the enemy bar reading jittered (sparkles, bright scenes), so "board and bars both identical" never held. A panel that did not read fell back to 5 fixed long-presses (about 6 s each). OCR was not the cost: 0.4 s per mode.
- **Fix:** `waitSettled` also accepts a board that held still for 3 polls whatever the bars do; after the panels close one frame replaces the full settle; the fallback presses 3 positions, not 5; the turn log now carries `rulesReadMs` and `rulesPresses` so the next slow read can be attributed.
- **Not changed:** the long-press hold of 1.5 s (the game's threshold is unknown) and the 1.1 s screencap per poll.
- **Enforced by:** [code] `waitSettled`, `readRules`; [test] `test/tos-battle.test.mjs` (jittering bar).

### P18: every skill-less wave cost 42 s, and the rules were never cached (2026-12-17)

- **Symptom:** the user saw the phone idle between drags. Each wave start took 41–43 s (`rulesPresses: 5, rulesUnread: true`) although the enemies had nothing to read.
- **Cause:** a panel was recognised by its text (brackets or rule words). An enemy with no skills has a panel with only a name and two numbers, so it read as "no panel": retry, then five fixed positions, each with its own retry. Rules were also re-read from scratch for every wave and every run.
- **Fix:** `panelOpen(f)` decides from pixels (the board area is dark with the panel open: ≤31 vs ≥90, 17 frames); an open panel without rule text is a valid "no skills" read. New `enemydb.mjs` + `data/enemies.json` records each enemy (scene hash, parsed rules, panel text, plain-words summary, times seen); the battle loop looks enemies up first and long-presses only unknown ones; a re-read after 2 turns without damage bypasses it. Panels with unrecognised wording are never cached and are listed under `unknownLog`. `node run.mjs tower-of-saviors enemies` prints the library.
- **Also added:** `≥N粒X符石盾` (湖藍水盾) as `minOrbs`.
- **Enforced by:** [code] `panelOpen`, `readRules`, `battleLoop` cache path; [test] `test/tos-enemydb.test.mjs`, `test/tos-rules.test.mjs`.

## P19 — 限制形狀盾 (shape shield) needs the outline read from pixels
The cells that must clear together are framed with a silver border (diamond studs); it moves every turn. `shape.mjs`
samples each internal grid edge (middle 100 px, ±6 px across the line) for silver (sat<0.28, 0.30<v<0.95), treats
framed edges as walls and flood-fills; the smallest region of 3–9 cells is the shape. It is passed to `solve` as
absolute cells with `shapeFixed:true`. Verified on a real frame (plus shape centred (3,4)); every non-shape frame
returns null. If the outline is not found the battle stops with "shape outline not found". Start/end (起結有序) is still manual.

### P20: pressing an enemy moves focus, so reading rules changed the fight (2026-12-17)

- **Symptom:** after reading enemy panels by hand, a red crosshair sat on one enemy and damage went there ("priority attack"). The owner caught it on a screenshot.
- **Cause:** any press on an enemy, tap or long-press, puts it in the focus queue (crosshair, numbered 1, 2, … when several). A press on an enemy that is already queued empties the whole queue. Measured live: one press adds, a second press on the same enemy clears, three presses leave it on. `readRules` pressed every enemy and never looked at the marks afterwards.
- **Fix:** `readRules` notes the crosshair-red pixels in each enemy box before pressing (`baseline`), and afterwards `clearFocus` presses one marked enemy and checks again. A mark is a jump of at least 400 red pixels over the baseline (bare enemy 0–2, crosshair 660–2,300; fire enemies carry 900+ red art of their own, hence the baseline). It stops if a press does not reduce the marks, so it can never toggle focus back on. Result carries `focus.cleared`; the turn log shows `focusCleared`. The hold also dropped from 1500 ms to 600 ms (a 300 ms press already opens the panel).
- **Better fix, no press at all:** see P21; the pause-menu stage info needs no press, so the long-press path is now only the fallback and the 2-turns-without-damage re-read.
- **Enforced by:** [code] `baseline`, `markedXs`, `clearFocus` in `focus.mjs`, called from `readRules`; [test] `test/tos-stageinfo.test.mjs`.

### P21: enemy rules were re-read every wave, one press at a time (2026-12-17)

- **Symptom:** a rule read cost about 20 s a wave (`rulesReadMs` average 19.8 s over 15 reads), repeated every wave and every run, and a story fight in a fresh session was played with raw `adb` taps that ignored the library and focus altogether.
- **Cause:** the only source was the long-press panel, which shows one enemy at a time and only once it is on screen.
- **Fix:** the pause menu (gear, top right) → 關卡資訊 lists every wave: Wave 1 … Wave N-1 and Boss, each with its enemies' name, **HP**, attack, defence, skills and CD, before they appear and with no focus change. `stageinfo.mjs` `loadStage` reads it once per fight (gear → 基本資訊 for title and `Wave i/N` → each wave header → each portrait), caches the result by chapter+episode title in `data/stages.json`, and `battleLoop` takes each wave's rules from it (`rulesSource: 'stage'`, 0 ms, zero presses). `node run.mjs tower-of-saviors stage` prints it. First read of a 4-wave, 11-enemy stage took 40–65 s with two OCR passes per card (now one when the card says 沒有技能); a cached stage costs one menu open (about 5 s).
- **Facts that came with it:** the menu reopens on the tab used last, so always tap 基本資訊 first. Accordion: one wave open, headers 105 px apart, the open block adds 924 px, portraits 216 px under the header and 297 px apart. Because HP and defence are known up front, a stage can be judged winnable before the first drag (story 6 战斗: enemies with 1.4–3.0 M HP and 45–71 k defence against a team whose best single hit was about 33 k).
- **Enforced by:** [code] `loadStage`, `parseEnemyCard`, `stageRules`; [test] `test/tos-stageinfo.test.mjs`; [note] a card with unrecognised wording is not cached (`unknown` rules).

### P22: where the per-turn wait really goes, and what cannot be removed (2026-12-17)

- **Measured over 69 live turns:** wait after a drag averaged 10.5 s (min 1.6 s, median 10.8 s) and grows with the combo count: 5 combos 7.3 s, 6 combos 10.1 s, 8 combos 11.2 s. That is the game's own clear and skyfall animation, not polling. A raw `screencap` takes about 1.8 s over Wi-Fi (about 1.1 s on USB); gzip on the phone (1.4–1.7 s) and PNG (2.3–2.5 s) do not help, so the floor is the phone's screen capture.
- **Settings checked:** the in-game settings page only has volume, frame rate, 技能確認, 畫面效果 and rune style; there is no animation-skip option. 技能確認 (extra confirm tap before a skill) is ON and costs one tap each use, so turn it OFF before running a skill-using team.
- **Removed:** rule reads (P20, P21): about 20 s a wave to 0; the 1500 ms hold to 600 ms; no extra settle after a stage-info read.
- **Not done, with the numbers to decide on:** frames from the scrcpy video stream (needs a decoder; `ffmpeg` is installed) would cut the 1.8 s per poll; and a solver that stops at the fewest combos that still kill the wave, since each combo costs about 1.3 s of animation.
- **Enforced by:** [note] measurements only; no code check.
