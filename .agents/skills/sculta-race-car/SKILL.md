---
name: sculta-race-car
description: Design, model, validate, export, and integrate detailed watertight race cars with Sculta-Pipe and the Sculta MCP server — from official motorsport specifications and reference images to a multi-part GLB, studio renders, SVG blueprints, conformal livery, steer/spin wheels, and a drivable Three.js car. Use when asked to create or improve any race car, GT, LMDh/prototype, touring car, rally or customer-racer, model car livery/decals, or bring a Sculta vehicle asset into a game.
---

# Sculta Race Car — detailed race-car asset workflow

Use this skill with the `sculta` skill (Sculta-Pipe language, MCP tools, export/render commands). This skill adds the race-car domain workflow: real-world spec capture, a sculpted lofted body, functional sub-assemblies, conformal livery, validation, and optional Three.js integration.

Reference implementation (worked, tested, 229 parts + 99 instances, `WT=ok NM=0 B=0`, 4.61 × 2.07 × 1.39 m):
`assets/models/bmw_m2_racing.sculta` — copy its patterns for production jobs.

---

## 0. Deliverable contract

For a full request, produce:

| Artifact | Path convention | Requirement |
|---|---|---|
| Sculta source | `assets/models/<slug>.sculta` | Parametric, commented, re-runnable |
| GLB | `assets/models/<slug>.glb` | Y-up metres, multi-part scene, PBR materials |
| Studio renders | `assets/renders/<slug>-{quad,iso,front,rear,side,side-alt,top}.png` | 1024–1600 px, all views inspected |
| Vector blueprint | `assets/renders/<slug>-blueprint.svg` | `--draw` with `--scene` |
| Game integration (only if asked) | factory, catalog entry, physics, UI selection, save, test | Drivable and reload-persistent |

If the user asks for the car only, stop after the renders/blueprint. If they ask to "add it to the game", follow `references/threejs-game-integration.md` and extend the project's test suite.

---

## 1. Research and lock the spec before modelling

1. Fetch the official model page and technical-data section (for BMW M Motorsport use the race-cars page and model page). Record **only** authoritative dimensions and figures; mark every estimate as an estimate.
2. Download 2–4 reference photos when reachable (hero three-quarter, front, rear, side). Use `references/race-car-spec-and-checklist.md` as the spec template.
3. Extract at minimum:
   - length incl. splitter, width incl. mirrors, height, wheelbase, weight
   - engine, displacement, power, torque, top speed, gearbox, drivetrain
   - wheel/tyre sizes, brakes, aero options, roof/safety details, livery/racing number
4. Convert to modelling parameters:
   - `units("mm")`, Z-up, ground `z=0`, **X forward (+X nose), Y left (+Y driver side), Z up**, origin near car centre.
   - Length target must include splitter/tow rings; height target is roof (note if a wing exceeds it); mirrors define overall width.
   - Set axle positions from wheelbase: e.g. front `+1470`, rear `-1387` for 2857 mm; wheel radius = tyre diameter/2 (265/660 R18 → r = 330 mm).

Derived physics recipe (for the game catalog) belongs in `references/race-car-spec-and-checklist.md`; always flag estimates in the catalog (`zeroToSixty` etc. are tuning numbers).

---

## 2. Build order (render after every 1–2 stages)

### Stage A — main body shell

Use a parametric `_specs` table of `(x, z_top, z_bottom, half_width)` stations and a superellipse cross-section; loft along the length, rotate `rot(0, 90, 0)`, then cut four wheel-arch pockets with `cyl(..., axis=y)`.

```sculta
units("mm")
def sgnpow(t, e) = (1 if t >= 0 else -1) * pow(abs(t), e)
def body_ws(s) = 1 - 0.15 * pow(max(0, 0.25 - s) / 1.25, 1.3) - 0.08 * pow(max(0, s - 0.25) / 0.75, 1.5)
def body_ring(zt, zb, w, n=32) = [(-((zt + zb)/2 + ((zt - zb)/2) * sgnpow(sin(2*pi*i/n), 0.52)), w * body_ws(sin(2*pi*i/n)) * sgnpow(cos(2*pi*i/n), 0.52)) for i in range(n)]

_specs = [
  (-2290, 780, 250, 878), (-2265, 880, 185, 912), (-2230, 940, 150, 936),
  (-2180, 975, 130, 950), (-2100, 1000, 115, 955), (-2000, 1012, 108, 960),
  (-1880, 1020, 106, 964), (-1750, 1026, 105, 966), (-1600, 1032, 105, 968),
  (-1450, 1035, 105, 970), (-1250, 1032, 105, 962), (-1100, 1028, 105, 954),
  (-900, 1024, 105, 946), (-700, 1020, 105, 940), (-500, 1018, 105, 936),
  (-250, 1016, 105, 934), (0, 1014, 105, 932), (250, 1012, 105, 932),
  (500, 1008, 105, 932), (750, 1005, 105, 934), (850, 1005, 105, 936),
  (950, 1000, 106, 938), (1050, 985, 108, 940), (1150, 950, 109, 942),
  (1300, 900, 110, 948), (1450, 880, 112, 956), (1600, 876, 112, 960),
  (1750, 870, 112, 964), (1900, 865, 113, 965), (2020, 860, 114, 963),
  (2100, 852, 116, 960), (2170, 842, 126, 954), (2220, 825, 142, 940),
  (2255, 800, 168, 918), (2280, 760, 205, 885)
]
_stations = [(xx, body_ring(zt, zb, ww)) for (xx, zt, zb, ww) in _specs]
_raw_body = loft(_stations) | rot(0, 90, 0)
_AX = 1470
_RX = -1387
_WY = 812
_body = _raw_body | cut(cyl(392, 760, segs=64, axis=y), at=[(_AX, _WY, 330), (_AX, -_WY, 330), (_RX, _WY, 330), (_RX, -_WY, 330)])
body = paint_white(_body) | smooth(40) | group("m2racing/body")
```

Rules that keep it looking like a car:
- Keep width high until the bumper corners (flat-ish front/rear faces) rather than tapering the whole way; use ~24–32 stations.
- Use `n=32` ring points and `smooth(40)`; a rounder (larger) exponent makes a bar-of-soap body — 0.52 plus `body_ws` bottom turn-under works.
- Add wide arch flares as shaped `arc_tube` rings (`rx=rz≈398`, `start=0,end=180`, `r=30`, scale Y ≈ 1.35, painted body/livery colour).
- Place front details **proud of the front cap plane** (`x ≥ cap_x + 0.5 mm`); anything behind the cap is hidden. Same at the rear.
- Render side/front/back early; fix proportions before adding small parts.

### Stage B — roof, pillars, glass, greenhouse

- CFRP roof: `sheet` grid of rows along x with 7–9 points across y, thickness ~18 mm; add roof antenna fin.
- Pillars/rails: `tube([...], r=28..48)` in body colour; A/B/C pillars and roof rails.
- Rear quarter windows in Makrolon (slightly more opaque), windshield/rear/side glass as `sheet([bottomRow, topRow], t=6)` with alpha material.
- Fuel filler in the left rear quarter window on customer racers (BMW M2 Racing).
- Add planar interior floor (dark) so the cabin reads as a cockpit through glass.

### Stage C — wheels, brakes, tyres (instance everything)

- Wheel local axis = Z, built around origin; place with `inst(..., at=[(x, y, 330), ...], rot=[(-90,0,0), (90,0,0), ...])`.
- Tyre: closed `revolve` profile (slick, radius 330, width 265, rim radius 229). Add yellow sidewall ring torus + `text3d("GOODYEAR")`/`"EAGLE"` marks.
- Rim: `revolve` barrel, torus lips, 10 spokes (`extrude2d(...) | radial(10)`), hub, center cap, 5 lug nuts (`radial(5)`), disc + hat. Put caliper on a bearing radius ~120–216.
- **Naming contract for the game:** spin nodes `tyre_#`, `tyre_ring_#`, `tyre_goodyear_#`, `tyre_eagle_#`, `rim_#`, `cap_#`, `lugs_#`, `brake_disc_#`, `brake_hat_#`; fixed calipers `caliper_l_#`, `caliper_r_#`. Index order: 0 front-left (+Y), 1 front-right, 2 rear-left, 3 rear-right. `GLB` node names become `name_0..3`; the game integration depends on this.

### Stage D — aero, front/rear identity, interior

Keep part functions separate and name them semantically (`splitter`, `wing_plane`, `wing_endplate_l`, `kidney_l`, `hl_l_housing`, `cage_hoop`, `seat_back`, …), grouped under `"<slug>/body"`, `/<aero>`, `/<front>`, `/<rear>`, `/<interior>`, `/<wheels>`.

- Front: splitter (`fillet2d` plan shape, 84–114 mm thick), support rods, end fences, stacked canards; kidney grille with frames + slat instances; centre/side intakes; angular headlight housing → lens → DRL bars → projector bezels/lenses.
- Rear: swan-neck wing (airfoil profile extrude, endplates with livery accents, gurney), diffuser with 7 fin instances, 4 exhaust tips, taillight housing + angled LED bars, rain light, tow ring.
- Detail: mirrors with stalks/glass, hood vents (black sheet + slat overlays), quick-release pin instances (`inst`), BMW roundels (discs + white quarter wedges), rear `M2` badge text, fuel filler, roof antenna.
- Interior: welded roll cage (`tube` unions for main hoop + harness bar; separate door X-bars, A-pillar bars, roof rails, rear stays), bucket seat (bevelled boxes), red harness tubes, suede steering wheel (torus + 3 radial spokes + yellow top marker + column), dash + glowing displays, console, shifter, fire extinguisher, pedals, rear-view mirror.

### Stage E — livery (see `references/sculta-pipe-recipes.md` for the tested macro)

Do **not** map large livery decals with `map_surface` onto curved fenders/shoulders — it folds and fails strict self-intersection checks near wheel arches. Generate conformal livery **sheets** directly from `_specs`:

```sculta
def srow(x, zt, zb, w, a0, a1, n=6, sym=1, o=1.004) = [ ...sample body_ws + sgnpow at angles a0..a1... ]
def side_sheet(x0, x1, a0, a1, k0, k1, sym=1, n=6, o=1.004) = sheet([srow(...) for (x,zt,zb,w) in _specs if x >= min(x0,x1) and x <= max(x0,x1)], t=0.8)
def top_sheet(...)  # angles around 90 degrees
```

- Side angles are degrees around 0 (widest body line): negative = lower body, positive = upper shoulder. Top angles around 90 (90 = roof/hood centre).
- Layer accents with `o=1.001 / 1.0018 / 1.0024 / 1.003` and thickness `t=0.8`; skip layering if overlapping sheets would cover mapped text/number plates.
- Front/rear livery: thin planar plates just proud of the flat cap faces (`extrude2d(..., plane="yz")`); no projection needed.
- Only use `map_surface(..., subdivs=2)` for small text/number/vent details on gentle zones (doors, flat hood); thickness 0.8 mm plates; text via `text3d | rot(90,0,0) | move(xc,0,zc) | map_surface(...)`. If a projection throws a self-intersection error, move it off the arch/shoulder or replace it with a sheet.
- Livery material names: `m_light_blue`, `m_dark_blue`, `m_red`, `livery_black`, `alpine_white`. Keep these names — the game remaps the white material for paint selection.

---

## 3. Validate and export

```powershell
sculta eval --strict --critique --scene `
  --out assets/models/<slug>.glb `
  --render assets/renders/<slug>-quad.png --view quad --size 1600 `
  --draw assets/renders/<slug>-blueprint.svg `
  assets/models/<slug>.sculta
```

- Must exit `0`; every part must report `WT=ok NM=0 B=0` (strict rolls back otherwise).
- `--critique` may warn `PART_INTERSECTION` for intentional sub-assembly overlaps (tyre/ring, wing/upright, cage unions). Investigate any other warnings; a clean part has no `THIN_WALL`, `FLOATING_SHELL`, or self-intersection.
- Render individual views: `sculta render --scene --out ... --view <iso|right|left|front|back|top> --size 1400 <source>`. **View names are world-axis, not car-relative:** with the car along X, `right`/`left` show the car's front/rear, while `front`/`back` show side profiles; verify each PNG before naming deliverables.
- Check GLB dimensions with `sculta inspect assets/models/<slug>.glb` (bbox in metres, Y-up). Compare length/width/height against the spec table; record measured numbers.
- Optional one-command wrapper: `scripts/validate-race-car.ps1 -Source assets/models/<slug>.sculta -Name <slug>`.

---

## 4. Three.js / game integration (when requested)

Follow `references/threejs-game-integration.md`. Summary:

1. Load the GLB with `GLTFLoader.loadAsync`, add a container group with `modelRoot.rotation.y = -Math.PI/2` (Sculta +X forward → Three.js +Z forward) under `visual`/`chassis` groups.
2. Re-parent wheel meshes by the naming contract into `wheel pivot <key>` (position at wheel centre) → `wheel spin <key>` groups; calipers go on the pivot, not the spin. Use `Object3D.attach()` to preserve world transforms. Return `{ group, visual, chassis, wheels, paintMaterial, setPaint, setBrakes, contactShadow, materials, dimensions, car, source: 'sculta' }` matching the game's procedural car interface.
3. Materials: map by `material.name`; paint target `alpine_white`; brake/rain emissives `tail_led`, `rain_led`; glass alpha materials `race_glass`, `makrolon`, `headlight_lens` → `transparent`, `depthWrite=false`, `DoubleSide`.
4. Add catalog entry + physics, SaveManager per-car paint/carId, Vehicle car injection, Game async car switch, UI car picker/spec sheet, and a Playwright test that switches cars, drives, repaints, reloads, and switches back.
5. Run `npm test` (existing suite) and the new car test; both must pass.

---

## 5. Non-negotiable Sculta-Pipe pitfalls

- **Macros cannot be pipe stages.** `box(...) | red` and `box(...) | paint_carbon` fail with `expected '(', got ...`. Call `paint_carbon(box(...))`, and keep built-in ops (`mat`, `rot`, `move`, `group`, `smooth`, `scale`, `add`, `cut`) as pipe stages.
- **`mirror(y)` returns original + mirror (two shells).** For one mirrored copy use `scale(1, -1, 1)`.
- **`sheet()` needs ≥2 rows**; filter negative x ranges with `min(x0,x1)`/`max(x0,x1)`.
- **Macro call budget is 8192**; do not nest macros per vertex in livery comprehensions — inline the `body_ws`/`sgnpow` math inside `srow`.
- **`map_surface` folds** on high-curvature fenders/shoulders and around arch cut-outs. Use conformal sheets; reserve `map_surface` for flat-ish panels and text with stable shapes.
- **Comprehensions** support `(x, zt, zb, w)` tuple unpacking and list indexing (`_specs[0]`).
- **`pipe()` is centred**; use `revolve` for tyres/rims and `cyl(z0=)` for z-placed cylinders. `torus` lies in XY; rotate for other planes. `text3d` is centred in XY, height along +Y, extrudes +Z.
- **`radial(n)`** copies geometry around the Z axis through the origin; `array(n, step)` copies with a vector step. Use `inst()` for repeated hardware; instance nodes become `name_0..`.
- **GLB dedup:** identical translated parts may share one mesh with a baked first-instance position and relative node translation — don't infer positions from transforms alone; trust the renders and the game's `attach()` placement.
- **Always pass `--scene` / `scene: true`** for multi-part exports and renders.

---

## 6. Finish checklist

- [ ] Body, roof, glass, wheels and stance read correctly in side / front / rear / iso.
- [ ] Front grille, lights, intakes and splitter sit proud of the fascia and are visible.
- [ ] Wing, diffuser, exhaust, tow rings and rain light read from the rear.
- [ ] Livery covers the main surfaces without seams or z-fighting; number and sponsor text legible; both sides.
- [ ] Interior visible through glass: cage, seat, harness, steering wheel, dash display.
- [ ] `WT=ok NM=0 B=0`, strict exit 0, dimensions within tolerance of spec.
- [ ] GLB, renders, blueprint and (if asked) game integration + tests are complete and verified.
