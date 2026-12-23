# Initial G (initialg.aigility.digital)

18.33 km Genting descent. The physics is fixed-step (120 Hz) and entirely client side, so a
lap runs offline in under a second, the same way as 2048.

```bash
node run.mjs initial-g fetch       # download the game's car/track code into vendor/ (ignored by git)
node run.mjs initial-g eval        # replay plan.json (else the line follower), records to eval-results.jsonl
node run.mjs initial-g train 10    # parallel search for 10 min (shared/search.mjs), saves best.json
node run.mjs initial-g drive       # replay plan.json in real Chrome (`drive line` = virtual gamepad)
node games/initial-g/beam.mjs 300 36 0.6 0.15   # width hold look wallCost; ~40 min, writes output/initial-g/plan-*.json
```

`drive` fails every `/api/` request, so no run is ever submitted to the leaderboard.

Controls: WASD/arrows, Space drift, Shift boost, R reset. `plan.json` is fed to the car once per
physics step by patching the game's step call, so it is not the same as a player's input device.

| Policy | Sim lap | Chrome lap | Note |
|---|---|---|---|
| beam search (`plan.json`), drift and boost | 7:23.32 | 7:23.51 | wall contact about 36 s of the lap |
| line follower (`driver.mjs`), drift unused | 7:48.26 | 7:49.11 | leans on the walls |

Leaderboard best when measured (2026-12-22): 7:53.07.
