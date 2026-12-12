# Game Script Lab

AI-written scripts for game automation experiments. Give an AI coding assistant
a gameplay task, build a script, run it against the game, inspect the result,
and turn failures into the next revision.

Lepak City is the first experiment. The project is organised so future games can
have their own scripts, device setup, observations and failure records.

## Current scope

The repository contains a small game-selecting CLI and one working experimental
adapter. The AI is the coding assistant used to write and improve scripts;
there is no bundled model API, automatic script generator or universal game
player. Other games and device types have not been implemented or validated.

## Quick start

Use Node.js 22 or newer. The current code uses Node's built-in WebSocket client
and has no npm dependencies.

```bash
git clone https://github.com/KelvinYou/game-script-lab.git
cd game-script-lab
node run.mjs --help
node run.mjs list
node run.mjs lepak-city --help
npm test
```

Help, list and the tests run without a phone. To play Lepak City, install Android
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
test/cli.test.mjs            Device-free CLI checks
```

Runtime logs, environment files and device configuration stay local. Only the
Lepak City experiment currently uses ADB and browser-scene inspection; future
games can use a different observation and control method.
