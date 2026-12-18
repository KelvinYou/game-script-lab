# Lepak City experiment

The first Game Script Lab experiment targets Lepak City (https://play.mylepakcity.com) on an Android phone. It reads the browser page and rendered scene through Chrome DevTools Protocol (CDP), follows the game's GPS route, and sends gameplay input through CDP or Android Debug Bridge (ADB). This is a game-specific implementation.

Run the commands below from the repository root.

## Setup

1. Connect an Android phone over USB with USB debugging on.
2. Open the game in Chrome on the phone.
3. Run `node run.mjs lepak-city status`. It sets up the adb forward on port 9333 automatically.

If the phone sleeps, the adapter wakes it, taps through the welcome screen and joins a room with Quick join. It never types a PIN: unlock a secure lock screen yourself.

## Commands

| Command | What it does |
|---|---|
| `node run.mjs lepak-city status` | Shows money, stars, HP, the current quest and the on-screen prompts |
| `node run.mjs lepak-city walk [stop] [secs]` | Turns the quest GPS on and walks the route |
| `node run.mjs lepak-city drive [stop] [secs] [thr]` | Turns the quest GPS on and drives the route (you must already be in your car) |
| `node run.mjs lepak-city tap "<text>" [exact]` | Taps a visible button with a real adb tap |
| `node run.mjs lepak-city toasts [n]` | Shows the last in-game messages |
| `node run.mjs lepak-city wake` | Wakes the phone, brings Chrome and the game forward (see P29) |

Every call appends a record to `runlog.jsonl`. If a call prints `⚠ INCIDENT`, follow the process in [PITFALLS.md](PITFALLS.md).


## Device configuration

- `LEPAK_SERIAL`: select one device from `adb devices` when several are connected.
- `LEPAK_WIFI`: optional `<phone-ip>:5555` fallback, after you set up wireless ADB. No device address is built in.
- `tap`, `gps`, `key`, `walk`, `drive`, `grob.mjs` and `roti.mjs` hold the per-phone lock (`shared/lock.mjs`), so they refuse to start while a Tower of Saviors run or another Lepak command is driving the same phone. `status` and `toasts` only read and skip it.
- `LEPAK_KEEPGPS`: keep the current delivery route instead of selecting the quest route.
- `LEPAK_TARGET`: optional game-world `x,z` navigation target.
- `LEPAK_NO_WAKE`: set to `1` to stop the adapter waking the phone and tapping through the welcome screen.

`runlog.jsonl` is written beside the adapter scripts and is ignored by Git.

## Experiment tools

- `npm run summary [runlog.jsonl]`: incidents, HP loss and money per day. Incident detection only exists in later runlog records, so compare days after it was added.
- `npm run pitfalls`: lists how each pitfall is enforced, for every game, and which rules still live only in text. `npm test` fails if an entry has no `Enforced by:` tag.

## Advanced experiments

- `node games/lepak-city/grob.mjs [jobs] [maxKm]`: delivery loop.
- `node games/lepak-city/roti.mjs`: Roti Canai minigame.

These commands operate the connected game. Navigation and driving modules are
invoked by the adapter with a selected CDP WebSocket URL. They are specific to
Lepak City and are not reusable game drivers.
