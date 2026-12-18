# 2048 (local web page)

Third experiment, and the first fully headless one. It trains the loop without a
phone: DOM perception, keyboard input, per-move verification and a strategy
evaluation harness.

## Setup

Node 22+ and any Chromium. The runner finds Playwright's cached
`chrome-headless-shell` or Google Chrome; set `GAME_LAB_CHROME` to override.
No npm dependencies: Chromium is driven over raw CDP (`browser.mjs`).

```bash
node run.mjs 2048 play --seed 1                 # one game, expectimax
node run.mjs 2048 eval --seeds 1-10             # compare all strategies
npm test
```

## Train for score

```bash
mkdir -p output/2048
node run.mjs 2048 train --seeds 1-4 --width 384 --verbose \
  --out output/2048/best-replay.json --screenshot output/2048/final-board.png
node run.mjs 2048 replay --file output/2048/best-replay.json
node run.mjs 2048 train --from output/2048/best-replay.json --rewind 5000 \
  --width 1024 --out output/2048/alternate.json
```

Training keeps a beam of candidate boards across the seeded game. It branches
over every legal direction, keeps the best-scoring path to each duplicate board
at the same step, and ranks the beam by the engine's board heuristic. It
selects the run with the highest actual score and verifies every move against
the page, including the position and value of each new tile. The run continues
past the 2048 milestone. Larger beams explore more branches at higher compute cost. Use `--from` and
`--rewind` to retry from an earlier point in a saved run. Set `--diversity N`
to favor retaining at most `N` boards with the same large-tile layout before
filling the remaining beam from the ranked candidates.

The page's Undo button and `Z` step back one move at a time, restoring the
board, score, end-state flags, and spawn generator. Repeating the same move
after undo produces the same tile.

### Best verified run

Seed 196 reached **3,431,484 points** in 104,204 moves with a **131,072** tile,
eight points below its 3,431,492 score ceiling. The initial width-512 beam
with diversity 16 reached 2,893,444 points. Rewinding 4,400 moves and searching
with width 2,048 and diversity 24 produced the record.

### Seed 1 result

Rewinding 1,000 moves from the width-384 run and searching with
`--width 3072 --diversity 64` reached **1,811,792 points** in 59,728 moves,
with a 65,536 tile. Expectimax at depth 3 ended at 45,264 on the same seed.

This seed forces a board sum of 131,070 at move 59,728. Its binary
representation has 16 set bits, so the only way to fit that sum into 16
power-of-two tiles is to have one of each value from 2 through 65,536.
That board has no legal move. For a tile `v`, the potential
`v * log2(v)` increases by exactly the merge score when two equal tiles
combine. The terminal board's potential is 1,966,082 and the seeded spawns
contribute 154,290, giving the ceiling of 1,811,792. At every earlier turn,
merging a multiset of tiles into its binary representation maximizes its
potential, and adding the next spawn cannot reduce that score bound.

## How it works

- `page/index.html` is a self-contained 2048 with the original's DOM classes
  (`tile-<value> tile-position-<col>-<row>`) and a `?seed=` RNG, so every run is
  reproducible. It is deliberately a separate implementation from `engine.mjs`.
- `browser.mjs` perceives only through the DOM and acts only with key events.
- `engine.mjs` simulates moves; after each key press `verifyMove` checks that the
  page equals the simulation plus exactly one new 2/4 tile and the same score gain.
  Mismatches and dropped inputs are logged as incidents.
- `strategy.mjs` has `random`, `corner` (down/left/right/up) and `expectimax`.

## Baseline (seeds 1-10, target 2048, depth 3)

| strategy | reached | max tile (median) | ms/move | incidents |
|---|---|---|---|---|
| expectimax | 10/10 | 2048 | 3 | 0 |
| corner | 0/10 | 128 | 1 | 0 |
| random | 0/10 | 128 | 1 | 0 |

## Vision reader (screenshot -> board)

`vision.mjs` has a model read the board from a PNG through the local `claude` CLI
(print mode, Read tool only, no API key needed). The DOM reader is the ground
truth, so every reading is scored cell by cell.

```bash
node run.mjs 2048 vision-eval --seed 1 --samples 12 --every 80 --models haiku,sonnet --scale 0.4
```

Result (12 boards from one expectimax game, moves 0-880):

| scale | model | exact boards | cells | score text | ms/call | cost / 12 |
|---|---|---|---|---|---|---|
| 1.0 | haiku | 100% | 100% | 100% | 3245 | $0.012 |
| 0.4 | haiku | 100% | 100% | 67% | 3702 | $0.012 |
| 0.4 | sonnet | 100% | 100% | 100% | 4310 | $0.168 |
| 0.25 | haiku | 100% | 100% | 8% | 5340 | $0.013 |
| 0.25 | sonnet | 100% | 100% | 0% | 5757 | $0.184 |

Reading: the tile grid is easy even when heavily downscaled; only the small score
text breaks. Haiku is about 14x cheaper than Sonnet with the same board accuracy,
but 3-5 s per call is roughly 1000x slower than the DOM reader (3 ms/move), so
vision is for verification and unfamiliar UIs, not the hot loop. This page is too
clean to separate the models; harder skins (original colours, mid-animation
frames, noise) are the next test.

## Limits

The page is a local reproduction, not the live site, so it has no animation
delay, ads or network. Next steps that would make it harder: animation timing,
a vision-model reader in place of the DOM reader, and crash-resume by replaying
the seed and move list.
