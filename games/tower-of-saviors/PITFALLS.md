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

### P23: every rule gap ended the run, so nothing ran unattended (2026-12-17)

- **Symptom:** the runlog's battle stops were all "needs a human" (unknown shield ×4, shape outline ×2, start/end, no satisfying path). The owner wants full auto.
- **Research:** no public Tower of Saviors bot exists to borrow from. The English Fandom wiki (Cloudflare blocks fetches) has archived copies of *Enemy Skills By ID* 7, 8 and 12 (1,080 skills); the zh wiki's archived `敵人技能/N` pages quote the **in-game Chinese descriptions** (`技能通稱` + `技能描述`), which is what the panel OCR sees. Parsers were written from those, not from guesses.
- **Fix:**
  - `parseRules` covers 單次N+X符石盾 (`N粒或以上X符石`), 首消全X盾 (`消除場上所有X符石才`), 追擊零化 and 傷害吸收 for every colour and hearts (avoid), two-digit combo shields, 首消N Combo (`firstCombos`: first wave ≥ N, exactly N preferred), 同時消除 colour sets (`needColors`), 隨機N屬盾 (any N attributes), X禁消 (`noClear`: the solver sees an `x` orb that moves but never matches), 累積 shields, and 始終盾/拼圖盾 wordings. Hit-count, percent-cap, attribute-only and stealth shields are recognised as needing nothing from the drag. Enhanced-only and touch traps (電擊 風化 黏附 燃燒) are recognised but `unsupported`. All four historical unknown-rule stops and the library's one unknown panel now parse. Over the 245 zh wiki descriptions downloaded (295 archived pages): 168 parsed into rules, 77 recognised but unsupported, 0 unknown. Soft rules (never a reason to reshuffle): 弱化鎖定 and 消X減攻 (`soft`, fewer orbs of that colour), 化血 (`softClear`, clear every locked heart/colour).
  - `full` mode (`auto … full`, `battle … full`): an unknown rule, a missing start/end or shape outline, or no satisfying path never stops the fight; it logs and plays the best plain move (reshuffle when a rule cannot be met). No-damage and reshuffle limits do not stop it either; the fight ends when the board is gone or at max turns.
  - 起結有序 = 始終盾: "以指定位置 (綠色漩渦) 的符石開始轉珠及在指定位置 (紅色漩渦) 結束". `startend.mjs` looks for exactly one green and one red vortex in the cell corners (plain corners measured ≤ 4% bright saturated pixels on b1/b3/b5/b7/b9) and passes them to `solve` as `start`/`end`. **Not calibrated on a real vortex frame yet**: with `startEnd` active and nothing found, the loop saves `screenshots/runs/<runId>/startend-w<wave>-t<turn>.png` (full size) for calibration. An unreachable end cell gives an empty path, which counts as unsatisfied, never as a drag.
  - Fewer combos when the wave is nearly dead (`comboCap`): damage per turn modelled as k·c·(1 + 0.25(c − 1)), k from this wave's last damaging turn, cap = fewest combos reaching 1.5× the remaining HP; never under a combo, colour or shape rule. `solve({ maxCombos })` stops valuing combos past the cap.
  - Screens: settings page → back (the 10:43 UTC run sat there until the stuck guard); revive offer → decline, never 確定 (魔法石); 體力不足 → STOP; defeat → leave. `stamina-reward` no longer matches a 魔法石 refill offer. The revive, stamina and defeat wordings are the game's usual ones, not yet seen live.
- **Enforced by:** [code] `parseRules`, `constraints.mjs`, `battleLoop` (`full`, `comboCap`, `noClear`), `startend.mjs`, `screens.mjs`; [test] `test/tos-rules-wiki.test.mjs`, `test/tos-fullauto.test.mjs`, `test/tos-startend.test.mjs`, `test/tos-screens.test.mjs`.

### P24: screencap was the floor on every poll; frames now come from the scrcpy video stream (2026-12-17)

- **Symptom:** P22 measured `screencap` at ~1.8 s over Wi-Fi, paid on every settle poll, every rule read and every screen step.
- **Fix:** `video.mjs` starts a second, video-only scrcpy server (raw H.264, `raw_stream=true` plus `send_dummy_byte=true` for the connect handshake) and decodes it with ffmpeg in a worker thread into shared memory (`video-worker.mjs`). `screen.mjs capture()` stays synchronous: it blocks with `Atomics.wait` until a frame that arrived after the call (+60 ms), up to 400 ms, so a picture never predates an input sent just before it. Any stream error falls back to screencap for the rest of the run. On by default in `auto` and `battle`; `novideo` turns it off.
- **Measured:** stream frames differ from screencap by 3/255 on average (p95 8) on the same screen; captures took 80–275 ms against a replayed recording (screencap 1.8–2.2 s).
- **Traps found on the way:** ffmpeg 9 reading a pipe waits for ~5 MB before the first frame (`-probesize 32 -analyzeduration 0` fixes it) and emits nothing at all with `-fflags nobuffer`; the handshake's `once('data')` left the socket flowing, so chunks before `pipe()` were lost (pause on the first chunk); with the phone screen off or dozing the stream sends no frames (`startVideo` then falls back).
- **Not verified live yet:** a full battle on the stream (the phone was locked when the code was ready). `node run.mjs tower-of-saviors video` compares both sources read-only.
- **Enforced by:** [code] `video.mjs`, `video-worker.mjs`, `screen.mjs useVideo`; [note] live check pending.

### P25: 78 runs stopped on "unknown screen", most of them screens a rule already half-knew (2026-12-18)

- **Symptom:** `unknown screen` was the most common stop in `runlog.jsonl` (78), ahead of every battle stop together.
- **Cause:** replaying the 94 saved stop frames offline (`replay`, frames decoded back to 1080 px with `decodePng`): 33 already matched rules written since, 29 were battle boards from before `isBattleFrame`, 4 were black or event frames. The rest were known screens whose key text OCR lost: the 確定 of a 遊戲公告 dialog, the 選擇關卡 header, a split 戰鬥/準備 title, 進入關卡 and 取消/確認 labels, the Complete banner before its text.
- **Fix:** fallbacks that do not need the lost word: `notice-button` finds the dark-blue button by colour (`findBlueButton`); `stage-list` also matches two 劇情 tags or two 第N話 titles; `battle-prep` matches 隊伍空間/戰友技能 next to team stats; `bonus-stage`, `orb-hint-prompt` and `friend-request-prompt` tap measured fixed spots when their label is missing; `battle-result` adds the Complete emblem hash (threshold 11: the settled result is 13–14 bits away, popups over it 17+). New screens: `enemy-panel` (close at 300,300 like `readRules`; never on battle prep's equally dark team page), `story-map` (named stop: which seal to open is not calibrated), `home` (BATTLE at 539,2174, **not yet confirmed live**).
- **Result:** 94/94 saved frames match their hand-checked label in `data/screen-labels.json` (was 33/78 of the unknown stops).
- **Enforced by:** [code] `screens.mjs`, `replay.mjs`, `decodePng`; [test] `test/tos-screens.test.mjs`; [note] `node run.mjs tower-of-saviors replay` after every rule change.

### P26: two runs on one phone, and why turns did no damage (2026-12-18)

- **Symptom:** 37 of 102 logged turns did 0 % (or −1/−2 %) damage, several at 7–8 combos.
- **Cause (`diagnose`):** 14 rule-unmet (a shield, expected); 7 **overlap**: runs `mxrfdgcz-f1` and `mxrf6a4m-f4` dragged the same board at the same time, their turns interleave and the board barely changed between turns; 12 hidden-rule (rules satisfied, still nothing; part of them were misread boards, P28); 2 misplay; 2 bar noise. Stage info had OCR errors too: the HP icon read as a leading 4 (41,613,810 for 1,613,810), and a card that lost its HP line shifted attack into HP.
- **Fix:** `shared/lock.mjs` (was `lock.mjs`): `auto` and `battle` take a per-device lock file, shared with every game, and refuse to start while another live process holds it. `parseEnemyCard` reads two numbers as attack + defence (HP null, so the stage is not cached); `fixGluedHp` drops the extra digit when the same enemy has both readings; the cached stages were re-parsed.
- **Not possible yet:** fitting the damage model. Only 2 turns have both a known enemy HP and real damage; turns now log `team` so the data accumulates.
- **Enforced by:** [code] `shared/lock.mjs`, `diagnose.mjs`, `parseEnemyCard`, `fixGluedHp`; [test] `test/tos-diagnose.test.mjs`, `test/tos-stageinfo.test.mjs`.

### P27: the solver did not know which colours the team attacks with (2026-12-18)

- **Symptom:** the score counted combos only; a move that cleared none of the team's colours scored as well as one that cleared all three.
- **Fix:** `team.mjs` reads the coloured stripe on the left edge of each team card (median hue of saturated pixels; 13 saved frames agree: wood 93–94, water 208, dark 281, fire 13–27 and 349–350, empty slot 0 pixels). `battleLoop` reads it once per fight and logs `team`. `teamBonus` (per team colour cleared in the first wave) is available but **off by default** after P29 showed it costs damage; turn it on with `deps.teamWeight` for a leader skill that needs particular colours. Light (yellow) stripes have not been seen yet.
- **Enforced by:** [code] `team.mjs`, `battleLoop`; [test] `test/tos-team.test.mjs`.

### P28: pale hearts read as fire; dim boards read as wrong colours (2026-12-18)

- **Symptom:** on 6 hand-read boards plus 2 dim ones, 32 of 237 cells were the wrong colour. Every heart on stages with pale hearts read F, and run `mxr9kyy7` (五屬盾) logged moves as satisfying the shield while it saw fire that was not there.
- **Cause:** pale hearts sit at hue ~347 with saturation ~0.31, past the 345 heart/fire boundary; real fire is never below saturation 0.57. Dim boards (median cell brightness 0.31–0.38; normal 0.75–0.93) shift hues across boundaries. All 9 dim boards in the run shots came straight after a wave was killed: the loop played a drag into the wave transition.
- **Fix:** `classify` calls a bright, washed red-pink cell (s 0.12–0.5, v > 0.6) a heart; `readBoard` returns all `?` when the median cell brightness is under 0.5, so the loop waits for the next wave instead of dragging. Outside the battle loop the screen rule `battle-dim` (board dim + heart icon) waits too; without it `auto` stopped on 4 saved frames as unknown (caught by `replay`).
- **Result:** `snapeval`: wrong cells 32 → 0, dim boards unreadable as intended. Old against new `readBoard` on every saved frame: 32 cells F→H, 3 cells ?→H, no other cell changed; the rest of the difference is dim frames now reading all `?`.
- **Enforced by:** [code] `classify`, `readBoard`, `DIM_V`; [test] `test/tos-snap.test.mjs`; [note] `node run.mjs tower-of-saviors snapeval` with `data/board-labels.json`.

### P29: solver weights were never tested; a simulator says the defaults are fine (2026-12-18)

- **Question:** the score weights (combo 1000, pairs ×3, −1 per step) and the new team-colour bonus were set by hand.
- **Method:** `sim.mjs`: random boards and seeded skyfall, the real `solve`, cascades with refill, and the usual damage formula (per card: Σ over its colour's groups of 1 + 0.25·(orbs − 3); × (1 + 0.25·(combos − 1))). Every setting sees the same boards and the same skyfall.
- **Result:** seed 1, 60 boards, team EFW, attribute weight {0, 300, 600, 1200, 2500} × pairs {0, 3, 15}: damage 11.9–13.0 for all 15, no clear winner. Seed 2, 100 boards, team EFWFFE weighted per card: (0, 3) 25.65, (600, 3) 24.49, (0, 15) 25.09, (2500, 0) 23.41. The colour bonus clears more team colours (turns missing one 76 → 59/100) but costs combos, and combos win under this formula.
- **Decision:** keep pairs 3 and step cost 1; team-colour bonus off by default (P27).
- **Limits:** the formula has no leader skill, no enhanced orbs, no defence and uniform skyfall; a colour-conditional leader changes the answer. Re-run with `evalSetting` when the team changes.
- **Enforced by:** [code] `sim.mjs`, `solve({ pairsWeight, stepCost })`; [test] `test/tos-sim.test.mjs`.

### P30: full-auto from a cold phone: navigation gaps, a gold shape frame, and the helper prompt (2026-12-18)

- **Symptom:** a cold start needed hand taps at the title, home map, seal map, episode card and stage row; story 4 was played blind (every turn `shape: null`); every fight showed the 請先選擇戰友 prompt; a killed run left the enemy panel open with all enemies in the focus queue.
- **Cause:** `home` tapped BATTLE, which does nothing on this build, and excluded any frame with 新故事; no rules for title, seal, episode, NEW row or the 獲得召喚師 banner. The shape outline is **gold** on this stage ((214,170,90), (222,215,148)), the detector only knew silver. OCR cut 限制形狀盾 to 限制形狀, so the rule did not parse either. Stage info read wave 1 only; waves 2-3 fell back to long-presses.
- **Fix:** rules `title-tap`, `home` → 新故事, `story-map` → NEW seal, `episode-carousel`, `new-stage-row`, `summoner-gained`; `battle-prep` picks the helper before 確定 (`prepState`); `silver()` also accepts gold; `限制形狀` and 首殺盾 parse. Checked against a settled frame: cells (2,1),(3,1),(4,1),(3,2),(3,3).
- **Not fixed:** stage info returns empty waves 2-3 (the fallback long-presses focus enemies; `clearFocus` handles it); 首殺盾 is recognised but not played; a shape frame hidden by combo text or empty cells mid-animation can give a wrong small region, so read it only on a settled board.
- **Enforced by:** [code] `screens.mjs`, `shape.mjs`, `rules.mjs`; [test] `test/tos-screens.test.mjs`, `test/tos-rules.test.mjs`.

### P31: stage info read only wave 1, cached wrong numbers, and skills stayed collapsed (2026-12-18)

- **Symptom:** the 6-combo shield on wave 2 was not followed. Stage info logged `[3,0,0]` enemies for a 3-wave stage, so waves 2-3 fell back to long-presses (4.5 s average, focus changes, OCR noise: 7 "unknown rule" events). The cached 第六話 boss read HP 5,213 / ATK 64,199 / 無技能 (real: 10,395,140 / 4,199 and two skills). A 74-turn analysis first claimed damage was never logged; it is logged under `enemy.dmgPct` (44 of 74 turns; 21 are wave changes, 9 battle end).
- **Cause:** (1) one 350 ms wait after tapping a wave header, but the accordion animates for about 1 s, so the portraits were not drawn yet; (2) skill lines are collapsed (▶ 【title】) and the numbers live in the description; (3) the parser merged numbers from every OCR pass and counted name digits (武裝機體序號5213) and a leading HP-icon digit (610,395,140); the HP line is often the one a single psm-6 pass drops; (4) the wave counter ran past the stage total (waves 4, 5, 8 on 3-wave stages); (5) a bad read was cached because nothing in it looked unknown.
- **Fix:** poll up to 2 s for portraits and save `screenshots/stageinfo/stageinfo-waveN-*.png` when a wave still reads empty; `expandSkills` taps collapsed ▶ lines bottom-up (skips open ones); numbers come from one pass, comma-grouped only, and a one-digit-longer HP loses to a clean read in another pass; a card with fewer than 3 numbers gets the extra OCR passes; `wave` is capped at the stage total; 碎裂 → `unsupported: crack`; the old `stages.json` cache was cleared (backup kept in the scratchpad).
- **Measured on the phone:** all 3 waves read, boss HP/ATK/DEF correct. 38 of 44 measured turns showed 0 % damage, 17 of them under the 累積 15 光 shield (by design: about 3 turns per wave to accumulate), the rest mostly waves played without their rules.
- **Not fixed:** cracked board positions (碎裂) read as `?` cells; 五屬盾 needs all five colours in the first wave and 7 of 74 turns could not (reshuffle); unknown screens still stop the run.
- **Enforced by:** [code] `loadStage`, `expandSkills`, `parseEnemyCard`, `battleLoop` wave cap; [test] `test/tos-stageinfo.test.mjs`.

### P32: ≥N連擊盾 was solved as "N combos in total", but damage needs N in the first wave (2026-12-18)

- **Symptom:** story 7 wave 3 (5連擊盾): turn 5 had 8 combos in total but 3 in the first wave, was logged `satisfied` and did no damage (1 damage per hit); turn 6 had a first wave of 5 and did 9 %. Earlier, a 6-combo shield: first wave 3 of 7 total → 0 %, first wave 6 → 32 %; first wave 5 and 4 of 8 total → 0 %.
- **Cause:** `parseRules` mapped `≥N連擊盾` and `N連擊(Combo)或以上` to `minCombos` (checked against the whole turn including skyfall). Only 固定N連擊盾 also set `firstCombos`.
- **Fix:** all three wordings now set `firstCombos` as well, so the solver needs N combos in the first wave (`gs.length >= firstCombos`) and the turn is not marked satisfied otherwise.
- **Still open:** a few turns with first wave 6 of a 6-combo rule still showed 0 % (hru7t w3 t4, hzeh1 w2 t3): either the predicted first wave differed from the real one (the board read after the drag is the only check) or another shield was active.
- **Enforced by:** [code] `parseRules`; [test] `test/tos-rules.test.mjs`.

### P33: 起結有序 is drawn as a GO label and red sparks, not as vortex rings (2026-12-18)

- **Symptom:** story 8 boss with 起結有序: `startEnd: None` on every turn, so the drag ignored the rule, three turns did 0 % and the team died (戰鬥失敗, revive prompt).
- **Cause:** `startend.mjs` looked for a green and a red vortex in the cell corners (written from the wiki text, never calibrated). The real frame (`screenshots/runs/mxsizo2o-f2/startend-w3-t8.png`) marks the start cell with a white **GO** label (green sparks round it) and the end cell with **red sparks** in its corners.
- **Fix:** `goRedCells`: GO = pure-white pixels (≥ 252) fill ≥ 25 % of the label box and ≤ 6 % of the rest of the cell (GO 39 % / 2 %; a glowing heart orb 17 % / 11 % is rejected); end = bright saturated red corner pixels in ≥ 12 % of samples (17 %; others ≤ 7 %). `startEndCells` tries the vortex style first, then this one. On the real frame it returns start [0,0], end [4,5].
- **Still open:** calibrated on one frame; the thresholds are strict and anything ambiguous returns null (the next run keeps `startend-w*.png` again). The free-revive prompt (免費復活, no 魔法石) is still declined by the loop; accepting it would give ATK ×8 for the rest of the fight, a decision for the owner.
- **Enforced by:** [code] `goRedCells`, `pickGoRed`; [test] `test/tos-startend.test.mjs` (a pure case and a synthetic frame).

### P34: boss phases were collapsed, and the pause menu stayed open after the stage-info read (2026-12-18)

- **Symptom:** story 8 boss: the card showed only ▶ 第1階段 / ▶ 第2階段, so 起結有序 (inside the phase) was never read; wave 2 came back with DEF 25 and an unknown rule. After the read the pause menu stayed up and the run stopped on a dim frame ("stuck on dark-wait").
- **Fix:** `expandSkills` now opens titles for up to 3 rounds (phases, then the skills inside), bottom-up, each title text tapped once (`collapsedTitles` is the pure check: a skill with no text under it, a phase followed by another phase or nothing). `close()` taps 取消 up to 4 times and checks the two blue buttons are gone. Live read of the same boss: 【起結有序】 found, wave 2 全消L, DEF 350,000.
- **Rejected on the way:** telling ▶ from ▼ by pixels (the arrow centre does not line up with the OCR line centre: top/bottom counts 222/42 for ▶ and 264/10 for ▼, 164/83 for a ▶ in the same frame).
- **Enforced by:** [code] `expandSkills`, `collapsedTitles`, `close`; [test] `test/tos-stageinfo.test.mjs`.

### P35: an unstable stage read dropped the boss's 起結有序, so the drag ignored GO again (2026-12-18)

- **Symptom:** second attempt at story 8: the stage info was flagged unstable (three scans, 108 s) and still used; the boss came back as "DEF 31, 無技能", wave 3 ran with `rules: {}`, `startEnd: None`, and the drag ignored GO → red sparks. (The first attempt, where the rule was read, followed it: turn 1 start [0,0] end [4,5], drag [0,0] → [4,5].) Turns 2-3 of that first boss had no GO label on the board (second phase), so `None` there was correct.
- **Cause:** the pause-menu OCR is not stable from scan to scan (wave 2 once gained a ≥5連擊 line, the boss once lost its rule and read DEF 31), and the loop took the last scan.
- **Fix:** `mergeScans`: numbers by majority among readings with a plausible defence (≥ 1000 and an HP), rules as the union over every scan (a lost real shield costs a fight; an extra one costs a few combos). The event log now carries `stable`. Cache only when two scans agree.
- **Open:** a union can carry an invented rule; check `stable: false` stages when a wave plays oddly.
- **Enforced by:** [code] `mergeScans`, `loadStage`; [test] `test/tos-stageinfo.test.mjs`.

## P36 — red-spark end cell missed (sparks scatter along the edge)
Frame mxsjtlwg-f1: GO found, end sparks spread over the cell edge so corner share was 5-11 % (< RED_MIN). Added `goRingCells`
fallback: red-bright share of the 22 px outer ring, fire-orb cells skipped, winner >= 3.5 % and >= 1.15x runner-up. Margin is thin (4.0 vs 3.3 %): recalibrate with more frames.

## P37 — pause menu left open, loop tapped empty space until "stuck on enemy-panel"
Stage-info read took 116 s, returned unstable, menu stayed up; enemy-panel rule matched it and tapped (300,300). Added `pause-menu` rule before it: tap 取消 (790,2160).

## P38 — cache never hit: title key included OCR-garbled episode name
Key was `第N話` + the name after it ("閱進核心之地戰鬥" / "進核心之地戰鬥了" per run), so every fight re-read the pause menu (2 min) and a resumed mid-boss fight read the boss wrong (no 起結有序). Key is now chapter + `第N話` only. 第八話 entry hand-patched from the pause-menu frame (boss 9,536,740 / 7,648 / 470,000, 起結有序).

## P39: the stage-category menu read as a dimmed battle board (2026-12-23)
- **Symptom:** after 自我鍛鍊 runs the loop stopped with "stuck on battle-dim" on the 育成訓練 tab (twice).
- **Cause:** the menu is dim and has a heart-coloured patch where `battle-dim` looks.
- **Fix:** new `stage-category` rule taps back; `battle-dim` excludes the tab names.
- **Still open:** the story map's NEW seal tag did not OCR (seal 2 tapped by hand); one `real-money guard` stop on the same menu was OCR noise (guard left unchanged).
- **Enforced by:** [code] `screens.mjs`; [test] `test/tos-screens.test.mjs`.

## P40: black-and-white orbs stalled the run, and the stuck guard never fired (2026-12-23)
- **Symptom:** story seal 2 boss turned every orb grey; the loop waited 100+ steps on `battle-dim`. The agent called it an animation; the owner saw it was stuck.
- **Cause:** orbs are read by hue only. The stuck guard resets when the frame hash changes, and the enemy art keeps animating.
- **Fix:** `readBoard` matches symbol outlines (`data/gray-orbs.json`) when 27+ cells have no colour; `battle-dim` stops after 30 in a row whatever the frame does; `watch.sh` reports stops and no-damage turns.
- **Still open:** templates come from one frame; check new monochrome styles. `watch.sh` cannot see a process that only waits.
- **Enforced by:** [code] `snap.mjs`, `auto.mjs`; [test] `test/tos-snap.test.mjs`.

## P41: 1 damage per hit for many turns, and nobody read why (2026-12-23)
- **Symptom:** story 第二間章 第一話 boss took 1 damage per hit turn after turn; the owner noticed, the agent had not looked.
- **Cause:** 五屬強化盾 needs all five attributes cleared as ENHANCED orbs; it was parsed as plain 五屬. HP "320 億" was read as 320. The preset card's active skill 純真狩獵 drops an enhanced board and was never used. `full` mode had no no-damage stop.
- **Fix:** cast the skill by hand and solved the board: one turn won. 億 is parsed; `full` stops after 2 turns without damage (累積 shields exempt; reshuffle turns count too), which `watch.sh` reports.
- **Rule:** on a no-damage alert, read the enemy skill text in 關卡資訊 and each card's active skill before playing on.
- **Still open:** the loop cannot cast skills or see enhanced-orb badges; monochrome enhanced orbs read as `?`.
- **Enforced by:** [code] `parseEnemyCard`, `battleLoop`; [test] `test/tos-stageinfo.test.mjs`; [note] skill check.

## P42: T字限盾 and 起結有序 both missed (2026-12-23)
- **Symptom:** the 2-turn stop fired on story 第二話.
- **Cause:** T字限盾 was unknown; the GO mark was only looked for when the rule text said so. The agent first "fixed" it by treating T as 十, from wave 1's enemy, and was wrong: wave 2 is a real T shield.
- **Fix:** separate `tee` rule (parse, `isTee`, solver); `full` mode looks for GO/end marks every turn.
- **Rule:** before changing a parser for an "OCR slip", open 關卡資訊 on the CURRENT wave and read the expanded text. At every no-damage stop also check whether a card skill is ready and needed.
- **Still open:** the wave counter mismatch; the loop cannot cast skills.
- **Enforced by:** [code] `parseRules`, `constraints.mjs`, `battleLoop`; [test] `test/tos-rules.test.mjs`; [note] skill check.

## P43: card skills are part of every decision (2026-12-23)
- **Symptom:** the owner had to remind the agent to consider casting skills; 電擊符石 and 五屬強化盾 were both solved by 純真狩獵.
- **Fix:** `full` mode stops before the first drag on touch-trap orbs. 燃燒 is `burn`, not a trap: it only costs HP.
- **Rule:** at every wave start and every stop, check: is a skill ready (tap the card, read it), and does it remove the obstacle? Keep it for the boss when the board alone can solve the wave.
- **Still open:** the loop cannot read or cast skills itself.
- **Enforced by:** [code] `battleLoop`; [test] `test/tos-fullauto.test.mjs`; [note] skill check.

## P44: 26 turns of blind play before stopping (2026-12-23)
- **Symptom:** 第十二話 ran 26 turns; the 2-turn no-damage stop fired only at turn 26.
- **Cause:** turns where the enemy bar read 0 px did not count as "no damage". The false zeros also advanced the wave counter, so wave 2 was played with the boss's rules. 首消≥5組屬性符石 was parsed as "5 different colours".
- **Fix:** `full` stops after 3 turns without proof of damage (bar read before and after, and shrank); `attrGroups` rule.
- **Still open:** why the bar reads 0 on some frames; the wave counter should come from the pause menu CURRENT row.
- **Enforced by:** [code] `battleLoop`, `parseRules`, `constraints.mjs`; [test] both tos tests.

## P45: bomb orbs read as normal orbs; team down to 649 HP (2026-12-23)
- **Symptom:** 第十五話: HP fell from 277,750 to 649.
- **Cause:** 爆破炸彈 (15,000 damage per touch) classified as H/W, so the drag passed through them.
- **Fix:** 爆破炸彈 is a `touch-trap`, so `full` stops before moving. Cleared by hand: skill 純真狩獵 (removes all orbs), then bombs marked as blocked cells (grey share > 0.4 of the cell; 0.00 on normal orbs).
- **Still open:** bomb detection is not in `readBoard`.
- **Enforced by:** [code] `parseRules`; [test] `test/tos-rules.test.mjs`.

## P46: 木T字限盾 read as no rules (2026-12-23)
- **Symptom:** 攻略第二層 I boss: three turns without damage (the stop fired as designed).
- **Cause:** the wave ran with `rules: {}`; the stage-info read missed the shield, and a coloured T had no parser.
- **Fix:** `teeColor`, mirrors `plusColor`.
- **Still open:** why the stage-info OCR returned no rule; at a no-damage stop, open the CURRENT wave by hand.
- **Enforced by:** [code] `parseRules`, `constraints.mjs`; [test] `test/tos-rules.test.mjs`.

## P47: shape shield on the board, ignored (2026-12-23)
- **Symptom:** 限制形狀盾 wave: two turns without damage, stop fired.
- **Cause:** the outline was only looked for when the rule text had been read.
- **Fix:** `full` mode reads the outline every turn, like the GO/end marks (P42).
- **Lesson:** anything drawn on the board is read from the board, not from the rule text.
- **Enforced by:** [code] `battleLoop`.

## P48: 角色符石地型盾 played as a normal board (2026-12-23)
- **Symptom:** two turns, enemy bar untouched; stop fired.
- **Cause:** only the member whose character orb ends on a gold-framed cell attacks. The orb comes from pulling a card down (which also starts the drag). The rule text had no parser.
- **Wrong guess first:** "one orb of each team attribute on the framed cells". It did nothing; look up an unknown term before spending a turn on a guess.
- **Also learned:** releasing a pulled card IS a turn.
- **Fix:** `roleslot.mjs` (framed cells from pixels, pull path ending on one).
- **Still open:** which cards can be pulled is fixed to 2/3/5 of the current team.
- **Enforced by:** [code] `battleLoop`; [test] `test/tos-roleslot.test.mjs`.

## P49: 黏腐之軌 and 五屬盾 + 反首消 (2026-12-23)
- **黏腐之軌:** touching a stuck orb ends the drag → `noRevisit` paths. Not yet checked: whether stuck orbs stay into the next turn.
- **五屬盾 + 反首消水:** water must be cleared, but not in the first wave → count attributes over all waves when a colour is avoided.
- **Enforced by:** [code] `solve.mjs`, `constraints.mjs`; [test] `test/tos-roleslot.test.mjs`.

## P50: one-hit wave kill read as "no damage" (2026-12-23)
- **Symptom:** 第三話: wave 3 died in one turn, the next turn attacked the boss with wave 3's rules, then the stop fired (false alarm).
- **Cause:** `waveChanged` compares bar slots and width; one full bar followed by one full bar is identical.
- **Fix:** a 0-damage turn re-reads CURRENT from the pause menu before counting as stuck.
- **Enforced by:** [code] `battleLoop`; [test] `test/tos-roleslot.test.mjs`.

## P51: unsolvable 全消 turns counted as stuck (2026-12-23)
- **Symptom:** 全消火盾 wave: two reshuffles, stop fired.
- **Cause:** only 2 fire orbs on the board; no move can clear them.
- **Also:** 五屬盾 boss, two boards with 2 water / 2 fire orbs. Check orb counts before blaming the solver.
- **Fix:** such turns have their own limit of 6.
- **Enforced by:** [code] `battleLoop`; [test] `test/tos-roleslot.test.mjs`.

## P52: 電擊符石 stopped the run as a trap (2026-12-23)
- **Rule:** two orbs a turn; touching one ends the drag, one left uncleared zeroes the attack.
- **Fix:** `electric.mjs` finds them by frame-to-frame change; the solver never enters them and must clear them.
- **Enforced by:** [code] `battleLoop`, `solve` `blocked`; [test] `test/tos-roleslot.test.mjs`.

## P53: 碎裂 + 首消≥5組 (2026-12-23)
- **Board:** 4 cracked cells read as `?`; the board above allowed at most 3 groups.
- **Fix:** cracked turns use the 6-turn limit; wider search for ≥5 groups.
- **Still open:** the game may allow dragging through cracked cells; the solver does not.

## P54: boss shield dropped by the stage-info OCR (2026-12-23)
- **Symptom:** 首消≥5組 missing from the rules; turns "satisfied", bar unchanged.
- **Cause:** one skill line not read; two passes agreed on the same miss.
- **Fix:** a 0-damage turn merges a fresh read into the rules; reads with a skill-less enemy are not cached.
- **Also:** the cache key is chapter + episode only, so two stages named 第三話 can collide.

## P55: two-colour 全消盾, and a hidden bar read as a kill (2026-12-23)
- **Symptom:** wave 2 fought with the boss's rules; three turns without damage.
- **Cause:** `全消盾-光、暗` had no parser; spell effects hid the bar, which counted as "cleared".
- **Fix:** multi-colour clear; the wave number comes from the pause menu after every apparent kill.
- **Enforced by:** [code] `parseRules`, `battleLoop`; [test] `test/tos-roleslot.test.mjs`.

## P56: the stop alert never fired (2026-12-23)
- **Cause:** `cut` at the end of `watch.sh` block-buffers into a pipe.
- **Fix:** `awk` with `fflush()`. Test an alert with a fake line before relying on it.

## P57: "stuck on pause-menu" with the menu already closed (2026-12-23)
- **Cause (inferred):** the video stream kept returning an old frame.
- **Fix:** before a stuck stop, switch to `screencap` and look again.

## P58: 全消光+暗 given up too early (2026-12-23)
- **Cause:** the narrow search missed a solvable board (L4 D6), and only boards with under 3 orbs got the longer limit.
- **Fix:** wide search for two-colour clears; 6 turns to collect orbs; reshuffles keep both colours.

## P59: phased boss (陽之氣, then 暗 L字限盾) (2026-12-23)
- **Stage 1:** immune with 5 layers of 陽之氣; each dark orb cleared removes one. **Stage 2:** dark L in the first wave.
- **Fix:** `ell`/`accum` parsed; accumulating shields are exempt from the no-damage stop for 8 turns only.
- **Still open:** the stage-info reader does not open 第N階段, so the bot sees 無技能 on such a boss and stops; play it by hand.

## P60: 20次受擊護盾 stopped as 'no damage' (2026-12-23)
- **Rule:** the first 20 hits deal 1.
- **Fix:** parsed as accumulating (8-turn exemption); reward every attribute that attacks.

## P61: 木符石加護 (2026-12-23)
- **Rule:** with no blessed wood orb left on the board the team does no damage.
- **Fix:** `keep` colour: at least one survives every clear.

## P62: 凍結狀態 read as a trap orb; burning cells not seen (2026-12-23)
- **Symptom:** 第六話 wave 3 stopped for "trap orbs" with only burning ground on the board.
- **Cause:** the phase 2 skill 燃燒之地．凍結狀態 names the enemy's own state; `凍結` matched it. Phase 1 (攻前盾, 灼熱地型) was not in the cached read, and 灼熱 had no parser.
- **Fix:** `凍結(?!狀態)`; `灼熱` is `burn`; `burn.mjs` reads burning cells from the frame and `full` mode never drags through them.
- **Still open:** the stage-info reader opens only one phase of a phased boss (P59); 攻前盾 (immune until the first attack) has no parser.
- **Enforced by:** [code] `parseRules`, `burnCells`, `battleLoop`; [test] `test/tos-rules.test.mjs`.
- **Also open (same fight, played by hand):** 燃燒之地 (both edge columns glow, 10% HP per touch; `burnCells` does not see the glow) and 力的印記 (10 layers from marked orbs before any damage) have no code.
- **Stop alert:** `supervise.sh start` removes `last-stop.txt`; Personal-OS `/board` shows a banner while the file exists. `status` printed the old reason beside "running" before this.

## P63: collapsed ≥7 連擊盾 never opened, and the empty read was cached (2026-12-23)
- **Symptom:** 第六話 wave 2 stopped on 'no damage'; cache said 無技能, the game showed 木符石加護 + ≥7 連擊盾.
- **Cause:** OCR printed 【 as `[`, so the skill line counted as body text and was not tapped. The cache guard compared the `summary` array with a string, so it never refused a no-skill read.
- **Fix:** titles match `【】[]`; `cacheable` guards both the write and the read; summaries show 保留; a title read as `[27連击盾` is ≥7; each card is read before and after expanding.
- **Still open:** the skill panel scrolls, so a second skill's body can be cut off; only its title is read.
- **Enforced by:** [code] `collapsedTitles`, `cacheable`; [test] `test/tos-stageinfo.test.mjs`.

## P64: 攻前盾 stopped the run as 'no damage' (2026-12-23)
- **Rule:** immune until the enemy's first attack.
- **Fix:** `preStrike`; up to 4 zero-damage turns do not count as a stop.
- **Enforced by:** [code] `parseRules`, `battleLoop`; [test] `test/tos-rules.test.mjs`.
- **Still open:** the stage reader's OCR misses the red 第1階段 title on 莎布尼古拉絲, so phase 1 (where 攻前盾 sits) is not opened there; restart after the boss's first attack.

## P65: 戰鬥尚未結束 dialog waited out as a dark frame (2026-12-24)
- **Symptom:** after a game restart the bot logged `dark-wait` on the resume dialog until the stuck guard.
- **Fix:** `resume-battle` screen rule taps 繼續, never 放棄.
- **Enforced by:** [code] `screens.mjs`; [test] `test/tos-screens.test.mjs`.

## P66: looks stuck: every 0-damage turn rescans the whole stage, about 14 min (2026-12-24)
- **Symptom:** the phone sits on 關卡資訊 opening enemy cards; no runlog line for minutes. 第六話 stage read logged `ms: 833082`, `stable: false`; turn 1 on wave 3 did 0 damage (653 → 653) and the pause menu was opened for a full read again.
- **Cause:** the check for "did the wave advance" (P50) calls `loadStage()` with no option, so it reads every wave and every skill, up to 3 passes. Only `currentOnly` is needed for the wave number. The read is never cached (unstable, boss shows 無技能), so each one starts over.
- **Also seen:** wave 3 read as HP 9,873 / ATK 930,000 / DEF 10; the card shows 15,400,000 / 9,873 / 930,000 (the HP was dropped and the numbers shifted left). `mergeScans` kept it.
- **Also:** this is a repeat of the slow-read side of P65's scroll-and-expand: more views per card, more OCR per view.
- **Fix:** the recheck asks `currentOnly`; if the wave did not change it rereads only that wave (`onlyWave`), once per wave. Numbers with ATK > HP and DEF < 1000 are dropped.
- **Enforced by:** [code] `battleLoop`, `loadStage`, `mergeScans`; [test] `test/tos-stageinfo.test.mjs`.
- **Root cause of the slowness:** `expandSkills` stopped scrolling only when two OCR texts were identical, which noise prevents, so cards ran up to 14 rounds (inferred from code and timing). Now it compares pixels (`sameView`).
- **Also fixed:** a fight reads one wave at a time (`lazy`), one pass, instead of every wave up to 3 times.

## P67: stopped on the 你有新情報 notice (2026-12-24)
- **Fix:** `news-notice` screen rule taps 確定, also for the daily 簽到獎賞 popup that stopped the next run.
- **Enforced by:** [code] `screens.mjs`; [test] `test/tos-screens.test.mjs`.
- **Also open:** a phased boss can still read wrong after the P66 speed-up: one boss card logged HP 0 and 無技能 while the battle screen showed skill icons. The fight was won anyway.

## P68: ≥12連擊盾 solved as 12 combos in the first wave (2026-12-24)
- **Symptom:** story boss 夢魘・時崎狂三: every turn `satisfied: false`, low-combo reshuffles, stop on 'no damage'.
- **Cause:** P32 sets `firstCombos` for every ≥N連擊盾; 30 orbs hold at most 10 first-wave combos.
- **Fix:** N > 10 sets `maxOut` (most combos, no combo cap; skyfall counts). N <= 10 unchanged.
- **Still open:** 12 combos then depends on skyfall; a card skill may be needed. While reading skills, a tap on card 2 was followed by vine frames on the board; it may have cast the skill (not confirmed). Long-press to read, do not tap.
- **Enforced by:** [code] `parseRules`, `comboCap`; [test] `test/tos-rules.test.mjs`.
