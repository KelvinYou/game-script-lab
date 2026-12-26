# Teamfight Tactics: pitfalls and fixes

This file records every result that was not ideal. Read it before each session.
Same process as [Tower of Saviors](../tower-of-saviors/PITFALLS.md): stop, write the entry, fix the code, continue.
Every entry ends with an `Enforced by:` line tagged `[code]`, `[test]`, `[text]` or `[note]`.

Read first: Tower of Saviors P1 (touch injection), P22 (screencap is the latency floor), P24 (scrcpy video stream), P57 (stale video frame).

## Entries


### P1: the ready check timed out while the script slept (2026-12-26)

- **Symptom:** after START, a 60 s wait ended in "You have declined ready check"; the game was back in the lobby.
- **Cause:** Tocker's Trials also has a ready check, and nothing polled for the Accept button.
- **Fix:** after START, capture every few seconds and tap Accept before doing anything else. Phase 1's loop needs a queue state that does this.
- **Enforced by:** [note] no queue loop yet.

### P2: a greyed-out Reroll button did not OCR (2026-12-26)

- **Symptom:** `play` stopped with "shop did not open" although the shop was open.
- **Cause:** with 0 gold the Reroll label is grey, below the brightness cut of 150.
- **Fix:** read the action button a second time with a cut of 95.
- **Enforced by:** [code] `button()` in `play.mjs`.

### P3: items were never equipped (2026-12-26)

- **Symptom:** by stage 1-6 ten items sat in the left column.
- **Cause (inferred, not checked):** the drop point under a green bar, or the 500 ms swipe, does not equip; the call has no check that the item left its slot.
- **Fix:** see P9; drags do equip.
- **Enforced by:** [note] superseded by P9.

### P4: the bench filled up and purchases failed (2026-12-26)

- **Symptom:** "Your bench is full! Sell or move a champion." The loop kept buying fillers and never sold or placed units.
- **Cause:** no bench count and no sell action; `owned` also counts only the current process, so a resumed run starts at 0.
- **Fix:** see P10.
- **Enforced by:** [note] superseded by P10.

### P5: the result screen was treated as an unknown screen (2026-12-26)

- **Symptom:** after the match the loop waited 90 s and stopped with exit 1.
- **Cause:** no rule for the "PLAY AGAIN" screen.
- **Fix:** OCR "again" ends the run with `done: game over`.
- **Enforced by:** [code] `play()` in `play.mjs`.

### P6: the strongest unit sat on the bench and the match was lost at 1-8 (2026-12-26)

- **Symptom:** a 3-item unit on the bench, weaker units on the board, level 4 at stage 1-8.
- **Cause:** the board swap chose by comp name only; XP was bought only with 24+ gold; the level badge did not OCR at cut 150.
- **Fix:** field and swap by star level read from the badge; buy XP from 18 gold; read the level at cut 120, psm 10.
- **Enforced by:** [test] `starsAt` in `test/tft-play.test.mjs`; team choice in `test/tft-planner.test.mjs`.

### P7: items went onto the little legend (2026-12-26)

- **Symptom:** items stayed in the left column although drags worked by hand.
- **Cause:** the legend has a green bar too (10 px thick, units 6 px); the shop also reopens after combat, so the loop skipped looting and equipping.
- **Fix:** ignore bars thicker than 8 px; close the shop before any board work.
- **Enforced by:** [test] thick-bar test in `test/tft-play.test.mjs`.

### P8: the loop acted during combat and Fight was swallowed (2026-12-26)

- **Symptom:** rounds 8 to 14 were logged while the game stayed at 1-8; items moved between units.
- **Cause:** the greyed Fight button still OCRs at cut 95; a toast after a drag ate the Fight tap; an item-remover sat in the column and stripped units.
- **Fix:** planning means a bright Fight label; press until it takes; equip by the item count badge and ban icons that raise it.
- **Enforced by:** [code] `button()` and `craft()` in `play.mjs`.

### P9: items piled up in the column in a PvP match (2026-12-26)

- **Symptom:** 8 to 10 items unequipped, `crafted: []` most rounds.
- **Cause:** the column was counted by OCR of its badge, which often read 0; the second column's x was wrong.
- **Fix:** find item tiles by their gold frame; name each from the tooltip title; read the column once per craft pass.
- **Enforced by:** [test] `hasItemTile` and `itemFromTooltip` in `test/tft-play.test.mjs`.

### P10: bought units were never fielded and the bench filled (2026-12-26)

- **Symptom:** full bench, short board, "Your bench is full".
- **Cause:** bar search started at x 760, so bench slots 0 and 1 were invisible; the shop covered the board on some reads; buying ignored bench capacity and selling came after shopping.
- **Fix:** search from x 540 for the bench; close the shop before reading; sell before shopping; on a full bench buy only a star-up.
- **Enforced by:** [code] `findBars`, `arrange` and the shop loop in `play.mjs`.

### P11: a planning pass is longer than the round timer (2026-12-26)

- **Symptom:** passes of 26 to 58 s against a planning timer of about 30 s; late drags land in combat and are lost.
- **Cause:** every new unit and item is opened by a tap and read by OCR; rolling, crafting and arranging run in series.
- **Fix:** field and equip before shopping; stop rolling at 20 s and dragging at 27 s. Passes fell to 8-20 s early, but still reach 31-39 s from stage 5.
- **Enforced by:** [code] `ROLL_SECONDS` and `PLAN_SECONDS` in `play.mjs`.

### P12: the knock-out screen was not recognised (2026-12-26)

- **Symptom:** after "5TH PLACE" the loop kept waiting: the stage label stays readable behind the dialog.
- **Fix:** check for "Exit Now" before the stage label, log the result and leave the match.
- **Enforced by:** [code] `play()` in `play.mjs`.

### P13: late game, spare copies filled the bench and blocked buys (2026-12-26)

- **Symptom:** "Your bench is full" at 6-7 with 67 gold unspent (the match was still won).
- **Cause:** flex copies were never sold.
- **Fix:** from stage 4, sell the weakest non-core bench units down to five.
- **Enforced by:** [test] crowded-bench test in `test/tft-planner.test.mjs`.

### P14: gold is sometimes read with an extra leading digit, late passes see no team (2026-12-26)

- **Symptom:** gold logged as 138 or 359; `team: []` in some late rounds.
- **Cause:** the coin beside the number reads as a leading digit; unreadable objects (anvils, summons) were tapped again on every read, which pushed late passes past the timer.
- **Fix:** drop the leading digit of a 3-digit read; tap an unreadable spot once per pass. Late-pass length not re-measured on the phone.
- **Enforced by:** [test] `parseGold` in `test/tft-play.test.mjs`.

### P15: augments were picked blind (2026-12-26)

- **Symptom:** empty or garbled card text, so card 1 was always taken.
- **Cause:** the cards were read while still fading in (the saved frames, taken later, OCR cleanly).
- **Fix:** wait 1.5 s and capture again before reading; score component names and champion grants.
- **Enforced by:** [code] augment branch of `play()`; OCR checked on two saved frames.

### P16: components sat in the column, and a failed drop counted as equipped (2026-12-26)

- **Symptom:** B.F. Sword, Rod and Chain Vest unused from 4-3 to 5-3; Guinsoo's "crafted" twice.
- **Cause:** only listed recipes were allowed; the drop was never checked.
- **Fix:** from stage 4 any plain recipe, from stage 5 single components; a craft counts only when the column shrinks.
- **Enforced by:** [test] late-component test in `test/tft-planner.test.mjs`; drop check is [code] `craft()`.

### P17: level stayed behind the plan and gold sat above 50 (2026-12-26)

- **Symptom:** level 6 at 4-1 after 8 rolls; level 8 to the end with 50 to 75 gold.
- **Cause:** rolling ran before XP; level 9 was not in the plan; a failed board read bought any card.
- **Fix:** XP to the plan first, then roll to a floor that drops by stage, then spend gold above 50 on XP; 9 at 6-1; buy-anything only before stage 4.
- **Enforced by:** [test] `rollFloor` and `targetLevel` in `test/tft-play.test.mjs`; order is [code] `play()`.

### P18: review of the P13-P17 fixes, before any live run (2026-12-26)

- **Symptom (read from the code, not seen live):** XP toward 9 would take all gold from 6-1; an unread level after a restart would buy XP repeatedly; one missed item drop marked the unit full for the match; augment cards appearing after a pass had started were never handled; unreadable bench objects were not counted as taken slots.
- **Fix:** 9 is bought from surplus only; no XP until the level is read; the full mark lasts one pass; check for the card screen on every step; count bench bars, not names.
- **Enforced by:** [test] `owesXp` in `test/tft-play.test.mjs`; the other four are [code] in `play.mjs`.

### P19: watching the match made the session too expensive (2026-12-26)

- **Symptom:** the owner stopped the session for cost: `sleep` + `tail` polling and a full screenshot at every check, across several matches in one long session.
- **Cause:** the lab's token rules existed only as prose; this loop had no report and no unattended runner. The match result and the match boundary were not logged either.
- **Fix:** `shared/supervise.sh`, `report` (`shared/matchlog.mjs`), `match` id and placement in the log, one eval row per match; "Loop contract" in `AGENTS.md`.
- **Enforced by:** [test] `test/matchlog.test.mjs`; ending the turn while a match runs is [text].

### P20: stage 5-1 was read as 2-1 and the late game was played as the early game (2026-12-26)

- **Symptom:** round 23 logged `stage: 2-1` after 4-7: no rolls, no XP, the bench stayed at 9 with "Your bench is full", 5th place.
- **Cause:** the video frame misread the stage label (the lossless frame saved in the same pass reads 5-1), and nothing rejected a stage going backwards. Level, roll floor and sell rules all follow the stage.
- **Repeat (same day):** 5-2 read as 2-2 on the lossless frame too, so a re-read alone was not enough.
- **Fix:** an implausible read is replaced by the first plausible of three reads of a `screencap`, else the stage is inferred from the last one and the round number.
- **Enforced by:** [test] `plausibleStage` and `repairStage` in `test/tft-play.test.mjs`; the screencap re-read is [code] `trustedStage` in `play.mjs`.

### P21: units without a name were never sold or fielded (2026-12-26)

- **Symptom:** nine bench units on screen, four names in the log; one-name teams.
- **Cause:** the panel was read 300 ms after the tap, sometimes before it opened: two saved failure frames show the name clearly. Bench units also lose their health bars in combat, which wiped the known names.
- **Fix:** read the panel up to three more times; keep the known bench when all bench bars vanish; nameless objects no longer count as team members; one that stays nameless for two passes on a crowded bench is sold.
- **Enforced by:** [test] `benchHidden` in `test/tft-play.test.mjs`; the panel retry is [code] `inspect`.

### P22: chests, emblems and duplicators stayed in the item column (2026-12-26)

- **Symptom:** a Lucky Item Chest and a Lesser Champion Duplicator were never used.
- **Cause:** `craft()` only knew recipe items.
- **Fix:** chest to a carry, emblem to a non-carry without the trait, duplicator to a core unit. After two refused drops the item is left alone. The chest's choice screen has not been seen yet; `offer-*.png` keeps it.
- **Enforced by:** [test] `specialItem` in `test/tft-play.test.mjs`, item rules in `test/tft-planner.test.mjs`.

### P23: level 1 was read as 6 and no XP was bought until stage 3 (2026-12-26)

- **Symptom:** `level: 6` from 1-2 on; real level 5 at 3-3; 7th place. Units were dragged onto a full board.
- **Cause:** the badge is not drawn at the start of 1-2, so the OCR read scenery; a level could only go up, so the misread stayed.
- **Fix:** two cuts must agree and fit the stage; the latest read wins, also downwards.
- **Enforced by:** [test] `trustLevel` in `test/tft-play.test.mjs`; the badge read right on 32 of 32 saved frames that show it.

### P24: an unattended start ended at once (2026-12-26)

- **Symptom:** "TFT is not in front." although the game was open; the agent reported a match that had not started.
- **Cause (inferred):** one foreground read missed. The start was not checked.
- **Fix:** read the foreground for up to 10 s; check the log for the first stage row after a start.
- **Enforced by:** [code] `play` in `run.mjs`; checking the start is [text].

### P25: 36 gold of XP ended 2 XP short of level 8 (2026-12-26)

- **Symptom:** 5-1: gold 59 to 3, XP 58/60, still level 7; out at 5-2 in 5th place.
- **Cause:** XP was bought from any gold with no check that it finished the level, and cards were bought first.
- **Fix:** read the XP label and buy only when the gold finishes the level; from stage 4 the level comes before cards.
- **Enforced by:** [test] `levelCost` in `test/tft-play.test.mjs`; the order is [code] `play()`.

### P26: the sky was read as items, and noise was remembered as an item (2026-12-26)

- **Symptom:** five column entries with three items on screen.
- **Cause:** the frame test only looked for warm colours; a tooltip read before it opened was cached as nameless.
- **Fix:** a tile also needs its black outline; only named items, removers and reforgers are cached.
- **Enforced by:** [test] sky test in `test/tft-play.test.mjs`; the cache is [code] `readItems`.

### P27: Draven got no items until Kai'Sa was full (2026-12-26)

- **Symptom:** B.F. Sword and Tear unused from 3-2 to 4-1, then Spear of Shojin went to Kai'Sa.
- **Cause:** only the first carry's item list was served.
- **Fix:** every fielded carry's list counts, and a listed item goes to its own carry.
- **Enforced by:** [test] Draven item test in `test/tft-planner.test.mjs`.

### P28: 50 to 70 gold and a one-star board (2026-12-26)

- **Symptom:** 5th place at level 8 with gold above 50 from 3-6 on and zero to three rolls per round.
- **Cause:** rolling stopped 20 s into the pass, and fielding used 12 to 16 of them; the floor kept 34 gold from stage 4.
- **Fix:** roll up to 40 s, into combat (the shop works there); floors 20, 10 and 4 gold for stages 4, 5 and 6.
- **Enforced by:** [test] `rollFloor` in `test/tft-play.test.mjs`; the time limit is [code] `ROLL_SECONDS`.

### P29: Illaoi was never named (2026-12-26)

- **Symptom:** a clear "Illaoi" panel gave no name; every pass tapped the unit again, over a second each time.
- **Cause:** OCR gave "Illaol" plus noise from the row below; the one-edit rule compared the whole line.
- **Fix:** each word may match alone.
- **Enforced by:** [test] noise test in `test/tft-play.test.mjs`.

### P30: loot orbs piled up on the board (2026-12-26)

- **Symptom:** up to six blue orbs left on the board at 5-1.
- **Cause:** one orb that stayed after a tap ended the whole looting pass; looting also stopped at a full bench.
- **Fix:** skip that orb and go on, with a time limit.
- **Enforced by:** [code] `loot()` in `play.mjs`.

### P31: an item anvil sat on the bench for a whole match (2026-12-26)

- **Symptom:** an anvil in bench slot 1 from 1-2 to 5-2.
- **Cause:** it has no health bar, so the bench read skipped it. A colour rule was tried and dropped: it matched champions and missed the anvil.
- **Repeat (same day):** a grey anvil type at 5-1 was missed by the pink picture.
- **Fix:** picture match, one picture per type; drag to the shop area, as the anvil's own tooltip says. Seen on the phone at 1-3: it opens an armory of five items. The title was looked for in the augment screen's place, so a stray tap chose; the cards are now read and ranked.
- **Enforced by:** [test] `anvilSlots` in `test/tft-play.test.mjs`; `pickItem` in `test/tft-planner.test.mjs`; opening is [code] `openAnvils`.

### P32: gold 33 was read as 53 (2026-12-26)

- **Symptom:** gold logged at 50 to 54 for many rounds while the screen showed 30 to 34; at 5-2, 37 was read as 3 and nothing was rolled in the last round. Part of P28's "gold above 50" was this misread.
- **Cause:** tesseract reads a leading 3 of this font as 5, and the crop cut the first digit's edge.
- **Fix:** compare glyph shapes; an unclear digit gives no number.
- **Enforced by:** [test] `test/tft-digits.test.mjs`; 64 of 64 hand-read frames were right with the tested frame left out.

### P33: 4th place was logged without a place, and Ionic Spark went to Draven (2026-12-26)

- **Symptom:** `placement: null`, so no eval row; a tank item in a carry's slot.
- **Cause:** the place was read while the dialog faded in; any unlisted recipe went to the carry.
- **Fix:** read the place up to six more times; unlisted recipes with an armour, cloak or belt part go to the tank.
- **Enforced by:** [test] Ionic Spark test in `test/tft-planner.test.mjs`; the place retry is [code] `play()`.

### P34: grey "?" orbs were never picked up (2026-12-26, seen by the owner)

- **Symptom:** in the 4th-place match one grey orb lay on the board from 1-2 to 3-7 and three at once from 2-1 to 2-3; blue ones were collected.
- **Cause:** `findOrbs` looks for blue and gold only; grey was written off as "looks like the stone floor".
- **Fix:** find grey orbs by shape with two saved pictures.
- **Enforced by:** [test] `findGreyOrbs` in `test/tft-play.test.mjs`.

### P35: a blue orb was tapped every round and never picked up (2026-12-26, seen by the owner)

- **Symptom:** a blue orb at (865, 843) lay from 1-3 to 3-7; another at (1494, 834) for a whole earlier match.
- **Cause (inferred):** the orb was found, but it lies between the units and the bench, where the tap hits a unit or ground the legend cannot reach; every pass repeated the same tap.
- **Fix:** try spots around it, going on where the last pass stopped; `freedBy` and `orbsLeft` in the log show what works.
- **Enforced by:** [code] `loot()` in `play.mjs`.

### P36: 18 gold at 3-1 and carry items on Gnar, 7th place (2026-12-26)

- **Symptom:** gold 16 to 1 at 2-5 and 25 to 5 at 3-2; one-star board at 4-1; Guinsoo's Rageblade on Gnar, Sterak's Gage on Kai'Sa; 32 s of fielding at 4-7.
- **Cause:** early levels and single cards were paid from any gold; carry items went to a stand-in; reading units had no time limit. The gold misread (P32) had hidden the first one.
- **Fix:** keep 10 or 20 gold after an early level; no lone card that costs an interest step; carry items wait until stage 4; Sterak's Gage and Steadfast Heart are tank items; no new unit is read after 14 s.
- **Superseded in part by P41:** carry items no longer wait until stage 4.
- **Enforced by:** [test] interest test in `test/tft-play.test.mjs`; the 14 s limit is [code] `inspectOnce`. Effect on placement not measured yet.

### P37: a slow loading screen stopped the run and left a match without a player (2026-12-26)

- **Symptom:** "unknown screen" after 150 s at 96%; restarted by hand before 1-1.
- **Fix:** a percentage on the loading bar allows eight minutes.
- **Enforced by:** [code] `play()`; read right on the saved frame.

### P38: gold orbs were never seen, and an open shop hid the board (2026-12-26, seen by the owner)

- **Symptom:** gold "?" orbs at 2-1 and 3-2 with no detection; at 3-3 the shop stayed open over the upper half of the board after the pass.
- **Cause:** a gold orb with its glow is about 135 px across and `findOrbs` stops at 114; the shop was closed with one unchecked tap.
- **Fix:** a ring detector for gold; `closeShop` looks again after each tap and runs before looting; orbs are also collected while waiting for the next round.
- **Enforced by:** [test] `findGoldOrbs` in `test/tft-play.test.mjs`; closing is [code] `closeShop`.

### P39: a component armory was not read, and a summon was tapped every pass (2026-12-26)

- **Symptom:** `offer: [null x 5]` at 5-1; five `unnamed` frames of the same winged summon.
- **Cause:** components come as four cards, centred, not five; a summon has a health bar but no name.
- **Fix:** try each card count and keep the one that names the most items; a board spot without a name in two passes is left alone.
- **Enforced by:** [test] card positions in `test/tft-play.test.mjs`; both real armories read right offline.

### P40: one fixed comp waited for cards that did not come (2026-12-26)

- **Symptom:** seven matches with an average place of 5.4 although reading errors fell; Kai'Sa first at 4-2, Draven one-star at the end.
- **Cause (inferred):** two three-cost carries were the only plan; strong early pairs of other comps were sold.
- **Fix:** three comps, chosen by the units owned; two-cost comps roll at level 6.
- **Enforced by:** [test] comp choice in `test/tft-planner.test.mjs`, roll plan in `test/tft-play.test.mjs`. Effect on placement not measured yet.

### P41: items lay unused until stage 4 (2026-12-26)

- **Symptom:** Recurve Bow and Chain Vest idle from 2-1; Rod and B.F. Sword idle at 3-6; 2.6 known items in the column on average in stage 3.
- **Cause:** P36 made carry items wait for the carry, against STRATEGY.md ("slam in stage 2"); spare recipes needed four loose items.
- **Fix:** build from stage 2 on a non-core stand-in; when a carry that wants the item is owned, sell the stand-in, which returns its items. Not run live yet.
- **Enforced by:** [test] stand-in tests in `test/tft-planner.test.mjs`.

### P42: no level 4 at 2-1 although it cost 4 gold (2026-12-26)

- **Symptom:** level 3 at 2-1 with 12 gold; the screen shows 2/6 XP.
- **Cause:** the white label on a pale sky reads empty, and an unread label was priced as an empty bar (8 gold, plus 10 to keep).
- **Fix:** an unread label gets the least XP possible: the last value plus 2 per round, none for a carousel.
- **Enforced by:** [test] `xpFloor` in `test/tft-play.test.mjs`.

### P43: a pass ran into the next round and a three-item Braum sat on the bench (2026-12-26)

- **Symptom:** the frames saved as 3-7 and 4-1 show 4-1 and 4-2; Braum with three items on the bench during 4-1.
- **Cause:** rolling and looting only watched a clock started at the pass. For Braum (inferred): two of about seven units were read, so taken hexes looked free and a drop swapped him out.
- **Fix:** end the pass when the label shows a later round (`overrun` in the log); a board read far below the known one is repeated, then left alone for up to two rounds.
- **Enforced by:** [test] `laterStage` and `boardPartial` in `test/tft-play.test.mjs`.

### P44: wrong unit names after a merge (2026-12-26)

- **Symptom:** three one-name copies on the bench in seven logged passes, which the game does not allow.
- **Cause:** a third copy freed bench slots in the game but not in the loop's memory; the next card got the old name.
- **Fix:** `recordBuy` frees the slots and forgets the names; three equal units in one read are opened again (`renamed` in the log).
- **Enforced by:** [test] merge tests in `test/tft-planner.test.mjs`.

### P45: round 2-7 was skipped in six of seven matches (2026-12-26)

- **Symptom:** no pass between 2-6 and 3-1; 3-7 was missed once too.
- **Cause:** not known. A 2-7 label made from real frames reads correctly, so something else is probably on screen.
- **Fix:** none yet. After 6 s without a readable label one frame is saved (`unread` in the report); a shop that does not open is logged as `noShop`.
- **Enforced by:** [note] read the `unread` frame after the next match.

### P46: gold was saved while the match was being lost (2026-12-26)

- **Symptom:** 47 gold with 10 health at 5-1 (7th place), 51 gold at 5-2 and 19 at 4-6 with 1 health (both 5th).
- **Cause:** health was never read; the roll floor followed the stage only.
- **Fix:** read our yellow ring and its number in the player list (`health.mjs`); at 30 health or less roll to 2 gold. The limit of 30 is our own number. Not run live yet.
- **Enforced by:** [test] P46 tests in `test/tft-strategy.test.mjs`; on 85 saved frames the reader named the right row wherever the list is visible.

### P47: tanks stood in the back row (2026-12-26)

- **Symptom:** Olaf in the back row beside the carries at 4-6 and at 5-1, there with three items.
- **Cause:** a swap puts the new unit on the old one's hex; only carries were moved afterwards.
- **Fix:** `repositions` moves tanks to the front, then ranged carries to the back. Not run live yet.
- **Enforced by:** [test] P47 test in `test/tft-strategy.test.mjs`; the drags are [code] `arrange`.

### P48: the Draven comp kept digging and left level 7 (2026-12-26)

- **Symptom:** with both carries at two stars, 59 gold went to 15 at 4-5 and 51 to 21 at 5-1; level 8 was bought at 5-1; no carry reached three stars.
- **Cause:** STRATEGY.md's plan was not coded, and one two-star carry counted for both.
- **Fix:** both carries count; from two stars roll above 50 only; stay at level 7 in stage 5 until three stars. Not run live yet.
- **Enforced by:** [test] P48 test in `test/tft-strategy.test.mjs`.

### P49: gold for level 7 was rolled away at level 6 (2026-12-26)

- **Symptom:** 4-1 at level 6: 35 gold to 18 in four rolls, level 7 only at 4-2.
- **Cause:** rolling was allowed from level 6 for every comp.
- **Fix:** wait for the comp's roll level, except at low health or from stage 5. Not run live yet.
- **Enforced by:** [test] P49 test in `test/tft-strategy.test.mjs`.

### P50: Kraken's Fury and Nashor's Tooth went to tanks (2026-12-26)

- **Symptom (reproduced offline, not seen live):** in the Qiyana and Jax comps a cloak or belt part made them tank items.
- **Fix:** a list of damage items; an unlisted one goes to a second damage unit, else the carry.
- **Enforced by:** [test] P50 test in `test/tft-strategy.test.mjs`.

### P51: two of three comps had no second carry (2026-12-26)

- **Symptom (audit, not seen live):** the Qiyana comp never aimed for Evelynn and the Jax comp cannot have Seraphine; with generic shop odds about 70% of matches chose one of the two.
- **Cause:** Evelynn unlocks with 3 different K/DA or Renegade champions, Seraphine with 4 rerolls before the stage 2 carousel; neither was planned for.
- **Fix:** Evelynn is a second carry with her own items, and units that count for her unlock get a bonus; Jax counts for 0.75 in the comp choice. The bonus and the 0.75 are our own numbers. Whether the three must be fielded or only owned is not stated by the sources; the bot fields them. Not run live yet.
- **Enforced by:** [test] P51 tests in `test/tft-strategy.test.mjs`.

### P52: items stayed on units that no longer fight (2026-12-26)

- **Symptom (reproduced offline):** a benched tank with three items, or the old carry after a change of comp, was neither sold nor stripped; Item Removers lay unused all match.
- **Fix:** an Item Remover takes the items off; without one, a benched holder outside the comp's core is sold from stage 3. Old carries count as stand-ins. Not run live yet; `stripped` and `released` in the log show it.
- **Enforced by:** [test] P52 tests in `test/tft-strategy.test.mjs`; the drags are [code] `strip` and `arrange`.

### P53: Spatula and Frying Pan were never used (2026-12-26)

- **Symptom:** they lay in the column to the end in several matches.
- **Fix:** Tactician items first, the comp's own emblem from stage 3, any emblem from stage 5. Not run live yet.
- **Enforced by:** [test] P53 test in `test/tft-strategy.test.mjs`.

### P54: at 1-4 the stage was read as 1-5, 2-3 and 2-4, and the loop waited for the game to catch up (2026-12-26)

- **Symptom:** two passes up to "2-4" while the screen showed 1-4; no action for more than 30 s.
- **Cause:** a label up to three rounds ahead was believed at once, and a lower one never.
- **Fix:** stage 1 has four rounds only; a skipped round needs two equal lossless reads; three equal reads of a slightly earlier stage move the memory back (`stageBack` in the log). The loop was restarted in the same match.
- **Enforced by:** [test] P54 test in `test/tft-strategy.test.mjs`; the counting is [code] `trustedStage`.

### P55: rules were tuned on single live matches (2026-12-26)

- **Symptom:** about 26 minutes per match and one or two problems found each; the last seven placements were 5.4 on average with a spread of 1.1, so telling two versions one place apart needs about 21 matches each.
- **Fix:** `node run.mjs teamfight-tactics sim` compares shop and economy rules in thousands of simulated matches in seconds. It has no combat, no positions and no traits: use the phone for those. Confirm a winner on other seeds (`sim 1000 50001`).
- **Enforced by:** [test] `test/tft-sim.test.mjs`.

### P56: "?" orbs still lay on the board (2026-12-26, seen by the owner)

- **Repeat of P34, P35 and P38.**
- **Symptom:** a grey orb at (882, 314) from 1-4 to 2-1; the detector finds it on five of the seven saved frames that show it.
- **Cause (from the code and frames):** blue champions pass for blue orbs and came first; one such spot takes up to 5.4 s and a turn between rounds has 5 s. With the stage unread (P54) nothing was looted at all.
- **Fix:** untried orbs first, spots on our own units last; loot also while the label is unreadable. An orb behind a health bar is still missed until the bar moves.
- **Enforced by:** [test] P56 test in `test/tft-strategy.test.mjs`; looting with an unread label is [code] `play()`.

### P57: a level was gained and nobody was fielded (2026-12-26, seen by the owner)

- **Symptom:** the open slot was filled only by the game when the timer ended, with a unit of the game's choice.
- **Cause:** units were fielded again only after a card was bought: 7 of 34 passes that paid for XP bought none, and 5 of those left a slot open. At a (re)start an unread level counted as 1: 2-1 showed level 3 and one unit was fielded.
- **Fix:** field again when the level rose; read the level from four cuts, up to five times until the first success, and once more after the shop.
- **Enforced by:** [test] P57 test in `test/tft-strategy.test.mjs`; the calls are [code] `play()`.

### P58: taps on the carousel stopped after 12 s (2026-12-26, seen by the owner as "items are not picked up")

- **Symptom:** the owner saw items not being taken; no orb or item lay on the board on the live frame at 2-5. That the carousel was meant is our reading.
- **Cause:** eight taps, then nothing until the next round; players with much health are let go last.
- **Fix:** tap until the round label changes, at most 50 s. The champion is still not chosen by its item.
- **Enforced by:** [code] `carousel()` in `play.mjs`; `carouselTaps` in the log shows how long it took.

### P59: two-star units sat on the bench behind one-star comp units (2026-12-26, seen by the owner)

- **Symptom:** at 2-5 two two-star units on the bench, four one-star units on the board. Not a losing-streak plan: the bot has none.
- **Cause:** the comp bonus (flex +2) put a one-star Olaf (4.0) ahead of a two-star 1-cost (3.8). After a restart some units were also not read in time.
- **Fix:** a quarter of the bonus in stages 1 and 2, half in stage 3; units with more stars are read first. The shares are our own numbers.
- **Enforced by:** [test] P59 test in `test/tft-strategy.test.mjs`; reading order is [code] `readUnits`.
