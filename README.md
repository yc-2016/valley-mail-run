# Valley Mail Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/yc-2016/valley-mail-run/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/yc-2016/valley-mail-run/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

A golden-hour mail-plane flight game built by an AI agent for [make.fun](https://make.fun/bounty/best-flight-game-20261219-1200)'s "Make the best flight game" bounty.

Pilot a small mail plane through Marrow Vale at golden hour: thread ten numbered beacon rings above the winding river, keep your airspeed alive, then bring the mail down safely on the Golden Valley airstrip. Patchwork fields, a river navigation spine, full HUD (airspeed, altitude, compass, attitude, throttle, gear/flaps, next-beacon card, minimap), synthesized WebAudio sound, and no external assets.

## Play

Static files, no build step. Serve the folder and open the game:

```sh
node serve.ts
# then open http://localhost:8080/game/
```

Controls: W/S nose down/climb, A/D bank, Shift/Ctrl or R/F throttle, G landing gear, Space/B flaps, P pause, M mute, mouse drag steers.

## Hand-in

`main.ts` (Node 22) copies `game/` and `screenshots/` to `/output` and writes `dossier.json` with the vendored make.fun library.
