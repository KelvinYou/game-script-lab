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
| `node run.mjs tower-of-saviors battle [maxTurns] [norules] [force] [full] [novideo]` | Play the current fight in one process (see below) | yes |
| `node run.mjs tower-of-saviors auto [maxSteps] [norules] [nobattle] [force] [full] [novideo]` | Screen rules; a battle board starts the same loop. `full`: never stop for a rule (P23) | yes |
| `node run.mjs tower-of-saviors video` | Read-only: compare scrcpy stream frames with screencap (P24) | yes |
| `node run.mjs tower-of-saviors replay [write]` | Re-classify saved stop frames, score against `data/screen-labels.json` (P25) | no |
| `node run.mjs tower-of-saviors stops [n]` | Last n stop frames: OCR keywords per stop + ONE contact sheet `screenshots/stops-sheet.png` (read this, not each PNG) | no |
| `node run.mjs tower-of-saviors snapeval` | Board recognition against hand-read boards in `data/board-labels.json` (P28) | no |
| `node run.mjs tower-of-saviors diagnose` | Why each zero-damage turn did nothing: overlap, rule-unmet, misplay, hidden-rule, noise (P26) | no |

Board text is 30 characters, row by row from the top: `W` 水, `F` 火, `E` 木, `L` 光, `D` 暗, `H` 心, `?` unknown.
Path output lists cells as `<row><col>`, both from 0.

`TOS_SERIAL` selects one device from `adb devices` when several are connected; `TOS_WIFI=<phone-ip>:5555` is tried when no device is listed. `auto` and `battle` hold a per-device lock (`shared/lock.mjs`, shared with Lepak City): a second run on the same phone refuses to start (P26). `drag`, `turn`, `battle` and `auto` append to `runlog.jsonl`.

## Unattended run

`sh games/tower-of-saviors/supervise.sh start|stop|status` runs `auto 1500 full` detached. A stuck screen is retried once; any other stop sends a Mac notification (reason in `screenshots/last-stop.txt`). No AI is called while it runs.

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
| `team` | Team attribute per card slot from the stripe colours, `.` for an empty slot (P27) |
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
| Full mode, wiki-based shield parsers, combo cap, start/end detector (P23) | Unknown rules, missing outlines and unmet rules no longer stop a `full` run | `test/tos-fullauto.test.mjs`, `test/tos-rules-wiki.test.mjs`, `test/tos-startend.test.mjs`. **Start/end not calibrated on a real vortex frame** |
| Screen rules replay (P25) | 94/94 saved stop frames classified as labelled | `replay`; `test/tos-screens.test.mjs`. **`home` BATTLE tap not confirmed live; `story-map` stops by design** |
| Team attributes (P27, P29) | Card stripe colour, logged per turn; colour bonus off by default (simulator: costs damage) | 13 saved frames; `test/tos-team.test.mjs`. **Light stripe not seen yet** |
| Board recognition fixes (P28) | Pale hearts, dim boards | `snapeval`: 0 wrong of 237 hand-read cells (was 32) |
| Video capture (P24) | scrcpy H.264 stream → ffmpeg worker → shared memory; screencap fallback | Replayed recording (80–275 ms/capture). **Not run in a live battle yet** |

Next: one live `auto 200 full` run; check its `ms` lines against P22, collect a `startend-*.png` frame to calibrate `startend.mjs`, and confirm the revive/stamina/defeat wordings.

Enemy rules come from the pause menu 關卡資訊 (`stage`, P21); never press enemies by hand, since any press changes focus (P20).
