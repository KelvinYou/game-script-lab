# Initial G pitfalls

### P1: the optimiser leaned on the walls

- **Symptom:** a 7:48 lap with the car against a wall for about 1500 physics steps.
- **Root cause:** a wall touch costs little speed and the score was lap time only; the driver also never drifts.
- **Fix:** open. `beam.mjs` includes drift and is 25 s faster, but still rides the walls; a higher
  `wallCost` halves the contact and costs about 13 s.
- **Enforced by:** [note] `eval` records `wallHits` beside the time.

### P2: a vm sandbox made the simulator many times slower

- **Symptom:** a 3 km beam search took 26 minutes.
- **Root cause:** every `Math` lookup inside a vm context goes through the slow global path.
- **Fix:** bind the globals to locals when loading `physics.js`.
- **Enforced by:** [code] `loadGame` in `sim.mjs`.

### P3: Node could not fetch behind the office TLS proxy

- **Symptom:** `SELF_SIGNED_CERT_IN_CHAIN` when the browser driver re-fetched the game bundle from Node.
- **Fix:** download with `curl` and serve the local copy; certificate checks stay on.
- **Enforced by:** [code] `get` in `run.mjs`.

### P4: zsh passed one string instead of four arguments

- **Symptom:** ten searches ended at once with "beam search did not finish".
- **Root cause:** `$cfg` is not word-split in zsh, so the width was `NaN`.
- **Fix:** `${=cfg}` in the launch loop.
- **Enforced by:** [note] pass the four numbers separately.
