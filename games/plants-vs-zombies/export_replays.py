"""Export PvZ sim episodes as JSON replays for the web viewer.

usage: export_replays.py REPO_DIR OUT_JSON SEED NAME=POLICY[:MODEL_ZIP] ...
POLICY: random | maskable
"""
import json
import sys

import numpy as np

repo, out, seed = sys.argv[1], sys.argv[2], int(sys.argv[3])
specs = sys.argv[4:]
sys.path.insert(0, repo)

from sb3_contrib import MaskablePPO  # noqa: E402

from pvz_env import config  # noqa: E402
from pvz_env.env import PvZEnv  # noqa: E402


def frame(info, reward):
    s = info["snapshot"]
    return {
        "t": s["step"],
        "sun": s["sun"],
        "cd": s["cooldowns"],
        "mow": [int(m) for m in s["mowers"]],
        "p": [[p["kind"][0], p["lane"], p["col"], round(p["hp"], 1)] for p in s["plants"]],
        "z": [[z["id"], z["kind"][0], z["lane"], round(z["x"], 3), round(z["hp"], 1)] for z in s["zombies"]],
        "s": [[x["lane"], round(x["x"], 2), x["amount"]] for x in s["loose_sun"]],
        "a": info.get("action_name", ""),
        "r": round(reward, 3),
    }


def run(policy, model_path):
    env = PvZEnv(seed=seed, difficulty="normal")
    model = MaskablePPO.load(model_path) if policy == "maskable" else None
    obs, info = env.reset(seed=seed)
    frames = [frame({"snapshot": env.sim.snapshot()}, 0.0)]
    total, done = 0.0, False
    while not done:
        if model:
            a, _ = model.predict(obs, deterministic=True, action_masks=env.get_action_mask())
        else:
            a = env.action_space.sample()
        obs, r, term, trunc, info = env.step(int(a))
        total += r
        done = term or trunc
        frames.append(frame(info, r))
    snap = info["snapshot"]
    return {"frames": frames, "reward": round(total, 2), "win": bool(snap["win"]), "steps": len(frames) - 1}


runs = []
for spec in specs:
    name, rest = spec.split("=", 1)
    policy, _, model_path = rest.partition(":")
    r = run(policy, model_path or None)
    r["name"] = name
    runs.append(r)
    print(name, "steps", r["steps"], "reward", r["reward"], "win", r["win"])

meta = {
    "lanes": config.LANES,
    "cols": config.COLS,
    "dt": config.SIM_DT,
    "episode_steps": config.EPISODE_STEPS,
    "house_x": config.HOUSE_X,
    "plants": {k: {"cost": v.cost, "hp": v.hp, "cooldown": v.cooldown} for k, v in config.PLANTS.items()},
    "zombies": {k: {"hp": v.hp} for k, v in config.ZOMBIES.items()},
    "seed": seed,
}
with open(out, "w") as f:
    json.dump({"meta": meta, "runs": runs}, f, separators=(",", ":"))
