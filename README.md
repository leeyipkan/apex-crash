# APEX CRASH — Phase 0–6

**Play online:** https://leeyipkan.github.io/apex-crash/

A playable 3D driving game built with **Three.js r188**, vanilla ES modules and **no build step**. The original brief is implemented end to end: a BMW M4 starter car, Start Park, a 100+ car dealership where cars cost money, turbo / twin-turbo / supercharger / nitrous / tyre / suspension / brake upgrades, real races with AI opponents, and a 300 mph crash that breaks the front engine and leaves you with the repair bill. There is no contract or mission system.

No 3D models, textures, music or sound files are downloaded at runtime. The M4, Start Park, dealership, lab, Alpine Loop, Apex Speedway, rocks, trees, sky, UI and engine audio are generated in the browser. The one authored CAD asset is the **BMW M2 Racing** (Sculta-Pipe watertight model, loaded from `assets/models/bmw-m2-racing.glb`).

![Start Park gameplay](test-artifacts/start-park.png)

## Run it

Requirements: Node.js 20+ and a modern WebGL 2 browser (Chrome, Edge or Firefox). A discrete GPU is recommended; the game auto-selects a graphics tier on Intel integrated or software GPUs.

```bash
npm install
npm start
```

Open **http://127.0.0.1:4173**. There is no build step — `npm start` runs a tiny zero-dependency static server.

```powershell
$env:PORT = 4300; npm start
```

```bash
PORT=4300 npm start
```

## Deploy (GitHub Pages)

The live site is served from the `main` branch root of [leeyipkan/apex-crash](https://github.com/leeyipkan/apex-crash) at **https://leeyipkan.github.io/apex-crash/** (`.nojekyll` disables Jekyll processing).

- The import map in `index.html` points at **`vendor/three/`**, a committed copy of only the Three.js r188 build and addon files the game imports, so Pages does not need `node_modules/`. Redeploying is just `git push` — there is no build step.
- All game assets use relative URLs, so the site works from the `/apex-crash/` subpath.
- To re-vendor after upgrading Three.js: `npm run vendor:three` (see `scripts/vendor-three.mjs` and `vendor/three/VENDORED.md`).

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle | `W` / `↑` | Right trigger |
| Brake, then reverse | `S` / `↓` | Left trigger |
| Steer | `A` `D` / `←` `→` | Left stick |
| Handbrake / drift | `Space` | `A` |
| Nitrous boost | `Shift` | Left bumper / L1 |
| Change camera (Chase → Close chase → Bumper) | `C` | `Y` |
| Reset to start bay · recover on track · restart run | `R` | `X` |
| Interact with a marker | `E` | `B` |
| Hide / show HUD | `H` | View / Share |
| Pause / close a panel | `Esc` | Start (pause) |
| Start from the title screen | `Enter` (when no button is focused) or click | — |

On the title screen, drag the scene to orbit the car. Sound, camera and graphics quality can be changed in the pause menu. Pressing `Esc` gives you explicit **Save game** and **Load game** controls in every mode (see Saving below).

## What is in this build

### Phase 0–2 — Foundation, driving and Start Park
- Three.js WebGL renderer with ACES filmic tone mapping, sRGB output, PCF shadows, MSAA, bloom and an OutputPass pipeline.
- Fixed-step arcade-simulation physics (1/120 s) with an 8-speed automatic, drag, lateral grip, handbrake and collision restitution.
- Start Park: the title hero M4, the garage, glass dealership, Performance Lab and race gate; 4 landmark objectives; free repaints; pause toggles for sound, camera and graphics.
- Graphics tiers: **High** (1.0 scale, 4× MSAA, bloom), **Balanced** (0.86, bloom) and **Performance** (0.76, no bloom). Auto-detected on boot and cycleable in Pause.

### Phase 3 — 186-car catalogue, dealership and economy
- **186 cars, 28 brands.** The five headline brands are Toyota, BMW, Ferrari, Lamborghini and Mercedes-AMG; the rest include Porsche, Audi, McLaren, Aston Martin, Koenigsegg, Bugatti, Pagani and more.
- The **BMW M4 Competition** is the starter car and **BMW M2 Racing** is a second free starter (the Sculta GLB). Everything else is bought.
- **House rule:** the **Lamborghini Aventador SVJ** is the fastest stock car at **217 mph / 2.5 s 0–60** and the most expensive showroom car at **$2,150,000**. Every other stock car is capped below it.
- The dealership is a real, scrollable showroom: brand chips (Toyota, BMW, Ferrari, Lamborghini, Mercedes-AMG, Other), search, six sort modes, a detail panel with price and stats, and a **Buy & Drive** flow. Buying deducts the exact price, adds the car to your garage and switches into it immediately. Owned cars get a **Select & Drive** action.
- Each car keeps its own paint and upgrade table.

### Phase 4 — Performance Lab and economics
- Nine parts, three stages each: **Turbo, Twin-turbo, Supercharger, Nitrous, Street tyres, Slick tyres, Bigger tyres, Suspension, Brake kit**.
- Upgrades change real vehicle physics: launch acceleration, top speed, aero/drag-limited ceiling, braking, lateral grip, cornering limit and steering response. Nitrous raises the temporary top-speed and thrust ceilings and adds a rechargeable bottle.
- Parts are priced from a car's value and the next stage; all purchases are bank-checked and saved. Installing a part while the lab is open updates the vehicle immediately.
- Paint, owned cars, money, upgrades and race/crash records persist in `localStorage`.

| Part | Effect per stage (max 3 stages) |
|---|---|
| Turbo | +5% power, +2.5% top speed |
| Twin-turbo | +6.5% power, +3% top speed |
| Supercharger | +5% power, +2% top speed |
| Nitrous | +4% top speed while boosting, more boost thrust, 4/6/8 s bottle, 8 s refill |
| Street tyres | +4% grip, +3% cornering |
| Slick tyres | +8% grip, +6% cornering |
| Bigger tyres | +3% grip, +3% cornering, +1% top speed |
| Suspension | +4% cornering, +4% steering response |
| Brake kit | +7% braking |

**Economy reference:** start with **$2,000,000**. The SVJ's full stage-3 tune reaches **272 mph** off the bottle and **305 mph** advertised on nitrous; in practice a clean 2.2 km run arrives at the Smash Zone at **~303 mph**.

### Phase 5 — Alpine Loop circuit, AI grid and prize money
- **Apex Circuit · Alpine Loop**: a closed ~2.26 km spline circuit with asphalt, kerbs, guardrails, checkered start line, grid markings, a start gantry with working lights, timing distance boards, a minimap and trackside scenery.
- **8-car grid — you start P2** beside the pole sitter, against **7 AI drivers** whose pace scales to your current car. AI follow the racing line, brake for corners using a curvature-based target speed, use two lanes and mild rubber-banding.
- **3 laps.** Time starts at GO. The first line crossing starts lap 1; subsequent laps only count if all seven track checkpoints were collected. Off-road/grass slows the car and reduces grip; the guardrails are soft walls.
- Race HUD: position, lap, race time and best lap, plus a live circuit minimap with all cars.
- Payouts: **1st $500,000 · 2nd $250,000 · 3rd $125,000 · 4th $60,000**, then smaller amounts down to 8th. **Clean-race bonus +$50,000** when you finish with zero contacts. Prize money is paid immediately when you cross the line.
- Results screen shows finishing order, lap times, contacts, payout breakdown, **Race again** and **Return to Start Park**. Pause freezes the race and offers Resume, Restart race and Abandon to Start Park; `R` recovers to the centre of the track with a +3.0 s penalty.

### Phase 6 — Apex Speedway and the 300 mph crash
- **Top Speed Run**: a one-way **2.2 km** runway at Apex Speedway with launch gantry, distance markers, nitrous and a **Smash Zone** wall.
- Arriving at the wall at **300 mph or more** triggers the crash sequence: the physics freezes, the camera enters a slow orbit, the front engine breaks, the chassis crumples, fire/smoke/sparks and 16 painted/metal/glass/tyre debris pieces are thrown, and the engine audio is replaced by a synth boom. On-screen letterbox bars and a "300 MPH CRASH" caption sell the impact.
- After ~4.2 s the **Engine Destroyed** report opens: impact speed, damage list, repair cost, insurance cover, amount paid and bank after repair. Closing it any way — button, X, backdrop or Escape — repairs the car, charges the bill once, restores the chassis, clears fire/debris and returns you to Start Park.
- **Repair bill** = 4.5% of the car's price + $2,500 base + $900 per installed upgrade stage, rounded to the nearest $100, minimum $2,500. Bank balance covers what it can; "insurance" covers any shortfall.
- Hitting the wall **below 300 mph** does not trigger the crash: it ends the run with a best-speed slip, no repair bill, and **Run again** / **Return to Start Park**.
- Nitrous: hold `Shift` to light the bottle (needs at least 20% in the tank), let it burn, release to refill. Holding it again re-lights once the tank passes 20%. The HUD shows a nitro gauge and glows when the bottle is burning.

## Saving

Key: **`apex-crash-save-v1`** (kept for compatibility). Current schema: **version 2**.

Stored fields include money, active car, owned cars, active paint and per-car paints, per-car upgrade levels, camera mode, sound, quality, visited landmarks, best speed, distance, races completed/won, best Alpine lap, top-speed-run best, crashes and total repair spend.

- **Autosave** runs constantly: purchases, upgrades, car/paint changes, landmark visits, race results, crash repairs and `pagehide` / tab hide all write the primary save.
- **v1 → v2 migration** happens on load: old saves gain the starter garage (M4 and M2 Racing) plus whatever car was active, an empty per-car upgrade table, and default race/crash records. The save is written back as v2 on the next save.
- Saves from a future schema are ignored rather than corrupted.
- **Starting-bank top-up:** saves created before the $2,000,000 default have no `starterGrant` marker and are raised to at least **$2,000,000** once when first loaded (higher balances are kept). New saves start at $2,000,000 and keep the marker.

### Manual save and load from the Esc pause menu

Press `Esc` in **any mode** to open the pause menu. A **Manual Save & Load** panel sits between the settings toggles and the Resume button:

- **Save game** writes a separate manual slot under key **`apex-crash-manual-save-v1`**.
  - In **Start Park** it stores the complete career snapshot (money, owned cars, upgrades, paint, records, landmarks, settings) plus your car's current position and heading.
  - In an **Alpine Loop race** it stores that career data **plus a resumable session snapshot**: current lap crossing count, checkpoints collected, race clock, lap times/best lap, collisions, every AI driver's track position/lap/pace state, your car's position, velocity, yaw, steering, gear, RPM, nitrous fuel and surface, plus camera mode.
  - In a **Top Speed Run** it stores the speed-run clock, distance traveled, top speed so far, current run best, and the same full car motion state (including nitro and gear).
  - The panel shows the saved time and kind (Start Park / Race / Speed Run) and enables **Load game**.
- **Load game** restores whatever the slot holds, in place:
  - Park snapshot → back to Start Park at the saved position with the saved car, paint, upgrades, money, cars, records and settings.
  - Race snapshot → rebuilds the Alpine Loop world, puts the car back in the race scene and restores the AI grid/positions, race clock, lap/checkpoint state and HUD. **Resume** continues the same race from that exact moment.
  - Speed-run snapshot → rebuilds the Apex Speedway, restores run distance/time/top speed and the car mid-run; **Resume** continues the run.
  - Loading works from the pause menu of any mode (for example, load a saved race from Start Park, or load a Start Park snapshot while paused in a race). The pause menu stays open on the restored mode and shows "Loaded manual save".
- The primary autosave is rolled back to the manual snapshot after a load, so the restored career and records persist through the next reload. The manual slot itself is never overwritten by autosave.
- Race/speed snapshots are only offered while the session is live (during the countdown or racing). The crash cinematic and final result screens are not mid-session saves; injuries/prizes are handled by their own report/result flows and autosaved records.
- The manual slot survives page reloads and is validated the same way as the primary save; damaged payloads are rejected without tearing down the current session.

## Tests

```bash
npm test
```

runs five hardware-Chromium suites:

1. `tests/smoke.mjs` — title, Start Park entry, driving, camera, pause, all 4 landmarks, save/reload, 1366×768 layouts.
2. `tests/m2racing.mjs` — the Sculta-authored BMW M2 Racing GLB, two-car garage, switching and paint persistence.
3. `tests/phases3-6.mjs` — catalogue invariants (186 cars, SVJ fastest/quickest/priciest, only SVJ can reach 300 fully tuned), dealership filters/search/sort/buy, lab purchase with live physics, **a real full-throttle 2.2 km run that reaches 303 mph and triggers the crash**, repair charge and cleanup, below-300 speed result, race grid/launch/pause/real finish-line crossing/payout/race again, reload persistence and v1→v2 migration.
4. `tests/manual-save.mjs` — Start Park **Save game / Load game**: empty-slot state, snapshot creation, bank/cars/paint/upgrades/position restoration, loading a different car, autosave independence, session controls and manual-slot persistence across a page reload.
5. `tests/manual-race-save.mjs` — mid-session manual saves: exact in-race load (race clock, laps, checkpoints, best lap, AI state, car motion, gear/nitrous), Resume after load, park→race load, full speed-run snapshot save/load, and loading a Start Park snapshot from inside a race pause.

Individual suites: `npm run test:smoke`, `npm run test:m2racing`, `npm run test:phases36`, `npm run test:save`, `npm run test:race-save`. Use hardware-accelerated Chromium (`--ignore-gpu-blocklist --enable-webgl`); software SwiftShader is too slow for real-time gameplay checks. Test screenshots land in `test-artifacts/`.

## Project structure

```
src/
  main.js                     app bootstrap
  core/Game.js                state machine, sessions, purchases, crash/repair orchestration
  core/SaveManager.js         v2 save + v1→v2 migration
  core/Input.js               keyboard/gamepad, nitrous input
  core/AudioManager.js        synth engine, tyre, wind, collision, nitro hiss, crash boom
  ui/UI.js                    all DOM, dealership, lab, race/crash HUD, results
  vehicles/CarCatalog.js      186-car catalogue, PAINTS, SVJ invariant data
  vehicles/Performance.js     shared upgrade defs, costs and derived physics/stats
  vehicles/CarFactory.js      detailed procedural BMW M4
  vehicles/M2RacingFactory.js BMW M2 Racing GLB loader
  vehicles/GenericCarFactory.js procedural cars for the other 184 models + AI
  vehicles/Vehicle.js         fixed-step physics, nitrous, surfaces, collision events
  camera/CameraRig.js         title orbit, chase/close/bumper, speed FOV, crash orbit
  race/RaceScene.js           Alpine Loop + Apex Speedway + scenery
  race/RaceManager.js         AI grid, laps/checkpoints, standings, speed run, payouts
  race/CrashSystem.js         chassis crumple, engine block, debris, fire/smoke/sparks
  world/                      Sky, terrain/rocks, Start Park hub
  utils/                      noise, procedural canvas textures
assets/models/                BMW M2 Racing GLB + source Sculta/Blender files
vendor/three/                 committed Three.js r188 runtime + used addons for GitHub Pages
tests/                        smoke.mjs, m2racing.mjs, phases3-6.mjs, manual-save.mjs, manual-race-save.mjs
```

## Scope and known limits

- This is a single-player browser game. There is no multiplayer, no tuning dyno scene, no licensed liveries/parts branding and no mission/contract system (by design).
- The M4 and M2 Racing are bespoke models. The other **184 cars are procedurally generated from style profiles** (supercar, hypercar, coupe, sedan, hatch, SUV, wagon) and catalogue data, not hand-modelled CAD. They are all drivable, purchasable and tuneable.
- AI drivers are spline-based pace cars rather than full physics vehicles; they do not follow a racing line around you or make overtaking decisions.
- Tyre compound affects grip in physics but is not a separate pit-stop strategy layer.
- The crash trigger is the Apex Speedway Smash Zone at 300+ mph. It is a scripted cinematic layered over the physics, not a full soft-body simulation.
- One save slot. Local leaderboards are the saved best lap / top speed / race record, not online boards.

## Credits

Design, code, procedural vehicles, environment, UI and audio: APEX CRASH project. BMW M2 Racing CAD asset and Sculta-Pipe source workflow: included in `assets/models/`. Built with Three.js r188 and Playwright-core.
