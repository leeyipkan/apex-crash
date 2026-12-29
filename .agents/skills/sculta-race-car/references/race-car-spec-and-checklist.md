# Race-car spec sheet, physics translation and finish checklist

Use one sheet per car. Fill from the manufacturer's official model page / technical-data table; mark estimates with `~` or `est.`.

## 1. Identity and dimensions

| Field | Example: 2026 BMW M2 Racing | Target car |
|---|---|---|
| Base road car / platform | BMW G87 M2 (B48 four-cylinder race conversion) | |
| Class / series | Customer racing entry-level (ADAC 24h Nürburgring, NLS, TC America, 24H Series, Belcar, etc.) | |
| Length incl. splitter (mm) | 4,587 | |
| Width incl. mirrors (mm) | 2,068 | |
| Height (mm) | 1,369 (roof; optional wing may exceed) | |
| Wheelbase (mm) | 2,857 | |
| Weight (kg) | 1,498 | |
| Wheel/tyre | 10×18 forged matte black, Goodyear 265/660 R18, M14 studs | |
| Track target (mm) | ~1,600–1,640 (tyre outer ≈ ±0.94 m) | |
| Tyre radius (mm) | 330 | |
| Axle positions (±, mm) | front +1,470 / rear −1,387 in this project | |
| Paint code / livery | U300 Alpine White III + BMW M Motorsport livery, #1 | |

Modelling coordinate contract: mm, Z-up, X forward (+X nose), Y left (+Y driver), ground z=0, origin near mid-length. Overall bounding box target = length × width × height; mirrors define width; splitter/tow rings define front/rear length. The rendered model can differ by a few mm (wheels, tow ring) — record measured values.

## 2. Powertrain and performance

| Field | Example: BMW M2 Racing |
|---|---|
| Engine | 4-cylinder in-line, BMW B48 base, M TwinPower Turbo |
| Displacement | 1,998 cc |
| Output | 230 kW / 313 hp (power-managed, adjustable regulations) |
| Torque | 420 Nm (official page; one BMW page lists 400 Nm — record both if seen) |
| Top speed | >270 km/h (≈168 mph) |
| Transmission | 7-speed ZF 8HP with BMW M Motorsport software |
| Differential | Mechanical LSD with separate cooling |
| Exhaust | Motorsport system, racing catalytic converter, optional flap muffler |
| Electronics | Adjustable power levels, transport mode, M Traction Control 10 stages, pit limiter, air-conditioning |

## 3. Chassis, aero, safety

| Area | Example details |
|---|---|
| Safety | DMSB-certified welded FIA-compliant roll cage by BMW M Motorsport; Sabelt GT-AM seat; FIA ATL FT3 fuel cell; fire extinguisher |
| Suspension | M Motorsport-specific KW dampers (GT3-based, non-adjustable); adjustable front/rear anti-roll bars |
| Brakes | BMW M Compound discs and calipers (G87); motorsport pads; BMW M Motorsport brake air cooling |
| Wheels/tyres | 10×18 forged rim, Goodyear 265/660 R18, M14 studs/lug nuts |
| Roof | CFRP carbon roof |
| Windows | Rear side windows in Makrolon with tank filler neck |
| Aero | Front splitter synthetic; optional rear wing; optional ballast box; air jack; endurance lights/start-number light |
| Lights | LED headlights; rear fog light for separate rain-light use |
| Interior | Road-car dash adapted for racing, MoTeC C125 optional logger, air-conditioning |

## 4. Physics translation (for the game catalog)

Keep the real figures in `specs` and tune `physics` separately. Baseline used for the M2 Racing (`src/vehicles/CarCatalog.js`):

```js
physics: {
  massKg: 1498,
  wheelbase: 2.857,
  halfLength: 2.295, halfWidth: 0.97,
  maxSpeedMph: 168, maxSpeedMps: 75.08, maxReverseMps: 10.0,
  launchAccel: 7.0,          // M4: 8.6; scale roughly with power/weight and grip
  brakeDecel: 16.5,          // race compound + cooling; M4: 14.5
  handbrakeDecel: 8.0,
  rollingDrag: 0.22, airDrag: 0.000082,
  maxSteerLow: 0.52, maxSteerHigh: 0.048,
  steerRate: 2.9, steerReturnRate: 4.4,
  lateralGrip: 11.4, handbrakeGrip: 1.7, maxLatAccel: 14.2, handbrakeYawBoost: 0.95,
  gears: [ // one entry per gear; last upMph = 999
    { upMph: 32, rpmSpan: 1.0 }, { upMph: 54, rpmSpan: 0.9 }, { upMph: 76, rpmSpan: 0.82 },
    { upMph: 98, rpmSpan: 0.74 }, { upMph: 120, rpmSpan: 0.68 }, { upMph: 143, rpmSpan: 0.62 },
    { upMph: 999, rpmSpan: 0.55 }
  ],
  idleRpm: 950, redlineRpm: 7200, shiftTime: 0.09,
}
```

Rules of thumb:
- `maxSpeedMps = topSpeedKmh / 3.6`; `maxSpeedMph = topSpeedKmh / 1.609344`.
- Fewer gears for a customer racer (7 for ZF 8HP) than a road car (8); spread `upMph` thresholds evenly to top speed.
- Higher `lateralGrip` / `maxLatAccel` / `brakeDecel` for slicks and aero versus a road car; keep `maxSteerHigh` small for high-speed stability.
- `zeroToSixty` in `specs` is a showroom/tuning number if the manufacturer does not publish one — mark it as an estimate in code comments.
- `halfLength`/`halfWidth` should match the model footprint (not including the wing or mirrors for collision sanity).

## 5. Material palette (tested, GLB-friendly)

| Material name | Usage | Suggested values |
|---|---|---|
| `alpine_white` | Body paint base; game re-tints this material | color (0.93,0.94,0.93), metallic 0.10, roughness 0.30 |
| `m_light_blue` / `m_dark_blue` / `m_red` | BMW M livery | (0.14,0.46,0.92) / (0.035,0.11,0.38) / (0.82,0.06,0.10) |
| `livery_black` | Bands, number plate, vents | (0.03,0.032,0.038), metallic 0.35, roughness 0.24 |
| `carbon` | Roof, splitter, skirts, diffuser, wing, endplates, mirror caps/trims | (0.035,0.04,0.045), metallic 0.25, roughness 0.38 |
| `race_glass` / `makrolon` | Windshield/side/rear glass / quarter windows | dark blue-grey, alpha 0.42 / 0.50, roughness 0.06–0.10, double-sided |
| `headlight_lens` | Headlight cover | (0.78,0.84,0.92), alpha 0.35, double-sided |
| `drl_led` | DRLs, projector lenses | emissive (0.78,0.88,1.0), strength 2.4 |
| `tail_led` / `rain_led` | Taillights / rain light | red emissive, strength 2.2 / 3.0 |
| `tyre_rubber` / `tyre_yellow` | Slicks / sidewall markings | (0.035,0.035,0.038) rough 0.88 / (0.95,0.78,0.08) |
| `forged_black` / `brake_steel` / `caliper_blue` | Wheels / rotors / calipers | metallic 0.75–0.88 |
| `satin_chrome` / `black_anodized` / `grille_slat` / `exhaust_ti` | Brightwork, trim, grille slats, exhaust | metallic 0.65–0.92 |
| `interior_dark` / `suede_black` / `seat_fabric` / `cage_white` | Dash/floor, wheel/dash top, seat, roll cage | dark rough 0.86–0.90; cage light metallic |
| `belt_red` / `extinguisher_red` / `dash_display` / `tyre_yellow` | Harness, extinguisher, glowing screens, marker | emissive blue for display |

Rendering hint: the preview renderer is software PBR; white body + dark glass + emissive lights reads well. Dark livery outlines on sheets are minimized by keeping `t=0.8` and layer offsets ≤ ~0.003.

## 6. Part checklist (tick when visible and watertight)

**Body / exterior**
- [ ] Main body loft + wheel arch cut-outs + wide arch flares
- [ ] CFRP roof, roof antenna, A/B/C pillars, roof rails, header bar
- [ ] Windshield, front side windows, rear quarter windows (Makrolon), rear window
- [ ] Fuel filler neck/cap in left rear quarter window (if applicable to the car)
- [ ] Hood vents and quick-release pins (hood + boot); optional ballast box

**Front**
- [ ] Kidney/grille frames + backing + slats
- [ ] Centre intake + slats; side intakes + vertical vanes
- [ ] Headlight housings + lens + DRL bars + projector bezels/lenses (proud of cap)
- [ ] Splitter + support rods + end fences + stacked canards
- [ ] Front tow ring (red) + roundel on hood + badge

**Aero / rear**
- [ ] Swan-neck wing: plane, endplates, endplate livery accents, gurney, uprights, base plates
- [ ] Rear diffuser + 7 fins; exhaust tips + muffler
- [ ] Taillight housings + LED bars; rain light; rear tow ring
- [ ] Rear vents/livery plates; rear roundel; M badge; rear numbering

**Wheels / brakes**
- [ ] 4× tyre + sidewall ring + Goodyear/Eagle marks
- [ ] 4× forged rim (barrel, lips, 10 spokes, hub, cap, 5 lugs)
- [ ] 4× brake disc + hat + 4 calipers (left/right orientation checked in renders)

**Interior**
- [ ] Floor/tub dark plane; roll cage (hoop, harness bar, diagonal, door X-bars, A-pillar bars, roof rails, cross, rear stays)
- [ ] Bucket seat (cushion, bolsters, back, back bolsters), harness tubes
- [ ] Steering wheel, spokes, hub, yellow marker, column
- [ ] Dashboard, dash top, driver display + housing, centre display + housing, console
- [ ] Shifter, fire extinguisher + bracket, pedals, rear-view mirror

**Livery**
- [ ] Side camo/livery sheets on both sides (door, rear quarter, nose, tail, arch tops)
- [ ] Hood + trunk top livery and vents; front/rear cap livery plates
- [ ] Number panels + "1" on both sides; side lettering; sponsor/badge text
- [ ] All livery layers proud, no z-fighting, no coverage of number/text

**Spec / validation**
- [ ] Bbox matches official length/width/height within a reasonable tolerance
- [ ] `WT=ok NM=0 B=0` for every part; strict exit code 0
- [ ] Renders show front, rear, both sides, top, iso and interior through glass
- [ ] GLB exported; blueprint and individual renders saved

## 7. Reference-figure provenance

For the M2 Racing run, the official BMW M page gave 313 hp/230 kW, 420 Nm (and 400 Nm on a secondary page), 1,998 cc, 7-speed ZF 8HP, 4,587 × 2,068 × 1,369 mm, 2,857 mm wheelbase, 1,498 kg, 10×18 forged wheels, 265/660 R18 tyres, CFRP roof, DMSB/FIA roll cage, and optional rear wing. `0–60 mph` (4.4 s) was a tuning estimate for the game catalog. Record such ambiguities in the catalog comments so future agents don't "correct" them blindly.
