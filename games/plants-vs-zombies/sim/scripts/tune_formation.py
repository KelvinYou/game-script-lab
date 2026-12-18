"""Random-search the FormationPolicy knobs, then report held-out results.

usage: python scripts/tune_formation.py [--trials 40] [--episodes 30] [--difficulty normal]
Tuning seeds (1000+) and held-out seeds (0-99) do not overlap.
"""
from __future__ import annotations

import argparse
import json
import random
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from pvz_env.baselines import FormationParams, FormationPolicy  # noqa: E402
from pvz_env.env import PvZEnv  # noqa: E402


def evaluate(params: FormationParams, seeds, difficulty):
    policy = FormationPolicy(params)
    env = PvZEnv(seed=0, difficulty=difficulty)
    wins, steps, rewards = 0, [], []
    for seed in seeds:
        env.reset(seed=seed)
        done, total, n = False, 0.0, 0
        while not done:
            _, r, term, trunc, info = env.step(policy.act(env, env.get_action_mask()))
            total += r
            n += 1
            done = term or trunc
        wins += int(info["snapshot"]["win"])
        steps.append(n)
        rewards.append(total)
    return wins / len(seeds), float(np.mean(steps)), float(np.mean(rewards))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--trials", type=int, default=40)
    ap.add_argument("--episodes", type=int, default=30)
    ap.add_argument("--difficulty", default="normal")
    ap.add_argument("--out", default="logs/formation_best.json")
    args = ap.parse_args()

    rng = random.Random(0)
    tune_seeds = range(1000, 1000 + args.episodes)
    best = None
    for i in range(args.trials):
        p = FormationParams(
            sunflowers_first=rng.randint(0, 6),
            sunflower_cap=rng.randint(2, 12),
            panic_x=rng.choice([1.5, 2.0, 3.0, 4.0, 5.0, 6.0]),
        )
        win, steps, reward = evaluate(p, tune_seeds, args.difficulty)
        print(f"{i:>3} {p} win={win:.0%} steps={steps:.0f} reward={reward:.1f}", flush=True)
        key = (win, steps)
        if best is None or key > best[0]:
            best = (key, p)

    p = best[1]
    win, steps, reward = evaluate(p, range(100), args.difficulty)
    print(f"\nBEST {p}\nheld-out 100 ep {args.difficulty}: win={win:.0%} steps={steps:.0f} reward={reward:.1f}")
    Path(args.out).parent.mkdir(exist_ok=True)
    Path(args.out).write_text(json.dumps({"params": p.__dict__, "win": win, "steps": steps, "reward": reward}))


if __name__ == "__main__":
    main()
