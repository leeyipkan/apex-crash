# Sculta-Pipe race-car recipes (tested)

Copy-paste snippets validated on the BMW M2 Racing project (`assets/models/bmw_m2_racing.sculta`, Sculta 0.5.1). Adjust numbers to the target car's spec sheet.

## 1. Materials / paint wrappers

Macros take a mesh and return a painted mesh. Never use a macro as a pipeline stage (`part | paint_white` fails); call `paint_white(part)` instead.

```sculta
units("mm")
def paint_white(x) = x | mat("alpine_white", color=(0.93, 0.94, 0.93), metallic=0.10, roughness=0.30)
def paint_lb(x) = x | mat("m_light_blue", color=(0.14, 0.46, 0.92), metallic=0.25, roughness=0.30)
def paint_db(x) = x | mat("m_dark_blue", color=(0.035, 0.11, 0.38), metallic=0.30, roughness=0.30)
def paint_red(x) = x | mat("m_red", color=(0.82, 0.06, 0.10), metallic=0.20, roughness=0.32)
def paint_black(x) = x | mat("livery_black", color=(0.03, 0.032, 0.038), metallic=0.35, roughness=0.24)
def paint_carbon(x) = x | mat("carbon", color=(0.035, 0.04, 0.045), metallic=0.25, roughness=0.38)
```

Glass: `mat("race_glass", color=(0.09, 0.13, 0.16), metallic=0.10, roughness=0.06, alpha=0.42, double_sided=true)`.
Lighting: DRL `mat("drl_led", ..., emissive=(0.78, 0.88, 1.0), emissive_strength=2.4)`; tail `mat("tail_led", color=(0.55, 0.02, 0.02), emissive=(1.0, 0.06, 0.05), emissive_strength=2.2)`; rain `emissive_strength=3.0`. Keep the material names the game factory expects: `alpine_white`, `tail_led`, `rain_led`, `drl_led`, `race_glass`, `makrolon`, `headlight_lens`, `carbon`, `forged_black`, `tyre_rubber`, `tyre_yellow`, `m_light_blue`, `m_dark_blue`, `m_red`.

## 2. Body shell, arch cuts and flares

```sculta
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
_AX = 1470
_RX = -1387
_WY = 812
_raw_body = loft(_stations) | rot(0, 90, 0)
_body = _raw_body | cut(cyl(392, 760, segs=64, axis=y), at=[(_AX, _WY, 330), (_AX, -_WY, 330), (_RX, _WY, 330), (_RX, -_WY, 330)])
body = paint_white(_body) | smooth(40) | group("<slug>/body")

# wide flares: arch tube flattened along Y and moved to the body side
def arch_flare(ax, sx) = paint_lb(arc_tube(center=(ax, 0, 330), rx=398, rz=398, start=0, end=180, r=30) | scale(1, 1.35, 1) | move(0, sx, 0))
arch_lip_fl = arch_flare(_AX, 946) | group("<slug>/body/arches")
arch_lip_fr = arch_flare(_AX, -946) | group("<slug>/body/arches")
arch_lip_rl = arch_flare(_RX, 958) | group("<slug>/body/arches")
arch_lip_rr = arch_flare(_RX, -958) | group("<slug>/body/arches")
```

`_specs` is the single source of truth for both the loft and the conformal livery sheets. `_`-prefixed mesh variables are not exported and still usable as targets/inputs.

## 3. Roof, pillars, glazing

```sculta
# roof: rows along x, columns across y
_ys = [-650, -480, -250, 0, 250, 480, 650]
_rr1 = [(360, y, 1322 - 24 * pow(abs(y)/650, 1.55)) for y in _ys]
_rr2 = [(200, y, 1348 - 22 * pow(abs(y)/650, 1.55)) for y in _ys]
_rr3 = [(0, y, 1360 - 20 * pow(abs(y)/650, 1.55)) for y in _ys]
_rr4 = [(-250, y, 1354 - 22 * pow(abs(y)/650, 1.55)) for y in _ys]
_rr5 = [(-600, y, 1318 - 24 * pow(abs(y)/650, 1.55)) for y in _ys]
roof = paint_carbon(sheet([_rr1, _rr2, _rr3, _rr4, _rr5], t=18)) | smooth(40) | group("<slug>/body")

# pillars as tubes; mirror with negative scale (NOT mirror(y))
_ap_l = tube([(1008, 812, 958), (735, 742, 1132), (372, 645, 1308)], r=36)
apillar_l = paint_white(_ap_l) | group("<slug>/body/pillars")
apillar_r = paint_white(_ap_l | scale(1, -1, 1)) | group("<slug>/body/pillars")

# glass: two or more rows of 3D points, thickness in mm
_ws_bot = [(1005, -790, 908), (1005, -530, 960), (1005, -260, 992), (1005, 0, 1000), (1005, 260, 992), (1005, 530, 960), (1005, 790, 908)]
_ws_top = [(355, -630, 1302), (355, -430, 1322), (355, -215, 1334), (355, 0, 1340), (355, 215, 1334), (355, 430, 1322), (355, 630, 1302)]
windshield = paint_glass(sheet([_ws_bot, _ws_top], t=6)) | smooth(40) | group("<slug>/body/glass")
```

Notes: glass `sheet` is watertight; a `t=6` sheet may trigger a `THIN_WALL` lint warning (wall proxy just under 5 mm) but does not fail strict. Elevate to `t=8` if you want lint-clean. A tinted Makrolon quarter window uses the same pattern with `paint_makrolon`.

## 4. Conformal livery sheets (the reliable alternative to `map_surface`)

`map_surface` on a plate projected across fenders/shoulders/arch cut-outs folds the offset shell and trips `self-intersecting surface on result`. Generate livery from the body sections instead: exact surface, watertight, no projection.

```sculta
# Inline the body math in srow (macro budget: 8192 calls). One macro call per row.
def srow(x, zt, zb, w, a0, a1, n=6, sym=1, o=1.004) = [(x, sym * w * (1 - 0.15 * pow(max(0, 0.25 - sin((a0 + (a1 - a0) * i / (n - 1)) * pi / 180)) / 1.25, 1.3) - 0.08 * pow(max(0, sin((a0 + (a1 - a0) * i / (n - 1)) * pi / 180) - 0.25) / 0.75, 1.5)) * ((1 if cos((a0 + (a1 - a0) * i / (n - 1)) * pi / 180) >= 0 else -1) * pow(abs(cos((a0 + (a1 - a0) * i / (n - 1)) * pi / 180)), 0.52)) * o, (zt + zb)/2 + ((zt - zb)/2) * ((1 if sin((a0 + (a1 - a0) * i / (n - 1)) * pi / 180) >= 0 else -1) * pow(abs(sin((a0 + (a1 - a0) * i / (n - 1)) * pi / 180)), 0.52)) * o) for i in range(n)]

def side_sheet(x0, x1, a0, a1, k0, k1, sym=1, n=6, o=1.004) = sheet([srow(x, zt, zb, w, a0 + k0 * (x - x0), a1 + k1 * (x - x0), n, sym, o) for (x, zt, zb, w) in _specs if x >= min(x0, x1) and x <= max(x0, x1)], t=0.8)

def top_sheet(x0, x1, a0, a1, k0, k1, n=9, o=1.004) = sheet([srow(x, zt, zb, w, a0 + k0 * (x - x0), a1 + k1 * (x - x0), n, 1, o) for (x, zt, zb, w) in _specs if x >= min(x0, x1) and x <= max(x0, x1)], t=0.8)

# side: angles around 0 deg. 0 = widest body line, -30 = low, +30 = shoulder
liv_l_door = paint_lb(side_sheet(350, 1000, -30, -2, 0.025, 0.010, 1, 6, 1.004)) | smooth(40) | group("<slug>/livery")
liv_r_door = paint_lb(side_sheet(350, 1000, -30, -2, 0.025, 0.010, -1, 6, 1.004)) | smooth(40) | group("<slug>/livery")

# layer accents with slightly larger o; keep them thinner/closer than mapped text
liv_l_accent = paint_red(side_sheet(500, 750, -8, 10, 0.05, 0.03, 1, 6, 1.0024)) | smooth(40) | group("<slug>/livery")

# hood/trunk: angles around 90 deg. 90 = centreline; 60..84 = left half, 96..124 = right half
liv_hood_l = paint_lb(top_sheet(1080, 1900, 56, 86, 0.012, 0.003, 8, 1.001)) | smooth(40) | group("<slug>/livery")
liv_hood_vent = paint_black(top_sheet(1545, 1900, 66, 84, 0.004, 0.004, 7, 1.003)) | smooth(40) | group("<slug>/livery")
```

- Every x range must contain **at least two** `_specs` stations. Check the list; widen the range if needed.
- Negative ranges (`-1900..-2260`) work only with the `min/max` filter; angles are evaluated relative to the given `x0`.
- Keep side sheets out of the wheel-arch opening regions unless their angles are above the arch; the sheet is generated from the uncut body.
- Layering offsets on a ~950 mm body: `o=1.001` ≈ +1 mm radial, `1.0018` ≈ +1.7 mm, `1.0024` ≈ +2.3 mm, `1.003` ≈ +2.9 mm; `t=0.8` adds ±0.4 mm. Keep mapped number plates (`offset 0.2`, thickness 0.8) away from overlapping layer sheets.
- Front and rear cap faces are planar: put livery there as thin `extrude2d(shape_yz, cap_x + 0.2, cap_x + 1.4, plane="yz")` plates.

## 5. Small mapped decals, lettering, number panels

Works on gentle zones only (doors, flat hood). Use thickness `0.8 mm` plates and `subdivs=2`.

```sculta
def projL(x) = x | map_surface(_body, mode="project", dir=(0, -1, 0), offset=0.2, subdivs=2)
def projR(x) = x | map_surface(_body, mode="project", dir=(0, 1, 0), offset=0.2, subdivs=2)
def plateL(pts) = projL(extrude2d(pts, -0.4, 0.4, plane="xz"))
def plateR(pts) = projR(extrude2d(pts, -0.4, 0.4, plane="xz"))

# text3d lies in XY, height along +Y, extrudes +Z from 0. Rotate to XZ for side use.
def txtSide(s, h, d, xc, zc, off) = text3d(s, height=h, depth=d) | rot(90, 0, 0) | move(xc, 0, zc) | map_surface(_body, mode="project", dir=(0, -1, 0), offset=off, subdivs=2)
num_l = paint_white(txtSide("1", 285, 5, 190, 640, 1.4)) | group("<slug>/livery")
```

`map_surface` projection rules: `dir` is the **outward side** of the target (e.g. `(0,-1,0)` selects the −Y side), not the ray direction. Ray hits preserve X/Z; the plate is placed at `surface + normal*(h + offset)`. If the target has a hole/shoulder where the plate spans, rays miss or hit pocket walls and the shell folds. Keep mapped polygons on one continuous panel (door lower/mid, hood centre, rear roundel area).

## 6. Roundels (multi-material, planar)

```sculta
def roundel_wedge(a0, a1) = extrude2d([(0, 0)] + [(52 * cos((a0 + (a1 - a0) * i / 12) * pi / 180), 52 * sin((a0 + (a1 - a0) * i / 12) * pi / 180)) for i in range(13)], 7, 11)
def roundel_place(m, ry, px, pz) = m | rot(0, ry, 0) | move(px, 0, pz)
_r_black = cyl(70, 4, segs=48, z0=0)
_r_blue = cyl(52, 3, segs=40, z0=4)
_r_w1 = roundel_wedge(90, 180)
_r_w2 = roundel_wedge(270, 360)
roundel_hood_black = paint_black(roundel_place(_r_black, 6, 2085, 842)) | group("<slug>/body/roundels")
roundel_hood_blue = paint_lb(roundel_place(_r_blue, 6, 2085, 842)) | group("<slug>/body/roundels")
roundel_hood_w1 = paint_white(roundel_place(_r_w1, 6, 2085, 842)) | group("<slug>/body/roundels")
roundel_hood_w2 = paint_white(roundel_place(_r_w2, 6, 2085, 842)) | group("<slug>/body/roundels")
```

Orient roundels with `rot(0, slopeAngle, 0)` where the hood/trunk slopes (positive Y rotation tilts the disc normal toward +X/front). Check the render; a few mm off the surface is fine, a visibly floating disc is not.

## 7. Wheels (instanced prototypes, game-ready naming)

```sculta
# local wheel axis = +Z; tyre radius 330, rim 229, half width ~132
_tyre_profile = [(229, -118), (250, -131), (285, -132), (312, -118), (327, -85), (331, -40), (331, 40), (327, 85), (312, 118), (285, 132), (250, 131), (229, 118), (229, -118)]
_tyre = paint_rubber(revolve(_tyre_profile, segs=64)) | smooth(40)
_side_ring = paint_yellow(torus(278, 2.8, segs=64, rings=8) | move(0, 0, 131.5))
_mark1 = paint_yellow(text3d("GOODYEAR", height=31, depth=2.4) | move(0, 282, 131.5))
_mark2 = paint_yellow(text3d("EAGLE", height=31, depth=2.4) | rot(0, 0, 180) | move(0, -282, 131.5))

_rim_barrel = revolve([(205, -127), (229, -127), (229, 127), (205, 127), (205, -127)], segs=64)
_rim_lip_f = torus(231, 9, segs=64, rings=8) | move(0, 0, 121)
_rim_lip_r = torus(231, 9, segs=64, rings=8) | move(0, 0, -121)
_spokes = extrude2d([(50, -16), (210, -9), (210, 9), (50, 16)], 72, 102) | radial(10)
_hub = cyl(72, 36, segs=32, z0=66)
_rim = paint_forged(_rim_barrel | add(_rim_lip_f) | add(_rim_lip_r) | add(_spokes) | add(_hub)) | smooth(40)
_cap = paint_chrome(cyl(32, 10, segs=24, z0=100))
_lugs = paint_chrome(cyl(9, 16, segs=6, z0=100) | move(48, 0, 0) | radial(5))
_disc = paint_steel(cyl(195, 26, segs=48, z0=-22)) | smooth(35)
_disc_hat = paint_dark(cyl(78, 30, segs=32, z0=2))
_caliper = paint_caliper(extrude2d(fillet2d([(-65, 120, 20), (55, 120, 20), (78, 152, 22), (78, 190, 20), (46, 216, 20), (-46, 216, 20), (-78, 190, 20), (-78, 152, 20)], segs=6), -48, 48)) | smooth(35)
_caliper_l = _caliper | rot(0, 0, 180)   # makes caliper land at top on left wheels after rotation

_w_at = [(_AX, _WY, 330), (_AX, -_WY, 330), (_RX, _WY, 330), (_RX, -_WY, 330)]
_w_rot = [(-90, 0, 0), (90, 0, 0), (-90, 0, 0), (90, 0, 0)]
inst(_tyre, at=_w_at, rot=_w_rot, group="<slug>/wheels", name="tyre")
inst(_rim, at=_w_at, rot=_w_rot, group="<slug>/wheels", name="rim")
inst(_caliper_l, at=[(_AX, _WY, 330), (_RX, _WY, 330)], rot=[(-90, 0, 0), (-90, 0, 0)], group="<slug>/wheels", name="caliper_l")
inst(_caliper, at=[(_AX, -_WY, 330), (_RX, -_WY, 330)], rot=[(90, 0, 0), (90, 0, 0)], group="<slug>/wheels", name="caliper_r")
```

Instance names: `tyre_0..3`, `rim_0..3`, `cap_0..3`, `lugs_0..3`, `brake_disc_0..3`, `brake_hat_0..3`, `tyre_ring_0..3`, `tyre_goodyear_0..3`, `tyre_eagle_0..3`; calipers `caliper_l_0..1` (left pair) and `caliper_r_0..1` (right pair). Mapping to wheel index: `caliper_l_0→0`, `caliper_r_0→1`, `caliper_l_1→2`, `caliper_r_1→3`. Keep this if the game extraction regex is used.

Notes: `radial(n)` copies the whole current mesh around Z; place the spoke at +X radius before calling it. `torus(R, r)` lies in XY with axis Z. `pipe(ro, ri, h)` is centred at the origin.

## 8. Front fascia, lights and aero placement

- **Front cap plane:** with `_specs` ending at x=2280, the flat body cap is at x=2280. Put grille frames at `x 2281..2292`, backing `2280.6..2282`, slats `x=2296`; headlight housing `2280.6..2290`, lens `2290..2295`, DRL/projectors around `2296..2298`. Anything behind 2280 is hidden inside the nose.
- **Headlights:** build a dark angular housing `extrude2d(profile_yz, 2280.6, 2290, plane="yz")`, a slightly smaller transparent lens plate, two emissive DRL bars, and 2 projector bezel/lens cylinders (`cyl(r, h, axis=x)`) instanced with `inst`.
- **Kidneys:** `extrude2d(fillet2d([(y,z,r), ...], segs=5), 2281, 2292, plane="yz")`, black; slats as box instances `box(10, width, 14)` at `x=2296`; mirror with `scale(1,-1,1)`.
- **Splitter:** `extrude2d(fillet2d(plan_xy_points, segs=6), 84, 114)` carbon; add support rods `tube([...], r=7)` chrome; end fences in XZ.
- **Wing:** extrude a closed airfoil profile in XZ across Y (`plane="xz"`, `d0=-900,d1=900`), endplates extruded in XZ at `y=900..920` / `-920..-900`, swan-neck uprights as `tube` paths, gurney box at trailing edge. Unique profile points, no repeated first/last point (avoids micro-sliver warning).
- **Valence / caps:** front and rear livery plates in YZ at `cap_x ± 1 mm`; taillight housings extruded in YZ **in front of the rear cap** (more negative than cap x), red bars slightly proud.
- **Tow rings:** `torus(30, 9, segs=28, rings=10) | rot(90, 0, 0) | move(x, y, 300/330)` plus a small stalk box; keep them close to the bumper so overall length stays near spec.
- **Interior roll cage:** union overlapping tubes with `add` for the main hoop/harness bar; separate named parts for door X-bars, A-pillar bars, roof rails and rear stays. Extend tube ends past joints by ~15–25 mm so booleans overlap robustly.

## 9. Interiors and trim quick reference

- Seat: bevelled boxes (`bevel(vertical, 42, segs=3)`) for cushion/bolsters/backrest; backrest tilted `rot(0,-18,0)`; harness as red `tube(...)` paths from harness bar over the shoulders to the cushion.
- Steering wheel: `torus(150, 20, segs=40, rings=12) | rot(0, 60, 0)`; spokes `box(130, 32, 16, at=(96,0,0)) | radial(3) | rot(0,60,0)`; hub cylinder; yellow marker box at local `(-150,0,0)`; column tube to the dash.
- Dashboard: bevelled dark box + suede top + display housing/screen (emissive cyan) placed on the driver side (+Y).
- Pins/fasteners: `_pin = paint_chrome(cyl(24, 8, segs=24, z0=0))`; `_pin_core = paint_dark(cyl(9, 5, segs=16, z0=5))`; `inst` both at the same hood/trunk positions with small slope rotations.
