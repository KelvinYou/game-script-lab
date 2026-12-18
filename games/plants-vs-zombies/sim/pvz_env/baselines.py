"""Rule-based baselines that read the simulator state directly (not the observation vector).

FormationPolicy is the honest "script" to beat: sunflowers first, then one peashooter
per lane, wall-nuts when a lane is about to break. Its three knobs are tuned by
scripts/tune_formation.py, so "the agent beats the script" means "beats a tuned script".
"""
from __future__ import annotations

from dataclasses import dataclass

from . import config

NOOP, COLLECT = 0, 1
ECON, DEFEND, PANIC = 2, 2 + config.LANES, 2 + 2 * config.LANES


@dataclass(frozen=True)
class FormationParams:
    sunflowers_first: int = 3  # sunflowers to plant before any peashooter
    sunflower_cap: int = 8  # never plant more than this many
    panic_x: float = 3.0  # a zombie nearer than this column triggers a wall-nut/emergency shooter


class FormationPolicy:
    def __init__(self, params: FormationParams | None = None):
        self.p = params or FormationParams()

    def act(self, env, mask) -> int:
        sim = env.unwrapped.sim
        zs = sim.zombies
        lanes = range(config.LANES)
        sunflowers = [0] * config.LANES
        shooters = [0] * config.LANES
        for lane in lanes:
            for plant in sim.grid[lane]:
                if plant is None:
                    continue
                if plant.kind == "sunflower":
                    sunflowers[lane] += 1
                elif plant.kind == "peashooter":
                    shooters[lane] += 1
        nearest = {lane: min((z.x for z in zs if z.lane == lane), default=99.0) for lane in lanes}
        total_sf = sum(sunflowers)

        if mask[COLLECT] and sim.loose_sun:
            return COLLECT
        # emergency: a zombie is close and the lane has no shooter yet, or is about to break
        for lane in sorted(lanes, key=lambda l: nearest[l]):
            if nearest[lane] < self.p.panic_x and mask[PANIC + lane]:
                return PANIC + lane
        # opening: sunflowers first
        if total_sf < self.p.sunflowers_first:
            lane = min((l for l in lanes if mask[ECON + l]), key=lambda l: sunflowers[l], default=None)
            if lane is not None:
                return ECON + lane
        # one shooter in every lane that has zombies, busiest lane first
        wanting = [l for l in lanes if mask[DEFEND + l] and shooters[l] == 0 and nearest[l] < 99.0]
        if wanting:
            return DEFEND + min(wanting, key=lambda l: nearest[l])
        # more economy, then shooters everywhere
        if total_sf < self.p.sunflower_cap:
            lane = min((l for l in lanes if mask[ECON + l]), key=lambda l: sunflowers[l], default=None)
            if lane is not None and sim.state.sun >= 50:
                return ECON + lane
        stacking = [l for l in lanes if mask[DEFEND + l]]
        if stacking:
            return DEFEND + min(stacking, key=lambda l: shooters[l])
        return NOOP
