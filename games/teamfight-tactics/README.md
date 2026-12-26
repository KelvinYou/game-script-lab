# Teamfight Tactics experiment (mobile, global server)

Third phone experiment after Tower of Saviors. Package `com.riotgames.league.teamfighttactics`, Set 19 (patch 19.2).
Automating the game breaks Riot's terms. Use a throwaway account only. The experiment observes and plays; it does not
hide from any check. Goal: unattended matches that reach top 4 more often than a random-buy bot.

Run from the repository root.

## Prior art (checked 2026-12-26)

No open-source bot is known to **win**. [Alune](https://github.com/TeamFightTacticsBots/Alune) (mobile, adb + OpenCV
template matching, needs 1280x720 / 240 dpi) automates a whole match but only to farm pass XP: random shop buys, random
augments, optional early surrender, no gold logic, no positioning, no items, no OCR. It says it will never support ranked.
Its FAQ claims no anti-cheat and no ban reports (unverified). `jfd02/TFT-OCR-BOT` (PC, plays a fixed comp) was archived
2026-04-09. `TFTMuZeroAgent` is a Set 4 simulator only.

## Phases

| Phase | Goal | State |
|---|---|---|
| 0 | Observe: `screencap` and the scrcpy video are readable in a match | done |
| 1 | Unattended loop: queue, accept, play, leave the result screen | done for one game per run |
| 2 | Economy: OCR gold, level, shop; one comp, XP and roll timing | done; late-game fixes of 2026-12-26 not yet run live |
| 3 | Board: bench, items, augments; positioning | carries to the back row only; no opponent-aware positioning |
| 4 | Eval: placement per game against the random-buy baseline | not started; PvP Normal with one fixed comp: 5, 1, 5, then 7, 5, 5, 4, 7, 5, 5 while fixing; three-comp choice and the P41-P44 and P46-P53 fixes not yet run live |

Comp, economy rules and what is still unverified: [STRATEGY.md](STRATEGY.md). Read it before coding phase 2.

## Commands

| Command | What it does | Device |
|---|---|---|
| `node run.mjs teamfight-tactics probe` | Installed? version, foreground, screen size, is the frame black? | read-only |
| `node run.mjs teamfight-tactics sim [n] [firstSeed]` | Compares shop and economy rules in simulated matches; no combat | none |
| `node run.mjs teamfight-tactics shot [name]` | Screenshot into `screenshots/` | read-only |
| `node run.mjs teamfight-tactics play [maxSteps] [games] [pvp]` | Plays a match; from a result screen it queues a new one | taps |

`TFT_SERIAL` selects a device; `TFT_WIFI=<ip>:5555` is the Wi-Fi fallback.

## Device facts (MI 9, checked 2026-12-26)

`screencap` and the scrcpy video are not black in a match, scrcpy touch and `input swipe` taps both work, and the native
2340x1080 is used as is. Open: pitfalls marked `[note]` in [PITFALLS.md](PITFALLS.md).
