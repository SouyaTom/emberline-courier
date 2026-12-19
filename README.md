# emberline-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/SouyaTom/emberline-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/SouyaTom/emberline-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Emberline Courier** — one little mail plane, one alpine valley of lit villages, and the last light of the day.

Fly the dusk sortie: take off into the ember light, thread six ring gates up the valley, skim three beacon lights low and slow, drop the parcel on the painted meadow target, then bring her home and land before dark. Throttle discipline, stall speed, wind gusts, thermals, fuel burn and airframe damage all count toward the score.

![Chase view over the valley](screenshots/1-cover.jpg)

## Run it

The game is static files with no build step and no network requests. Serve the `game/` folder with any static server, or open `game/index.html` in a desktop browser:

```sh
cd game && python3 -m http.server 8080
# then open http://localhost:8080
```

Hand-in program (copies `game/` and `screenshots/` out and writes the dossier):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Controls

| Input | Action |
| --- | --- |
| Mouse / WASD / arrows | Pitch and roll |
| Shift / Ctrl (or mouse wheel) | Throttle |
| C | Chase / cockpit camera |
| G | Landing gear |
| F | Flaps |
| Space | Drop the parcel |
| B | Wheel brakes |
| 1 / 2 / 3 | Idle / cruise / full throttle |
| P | Pause |
| R | Restart the sortie |

## Layout

- `game/index.html` — page, HUD and cockpit overlay
- `game/src/world.js` — terrain, river, villages, runway, ring course
- `game/src/render.js` — WebGL renderer, dusk sky and fog
- `game/src/aircraft.js` — the mail plane model
- `game/src/physics.js` — flight model: thrust, drag, stall, fuel, damage
- `game/src/missions.js` — the five-leg sortie and scoring
- `game/src/hud.js` — compass tape, gauges, warnings
- `game/src/audio.js` — procedural engine, wind and chimes
- `main.ts` — hand-in program; `vendor/makefun-game.ts` — dossier library
- `screenshots/` — renders of the game (cover first)

---

<sub>Entered on [make.fun](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · Make the best flight game</sub>
