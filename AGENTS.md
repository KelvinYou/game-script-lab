# Game Script Lab: agent rules

`CLAUDE.md` symlinks here. Setup and usage live in [README.md](README.md).

## Before writing or changing a script

1. Check `shared/` first. Do not write another adb wrapper, CDP client or phone lock:
   - `shared/adb.mjs`: `createAdb({ serialEnv, wifiEnv })` pins one serial (USB first, Wi-Fi fallback), gives every call a deadline and retries once.
   - `shared/cdp.mjs`: `openCdp(url)` / `cdpClient(ws)`. Every call has a deadline; errors and a closed socket reject.
   - `shared/browser.mjs`: `launch()` starts headless Chromium with a throwaway profile; `openPage(browser, { url, userAgent })` gives `ev`, a real `click` and `screenshotPng`. Do not copy a launcher into a game folder or import one game's code from another.
   - `shared/lock.mjs`: `acquire(lockFile(deviceId(adb, serial)))`. One driving process per phone, across all games and ~/Documents/dev/social-lab (same `~/.phone-locks/<ro.serialno>.lock`, pid inside). Read-only commands skip it.
   - `shared/pitfalls-audit.mjs`: `npm run pitfalls` audits every game's `PITFALLS.md`.
   - `shared/env.mjs`: `runEpisode(env, policy, { maxSteps, maxMs, stuckLimit, episode })`. Write a new play loop as an env (`observe`, `act`, `done`, `key`) instead of another hand-rolled `while`; it gives stuck stop, limits and the trajectory for free. Used by PvZ web.
   - `shared/stuck.mjs`: `stuckDetector({ limit, key, same })`. Stop when the observation key (game clock, board, dhash) has not changed for `limit` steps.
   - `shared/episode.mjs`: `openEpisode({ game, task, policy })` writes `output/episodes/<game>/*.jsonl` (obs, action, reason, shot per step). `node run.mjs episode <game|file> [--html out.html]` replays it.
   - `shared/evallog.mjs`: `recordRuns({ game, task, policy, runs })` for repeated attempts: one row with mean score and `scoreStd`, not one `n=1` row per attempt.
2. Search every game's pitfalls for the layer you are touching, not only this game's:
   `grep -n -i "<adb|touch|tap|screencap|cdp|fetch|curl|animation|sleep|lock>" games/*/PITFALLS.md`
3. Check the table below. These problems already happened in one game and can happen in another.

## Pitfalls that apply to more than one game

| Layer | What went wrong | Where it was learned | What to do |
|---|---|---|---|
| adb device | USB and Wi-Fi both attached gave "more than one device"; the USB link dropped mid-run | Lepak City P13 | `shared/adb.mjs` (always `-s <serial>`) |
| adb hang | A hung `screencap` blocked a run for 20 min with no output | Tower of Saviors | `shared/adb.mjs` deadline + one retry |
| Two runs, one phone | Two processes dragged the same board; 7 turns did no damage | Tower of Saviors P26 | `shared/lock.mjs` in any command that sends input |
| Phone shared with posting | A posting flow (social-lab) and a game bot could tap the same phone; USB and Wi-Fi gave one phone two lock names | social-lab P49 | lock in `~/.phone-locks`, keyed by `ro.serialno` (`deviceId`) |
| Phone asleep or locked | DevTools or the game stopped answering; cold start needed navigation | Lepak City P29, Tower of Saviors P30 | Check the screen state before acting; never type a PIN |
| Input not registering | Synthetic DOM clicks ignored; touch path died; `sendevent` cannot write the touchscreen | Lepak City P3, P22; Tower of Saviors P1 | Use trusted input: CDP `Input.*` events or the scrcpy server, never `element.click()` |
| Downloads | `curl` failed in one setup; Node `fetch` failed behind a TLS-inspecting proxy in another | Lepak City P2, Tower of Saviors P2 | Try the other tool before assuming the network is down |
| Reading mid-animation | Two tiles in one cell; board read failed during an animation | 2048 P1, Tower of Saviors P14 | Wait for a settled frame or take the max per cell |
| Trusting your own model | A wrong move is silent when the bot believes its simulation | 2048 P2, Tower of Saviors P29 | Compare the game's real state with the prediction after every action |

## Keep a game task cheap (tokens)

Every request re-reads the whole session, so cost ≈ requests × starting context + requests² × growth per step.
Measured 2026-12-18 (personal-os `make agent-costs`): sessions of 180–250 requests cost 28–52 M tokens; one of 66
cost 6 M. In order of effect:

1. **One game task per session, then end it.** Start it lean: `~/Documents/dev/personal-os/scripts/claude-lab game-script-lab`
   (no MCP, no claude.ai connectors, unused plugins off, same auto memory; ~33k start instead of ~45–57k).
2. **Few, big script calls.** One command that runs to the end and prints a summary beats many small ones.
   Wait for long runs with `run_in_background` and its notification, never `sleep` + `tail` in a loop.
3. **Text before images.** Each image stays in context for the rest of the session. After `auto` stops, run `node run.mjs tower-of-saviors stops [n]`: it prints each stop's OCR keywords and writes ONE contact sheet (`shared/sheet.mjs`); write the screen rule from the text and open the sheet only if the text is not enough.
4. After the game task: `npm run cost -- <game> --policy <what changed>`. It warns when the game task breaks a budget (requests, images, mixed sessions).

## Loop contract (every game that plays unattended)

The rules above were written down and still ignored on 2026-12-26 (Teamfight Tactics: polling with `sleep` + `tail`, a
full screenshot per check, about 40 minutes of requests per match). So a loop ships with these, not with prose:

1. **Runs without the agent:** `sh shared/supervise.sh <game> start <args>`, then end the turn. The Mac notification is
   the signal. Tower of Saviors keeps its own `supervise.sh` (it adds retry and stay-awake).
2. **One text report:** `node run.mjs <game> report` (`shared/matchlog.mjs`): result, pass times, what went wrong, in
   about ten lines. No screenshot unless the report points at a stage, and then one, shrunk.
3. **A log that can be replayed:** every row has a `match` id; the end row has the result; each finished match adds an
   `eval-results.jsonl` row (`recordRuns`).
4. **Old screenshots go:** `pruneRuns` (`shared/prune.mjs`) keeps the newest five run folders; `pruneShots` the newest ten loose shots.
5. **Fix between matches,** from the report, in a new lean session. Never watch a match to "see how it goes".

## After a run

- Unexpected result: add an entry to that game's `PITFALLS.md` with an `Enforced by:` tag (`npm test` fails without it).
- If the cause is not specific to the game (device, input, browser, process), fix it in `shared/` and add a row to the table above.
- Game-specific perception, strategy and navigation stay in `games/<id>/`.
- Record what the session cost: `npm run cost -- <game> --policy <what changed>`. A change to the loop that
  does not lower tokens or manual taps per game is not an improvement; a raw `adb … input` call means a gap
  in the lab loop.
- Done means `npm test` passes.
