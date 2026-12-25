"""Synthesise engine, tyre and scrape sound from the driven data, then mux with silent.mp4."""
import json, subprocess, sys, wave
from pathlib import Path
import numpy as np

OUT = Path(__file__).resolve().parents[3] / "output/initial-g/video"
SR = 48000
shots = json.loads((OUT / "shots.json").read_text())
rng = np.random.default_rng(3)
GEARS = [0, 50, 84, 122, 164, 232]  # the game's own shift points, km/h

def noise(n, lo, hi):
    f = np.fft.rfft(rng.standard_normal(n)); fr = np.fft.rfftfreq(n, 1 / SR)
    f[(fr < lo) | (fr > hi)] = 0; x = np.fft.irfft(f, n); return x / (np.abs(x).max() + 1e-9)

def engine(rows, seconds, lead):
    n = int(seconds * SR); at = lead * 120 + np.arange(n) / SR * 120
    col = lambda k: np.interp(at, np.arange(len(rows)), [r[k] for r in rows])
    gear, rev, revs = 1, .5, []
    for r in rows:
        v = float(np.hypot(r[8], r[9])) * 3.6
        if gear < 5 and v > GEARS[gear] * .96: gear += 1
        elif gear > 1 and v < GEARS[gear - 1] * .74: gear -= 1
        rev += (min(1, .12 + .86 * v / GEARS[gear]) - rev) * (1 - np.exp(-14 / 120)); revs.append(rev)
    rpm = 900 + 5900 * np.interp(at, np.arange(len(rows)), revs); ph = 2 * np.pi * np.cumsum(rpm / 60 * 2) / SR
    e = sum(a * np.sin(h * ph + p) for h, a, p in [(.5, .45, 0), (1, 1, .4), (1.5, .35, 1), (2, .6, 2), (3, .35, .7), (4, .22, 1.4), (6, .1, .2)])
    out = .30 * np.tanh(1.5 * e) * (.6 + .4 * col(18)) + .07 * noise(n, 200, 2500)
    slip = np.clip((np.abs(col(9)) - 3) / 10, 0, 1); wob = 2 * np.pi * np.cumsum(880 + 60 * np.sin(np.arange(n) / SR * 23) + 160 * slip) / SR
    out += slip * (.10 * np.sin(wob) + .06 * np.sin(1.51 * wob) + .20 * noise(n, 700, 3200))
    hit = np.convolve((col(11) > 0).astype(float), np.ones(1200) / 1200, "same")
    return out + hit * (.38 * noise(n, 1800, 7500) * (.6 + .4 * np.sin(np.arange(n) / SR * 2 * np.pi * 31)) + .14 * noise(n, 90, 400))

def impact(n):
    t = np.arange(n) / SR
    return .8 * np.sin(2 * np.pi * (48 * t + 5 * (1 - np.exp(-18 * t)))) * np.exp(-6 * t) + .3 * noise(n, 300, 6000) * np.exp(-14 * t)

mix = np.zeros(10 * SR); pos = 0
for s in shots:
    x = engine(s["rows"], s["seconds"], s["lead"]); f = np.minimum(1, np.minimum(np.arange(len(x)), np.arange(len(x))[::-1]) / 480)
    mix[pos:pos + len(x)] += x * f; pos += len(x)
for c in (3.2, 5.2, 7.6):
    i = int(c * SR); n = min(int(1.6 * SR), len(mix) - i); mix[i:i + n] += impact(n) * (1 if c > 7 else .45)
t = np.arange(len(mix) - pos) / SR  # end card: soft chord under the result
mix[pos:] += sum(.075 * np.sin(2 * np.pi * f * t) for f in (220, 277.2, 329.6, 440)) * np.minimum(1, t * 6) * np.exp(-.9 * t)
mix[-4800:] *= np.linspace(1, 0, 4800); mix = np.tanh(mix * 1.1); mix *= .84 / np.abs(mix).max()
with wave.open(str(OUT / "sfx.wav"), "wb") as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix * 32767).astype("<i2").tobytes())
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", OUT / "silent.mp4", "-i", OUT / "sfx.wav", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-ac", "2", "-movflags", "+faststart", OUT / sys.argv[1]], check=True)
