import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, fbm2, mulberry32 } from '../utils/noise.js';
import {
  canvasTexture,
  drawSpacedText,
  makeAsphaltTextures,
  makeCheckeredDecal,
  makeHazardTexture,
  makeTextDecal,
} from '../utils/textures.js';

// ── Track layout constants ───────────────────────────────────────────────────

export const RACE_CONFIG = {
  laps: 3,
  gridCount: 8,
  // P2 on the grid: the player lines up beside the pole sitter and chases them
  // down, with no slower AI car directly ahead in the same lane at lights out.
  playerGridSlot: 1,
  halfWidth: 8.4,
  barrierOffset: 11.3,
  gridSpacing: 7,
  gridStartS: 14,
};

// The Smash Zone sits 2.2 km from the launch line. A fully tuned Aventador SVJ
// on its second nitrous bottle reaches 300 mph around the 1.8 km mark and
// arrives at the wall still on the boost, at ~302-303 mph. Arrive late (or
// waste the bottle early) and the limiter has already pulled you back to the
// 272 mph non-nitrous top speed — no 300 mph club and no crash sequence.
export const SPEED_RUN = {
  z: 3200,
  halfWidth: 11,
  startX: -5500,
  endWallX: -3300,
  roadStartX: -5660,
  roadEndX: -3180,
};

const CIRCUIT_CONTROL = [
  [0, 0],
  [0, 210],
  [28, 315],
  [108, 380],
  [215, 392],
  [310, 356],
  [382, 288],
  [420, 196],
  [478, 128],
  [560, 72],
  [625, -28],
  [636, -148],
  [592, -255],
  [500, -334],
  [375, -376],
  [245, -370],
  [140, -320],
  [50, -245],
  // A dead-straight launch corridor: the grid sits on the vertical section
  // below, the start line is at (0, 0), and the first braking zone is 200 m
  // after the line. Cars on the grid therefore have yaw 0 and need no steering
  // correction at lights out.
  [0, -170],
  [0, -80],
];

// ── Small texture helpers (kept local to the race environment) ───────────────

function makeStripeTexture(colorA = '#e9e5dc', colorB = '#cf3a2c') {
  return canvasTexture(
    64,
    64,
    (ctx, W, H) => {
      ctx.fillStyle = colorA;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = colorB;
      ctx.fillRect(W / 2, 0, W / 2, H);
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(0, 0, 3, H);
      ctx.fillRect(W / 2 - 1, 0, 2, H);
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(0, 0, W, H * 0.16);
    },
    { repeatX: 1, repeatY: 1, wrap: true }
  );
}

function makeGrassTexture(renderer) {
  const tex = canvasTexture(
    256,
    256,
    (ctx, W, H) => {
      const img = ctx.createImageData(W, H);
      const rand = mulberry32(0x6a55);
      for (let y = 0; y < H; y += 1) {
        for (let x = 0; x < W; x += 1) {
          const i = (y * W + x) * 4;
          const n = fbm2(x * 0.025, y * 0.025, 4);
          const grain = (rand() - 0.5) * 26;
          const v = 62 + n * 42 + grain;
          img.data[i] = clamp(v * 0.72, 0, 255);
          img.data[i + 1] = clamp(v * 0.86, 0, 255);
          img.data[i + 2] = clamp(v * 0.5, 0, 255);
          img.data[i + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
    },
    { repeatX: 1, repeatY: 1, wrap: true, anisotropy: Math.min(renderer.capabilities.getMaxAnisotropy(), 8) }
  );
  return tex;
}

function makeRaceSign(title, subtitle, options = {}) {
  const {
    width = 1536,
    height = 300,
    titleSize = 155,
    subSize = 36,
    accent = '#ffb257',
    bg = '#090a0b',
    checkered = false,
  } = options;
  return canvasTexture(
    width,
    height,
    (ctx, W, H) => {
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);
      const sheen = ctx.createLinearGradient(0, 0, W, H);
      sheen.addColorStop(0, 'rgba(255,255,255,0.08)');
      sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
      sheen.addColorStop(1, 'rgba(255,130,60,0.14)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.lineWidth = 5;
      ctx.strokeRect(5, 5, W - 10, H - 10);
      drawSpacedText(ctx, title, W / 2, H * 0.56, {
        font: `900 ${titleSize}px "Barlow Condensed"`,
        color: '#f5f2eb',
        align: 'center',
        spacing: titleSize * 0.06,
        shadow: { color: 'rgba(0,0,0,0.45)', blur: 16, y: 6 },
      });
      drawSpacedText(ctx, subtitle, W / 2, H * 0.83, {
        font: `600 ${subSize}px "Inter"`,
        color: accent,
        align: 'center',
        spacing: 5,
      });
      if (checkered) {
        for (const side of [0, 1]) {
          const ox = side === 0 ? 26 : W - 124;
          for (let r = 0; r < 4; r += 1) {
            for (let c = 0; c < 4; c += 1) {
              ctx.fillStyle = (r + c) % 2 === 0 ? '#f4f1e9' : 'rgba(244,241,233,0.12)';
              ctx.fillRect(ox + c * 24, H - 92 + r * 20, 24, 20);
            }
          }
        }
      }
    },
    { wrap: false }
  );
}

function signMaterial(texture, emissive = 0.55) {
  return new THREE.MeshStandardMaterial({
    map: texture,
    emissiveMap: texture,
    emissive: 0xffffff,
    emissiveIntensity: emissive,
    roughness: 0.5,
    metalness: 0.15,
    envMapIntensity: 0.65,
  });
}

function roundedGeo(w, h, d, r = 0.04) {
  return new THREE.BoxGeometry(w, h, d);
}

// ── Track math ────────────────────────────────────────────────────────────────

function buildTrack() {
  const control = CIRCUIT_CONTROL.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(control, true, 'centripetal', 0.5);
  const count = 720;
  const points = curve.getSpacedPoints(count);
  const length = curve.getLength();
  const step = length / count;
  const samples = [];

  for (let i = 0; i < count; i += 1) {
    const p = points[i];
    const prev = points[(i - 1 + count) % count];
    const next = points[(i + 1) % count];
    let tx = next.x - prev.x;
    let tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    samples.push({
      x: p.x,
      z: p.z,
      tx,
      tz,
      rx: tz,
      rz: -tx,
      yaw: Math.atan2(tx, tz),
    });
  }

  const sampleIndexAt = (s) => {
    const wrapS = ((s % length) + length) % length;
    const u = wrapS / step;
    const i0 = Math.floor(u) % count;
    const i1 = (i0 + 1) % count;
    return { wrapS, f: u - Math.floor(u), i0, i1 };
  };

  const pointAt = (s, lateral = 0, out = {}) => {
    const { wrapS, f, i0, i1 } = sampleIndexAt(s);
    const a = samples[i0];
    const b = samples[i1];
    let tx = a.tx + (b.tx - a.tx) * f;
    let tz = a.tz + (b.tz - a.tz) * f;
    const len = Math.hypot(tx, tz) || 1;
    tx /= len;
    tz /= len;
    const rx = tz;
    const rz = -tx;
    out.x = a.x + (b.x - a.x) * f + rx * lateral;
    out.z = a.z + (b.z - a.z) * f + rz * lateral;
    out.tx = tx;
    out.tz = tz;
    out.rx = rx;
    out.rz = rz;
    out.yaw = Math.atan2(tx, tz);
    out.s = wrapS;
    return out;
  };

  const project = (x, z) => {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < count; i += 1) {
      const dx = x - samples[i].x;
      const dz = z - samples[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD) {
        bestD = d2;
        best = i;
      }
    }
    const s = samples[best];
    const dx = x - s.x;
    const dz = z - s.z;
    const along = dx * s.tx + dz * s.tz;
    const lateral = dx * s.rx + dz * s.rz;
    return {
      s: (((best * step + along) % length) + length) % length,
      lateral,
      dist: Math.abs(lateral),
      index: best,
      yaw: s.yaw,
    };
  };

  // Safe corner speed for an AI driver with ~11 m/s² of lateral grip.
  const cornerSpeed = new Array(count).fill(120);
  for (let i = 0; i < count; i += 1) {
    const k = 2;
    const a = samples[(i - k + count) % count];
    const b = samples[(i + k) % count];
    const cross = a.tx * b.tz - a.tz * b.tx;
    const dot = a.tx * b.tx + a.tz * b.tz;
    const angle = Math.abs(Math.atan2(cross, dot));
    const ds = 2 * k * step;
    const curvature = angle / ds;
    cornerSpeed[i] = curvature > 1e-5 ? clamp(Math.sqrt(11.2 / curvature), 14, 120) : 120;
  }
  // A little smoothing makes AI corner entries progressive rather than digital.
  for (let pass = 0; pass < 2; pass += 1) {
    for (let i = 0; i < count; i += 1) {
      const next = cornerSpeed[(i + 1) % count];
      cornerSpeed[i] = Math.min(cornerSpeed[i], next + 0.35);
    }
  }

  return {
    curve,
    length,
    step,
    count,
    halfWidth: RACE_CONFIG.halfWidth,
    samples,
    pointAt,
    project,
    cornerSpeed,
    gridSlot(slot) {
      // Grid is behind the start line (slot 0 = pole). Cars cross the line just
      // after lights out; the race manager ignores that first crossing for lap
      // counting and then requires checkpoints on every subsequent one.
      const s = (((length - 8 - slot * RACE_CONFIG.gridSpacing) % length) + length) % length;
      const lateral = slot % 2 === 0 ? -3.1 : 3.1;
      return { s, lateral };
    },
  };
}

// ── RaceScene ─────────────────────────────────────────────────────────────────

export class RaceScene {
  constructor(renderer, mainSky) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.name = 'Race environment';

    this.track = buildTrack();
    this.speed = { ...SPEED_RUN };

    this.buildAtmosphere(mainSky);
    this.buildGround();
    this.buildCircuit();
    this.buildSpeedway();
    this.buildScenery();

    this.raceWorld = {
      bounds: { minX: -5000, maxX: 5000, minZ: -5000, maxZ: 6000 },
      colliders: [],
    };
    this.speedWorld = {
      bounds: {
        minX: SPEED_RUN.startX - 60,
        maxX: SPEED_RUN.endWallX,
        minZ: SPEED_RUN.z - SPEED_RUN.halfWidth,
        maxZ: SPEED_RUN.z + SPEED_RUN.halfWidth,
      },
      colliders: [],
    };
  }

  // ── Atmosphere ──────────────────────────────────────────────────────────────

  buildAtmosphere(mainSky) {
    const scene = this.scene;
    scene.background = mainSky.skyTexture;
    scene.backgroundIntensity = 0.95;
    scene.environment = mainSky.envTarget.texture;
    scene.environmentIntensity = 1.0;
    scene.fog = new THREE.FogExp2(0xd4b08e, 0.00058);

    this.sunDirection = new THREE.Vector3(-0.58, 0.3, -0.76).normalize();
    this.hemi = new THREE.HemisphereLight(0x9abde6, 0x584838, 1.0);
    scene.add(this.hemi);

    const sun = new THREE.DirectionalLight(0xffbc82, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 20;
    sun.shadow.camera.far = 520;
    sun.shadow.camera.left = -92;
    sun.shadow.camera.right = 92;
    sun.shadow.camera.top = 92;
    sun.shadow.camera.bottom = -92;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.055;
    sun.shadow.radius = 2.0;
    scene.add(sun);
    scene.add(sun.target);
    this.sun = sun;

    const fill = new THREE.DirectionalLight(0xffd4b2, 2.25);
    fill.position.set(115, 66, 150);
    fill.target.position.set(0, 1, 0);
    scene.add(fill);
    scene.add(fill.target);
    this.fill = fill;

    this.updateSun(new THREE.Vector3(0, 0, 0));
  }

  updateSun(focus) {
    if (!this.sun) return;
    const fx = focus.x;
    const fz = focus.z;
    this.sun.position.set(
      fx + this.sunDirection.x * 230,
      230 * this.sunDirection.y,
      fz + this.sunDirection.z * 230
    );
    this.sun.target.position.set(fx, 0, fz);
    this.sun.target.updateMatrixWorld();
  }

  // ── Geometry helpers ────────────────────────────────────────────────────────

  /**
   * Build a ribbon following the circuit. Offsets are signed lateral positions;
   * yA / yB are heights for each edge. u runs along the track (metres / tile),
   * v across the ribbon.
   */
  ribbon(offsetA, offsetB, yA, yB, tile = 8, laneWidthBoost = 0) {
    const track = this.track;
    const N = track.count;
    const positions = [];
    const uvs = [];
    const indices = [];
    const pA = {};
    const pB = {};

    for (let i = 0; i <= N; i += 1) {
      const idx = i % N;
      const s = i * track.step;
      track.pointAt(s, offsetA, pA);
      track.pointAt(s, offsetB, pB);
      positions.push(pA.x, yA, pA.z, pB.x, yB, pB.z);
      const u = s / tile;
      uvs.push(u, 0, u, 1);
      if (i < N) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Vertical ribbon (barriers). */
  barrierRibbon(offset, y0, y1, tile = 4.2) {
    const track = this.track;
    const N = track.count;
    const positions = [];
    const uvs = [];
    const indices = [];
    const p = {};

    for (let i = 0; i <= N; i += 1) {
      const idx = i % N;
      const s = i * track.step;
      track.pointAt(s, offset, p);
      positions.push(p.x, y0, p.z, p.x, y1, p.z);
      const u = s / tile;
      uvs.push(u, 0, u, 1);
      if (i < N) {
        const a = i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  addBox(parent, w, h, d, x, y, z, material, castShadow = true) {
    const mesh = new THREE.Mesh(roundedGeo(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }

  addSignPlane(parent, texture, width, height, x, y, z, rotationY, emissive = 0.6) {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), signMaterial(texture, emissive));
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }

  // ── Ground ──────────────────────────────────────────────────────────────────

  buildGround() {
    const grass = makeGrassTexture(this.renderer);
    grass.repeat.set(260, 260);
    const mat = new THREE.MeshStandardMaterial({
      map: grass,
      color: 0x93936f,
      roughness: 1,
      metalness: 0,
      envMapIntensity: 0.25,
    });
    const geo = new THREE.PlaneGeometry(15000, 15000, 1, 1);
    geo.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(geo, mat);
    ground.position.set(-100, -0.06, 900);
    ground.receiveShadow = true;
    this.scene.add(ground);
    this.ground = ground;
  }

  // ── Circuit visuals ─────────────────────────────────────────────────────────

  buildCircuit() {
    const group = new THREE.Group();
    group.name = 'Alpine Loop circuit';
    this.scene.add(group);
    this.circuitGroup = group;

    const track = this.track;
    const hw = track.halfWidth;
    const barrierOff = RACE_CONFIG.barrierOffset;

    // Asphalt surface / bump.
    const asphalt = makeAsphaltTextures(this.renderer, 512);
    asphalt.map.repeat.set(1, 1);
    asphalt.bumpMap.repeat.set(1, 1);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.42,
      side: THREE.FrontSide,
    });
    const road = new THREE.Mesh(this.ribbon(-hw, hw, 0.025, 0.025, 9), roadMat);
    road.receiveShadow = true;
    road.name = 'Alpine Loop asphalt';
    group.add(road);
    this.circuitRoad = road;

    // Tokens/lines.
    const paintMat = new THREE.MeshStandardMaterial({
      color: 0xeae7df,
      roughness: 0.82,
      metalness: 0.02,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const lineOffsets = [-(hw - 0.32), hw - 0.32];
    for (const off of lineOffsets) {
      const line = new THREE.Mesh(this.ribbon(off - 0.09, off + 0.09, 0.04, 0.04, 5), paintMat);
      line.receiveShadow = true;
      group.add(line);
    }

    // Red / white kerbs.
    const stripe = makeStripeTexture('#ece8df', '#cf372b');
    const kerbMat = new THREE.MeshStandardMaterial({
      map: stripe,
      roughness: 0.62,
      metalness: 0.04,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (const side of [-1, 1]) {
      const a = side * (hw + 0.1);
      const b = side * (hw + 1.25);
      const kerb = new THREE.Mesh(this.ribbon(a, b, 0.065, 0.1, 3.0), kerbMat);
      kerb.receiveShadow = true;
      group.add(kerb);
    }

    // Barriers on both sides.
    const barrierMat = new THREE.MeshStandardMaterial({
      map: stripe,
      roughness: 0.64,
      metalness: 0.08,
      side: THREE.DoubleSide,
    });
    for (const side of [-1, 1]) {
      const barrier = new THREE.Mesh(this.barrierRibbon(side * barrierOff, 0.05, 0.95, 4.2), barrierMat);
      barrier.receiveShadow = true;
      group.add(barrier);
      // Dark top rail to catch the eye at speed.
      const topRail = new THREE.Mesh(
        this.ribbon(side * (barrierOff + 0.06), side * (barrierOff - 0.06), 0.99, 0.99, 18),
        new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5, metalness: 0.6, side: THREE.DoubleSide })
      );
      group.add(topRail);
    }

    // Checkered start / finish line at s = 0.
    const checkerTex = makeCheckeredDecal(18, 2);
    const checkerMat = new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.82,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    const startLine = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 2.1), checkerMat);
    startLine.rotation.x = -Math.PI / 2;
    const p0 = track.pointAt(0, 0);
    startLine.position.set(p0.x, 0.045, p0.z);
    startLine.rotation.z = -p0.yaw;
    startLine.receiveShadow = true;
    group.add(startLine);

    // Grid boxes just after the line (cars start ahead of P1's line).
    for (let slot = 0; slot < RACE_CONFIG.gridCount; slot += 1) {
      const grid = track.gridSlot(slot);
      const gp = track.pointAt(grid.s, grid.lateral);
      const mark = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 0.22), paintMat);
      mark.rotation.x = -Math.PI / 2;
      mark.position.set(gp.x, 0.05, gp.z);
      mark.rotation.z = -gp.yaw;
      mark.receiveShadow = true;
      group.add(mark);
    }

    // Distance boards.
    for (const meters of [300, 600, 900]) {
      const s = track.length - meters;
      const p = track.pointAt(s, -(hw + 3.0));
      const post = this.addBox(group, 0.12, 2.1, 0.12, p.x, 1.05, p.z, new THREE.MeshStandardMaterial({ color: 0x191c1f, metalness: 0.6, roughness: 0.5 }));
      const texture = makeTextDecal(`${meters} M`, {
        width: 512,
        height: 128,
        color: '#1c1206',
        bg: '#ffb257',
        font: '800 96px "Barlow Condensed"',
        spacing: 4,
        border: 'rgba(20,14,8,0.45)',
      });
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(1.25, 0.32),
        new THREE.MeshStandardMaterial({ map: texture, roughness: 0.5, metalness: 0.1, emissiveMap: texture, emissive: 0xffffff, emissiveIntensity: 0.25 })
      );
      sign.position.set(p.x - p.rx * 0.1, 2.35, p.z - p.rz * 0.1);
      sign.rotation.y = p.yaw + Math.PI / 2;
      sign.lookAt(sign.position.x - 600, 2.35, sign.position.z);
      group.add(sign);
      post.rotation.y = p.yaw;
    }

    // Start gantry.
    this.buildCircuitGantry(group);
  }

  buildCircuitGantry(group) {
    const track = this.track;
    const gantry = new THREE.Group();
    gantry.name = 'Alpine Loop start gantry';
    const p = track.pointAt(0, 0);
    gantry.position.set(p.x, 0, p.z);
    gantry.rotation.y = p.yaw;
    group.add(gantry);

    const dark = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.46, metalness: 0.78, envMapIntensity: 0.8 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9fa5ab, roughness: 0.4, metalness: 0.88 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x7e7972, roughness: 0.95, metalness: 0.0 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffb257, emissive: 0xff8a36, emissiveIntensity: 2.8, roughness: 0.4 });

    const beamY = 7.0;
    for (const side of [-1, 1]) {
      this.addBox(gantry, 0.72, beamY, 0.8, side * (RACE_CONFIG.halfWidth + 3.4), beamY / 2, 0, dark);
      this.addBox(gantry, 1.15, 0.36, 1.15, side * (RACE_CONFIG.halfWidth + 3.4), 0.18, 0, concrete);
      this.addBox(gantry, 0.075, 5.0, 0.085, side * (RACE_CONFIG.halfWidth + 3.0), 3.1, -0.42, amber, false);
    }
    this.addBox(gantry, (RACE_CONFIG.halfWidth + 3.9) * 2, 0.56, 0.75, 0, beamY + 0.16, 0, dark);
    for (const x of [-7.5, -4.5, 0, 4.5, 7.5]) {
      const brace = this.addBox(gantry, 0.11, 1.8, 0.11, x, beamY + 0.12, 0, steel);
      brace.rotation.z = x === 0 ? 0.32 : -0.32;
    }

    const signTex = makeRaceSign('ALPINE LOOP', 'APEX CIRCUIT  ·  3 LAPS  ·  8-CAR GRID', {
      width: 1536,
      height: 280,
      titleSize: 148,
      subSize: 31,
      checkered: true,
    });
    this.addBox(gantry, 14.6, 2.5, 0.28, 0, beamY + 1.75, 0.08, dark);
    this.addSignPlane(gantry, signTex, 14.2, 2.35, 0, beamY + 1.75, -0.12, Math.PI, 0.66);

    // Five start-light pods under the beam.
    this.startLights = [];
    for (let i = 0; i < 5; i += 1) {
      const x = -2.4 + i * 1.2;
      this.addBox(gantry, 0.54, 0.8, 0.36, x, beamY - 0.6, -0.2, dark);
      const material = new THREE.MeshStandardMaterial({
        color: 0x1c0705,
        emissive: 0x1c0705,
        emissiveIntensity: 0.35,
        roughness: 0.4,
      });
      this.startLights.push(material);
      for (const dy of [-0.18, 0.18]) {
        const circle = new THREE.Mesh(new THREE.CircleGeometry(0.11, 20), material);
        circle.position.set(x, beamY - 0.6 + dy, -0.386);
        circle.rotation.y = Math.PI;
        circle.castShadow = false;
        gantry.add(circle);
      }
    }
    this.setStartLights(-1);
  }

  /** count = 0..5 red lights, 6 = green / go, -1 = off. */
  setStartLights(count) {
    if (!this.startLights) return;
    this.startLights.forEach((material, index) => {
      if (count === 6 || count === 'go') {
        material.color.setHex(0x0d2a14);
        material.emissive.setHex(0x28ff69);
        material.emissiveIntensity = 3.2;
      } else if (count >= 0 && index < count) {
        material.color.setHex(0x2a0805);
        material.emissive.setHex(0xff2a16);
        material.emissiveIntensity = 3.0;
      } else {
        material.color.setHex(0x1c0705);
        material.emissive.setHex(0x1c0705);
        material.emissiveIntensity = 0.35;
      }
    });
  }

  // ── Speedway visuals ────────────────────────────────────────────────────────

  buildSpeedway() {
    const { z, halfWidth: hw, startX, endWallX, roadStartX, roadEndX } = SPEED_RUN;
    const group = new THREE.Group();
    group.name = 'Apex Speedway';
    this.scene.add(group);
    this.speedGroup = group;
    const length = roadEndX - roadStartX;
    const centerX = (roadStartX + roadEndX) / 2;

    const asphalt = makeAsphaltTextures(this.renderer, 512);
    asphalt.map.repeat.set(length / 9, (hw * 2) / 9);
    asphalt.bumpMap.repeat.set(length / 9, (hw * 2) / 9);
    const roadMat = new THREE.MeshStandardMaterial({
      map: asphalt.map,
      bumpMap: asphalt.bumpMap,
      bumpScale: 0.055,
      roughness: 0.86,
      metalness: 0.06,
      envMapIntensity: 0.42,
    });
    const roadGeo = new THREE.PlaneGeometry(length, hw * 2 + 2.4);
    roadGeo.rotateX(-Math.PI / 2);
    const road = new THREE.Mesh(roadGeo, roadMat);
    road.position.set(centerX, 0.025, z);
    road.receiveShadow = true;
    group.add(road);

    const paintMat = new THREE.MeshStandardMaterial({
      color: 0xeae7df,
      roughness: 0.82,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(length, 0.2), paintMat);
      line.rotation.x = -Math.PI / 2;
      line.position.set(centerX, 0.04, z + side * (hw - 0.35));
      line.receiveShadow = true;
      group.add(line);
    }

    const stripe = makeStripeTexture('#ece8df', '#cf372b');
    const barrierMat = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.64, metalness: 0.08, side: THREE.DoubleSide });
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x6f6b63, roughness: 0.93, metalness: 0.02 });
    for (const side of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.PlaneGeometry(length, 1.08), barrierMat);
      wall.position.set(centerX, 0.54, z + side * (hw + 0.55));
      wall.rotation.y = side > 0 ? Math.PI : 0;
      wall.receiveShadow = true;
      group.add(wall);
      const wallBack = new THREE.Mesh(new THREE.BoxGeometry(length, 1.08, 0.24), wallMat);
      wallBack.position.set(centerX, 0.54, z + side * (hw + 0.68));
      wallBack.receiveShadow = true;
      group.add(wallBack);

      const kerbGeo = new THREE.PlaneGeometry(length, 1.1);
      kerbGeo.rotateX(-Math.PI / 2);
      const kerbTex = stripe.clone();
      kerbTex.needsUpdate = true;
      kerbTex.repeat.set(length / 3, 1);
      const kerb = new THREE.Mesh(kerbGeo, new THREE.MeshStandardMaterial({
        map: kerbTex,
        roughness: 0.64,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }));
      kerb.position.set(centerX, 0.06, z + side * (hw + 0.08));
      group.add(kerb);
    }

    // Start line + launch gantry.
    const checkerTex = makeCheckeredDecal(22, 2);
    const checker = new THREE.Mesh(new THREE.PlaneGeometry(hw * 2, 2.2), new THREE.MeshStandardMaterial({
      map: checkerTex,
      roughness: 0.82,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    }));
    checker.rotation.x = -Math.PI / 2;
    checker.rotation.z = Math.PI / 2;
    checker.position.set(startX + 22, 0.045, z);
    checker.receiveShadow = true;
    group.add(checker);

    const dark = new THREE.MeshStandardMaterial({ color: 0x14181c, roughness: 0.46, metalness: 0.78 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xffb257, emissive: 0xff8a36, emissiveIntensity: 2.7, roughness: 0.4 });
    const signTex = makeRaceSign('APEX SPEEDWAY', 'TOP SPEED RUN  ·  2.2 KM  ·  300 MPH CLUB', {
      width: 1536,
      height: 280,
      titleSize: 150,
      subSize: 30,
      accent: '#ffb257',
      checkered: true,
    });
    const gantryX = startX + 26;
    for (const side of [-1, 1]) {
      this.addBox(group, 0.75, 7.2, 0.8, gantryX, 3.6, z + side * (hw + 3.5), dark);
      this.addBox(group, 0.075, 5.2, 0.085, gantryX - 0.42, 3.1, z + side * (hw + 3.05), amber, false);
    }
    this.addBox(group, 0.8, 0.6, (hw + 4) * 2, gantryX, 7.3, z, dark);
    this.addBox(group, 0.3, 2.55, 15, gantryX - 0.08, 8.85, z, dark);
    this.addSignPlane(group, signTex, 14.6, 2.42, gantryX - 0.26, 8.85, z, -Math.PI / 2, 0.66);

    // Distance markers every 500 m give a sense of just how fast 300 mph is.
    const runLength = endWallX - startX;
    for (let dist = 500; dist <= runLength - 150; dist += 500) {
      const x = startX + dist;
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.0, 0.12), dark);
      p.position.set(x, 1.0, z + hw + 3.6);
      group.add(p);
      const tex = makeTextDecal(`${dist} M`, {
        width: 512,
        height: 128,
        color: '#15110b',
        bg: '#ffb257',
        font: '800 92px "Barlow Condensed"',
        spacing: 4,
        border: 'rgba(20,14,8,0.45)',
      });
      const sign = new THREE.Mesh(
        new THREE.PlaneGeometry(2.2, 0.55),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.25 })
      );
      sign.position.set(x, 2.15, z + hw + 3.5);
      sign.rotation.y = -Math.PI / 2;
      group.add(sign);
    }

    // The smash wall at the end of the runway.
    const hazard = makeHazardTexture();
    hazard.repeat.set(12, 1);
    const hazardWallMat = new THREE.MeshStandardMaterial({ map: hazard, roughness: 0.7, metalness: 0.1 });
    const wallDepth = 1.2;
    const wallWidthZ = 36;
    const wallHeight = 3.2;
    this.addBox(group, wallDepth, wallHeight, wallWidthZ, endWallX + wallDepth / 2, wallHeight / 2, z, hazardWallMat);
    const wallSignTex = makeRaceSign('SMASH ZONE', '300 MPH CLUB  ·  ENGINE TESTED TO DESTRUCTION', {
      width: 1536,
      height: 300,
      titleSize: 160,
      subSize: 31,
      accent: '#ffb257',
    });
    this.addSignPlane(group, wallSignTex, 21, 4.1, endWallX - 0.02, 4.45, z, -Math.PI / 2, 0.55);
    // Support posts behind the sign.
    for (const side of [-1, 1]) {
      this.addBox(group, 0.32, 4.7, 0.32, endWallX + 0.5, 4.4, z + side * 8, dark);
    }
    for (let i = -1; i <= 1; i += 1) {
      const barrier = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 8), hazardWallMat);
      barrier.position.set(endWallX + 0.6, 0.5, z + i * 11.8);
      group.add(barrier);
    }

    // Start side barriers and a small pit wall/Gantry message at the back.
    this.addSignPlane(
      group,
      makeRaceSign('RUNWAY START', 'HOLD THE THROTTLE  ·  HIT NITRO AT 250+', {
        width: 1024,
        height: 220,
        titleSize: 110,
        subSize: 27,
      }),
      10.5,
      2.25,
      roadStartX - 1.2,
      4.2,
      z,
      -Math.PI / 2,
      0.55
    );
  }

  // ── Scenery: mountains, forest, rocks ───────────────────────────────────────

  buildScenery() {
    const group = new THREE.Group();
    group.name = 'Race scenery';
    this.scene.add(group);
    const rand = mulberry32(0xa1be47);

    // Distant low-poly mountain rings for the circuit and the speedway.
    const mountainGeo = new THREE.ConeGeometry(1, 1, 7, 3);
    // Rough up the mountains a little.
    {
      const pos = mountainGeo.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const n = fbm2(x * 1.7 + z * 1.3 + 2.2, y * 2.4 + 4.1, 3);
        pos.setX(i, x * (0.74 + n * 0.7));
        pos.setZ(i, z * (0.74 + n * 0.7));
      }
      mountainGeo.computeVertexNormals();
    }
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x7d7974, roughness: 1, metalness: 0, flatShading: true, envMapIntensity: 0.2 });
    const snowMat = new THREE.MeshStandardMaterial({ color: 0xdde2e8, roughness: 0.95, metalness: 0, flatShading: true, envMapIntensity: 0.25 });
    const mountainCount = 46;
    const rocks = new THREE.InstancedMesh(mountainGeo, rockMat, mountainCount);
    const caps = new THREE.InstancedMesh(mountainGeo, snowMat, mountainCount);
    const dummy = new THREE.Object3D();
    const centers = [
      { x: 180, z: -80, r0: 1350, r1: 2400, count: 32 },
      { x: -700, z: 3500, r0: 1150, r1: 2000, count: 14 },
    ];
    let mi = 0;
    for (const ring of centers) {
      for (let i = 0; i < ring.count && mi < mountainCount; i += 1) {
        const angle = (i / ring.count) * Math.PI * 2 + rand() * 0.14;
        const radius = ring.r0 + rand() * (ring.r1 - ring.r0);
        const height = 220 + rand() * 430;
        const baseR = height * (0.52 + rand() * 0.35);
        const x = ring.x + Math.cos(angle) * radius;
        const zc = ring.z + Math.sin(angle) * radius;
        dummy.position.set(x, height / 2 - 5, zc);
        dummy.rotation.set(0, rand() * Math.PI, 0);
        dummy.scale.set(baseR, height, baseR);
        dummy.updateMatrix();
        rocks.setMatrixAt(mi, dummy.matrix);
        // Caps sit as smaller white cones on the top eighth.
        dummy.position.set(x, height * 0.86, zc);
        dummy.scale.set(baseR * 0.25, height * 0.28, baseR * 0.25);
        dummy.updateMatrix();
        caps.setMatrixAt(mi, dummy.matrix);
        mi += 1;
      }
    }
    rocks.count = mi;
    caps.count = mi;
    rocks.instanceMatrix.needsUpdate = true;
    caps.instanceMatrix.needsUpdate = true;
    rocks.frustumCulled = false;
    caps.frustumCulled = false;
    group.add(rocks, caps);

    // Pine forest + boulders around the Alpine Loop.
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 2.4, 6);
    trunkGeo.translate(0, 1.2, 0);
    const c1 = new THREE.ConeGeometry(1.55, 2.9, 7); c1.translate(0, 3.0, 0);
    const c2 = new THREE.ConeGeometry(1.2, 2.5, 7); c2.translate(0, 4.25, 0);
    const c3 = new THREE.ConeGeometry(0.84, 2.2, 7); c3.translate(0, 5.4, 0);
    const foliageGeo = mergeGeometries([c1, c2, c3], false);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 0.95 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x3e5132, roughness: 0.93 });
    const trees = [];
    const addTree = (x, z, scale) => {
      const proj = this.track.project(x, z);
      if (proj.dist < RACE_CONFIG.barrierOffset + 5) return;
      // keep the speedway clear
      if (Math.abs(x - SPEED_RUN.startX) < 200 && Math.abs(z - SPEED_RUN.z) < 70) return;
      trees.push({ x, z, scale, rot: rand() * Math.PI * 2 });
    };
    // Hand-placed clusters near the circuit + a belt around it.
    for (let i = 0; i < 260; i += 1) {
      const a = rand() * Math.PI * 2;
      const r = 280 + rand() * 430;
      addTree(170 + Math.cos(a) * r * 1.05, -20 + Math.sin(a) * r * 0.9, 0.85 + rand() * 0.9);
    }
    // Trees lining the speedway start / first few hundred metres.
    for (let i = 0; i < 90; i += 1) {
      const x = SPEED_RUN.startX - 120 + rand() * (SPEED_RUN.endWallX - SPEED_RUN.startX + 260);
      const side = rand() > 0.5 ? 1 : -1;
      trees.push({ x, z: SPEED_RUN.z + side * (26 + rand() * 60), scale: 0.8 + rand() * 0.85, rot: rand() * Math.PI * 2 });
    }
    const trunkMesh = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
    const foliageMesh = new THREE.InstancedMesh(foliageGeo, foliageMat, trees.length);
    trunkMesh.castShadow = true;
    foliageMesh.castShadow = true;
    trees.forEach((tree, i) => {
      dummy.position.set(tree.x, 0, tree.z);
      dummy.rotation.set(0, tree.rot, 0);
      dummy.scale.setScalar(tree.scale);
      dummy.updateMatrix();
      trunkMesh.setMatrixAt(i, dummy.matrix);
      foliageMesh.setMatrixAt(i, dummy.matrix);
    });
    trunkMesh.instanceMatrix.needsUpdate = true;
    foliageMesh.instanceMatrix.needsUpdate = true;
    trunkMesh.frustumCulled = false;
    foliageMesh.frustumCulled = false;
    group.add(trunkMesh, foliageMesh);

    // Boulders.
    const rockBase = new THREE.IcosahedronGeometry(1, 1);
    {
      const pos = rockBase.attributes.position;
      for (let i = 0; i < pos.count; i += 1) {
        const s = 0.7 + fbm2(pos.getX(i) * 2.2 + 1.3, pos.getZ(i) * 2.2 - 4.8, 2) * 0.55;
        pos.setXYZ(i, pos.getX(i) * s, pos.getY(i) * s * 0.8, pos.getZ(i) * s);
      }
      rockBase.computeVertexNormals();
    }
    const rockNatureMat = new THREE.MeshStandardMaterial({ color: 0x7a6e61, roughness: 0.95, metalness: 0, flatShading: true });
    const rockCount = 38;
    const boulders = new THREE.InstancedMesh(rockBase, rockNatureMat, rockCount);
    boulders.castShadow = true;
    boulders.receiveShadow = true;
    let placed = 0;
    let guard = 0;
    while (placed < rockCount && guard < 1000) {
      guard += 1;
      const a = rand() * Math.PI * 2;
      const r = 190 + rand() * 430;
      const x = 185 + Math.cos(a) * r * 1.05;
      const z = -35 + Math.sin(a) * r * 0.92;
      const proj = this.track.project(x, z);
      if (proj.dist < RACE_CONFIG.barrierOffset + 6) continue;
      const s = 1.5 + rand() * 5.5;
      dummy.position.set(x, s * 0.28, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(s * (0.9 + rand() * 0.5), s * (0.7 + rand() * 0.5), s * (0.9 + rand() * 0.5));
      dummy.updateMatrix();
      boulders.setMatrixAt(placed, dummy.matrix);
      placed += 1;
    }
    boulders.count = placed;
    boulders.instanceMatrix.needsUpdate = true;
    boulders.frustumCulled = false;
    group.add(boulders);

    // A few big trackside advertising boards for scale.
    for (const [s, side] of [[trackLength(this.track) * 0.33, 1], [trackLength(this.track) * 0.71, -1]]) {
      const p = this.track.pointAt(s, side * (RACE_CONFIG.barrierOffset + 2.4));
      const boardX = p.x;
      const boardZ = p.z;
      const board = this.addBox(group, 0.25, 2.2, 5.0, boardX, 2.3, boardZ, new THREE.MeshStandardMaterial({ color: 0x111315, roughness: 0.5, metalness: 0.5 }));
      board.rotation.y = p.yaw;
      const tex = makeTextDecal('APEX', {
        width: 768,
        height: 256,
        color: '#ffb257',
        bg: '#0c0e10',
        font: 'italic 900 170px "Barlow Condensed"',
        spacing: 6,
        stripes: true,
      });
      const face = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.7), signMaterial(tex, 0.45));
      face.position.set(boardX - p.rx * 0.14, 2.3, boardZ - p.rz * 0.14);
      face.rotation.y = p.yaw - (side > 0 ? Math.PI / 2 : Math.PI / 2);
      group.add(face);
    }
  }

  // ── Public helpers ──────────────────────────────────────────────────────────

  pointAtTrack(s, lateral = 0) {
    return this.track.pointAt(s, lateral);
  }

  placeOnTrack(object, s, lateral = 0, y = 0) {
    const p = this.track.pointAt(s, lateral);
    object.position.set(p.x, y, p.z);
    object.rotation.y = p.yaw;
    return p;
  }
}

function trackLength(track) {
  return track.length;
}
