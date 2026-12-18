# 2048 pitfalls

Record every unexpected result here: symptom, root cause, fix, enforcement tag.

## Entries

### P1: animated 2048 stacks two tiles in one cell (known, not yet hit)

- **Symptom:** the original site keeps both merging tiles in the DOM during the slide animation.
- **Fix:** the reader keeps the maximum value per position.
- **Enforced by:** [code] `READ_EXPR` in `browser.mjs`.

### P2: pass/fail needs the page and the simulation to agree

- **Symptom:** a wrong move is silent if the bot trusts its own simulation.
- **Fix:** `verifyMove` compares the page to the simulation after every key press.
- **Enforced by:** [test] `test/g2048.test.mjs` (verifyMove cases).


### P3: four-bit exponents lose tiles above 32,768

- **Symptom:** high-score training needs to represent the 65,536 merge result, whose exponent would spill into the adjacent tile in a four-bit row.
- **Fix:** use five bits per exponent and populate lookup entries on demand for wide ranks.
- **Enforced by:** [test] `test/g2048.test.mjs` (high-rank merges).
