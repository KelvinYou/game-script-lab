# Plants vs Zombies (RL on a simplified simulator)

Fourth experiment, and the first that trains a model instead of writing a
rule-based script. No phone: a Python simulator plus MaskablePPO, with a replay
page to watch what the agent learned.

## Setup

Node 22+ for the wrapper, Python 3.10+ for the simulator.

```bash
cd games/plants-vs-zombies/sim
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
cd ../../..
node run.mjs plants-vs-zombies test
node run.mjs plants-vs-zombies train --quick --masking --n-envs 4 --run-name smoke
node run.mjs plants-vs-zombies eval --policy ppo --algo maskable --model models/smoke_final.zip --episodes 100
node run.mjs plants-vs-zombies export 7 page/replays.json "random=random" "agent=maskable:sim/models/smoke_final.zip"
node run.mjs plants-vs-zombies serve   # then open http://localhost:8765
```

## Layout

- `sim/` is a copy of [preccy/PVZ-reinforcement-learning](https://github.com/preccy/PVZ-reinforcement-learning), **GPL-3.0** (see `sim/LICENSE`). Only change so far: `pygame` -> `pygame-ce` in `requirements.txt`. Anything derived from it must stay GPL-3.0.
- `export_replays.py` records full episodes (per-step plants, zombies, sun) as JSON.
- `page/` is a static replay viewer (`index.html` + generated `replays.json`).
- `run.mjs` wraps train, eval, export and serve.

## Reading results

- Win means surviving 90 s (900 ticks). Compare `Average steps` with 900, not only win rate (P3).
- The 50k-step smoke run survives about 530 steps; the 3M-step run survives about 813 and wins 17% on normal.
- The replay page uses seed 7, where the 3M model still loses (step 754). That is a typical episode, not a hand-picked one.

| policy | steps | avg reward | win rate | notes |
|---|---|---|---|---|
| random | 629 | -67.7 | 0% | 200 ep, seeds 0-199 |
| bundled scripted | 525 | -89.8 | 0% | weak baseline, see P2 |
| MaskablePPO 50k | 531 | +1.0 | 0% | 100 ep |
| MaskablePPO 3M | 813 | +41.9 | 17% | 100 ep normal, trained 2026-12-18, 8 envs, masking |
| MaskablePPO 3M, hard | 702 | +23.4 | 0% | same model, 100 ep |

## Web remake (pvz.ee)

`web/` drives <https://pvz.ee/iframe.php>, a fan-made HTML5 remake, in headless
Chromium over raw CDP. `web/agent.js` is injected into the page and plays by
selecting a card and clicking a lawn cell, so the game applies its own sun and
cooldown rules. State comes from game globals (`oZ.$` zombies, `$P` plants,
`oS` level, `ArCard` cards). The game has a built-in speed menu; the runner sets
`CSpeed(5,10,5)`. Third-party game, local use only: nothing from it is stored here.

```bash
node run.mjs plants-vs-zombies web 1 --to 12 --speed 5 --timeout 240 --verbose
```

| level | result | notes |
|---|---|---|
| 1 (asking for 1 lands on 1-3: the intro Skip jumps ahead) | 1-3 won 3/3 at 5x, about 45 s each | generic day strategy |
| 1-4, 1-6 to 1-9 | won once each at 5x or 8x | card selection via `SelectCard` + `LetsGO` |
| 1-5 (dialog + shovel tutorial) | won once | P8-P10 |
| 1-10 (conveyor belt) | won once | P11 |
| 2-1 to 2-9 (night) | won once each at 5x | P13 (sun hoarded) |
| 2-10 (night belt) | lost | P12 |
| 3-1 to 3-10 (pool) | 3-2 to 3-6, 3-8 to 3-10 won; 3-1, 3-7 never end: game throws in Zombie.Birth | P14 |
| 4-x (sea; asked 31-39) | all lost | P15, P16 |
| 5-1 to 5-4, 5-6 | won once each | P18 |
| 5-5, 5-7 to 5-10 | lost | P18 |

Next: fix 2-10 (P12), then pool/fog/roof, a
pass over 1-6 and up, then a pass-rate loop (N runs per level) to define "perfect".

## Gap to the real game

Do not point a trained policy at a live game yet (P4). Needed first: per-cell
actions, calibration against the real game, and a state reader. By version:

| version | state | input | note |
|---|---|---|---|
| PC original (Windows) | process memory | mouse | `yych00/pvz_rl` already does this |
| PvZ2 (Android) | screenshots | adb via `shared/adb.mjs` | most work is vision |
| own web build | direct | direct | easiest, not the real game |

## Open work

1. A real fixed-formation scripted baseline (P2).
2. Per-cell action space.
3. Faster simulator (650 steps/s now).
