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
`run.mjs`. Keep game-specific perception, controls and task scripts in that
folder until a second experiment demonstrates what can be shared.

```text
run.mjs                     Game selection and argument forwarding
games/lepak-city/            First experiment and its existing scripts
games/tower-of-saviors/      Orb solver and drag input (board recognition pending)
games/2048/                  Headless web 2048: DOM perception, verified moves, strategy eval
test/cli.test.mjs            Device-free CLI checks
```

Runtime logs, environment files and device configuration stay local. Only the
Lepak City experiment currently uses ADB and browser-scene inspection; future
games can use a different observation and control method.
