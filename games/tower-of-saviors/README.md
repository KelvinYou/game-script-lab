# Tower of Saviors experiment

The second Game Script Lab experiment targets Tower of Saviors (神魔之塔, `com.madhead.tos.zh`) on an Android phone.
Unlike Lepak City there is no page or scene to read: observation is pixels only (`adb screencap`), and input is a
one-finger drag injected through the official [scrcpy](https://github.com/Genymobile/scrcpy) server.

Automating the game breaks its terms of service. Run it only on a throwaway account. The experiment observes,
solves and drags; it does not try to hide from the game's checks.

Run the commands below from the repository root.

## Setup

1. Connect an Android phone over USB with USB debugging on. On MIUI also enable "USB debugging (Security settings)".
2. Open the game.
3. The first `drag` downloads `scrcpy-server-v5.1` into `vendor/` with curl and checks its SHA-256 before pushing it.

## Commands

| Command | What it does | Device |
|---|---|---|
| `node run.mjs tower-of-saviors solve <30 orbs> [maxSteps] [diag] [clear=L]` | Best drag path for a board; `clear=L` must remove every light orb in the first wave (全消光盾) | no |
| `node run.mjs tower-of-saviors drag x,y x,y ... [ms=12]` | One-finger drag through pixel points | yes |
| `node run.mjs tower-of-saviors pointer on\|off` | Android pointer-location trail, to check a drag by eye | yes |
| `node run.mjs tower-of-saviors shot [file]` | Screenshot into `screenshots/` | yes |
| `node run.mjs tower-of-saviors snap` | Read the board from the screen | yes |
| `node run.mjs tower-of-saviors turn [maxSteps] [clear=L] [cells=r.c;...]` | Snap, solve and drag one move | yes |
| `node run.mjs tower-of-saviors stage` | Read every wave's enemies (HP, attack, defence, skills) from the pause menu, cached by stage title; never touches enemy focus (P20, P21) | yes |
| `node run.mjs tower-of-saviors battle [maxTurns] [norules] [force]` | Play the current fight in one process (see below) | yes |
| `node run.mjs tower-of-saviors auto [maxSteps] [norules] [nobattle] [force]` | Screen rules; a battle board starts the same loop | yes |

Board text is 30 characters, row by row from the top: `W` 水, `F` 火, `E` 木, `L` 光, `D` 暗, `H` 心, `?` unknown.
Path output lists cells as `<row><col>`, both from 0.

`TOS_SERIAL` selects one device from `adb devices` when several are connected. `drag`, `turn`, `battle` and `auto` append to `runlog.jsonl`.

## Battle loop

`battle` (and `auto` when it sees a board) keeps one scrcpy session and repeats: wait until the board and the enemy
HP bars stop changing → rules for the wave from the stage info read once per fight (`stageinfo.mjs`; long-press only as the fallback and after 2 turns without damage) → solve → drag. Every press on an enemy moves focus, so `readRules` clears it afterwards (`focus.mjs`).
It stops and hands back only when a turn needs a human (start/end cells, shape outline, unknown rule, no path that
satisfies the rules, 4 turns without damage) or the board is gone (battle over or a popup; `auto` carries on).

One `cmd: "battle"` line per turn in `runlog.jsonl`:

| Field | Meaning |
|---|---|
| `runId`, `fight`, `wave`, `turn` | Which fight and wave (stage names are not readable in battle; the preceding `auto` lines show the entry screen) |
| `board`, `path`, `rules`, `satisfied`, `predicted` | Input, chosen move, parsed rules, rule check, solver's combos / first wave / steps |
| `enemy.before/after/dmgPct` | Enemy HP bar pixels before and after the move; `dmgPct` is null when the wave changed |
| `teamPct` | Team HP bar fill, approximate above ~0.75 (text over the bar) |
| `stuck` | Turns in a row without damage |
| `ms` | `settleMs`, `rulesMs`, `solveMs`, `dragMs`, `waitMs`, `totalMs` |
| `shot` | Quarter-size frame before the move, `screenshots/runs/<runId>/w<wave>-t<turn>.png` |

## Status

| Part | State | Verified by |
|---|---|---|
| `solve` | Beam search, 4 directions (diagonal optional), counts cascades without skyfall | `test/tos-solve.test.mjs` |
| `drag` | scrcpy control socket, about 12 ms between samples | Pointer-location trail on the MI 9, 2026-12-17 |
| `auto` (screen rules in `screens.mjs`) | Login popups → bonus stage → hint/share prompts → result → level-up → title → home | One full 炙熱的依戀 bonus-stage clear, 2026-12-17 |
| Battle turns | Board read by eye from `shot`, then `solve` → `drag` (5 waves, 7–8 combos each) | Same clear; 5 manual turns |
| `snap` (board recognition) | Hue of each cell's centre patch; board at y=1240, cells 180 px | Matched a hand-read board exactly, 2026-12-17; `test/tos-snap.test.mjs` |
| `rules` + `turn rules` | Long-press enemies, OCR panels, parse constraints, search a path that satisfies them, refuse (or `force`) when none does | `test/tos-rules.test.mjs`; live on stage 11, 2026-12-17 |
| `turn` (snap → solve → drag) | One move per call; logs args, rules, prediction and timings | Live turns, 2026-12-17 |
| `stage` / `loadStage` (pause menu → 關卡資訊) | All waves' enemies up front, no focus change; 2-turn live run took wave 2 → 3 with `rulesSource: stage`, 2026-12-17 | `test/tos-stageinfo.test.mjs` |
| `battle` loop, enemy HP bars, team HP, wave detection | In-process fight loop (P15) | `test/tos-battle.test.mjs`; bar reader checked on 17 saved frames and one live frame, 2026-12-17. **Not run live yet** |

Next: run `battle` live and compare its `ms` lines with the 48 s/turn baseline; then read the start/end and shape
outlines from pixels so those fights need no human.

Before a fight, long-press each enemy (`adb shell input swipe x y x y 1500`) and read its rule panel; see PITFALLS P11 and P12.
