<p align="center">
  <img src="docs/icon.png" width="140" alt="Jet Lane icon: a red jet-powered car blasting up through a blue sky past gold coins" />
</p>

<h1 align="center">Jet Lane</h1>

<p align="center">
  <b>An endless jet-car runner that plays right inside Snapchat.</b><br />
  Built as a Snapchat <b>Web Lens</b> for the Web Lens Game Challenge.
</p>

<p align="center">
  <b><a href="https://www.snapchat.com/lens/baa1432af68840e8a6a647bcdd6921f0">▶ Play Jet Lane on Snapchat</a></b>
</p>
<p align="center">
  <img src="docs/snapcode.png" width="180" alt="Snapcode for Jet Lane: scan in Snapchat to play" /><br />
  <i>Scan with the Snapchat camera to play.</i>
</p>

<p align="center">
  <img src="docs/preview.gif" width="240" alt="Gameplay: the home screen, a run with ramps, barrel rolls and coins, the crash and game-over card, then unlocking the scooter in the garage" />
  <br /><sub><a href="docs/preview.mp4">Watch the full 31-second gameplay video (MP4, 720×1280)</a></sub>
</p>

## How it plays

Your car drives itself along the road and keeps getting faster. **Hold anywhere** to fire the lift jets underneath and fly; let go to glide down.

- **JET meter:** it drains while you fly and fills up on the road. Gliding tops it up slowly, but only to half a tank, so sooner or later you have to touch down. Green canisters help in mid-air.
- **On the road:** cones, potholes, roadworks and slower traffic. **In the sky:** flapping birds, drones and hot-air balloons. Touch anything and you crash. Arrows on the right edge warn you what's coming.
- **Ramps** launch you into the air, with coins tracing the jump. Every run has one early on.
- **Barrel roll:** double-tap in the air and the vehicle rolls around its long axis, drawn as a real 3D turn. A small pill in the HUD shows what it's worth. Land flat to bank it and raise your multiplier (up to ×6); land in the middle of a roll and you crash; come down too steep and it breaks.
- **Shields:** a rare pickup wraps your vehicle in a soap bubble the shape of the vehicle. It takes one hit, then pops.
- **Score:** distance in metres. Your best goes to the Lens's **Snapchat leaderboard**, and a chequered flag marks it on the road.
- **Pilot cam:** your **Bitmoji** rides along in a cockpit camera. It bounces on a clean landing, shakes on a near miss, sweats when the jets run low, and cheers on a new best.
- **Garage:** spend coins on five original vehicles, each with its own handling and perk. Progress is saved with Snapchat's storage.

| Vehicle | Price | Handling | Perk |
|---|---|---|---|
| **Rosso Jet** | free | Balanced all-rounder | none |
| **Zip Scoot** | 150 | Light, quick to recharge, small tank | Close calls pay +3 coins |
| **Choc Top** | 400 | Slow | Coins ×1.5 |
| **Big Haul** | 800 | Heavy | Starts with a shield and can hold two |
| **Sky Shuttle** | 1,500 | Floats down slowly, huge tank | Coin magnet |

## Screenshots

| Home | How to play | Flying | Barrel roll |
|:---:|:---:|:---:|:---:|
| <img src="docs/screens/01-home.png" width="170" alt="Home screen with PLAY, Garage and Leaderboard over the flying car" /> | <img src="docs/screens/02-how-to-play.png" width="170" alt="How to play, shown over the game on the first PLAY" /> | <img src="docs/screens/03-flying.png" width="170" alt="The car flying on its lift jets, pilot cam top right" /> | <img src="docs/screens/04-barrel-roll.png" width="170" alt="The car mid barrel roll, the roll pill in the HUD" /> |

| Game over | Garage | Zip Scoot | Paused |
|:---:|:---:|:---:|:---:|
| <img src="docs/screens/06-game-over.png" width="170" alt="Game-over card with distance, coins and top multiplier" /> | <img src="docs/screens/07-garage.png" width="170" alt="Garage showing the Rosso Jet and its ratings" /> | <img src="docs/screens/08-garage-locked.png" width="170" alt="The Zip Scoot unlocked in the garage" /> | <img src="docs/screens/05-paused.png" width="170" alt="Pause panel" /> |

## Built with

- **TypeScript + Canvas 2D**, bundled with **Vite**. No game engine. The whole Lens is under 1 MB.
- **Snapchat Web Lens API** (`@snap/web-lens-api`) for the leaderboard, Bitmoji and storage. Every call fails soft, so the game also runs in a plain browser.
- **All art drawn in code:** vehicles, traffic, birds, drones, balloons, the parallax sky, hills and city. The barrel roll extrudes each vehicle's own outline into 3D and lights every face as it turns; the shield bubble is grown from the same outline.
- **All sound synthesized** with Web Audio: jet roar, engine, coins, landings, crashes.

## Develop
```bash
npm install
npm run dev            # visit the network URL on your phone
npm run zip            # builds dist/ and writes jet-lane-weblens.zip (index.html at the zip root)
npm test               # headless end-to-end test of dist/ (add -- --shots to refresh docs/screens)
npm run preview:single # one self-contained HTML file in dist-preview/, for testing outside Snapchat
```
Release vs debug: set `DEBUG` in `src/config.ts`. Release builds (`false`) show players only what Snapchat confirms. Debug builds (`true`) add the build number and every leaderboard and storage step, including Snapchat's raw replies.

URL flags (test builds only: the dev server and the single-file preview):
- `?debug` switches into debug mode.
- `?god` turns off crashing, and `?autopilot` flies the car by itself.
- `?hitbox` draws collision boxes.
- `?seed=N` gives a fixed course.
- `?coins=N` starts with N coins.
- `?fresh` starts as a new player.
- `?carousel` draws Snapchat's Lens-carousel overlay zones, and `?inset=120` simulates a top overlay.

## Vehicle art pipeline
Every vehicle starts as code-drawn art (`src/render/art.ts`). To swap in drawn sprites:

1. Put one side-view image per vehicle on flat magenta `#FF00FF` in `art/source/vehicles/`, named by id: `hero.png`, `scooter.png`, `minibus.png`, `icecream.png`, `lorry.png`. The nose points right and the wheels sit at the bottom of the shape.
2. Run `python3 scripts/build_assets.py` (needs numpy, scipy, pillow). It keys out the magenta (soft edge, no pink fringe) and drops stray specks. It then scales every vehicle to the same pixels per metre, using its length in `src/vehicles.ts`.
3. Optionally, set where the jet flame comes out (or flip the art) in `art/source/vehicles/config.json`.

A vehicle without a sheet keeps its code-drawn art. The barrel roll's roof and underside faces are drawn from each vehicle's paint colours.

## Recording
- `node scripts/record.mjs` records the 720×1280, 30 fps gameplay video and the 8-second Lens preview clip into `art/video/`, and writes `docs/preview.gif`. Run it after `npm run preview:single`.
- `node scripts/make_icon.mjs` renders the 512×512 Lens icon to `art/icon/`.

## Layout
| File | What |
|---|---|
| `src/sim.ts` | The world in metres and seconds: jets, fuel, ramps, barrel roll, landings, collisions, the autopilot |
| `src/spawn.ts` | Lays the course out ahead: road and sky patterns, coins, fuel, difficulty curve |
| `src/render.ts` | Draws the world: car and roll, obstacles, flames, particles, warnings, markers |
| `src/render/scene.ts` | Sky, sun, cloud layers, mountains, city, hills, road and verge |
| `src/render/art.ts` | Code-drawn vehicles, traffic and balloons, pre-rendered per scale |
| `src/render/fx.ts` | Particles, floating text, screen shake |
| `src/render/roll3d.ts` | The barrel roll as a 3D turn of the extruded vehicle |
| `src/render/bubble.ts` | The vehicle-shaped shield bubble |
| `src/vehicles.ts` | The five vehicles: size, handling, price, paint |
| `src/garage.ts` | Garage screen |
| `src/pilotcam.ts` | Bitmoji pilot cam and Ace, the fallback pilot |
| `src/save.ts` | Save format; load once, then save on every change |
| `src/snap.ts` | Web Lens API: storage, leaderboard, Bitmoji (all fail soft) |
| `src/audio.ts` | Synthesized sound |
| `src/main.ts` | Game flow, input, HUD, menus |
| `src/config.ts` | Release / debug switch, build number, URL flags |

## Fonts
**Racing Sans One** (titles, buttons) and **Titillium Web** (UI text and numbers), bundled from npm `@fontsource` (OFL).
