# Integrating a Sculta race car into a Three.js game

Validated on the APEX CRASH project (Three.js r188, GLTFLoader): `src/vehicles/M2RacingFactory.js`, `src/core/Game.js`, `src/core/SaveManager.js`, `src/vehicles/Vehicle.js`, `src/ui/UI.js`, `tests/m2racing.mjs`.

## 1. Coordinate contract

Sculta source: mm, Z-up, **+X forward**, **+Y left**, ground z=0.

Sculta GLB export: metres, Y-up, glTF `[x, z, -y]` (so Sculta +X forward stays glTF X; Sculta left +Y becomes glTF −Z; up +Z becomes +Y).

Three.js car convention in this game: **+Z forward**, +Y up, steering wheel/left-hand side at +X (existing M4 steering wheel at x=+0.36). Therefore:

```js
const modelRoot = new THREE.Group();
modelRoot.rotation.y = -Math.PI / 2;   // Sculta +X forward → game +Z forward
chassis.add(modelRoot);
modelRoot.add(gltf.scene);
```

After this, a Sculta wheel centre `(x=1470, y=±812, z=330)` mm becomes Three.js `(x=±0.812, y=0.330, z=+1.470)` (front) and `(x=±0.812, y=0.330, z=-1.387)` (rear). The +Y_sculta / left (driver) side lands at **+X** in Three.js, matching the existing LHD interior.

## 2. Factory: `createM2Racing(options)` (copy/adapt `src/vehicles/M2RacingFactory.js`)

```js
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getCar, getPaint } from './CarCatalog.js';

const MODEL_URL = './assets/models/<slug>.glb';
const WHEEL_DEFS = [
  { key: 'fl', x: 0.812, z: 1.47,  front: true,  side: 1,  index: 0 },
  { key: 'fr', x: -0.812, z: 1.47, front: true,  side: -1, index: 1 },
  { key: 'rl', x: 0.812, z: -1.387, front: false, side: 1,  index: 2 },
  { key: 'rr', x: -0.812, z: -1.387, front: false, side: -1, index: 3 },
];
const SPIN_PART = /^(tyre|tyre_ring|tyre_goodyear|tyre_eagle|rim|cap|lugs|brake_disc|brake_hat)_(\d)$/;
const CALIPER_WHEEL = { caliper_l_0: 0, caliper_r_0: 1, caliper_l_1: 2, caliper_r_1: 3 };
```

Steps inside the async factory:

1. `const gltf = await new GLTFLoader().loadAsync(url);`
2. Build `group` → `visual` → `chassis` → `modelRoot` (rotation −π/2) → `gltf.scene`. Add the contact-shadow plane to `group` (not `chassis`).
3. Collect materials **before** re-parenting: traverse meshes, map `material.name → material`. Set glass (`race_glass`, `makrolon`, `headlight_lens`) to `transparent=true`, `depthWrite=false`, `side=THREE.DoubleSide`. Paint target = material `alpine_white`. Brake targets = `tail_led`, `rain_led`.
4. Create four wheel pivots under `visual` at `(x, 0.33, z)`, each with a `spin` child; build the returned `wheels` array matching `{ key, front, side, pivot, spin, spinSign: 1, position, radius: 0.33 }`.
5. `group.updateMatrixWorld(true)` then traverse `gltf.scene`: regex matches spin parts → `wheel.spin.attach(object)`; caliper names → `wheel.pivot.attach(object)` (calipers steer but do not spin). `attach()` preserves world transforms, so the mesh keeps its pose relative to the wheel centre. Update matrices again.
6. Shadows: opaque meshes `castShadow = true`, all `receiveShadow = true`; transparent glass/lens `castShadow = false`.
7. `setPaint(nextId)` updates the `alpine_white` material's `color`, `metalness`, `roughness`, `needsUpdate`; return the paint object. `setBrakes(brakeInput, reverse)` sets `emissiveIntensity` on tail/rain materials (e.g. `1.35 + brakeInput*3.0 + (reverse ? 0.9 : 0)`).
8. Return the shared interface:

```js
return {
  group, visual, chassis, wheels, paintMaterial, paintTargets: [paintMaterial],
  setPaint, setBrakes, contactShadow,
  materials: { paintMaterial, carbonMaterial, blackGloss, glass, drlMaterial, tailMaterial, reverseMaterial, rimMaterial },
  dimensions: { length, width, height, wheelbase },
  car, source: 'sculta',
};
```

`Vehicle.js` uses only `group`, `visual`, `wheels`, `setBrakes`, `setPaint` (via Game), and `dimensions`; `carModel.group` is added to the scene and `setPaint` is called from `Game.selectPaint`.

### Wheel failure checklist

- If wheels vanish or sit at the origin: node names don't match the regex, or `group` wasn't added to a scene before `attach()` (run `group.updateMatrixWorld(true)` first).
- If wheel meshes spin around the wrong centre: pivot positions are wrong — derive wheel centres from the asset (`tyre_#` bounding boxes or your known `_AX/_RX/_WY/_WZ`), not from the instance node translations alone (Sculta GLB dedup may bake a shared protrusion and use relative instance transforms).
- If calipers are missing or spin: mapping regex catches `caliper_*` as spin or the parent selection is wrong (calipers → `pivot`, everything else in the list → `spin`).
- `spinSign: 1` works for both sides after `attach()` because world axle stays +X; if you rebuild wheels from local protos instead, apply the M4 factory's side-based sign/orientation.

## 3. Catalog entry and physics (`src/vehicles/CarCatalog.js`)

Add an entry with the fields the game UI expects:

```js
export const BMW_M2_RACING = {
  id: 'bmw_m2_racing', brand: 'BMW', model: 'M2 Racing', fullName: 'BMW M2 Racing',
  year: 2026, paintDefault: 'alpineWhite',
  blurb: 'Entry for experts. B48 four-cylinder turbo, DMSB/FIA roll cage, CFRP roof.',
  badge: 'M MOTORSPORT · CUSTOMER RACING',
  assetUrl: './assets/models/bmw-m2-racing.glb',
  sourceUrl: './assets/models/bmw_m2_racing.sculta',
  specs: {
    engine: '2.0L Turbo I4 (B48)', powerHp: 313, powerKw: 230, torqueNm: 420,
    displacementCc: 1998, zeroToSixty: 4.4, topSpeedMph: 168, topSpeedKmh: 270,
    weightKg: 1498, drivetrain: 'Rear-wheel drive · mechanical LSD',
    transmission: '7-speed ZF 8HP', lengthMm: 4587, widthMm: 2068,
    heightMm: 1369, wheelbaseMm: 2857,
    wheels: '10x18 forged rims · Goodyear 265/660 R18',
    brakes: 'M Compound discs · motorsport pads',
    safety: 'Welded FIA roll cage · ATL FT3 fuel cell', roof: 'CFRP carbon roof',
  },
  physics: { /* see references/race-car-spec-and-checklist.md §4 */ },
};
export const CARS = { [BMW_M4.id]: BMW_M4, [BMW_M2_RACING.id]: BMW_M2_RACING };
export const DEFAULT_CAR_ID = BMW_M4.id;
export function getCar(carId) { return CARS[carId] || BMW_M4; }
```

Keep the existing car's default paint and fields unchanged so old saves and the existing smoke test keep passing.

## 4. Vehicle injection (`src/vehicles/Vehicle.js`)

Replace the hard-coded car with an option:

```js
this.car = options.car || model.car || BMW_M4;
this.physics = this.car.physics;
```

Everything else (gearbox thresholds, RPM, steering, wheel spin) already reads `this.physics` and `this.model.wheels`. The collision radius/sample offsets are shared and work for cars of similar footprint; adjust only if a much larger vehicle is added.

## 5. Save data (`src/core/SaveManager.js`)

Keep `carId` and one paint per car so switching doesn't lose the other car's finish:

```js
freshSave(): { carId: DEFAULT_CAR_ID, paint: getCar(DEFAULT_CAR_ID).paintDefault, paints: { bmw_m4: 'isleOfManGreen', bmw_m2_racing: 'alpineWhite' }, ... }
load(): validate parsed.carId against CARS; load parsed.paints (only valid PAINTS ids);
        parsed.paint, when valid, overrides the current car's paint (back-compat with old saves);
setPaint(paintId): data.paint = paintId; data.paints[data.carId] = paintId; save();
setCar(carId): validate against CARS; data.carId = carId; data.paint = valid saved paint or car.paintDefault; save();
```

The existing smoke test expects a fresh save to be `carId='bmw_m4'`, `paint='isleOfManGreen'` and to persist `paint` across reload — keep those semantics.

## 6. Game wiring (`src/core/Game.js`)

- Imports: both factories (`createM4`, `createM2Racing`), `getCar`, `CARS`.
- Boot: `this.carData = getCar(this.save.data.carId); this.carModel = await this.createCarModel(this.carData, this.save.data.paint);` Then `new Vehicle(this.carModel, this.park, { spawn: SPAWN, car: this.carData })`. Call `this.ui.setActiveCar(this.carData.id)` before showing title.
- `createCarModel(car, paintId)`: M2 → `await createM2Racing({ paintId, url: car.assetUrl, car })`; others → `createM4({ renderer, paintId, car })`. Set `model.car = car`.
- Garage open passes `carId: this.save.data.carId`.
- `handleUIAction`: `case 'car': if (this.ui.modalKind === 'garage' && dataset.car) this.selectCar(dataset.car);`.
- `async selectCar(carId)`:
  1. validate against `CARS`, ignore if already active or a switch is in flight;
  2. `persistProgress(false)`, choose target paint from `save.data.paints[car.id]` (fallback `car.paintDefault`), show loading toast;
  3. `const model = await this.createCarModel(car, targetPaint)`;
  4. remove old `carModel.group` from scene, install new model, create new `Vehicle` (preserve old `pos`/`yaw` when switching while `previousState === 'playing'`), re-add collision and shift listeners, update `this.vehicle`, `this.cameraRig.vehicle`, `this.cameraRig.chaseYaw`, `this.ui.bindVehicle(...)`;
  5. `save.setCar(car.id)`, `carModel.setPaint(save.data.paint)`, `ui.setActiveCar`, `ui.setTitleSaveInfo`, refresh the open garage modal, toast ready;
  6. catch: keep old car, restore save car, show error toast; finally clear in-flight flag.
- Debug API: expose `selectCar` and add `vehicle` as a **getter** (`get vehicle() { return game.vehicle; }`), `carId`, `carName`, `carSource`, `maxSpeedMph` to `getState()` so tests read the live swapped vehicle rather than a stale boot reference.

## 7. UI (`src/ui/UI.js`, `index.html`, `styles/main.css`)

- Add `setActiveCar(carId)`: update title description, garage button label (`<model> Garage`), HUD car name (`#hud-car-name`), and the title hero specs (`#hero-specs` inner HTML: engine / output / 0–60 / top speed / name tag).
- `openGarage({ paintId, carId, context })`: build a `.car-picker` above the existing `.garage-grid` with a `.car-card` per `CARS` entry (`data-action="car" data-car="<id>"`, `aria-pressed`), dynamic title (`<model> Garage`), spec cards from `car.specs`, and a `.spec-list` with engine/torque/gearbox/drivetrain/dimensions/wheelbase/wheels/brakes/safety/roof. Keep the existing `data-action="paint"` swatches unchanged.
- Add `data-action="car"` handling in `Game.handleUIAction` (modal delegation already forwards any `[data-action]`).
- Add markup ids in `index.html`: `title-desc`, `hero-specs`, `hud-car-name`; append `.car-picker/.car-card/.spec-list` CSS to `styles/main.css`.
- Optional polish: change the title/HUD wording and hero specs for each car; keep the zone prompt labels ("M4 Garage") if existing tests depend on them.

## 8. Test recipe (`tests/m2racing.mjs`)

Model the test on `tests/smoke.mjs`: spawn `server.mjs` on a random port, find a local Chromium via `playwright-core` (bundled path/cache/Chrome/Edge), collect console/page errors, and assert:

1. fresh save = M4 procedural (`carId`, `carSource: 'procedural'`, paint `isleOfManGreen`);
2. open garage from title → 2 `.car-card`s, M4 active;
3. click `.car-card[data-car="bmw_m2_racing"]` → wait carId + `carSource: 'sculta'`, assert name/paint/max speed, active card, spec text ("313", "1,498", "7-speed ZF 8HP", "4,587"), title updates;
4. close modal, title screenshot; inspect model via `page.evaluate`: `source`, `wheels.length === 4`, each wheel `spin.children.length >= 5`, `pivot.children.length >= 2`, dimensions, `paintTargets`, materials present;
5. enter Start Park, throttle W ~2.6 s → speed > 20 mph, forward travel, gear not N, rpm > 1000; `window.__APEX__.vehicle.car.id === 'bmw_m2_racing'` (getter), redline 7200, 7 gears, `spin.rotation.x` moved;
6. paint to `portimaoBlue` → material color blue; screenshot;
7. reload → `carId`, `carName`, `carSource`, `paint` persist;
8. open garage → click M4 card → procedural M4 returns with its own saved paint; close and verify HUD name;
9. no page/console errors.

Run: `npm run test:all` (existing smoke + M2 test). Also verify `npm test` still passes unchanged.

## 9. Practical performance/Gotchas

- The Sculta car is ~355 GLB nodes / 107k faces / 3.1 MB. Expect a modest FPS drop versus the procedural M4; keep shadows on for body/large parts and consider disabling `castShadow` for the dozens of tiny livery/vent meshes if needed.
- GLTFLoader preserves material names; check names in the exported GLB before relying on them. `KHR_materials_emissive_strength` is imported into `emissiveIntensity`.
- Sculta GLB material colors are already linearised; do not re-convert when tinting with `new THREE.Color(paint.color)`.
- If the test browser cannot open WebGL in headless mode, reuse the `--ignore-gpu-blocklist --enable-webgl` args and the Chromium lookup from the smoke test.
- When re-exporting the GLB after model edits, re-run the game tests: the test loads the GLB, so a stale export will fail assertions/screenshots.
