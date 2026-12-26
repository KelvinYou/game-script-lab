# Game Script Lab

![Game Script Lab](docs/images/hero.png)

**Let an AI coding assistant write a game-playing script, run it, read what went
wrong, and write the next revision.** Each game keeps its own scripts, device
setup, observations and failure records.

## Experiments

| | Game | Observation | Input | Phone needed | Status |
|---|---|---|---|---|---|
| <img src="docs/images/g2048.png" width="200"> | [2048](games/2048/README.md) | DOM | keyboard events | No | Expectimax reaches 2048 on 10/10 seeds, 0 incidents |
| <img src="docs/images/lepak.png" width="200"> | [Lepak City](games/lepak-city/README.md) | browser page + scene (CDP) | CDP / ADB | Yes | Playable; [pitfall history](games/lepak-city/PITFALLS.md) |
| <img src="docs/images/tos.png" width="110"> | [Tower of Saviors](games/tower-of-saviors/README.md) | pixels only (`adb screencap`) | scrcpy drag | Yes | Orb solver works; board recognition pending |
| | [Teamfight Tactics](games/teamfight-tactics/README.md) | pixels (`adb screencap`) | planned: scrcpy / adb taps | Yes | Skeleton only: observation probe; game still patching |
| | [Plants vs Zombies](games/plants-vs-zombies/README.md) | simulator state | high-level actions | No | MaskablePPO on a simplified simulator: 17% wins on normal (3M steps); real-game bridge not built |

2048 and Tower of Saviors images are real captures from the experiments. The Lepak City image and the banner are AI-generated illustrations, not screenshots.

## Current scope

A small game-selecting CLI plus three game-specific adapters. The AI is the
coding assistant that writes and improves the scripts; there is no bundled model
API, automatic script generator or universal game player. Other games and device
types have not been implemented or validated.

## Quick start

Use Node.js 22 or newer. The current code uses Node's built-in WebSocket client
and has no npm dependencies.

```bash
git clone https://github.com/KelvinYou/game-script-lab.git
cd game-script-lab
node run.mjs --help
node run.mjs list
npm test
```

2048 needs no phone, only Node and a Chromium:

```bash
node run.mjs 2048 play --seed 1          # one game, expectimax
node run.mjs 2048 eval --seeds 1-10      # compare random / corner / expectimax
```

Help, list, tests and 2048 run without a phone. To play Lepak City, install Android
Platform Tools (`adb`), connect your Android device and open the game in Chrome.
Follow the [adapter setup](games/lepak-city/README.md), then run:

```bash
node run.mjs lepak-city status
node run.mjs lepak-city tap "<button text>" exact
node run.mjs lepak-city walk 2.5 30
```

## Compare results across games

Each game's eval command (`2048 eval`, `plants-vs-zombies eval`, `tower-of-saviors snapeval|replay`) appends one
line per policy to `eval-results.jsonl` through `shared/evallog.mjs`. `node run.mjs evals [<game>]` prints the
latest row per game/task/policy; `score` is always 0..1, higher is better. A new game's eval calls `recordEval()` the same way,
or `recordRuns()` when it repeats an attempt (e.g. `plants-vs-zombies web 3 --repeat 5` gives one win-rate row with `scoreStd`).

## Agent cost per game

The bot's score is one eval; what the agent spent building it is the other. After a session that worked on a
game, `npm run cost -- <game> [--policy <name>] [--note "…"]` records its tokens, tool calls, raw-adb taps by
hand and minutes. The meter is personal-os `scripts/agent_cost.py` (rules in its `config/agent_cost.json`,
rows in its `reports/agent-cost/game-script-lab.jsonl`, next to social-lab's posts); `npm run costs` prints them.
Baseline (all sessions to 2026-12-18): tower-of-saviors 281 M tokens and 133 manual taps, plants-vs-zombies 35 M,
lepak-city 40 M, 2048 6 M.

## Replay a run

Loops built on `shared/env.mjs` save every step (observation, action, reason, screenshot) to
`output/episodes/<game>/` and stop early when the observation stops changing. `node run.mjs episode <game>`
prints the newest run as a timeline; add `--html out.html` for a step-through page.

## Experiment loop

1. Pick a game, a concrete task and an observable success condition.
2. Ask the coding assistant to write or revise a script inside that game's folder.
3. Run a bounded attempt and inspect the before/after state and observations.
4. Record unexpected results in the game's `PITFALLS.md`, fix the cause and retry.

The Lepak City runner records before/after state and incident signals. Its
[pitfall history](games/lepak-city/PITFALLS.md) documents the failed assumptions
behind the navigation and input handling. Those lessons are evidence from one
game, not proof that an approach works in another.

## Add another game

Create `games/<game-id>/` with a `run.mjs` entry point, a setup `README.md` and a
`PITFALLS.md`. Register that entry point in the `games` map in the root
`run.mjs`. Build on `shared/` for adb, CDP and the per-phone lock, and read the
cross-game pitfalls in [AGENTS.md](AGENTS.md) first. Keep game-specific
perception, strategy and task scripts in the game's folder.

```text
run.mjs                     Game selection and argument forwarding
shared/                     adb wrapper, CDP client, per-phone lock, pitfall audit (used by all games)
games/lepak-city/            First experiment and its existing scripts
games/tower-of-saviors/      Orb solver and drag input (board recognition pending)
games/teamfight-tactics/     Mobile TFT: phase-0 probe only
games/2048/                  Headless web 2048: DOM perception, verified moves, strategy eval
test/                        Device-free checks (`npm test`), including every game's PITFALLS.md
```

Runtime logs, environment files and device configuration stay local. Lepak City
and Tower of Saviors use ADB through `shared/adb.mjs`; Lepak City and 2048 use
CDP through `shared/cdp.mjs`. Future games can use a different observation and
control method.
