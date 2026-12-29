import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getPaint } from './CarCatalog.js';
import {
  makeCarbonTexture,
  makeContactShadowTexture,
  makeM4BadgeTexture,
  makePlateTexture,
  makeRoundelTexture,
} from '../utils/textures.js';

// Textures are shared between every M4 instance (player car + showroom car).
const textureCache = new WeakMap();

export function getCarTextures(renderer) {
  let cache = textureCache.get(renderer);
  if (!cache) {
    cache = {
      carbon: makeCarbonTexture(renderer),
      roundel: makeRoundelTexture(),
      m4badge: makeM4BadgeTexture(),
      plate: makePlateTexture('APEX · M4'),
      contactShadow: makeContactShadowTexture(),
      carbonAniso: Math.min(renderer.capabilities.getMaxAnisotropy(), 8),
    };
    textureCache.set(renderer, cache);
  }
  return cache;
}

// ─────────────────────────────────────────────────────────────────────────────
// Geometry helpers
// ─────────────────────────────────────────────────────────────────────────────

function loftGeometry(stations, ringFn, options = {}) {
  const { closed = true, caps = true, uRepeat = 1 } = options;
  const rings = stations.map((station) => ringFn(station));
  const cols = rings[0].length;
  const rows = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const point = rings[i][j];
      positions.push(point[0], point[1], stations[i].z);
      uvs.push((j / (cols - (closed ? 1 : 0))) * uRepeat, i / (rows - 1));
    }
  }

  const edgeCols = closed ? cols : cols - 1;
  for (let i = 0; i < rows - 1; i += 1) {
    for (let j = 0; j < edgeCols; j += 1) {
      const j1 = (j + 1) % cols;
      const a = i * cols + j;
      const b = i * cols + j1;
      const c = (i + 1) * cols + j1;
      const d = (i + 1) * cols + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  if (closed && caps) {
    // Back cap (z = min) – reversed winding so it faces −Z.
    const backRing = 0;
    const backCenterIndex = positions.length / 3;
    positions.push(0, (stations[0].bottom + stations[0].top) / 2, stations[0].z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < cols; j += 1) {
      const j1 = (j + 1) % cols;
      indices.push(backCenterIndex, backRing + j1, backRing + j);
    }
    // Front cap (z = max) – CCW from +Z.
    const frontRing = (rows - 1) * cols;
    const frontCenterIndex = positions.length / 3;
    positions.push(0, (stations[rows - 1].bottom + stations[rows - 1].top) / 2, stations[rows - 1].z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < cols; j += 1) {
      const j1 = (j + 1) % cols;
      indices.push(frontCenterIndex, frontRing + j, frontRing + j1);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function bodyRing(station, count = 28, exponent = 0.62) {
  const centerY = (station.bottom + station.top) / 2;
  const halfH = (station.top - station.bottom) / 2;
  const ring = [];
  for (let j = 0; j < count; j += 1) {
    const angle = (j / count) * Math.PI * 2;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    ring.push([
      Math.sign(c) * Math.pow(Math.abs(c), exponent) * station.halfW,
      centerY + Math.sign(s) * Math.pow(Math.abs(s), exponent) * halfH,
    ]);
  }
  return ring;
}

// Greenhouse cross-section: a boxy superellipse (small exponent) gives a flat
// roof with steep, car-like side glass, instead of a dome that dropped away
// from the pillars and left the A/C-pillars floating in mid-air.
const GREENHOUSE_EXPONENT = 0.36;
const GREENHOUSE_RING_COUNT = 26;

function greenhouseRing(station, count = GREENHOUSE_RING_COUNT, exponent = GREENHOUSE_EXPONENT) {
  const ring = [];
  for (let j = 0; j < count; j += 1) {
    const t = (j / (count - 1)) * Math.PI;
    const c = Math.cos(t);
    const s = Math.sin(t);
    ring.push([
      Math.sign(c) * Math.pow(Math.abs(c), exponent) * station.halfW,
      station.base + Math.pow(Math.max(0, s), exponent) * (station.top - station.base),
    ]);
  }
  return ring;
}

// ─────────────────────────────────────────────────────────────────────────────
// Main factory
// ─────────────────────────────────────────────────────────────────────────────

export function createM4(options = {}) {
  const {
    renderer,
    paintId = 'isleOfManGreen',
    shadow = true,
    name = 'BMW M4 Competition',
  } = options;

  const ts = getCarTextures(renderer);
  const paint = getPaint(paintId);

  // ── Materials ──────────────────────────────────────────────────────────────
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paint.color),
    metalness: paint.metalness,
    roughness: paint.roughness,
    clearcoat: 1.0,
    clearcoatRoughness: 0.082,
    envMapIntensity: 1.12,
  });

  const carbonMaterial = new THREE.MeshPhysicalMaterial({
    map: ts.carbon,
    color: 0xd9d9d9,
    metalness: 0.3,
    roughness: 0.48,
    clearcoat: 0.3,
    clearcoatRoughness: 0.32,
    envMapIntensity: 0.62,
  });

  const blackGloss = new THREE.MeshPhysicalMaterial({
    color: 0x050607,
    metalness: 0.45,
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    envMapIntensity: 1.1,
  });

  const blackMatte = new THREE.MeshStandardMaterial({
    color: 0x0a0b0c,
    metalness: 0.05,
    roughness: 0.82,
  });

  const rubber = new THREE.MeshStandardMaterial({
    color: 0x0c0d0e,
    metalness: 0.0,
    roughness: 0.93,
  });

  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1118,
    metalness: 0.25,
    roughness: 0.07,
    clearcoat: 0.7,
    clearcoatRoughness: 0.055,
    transparent: true,
    opacity: 0.92,
    envMapIntensity: 1.25,
    depthWrite: false,
  });

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xc2c6cb,
    metalness: 1,
    roughness: 0.18,
    envMapIntensity: 1.2,
  });

  const darkChrome = new THREE.MeshStandardMaterial({
    color: 0x2f3338,
    metalness: 1,
    roughness: 0.25,
    envMapIntensity: 1.0,
  });

  const headlampGlass = new THREE.MeshPhysicalMaterial({
    color: 0x0f151c,
    metalness: 0.7,
    roughness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.5,
  });

  const drlMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff2da,
    emissive: 0xffdfad,
    emissiveIntensity: 3.2,
    roughness: 0.3,
    metalness: 0.1,
    toneMapped: true,
  });

  const tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x5a0505,
    emissive: 0xff170e,
    emissiveIntensity: 1.2,
    roughness: 0.25,
    metalness: 0.1,
  });

  const reverseMaterial = new THREE.MeshStandardMaterial({
    color: 0x23262a,
    emissive: 0xffffff,
    emissiveIntensity: 0,
    roughness: 0.3,
    metalness: 0.1,
  });

  const rimMaterial = new THREE.MeshStandardMaterial({
    color: 0x80878f,
    metalness: 0.96,
    roughness: 0.24,
    envMapIntensity: 1.25,
  });

  const rimDarkMaterial = new THREE.MeshStandardMaterial({
    color: 0x1c1f23,
    metalness: 0.85,
    roughness: 0.3,
  });

  const discMaterial = new THREE.MeshStandardMaterial({
    color: 0x9a9da2,
    metalness: 0.95,
    roughness: 0.34,
  });

  const caliperMaterial = new THREE.MeshStandardMaterial({
    color: 0xc51d1d,
    metalness: 0.35,
    roughness: 0.38,
  });

  const exhaustMaterial = new THREE.MeshStandardMaterial({
    color: 0x8c8985,
    metalness: 1,
    roughness: 0.27,
  });

  const interiorDark = new THREE.MeshStandardMaterial({
    color: 0x090a0b,
    metalness: 0.1,
    roughness: 0.86,
  });

  const interiorLeather = new THREE.MeshStandardMaterial({
    color: 0x191a1d,
    metalness: 0.08,
    roughness: 0.72,
  });

  const interiorAccent = new THREE.MeshStandardMaterial({
    color: 0x6b1f1b,
    metalness: 0.15,
    roughness: 0.62,
  });

  const screenMaterial = new THREE.MeshStandardMaterial({
    color: 0x0a1b2c,
    emissive: 0x1e4f85,
    emissiveIntensity: 0.8,
    roughness: 0.2,
    metalness: 0.2,
  });

  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: ts.contactShadow,
    transparent: true,
    opacity: 0.82,
    depthWrite: false,
    toneMapped: false,
  });

  const paintTargets = [paintMaterial];
  const headlightMaterials = [drlMaterial];

  // ── Scene graph ────────────────────────────────────────────────────────────
  const group = new THREE.Group();
  group.name = name;

  const visual = new THREE.Group();
  visual.name = 'visual';
  group.add(visual);

  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  visual.add(chassis);

  // ── Helpers ────────────────────────────────────────────────────────────────
  const add = (parent, geometry, material, position, options = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    if (position) mesh.position.set(position[0], position[1], position[2]);
    if (options.rotation) mesh.rotation.set(options.rotation[0], options.rotation[1], options.rotation[2]);
    if (options.scale) mesh.scale.set(options.scale[0], options.scale[1], options.scale[2]);
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    (parent || chassis).add(mesh);
    return mesh;
  };

  const safeRadius = (w, h, d, r) => Math.min(r, Math.min(w, h, d) * 0.46);
  const rbox = (parent, w, h, d, r, material, position, options = {}) => {
    const geometry = new RoundedBoxGeometry(w, h, d, options.segments ?? 3, safeRadius(w, h, d, r));
    return add(parent, geometry, material, position, options);
  };

  const bar = (p1, p2, thickness, depth, material, parent = chassis) => {
    const start = new THREE.Vector3(...p1);
    const end = new THREE.Vector3(...p2);
    const direction = new THREE.Vector3().subVectors(end, start);
    const length = direction.length();
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(thickness, length, depth), material);
    mesh.position.copy(start).addScaledVector(direction, 0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // ── Underbody and main shell ───────────────────────────────────────────────
  rbox(chassis, 1.44, 0.17, 4.3, 0.06, blackMatte, [0, 0.33, 0], { castShadow: false });

  const bodyStations = [
    { z: -2.4, halfW: 0.72, bottom: 0.47, top: 0.79 },
    { z: -2.34, halfW: 0.83, bottom: 0.38, top: 0.85 },
    { z: -2.16, halfW: 0.885, bottom: 0.33, top: 0.9 },
    { z: -1.9, halfW: 0.9, bottom: 0.31, top: 0.94 },
    { z: -1.42, halfW: 0.89, bottom: 0.31, top: 0.93 },
    { z: -0.95, halfW: 0.86, bottom: 0.3, top: 0.91 },
    { z: -0.35, halfW: 0.84, bottom: 0.29, top: 0.9 },
    { z: 0.25, halfW: 0.84, bottom: 0.29, top: 0.89 },
    { z: 0.85, halfW: 0.85, bottom: 0.3, top: 0.88 },
    { z: 1.42, halfW: 0.87, bottom: 0.32, top: 0.88 },
    { z: 1.9, halfW: 0.86, bottom: 0.33, top: 0.84 },
    { z: 2.2, halfW: 0.82, bottom: 0.35, top: 0.78 },
    { z: 2.36, halfW: 0.78, bottom: 0.4, top: 0.72 },
    { z: 2.4, halfW: 0.7, bottom: 0.45, top: 0.66 },
  ];
  const bodyGeometry = loftGeometry(bodyStations, (station) => bodyRing(station, 28, 0.45), {
    closed: true,
    caps: true,
    uRepeat: 2,
  });
  const bodyMesh = add(chassis, bodyGeometry, paintMaterial, null);
  bodyMesh.name = 'M4 body shell';
  paintTargets.push(paintMaterial);

  // ── Greenhouse (glass canopy) and carbon roof ───────────────────────────────
  const greenhouseStations = [
    { z: -1.72, halfW: 0.815, base: 0.837, top: 0.885 },
    { z: -1.38, halfW: 0.81, base: 0.838, top: 1.02 },
    { z: -1.05, halfW: 0.795, base: 0.84, top: 1.19 },
    { z: -0.72, halfW: 0.735, base: 0.84, top: 1.355 },
    { z: -0.38, halfW: 0.7, base: 0.84, top: 1.42 },
    { z: 0.0, halfW: 0.69, base: 0.84, top: 1.43 },
    { z: 0.35, halfW: 0.69, base: 0.84, top: 1.41 },
    { z: 0.7, halfW: 0.72, base: 0.84, top: 1.28 },
    { z: 1.02, halfW: 0.77, base: 0.84, top: 1.08 },
    { z: 1.28, halfW: 0.815, base: 0.837, top: 0.9 },
    { z: 1.48, halfW: 0.83, base: 0.832, top: 0.87 },
  ];
  const greenhouseGeometry = loftGeometry(
    greenhouseStations,
    (station) => greenhouseRing(station),
    { closed: false, caps: false }
  );
  const greenhouseMesh = add(chassis, greenhouseGeometry, glass, null, { receiveShadow: false });
  greenhouseMesh.name = 'Glass canopy';
  greenhouseMesh.renderOrder = 2;

  const sampleGreenhouse = (z) => {
    const stations = greenhouseStations;
    if (z <= stations[0].z) return { ...stations[0] };
    if (z >= stations[stations.length - 1].z) return { ...stations[stations.length - 1] };
    for (let i = 0; i < stations.length - 1; i += 1) {
      const a = stations[i];
      const b = stations[i + 1];
      if (z >= a.z && z <= b.z) {
        const t = (z - a.z) / (b.z - a.z);
        return {
          z,
          halfW: THREE.MathUtils.lerp(a.halfW, b.halfW, t),
          base: THREE.MathUtils.lerp(a.base, b.base, t),
          top: THREE.MathUtils.lerp(a.top, b.top, t),
        };
      }
    }
    return { ...stations[0] };
  };

  // Height of the greenhouse skin at a given width fraction (1 = side edge).
  const greenhouseYAt = (z, widthRatio = 0.955) => {
    const gh = sampleGreenhouse(z);
    const cosT = Math.min(1, Math.pow(Math.max(0.001, widthRatio), 1 / GREENHOUSE_EXPONENT));
    const sinT = Math.sqrt(Math.max(0, 1 - cosT * cosT));
    return gh.base + Math.pow(sinT, GREENHOUSE_EXPONENT) * (gh.top - gh.base);
  };
  const pillarPoint = (side, z, ratio = 0.955, lift = -0.012) => {
    const gh = sampleGreenhouse(z);
    return [side * ratio * gh.halfW, greenhouseYAt(z, ratio) + lift, z];
  };

  // Pillars sit a couple of millimetres under the glass skin so their top
  // corners never read as little "ears" above the roofline.


  // The roof panel is a conformal patch sampled from the greenhouse surface so
  // it hugs the glass canopy instead of floating above it like a separate dome.
  const roofZValues = [-0.82, -0.66, -0.48, -0.28, -0.08, 0.12, 0.28, 0.38];
  const roofHalfWidthRatio = 0.92;
  const roofRingCount = 22;
  const roofThetaStart = Math.acos(Math.pow(roofHalfWidthRatio, 1 / GREENHOUSE_EXPONENT));
  const roofPositions = [];
  const roofUvs = [];
  const roofIndices = [];
  for (let i = 0; i < roofZValues.length; i += 1) {
    const z = roofZValues[i];
    const gh = sampleGreenhouse(z);
    for (let j = 0; j < roofRingCount; j += 1) {
      const t = roofThetaStart + (j / (roofRingCount - 1)) * (Math.PI - roofThetaStart * 2);
      const c = Math.cos(t);
      const s = Math.sin(t);
      const x = Math.sign(c) * Math.pow(Math.abs(c), GREENHOUSE_EXPONENT) * gh.halfW;
      const y = gh.base + Math.pow(Math.max(0, s), GREENHOUSE_EXPONENT) * (gh.top - gh.base) + 0.012;
      roofPositions.push(x, y, z);
      roofUvs.push(j / (roofRingCount - 1), i / (roofZValues.length - 1));
    }
  }
  for (let i = 0; i < roofZValues.length - 1; i += 1) {
    for (let j = 0; j < roofRingCount - 1; j += 1) {
      const a = i * roofRingCount + j;
      const b = i * roofRingCount + j + 1;
      const c = (i + 1) * roofRingCount + j + 1;
      const d = (i + 1) * roofRingCount + j;
      roofIndices.push(a, b, c, a, c, d);
    }
  }
  const roofGeometry = new THREE.BufferGeometry();
  roofGeometry.setAttribute('position', new THREE.Float32BufferAttribute(roofPositions, 3));
  roofGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(roofUvs, 2));
  roofGeometry.setIndex(roofIndices);
  roofGeometry.computeVertexNormals();
  add(chassis, roofGeometry, carbonMaterial, null, { receiveShadow: false }).name = 'Carbon roof';

  // A, B and C pillars sampled from the same skin as the glass so they hug it.
  for (const side of [-1, 1]) {
    const aBottom = pillarPoint(side, 1.2, 0.965, -0.004);
    const aTop = pillarPoint(side, 0.4, 0.95, -0.018);
    bar(aBottom, aTop, 0.05, 0.062, paintMaterial);

    const bGh = sampleGreenhouse(-0.3);
    const bBottom = [side * 0.978 * bGh.halfW, bGh.base + 0.028, -0.3];
    const bTop = pillarPoint(side, -0.3, 0.952, -0.012);
    bar(bBottom, bTop, 0.04, 0.05, blackGloss);

    const cBottom = pillarPoint(side, -1.56, 0.965, -0.004);
    const cTop = pillarPoint(side, -0.82, 0.95, -0.016);
    bar(cBottom, cTop, 0.062, 0.072, paintMaterial);

    // Beltline trim
    const trimStart = pillarPoint(side, -1.62, 0.99, -0.004);
    const trimEnd = pillarPoint(side, 1.34, 0.99, -0.004);
    bar(
      [trimStart[0], trimStart[1] + 0.025, trimStart[2]],
      [trimEnd[0], trimEnd[1] + 0.025, trimEnd[2]],
      0.018,
      0.03,
      blackGloss
    );
  }

  // ── Interior silhouette ────────────────────────────────────────────────────
  const interior = new THREE.Group();
  interior.name = 'Interior';
  chassis.add(interior);

  rbox(interior, 1.36, 0.055, 2.3, 0.02, interiorDark, [0, 0.82, -0.05]);
  rbox(interior, 1.3, 0.13, 0.31, 0.045, interiorDark, [0, 0.9, 0.58], {
    rotation: [-0.16, 0, 0],
  });
  rbox(interior, 0.2, 0.42, 0.68, 0.05, interiorDark, [0, 0.86, 0.05]);
  rbox(interior, 0.25, 0.1, 0.025, 0.012, screenMaterial, [0, 0.985, 0.49], {
    rotation: [-0.22, 0, 0],
    castShadow: false,
  });
  // Seats
  for (const side of [-1, 1]) {
    rbox(interior, 0.38, 0.13, 0.46, 0.052, interiorLeather, [side * 0.36, 0.875, -0.14]);
    rbox(interior, 0.37, 0.47, 0.12, 0.058, interiorLeather, [side * 0.36, 1.015, -0.35], {
      rotation: [-0.17, 0, 0],
    });
    rbox(interior, 0.19, 0.15, 0.095, 0.042, interiorLeather, [side * 0.36, 1.245, -0.4], {
      rotation: [-0.17, 0, 0],
    });
    rbox(interior, 0.085, 0.026, 0.27, 0.011, interiorAccent, [side * 0.36, 0.985, -0.31], {
      rotation: [-0.17, 0, 0],
      castShadow: false,
    });
  }
  // Steering wheel (left-hand drive)
  add(
    interior,
    new THREE.TorusGeometry(0.135, 0.021, 8, 28),
    interiorLeather,
    [0.36, 0.955, 0.67],
    { rotation: [-0.95, 0, 0], castShadow: false }
  );
  add(
    interior,
    new THREE.CylinderGeometry(0.04, 0.04, 0.035, 16),
    interiorDark,
    [0.36, 0.955, 0.67],
    { rotation: [Math.PI / 2 - 0.95, 0, 0], castShadow: false }
  );

  // ── Front end ──────────────────────────────────────────────────────────────
  // Black lower bumper base
  rbox(chassis, 1.48, 0.165, 0.15, 0.045, blackMatte, [0, 0.375, 2.38], { receiveShadow: false });
  // Carbon front splitter with end plates
  rbox(chassis, 1.8, 0.038, 0.25, 0.016, carbonMaterial, [0, 0.288, 2.36]);
  for (const side of [-1, 1]) {
    rbox(chassis, 0.026, 0.095, 0.24, 0.012, carbonMaterial, [side * 0.875, 0.335, 2.38]);
  }

  // Kidney grille
  for (const side of [-1, 1]) {
    rbox(chassis, 0.335, 0.46, 0.05, 0.075, darkChrome, [side * 0.262, 0.56, 2.395]);
    rbox(chassis, 0.285, 0.407, 0.065, 0.062, blackGloss, [side * 0.262, 0.56, 2.405]);
    for (let i = 0; i < 8; i += 1) {
      rbox(chassis, 0.235, 0.017, 0.018, 0.007, darkChrome, [
        side * 0.262,
        0.383 + i * 0.051,
        2.439,
      ], { segments: 2 });
    }
  }

  // Lower corner intakes
  for (const side of [-1, 1]) {
    rbox(chassis, 0.22, 0.125, 0.045, 0.028, blackMatte, [side * 0.625, 0.477, 2.41], {
      rotation: [0, side * 0.09, 0],
    });
    rbox(chassis, 0.19, 0.02, 0.028, 0.009, carbonMaterial, [side * 0.625, 0.484, 2.434], {
      rotation: [0, side * 0.09, 0],
      segments: 2,
    });
  }

  // Headlights
  for (const side of [-1, 1]) {
    const light = new THREE.Group();
    light.position.set(side * 0.615, 0.678, 2.386);
    light.rotation.y = side * 0.235;
    chassis.add(light);

    rbox(light, 0.335, 0.087, 0.075, 0.032, headlampGlass, [0, 0, 0]);
    rbox(light, 0.3, 0.058, 0.02, 0.022, blackGloss, [0, 0, 0.035], { segments: 2 });
    // Hexagonal-style DRL signatures
    rbox(light, 0.016, 0.052, 0.012, 0.006, drlMaterial, [-0.11, -0.002, 0.046], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    rbox(light, 0.016, 0.052, 0.012, 0.006, drlMaterial, [0.01, -0.002, 0.046], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    rbox(light, 0.018, 0.052, 0.012, 0.006, drlMaterial, [0.125, -0.002, 0.046], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    rbox(light, 0.235, 0.012, 0.012, 0.005, drlMaterial, [0.006, 0.026, 0.047], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    // Projector lens
    add(light, new THREE.CylinderGeometry(0.023, 0.023, 0.014, 20), drlMaterial, [0.074, -0.008, 0.04], {
      rotation: [Math.PI / 2, 0, 0],
      castShadow: false,
      receiveShadow: false,
    });
  }

  // Hood roundel (aligned with hood slope)
  const roundelMaterial = new THREE.MeshStandardMaterial({
    map: ts.roundel,
    transparent: true,
    alphaTest: 0.2,
    metalness: 0.5,
    roughness: 0.25,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  add(chassis, new THREE.CircleGeometry(0.058, 40), roundelMaterial, [0, 0.822, 2.04], {
    rotation: [-Math.PI / 2 + 0.16, 0, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Hood vents / power dome accents
  for (const side of [-1, 1]) {
    rbox(chassis, 0.23, 0.014, 0.1, 0.006, carbonMaterial, [side * 0.31, 0.851, 1.83], {
      rotation: [-0.085, side * 0.08, 0],
      segments: 2,
    });
  }

  // ── Side details ───────────────────────────────────────────────────────────
  for (const side of [-1, 1]) {
    // side skirt
    rbox(chassis, 0.075, 0.07, 2.48, 0.028, carbonMaterial, [side * 0.852, 0.267, -0.02]);
    // fender vent behind front wheel
    rbox(chassis, 0.026, 0.165, 0.18, 0.025, blackGloss, [side * 0.857, 0.67, 0.86], {
      rotation: [0, 0, side * 0.025],
    });
    rbox(chassis, 0.016, 0.02, 0.145, 0.006, darkChrome, [side * 0.875, 0.7, 0.86], {
      segments: 2,
    });
    rbox(chassis, 0.016, 0.02, 0.145, 0.006, darkChrome, [side * 0.875, 0.642, 0.86], {
      segments: 2,
    });
    // door handle
    rbox(chassis, 0.022, 0.03, 0.18, 0.012, darkChrome, [side * 0.85, 0.78, -0.06], { segments: 2 });
    // panel shut line accents
    rbox(chassis, 0.008, 0.47, 0.012, 0.003, blackMatte, [side * 0.843, 0.61, 0.7], {
      rotation: [0, 0, side * 0.01],
      castShadow: false,
      segments: 2,
    });
    rbox(chassis, 0.008, 0.45, 0.012, 0.003, blackMatte, [side * 0.843, 0.61, -0.88], {
      castShadow: false,
      segments: 2,
    });

    // M carbon mirror
    bar([side * 0.81, 0.9, 0.72], [side * 0.9, 0.955, 0.72], 0.035, 0.045, blackGloss);
    const mirror = new THREE.Group();
    mirror.position.set(side * 0.985, 0.985, 0.71);
    mirror.rotation.y = side * -0.16;
    chassis.add(mirror);
    rbox(mirror, 0.21, 0.105, 0.14, 0.048, carbonMaterial, [0, 0, 0]);
    rbox(mirror, 0.168, 0.074, 0.015, 0.02, chrome, [0, 0, -0.068], {
      segments: 2,
      castShadow: false,
    });
  }

  // Wheel arch flares (painted)
  const wheelCenters = {
    fl: [-0.86, 0.36, 1.45],
    fr: [0.86, 0.36, 1.45],
    rl: [-0.86, 0.36, -1.42],
    rr: [0.86, 0.36, -1.42],
  };
  const archGeometry = new THREE.TorusGeometry(0.408, 0.05, 9, 26, Math.PI);
  archGeometry.rotateY(Math.PI / 2);
  for (const key of Object.keys(wheelCenters)) {
    const c = wheelCenters[key];
    const arch = add(chassis, archGeometry, paintMaterial, [c[0], c[1], c[2]], {
      receiveShadow: true,
    });
    arch.name = 'Painted wheel arch';
    paintTargets.push(paintMaterial);
  }

  // ── Rear end ───────────────────────────────────────────────────────────────
  // Trunk lip spoiler
  rbox(chassis, 1.36, 0.028, 0.16, 0.012, carbonMaterial, [0, 0.895, -2.2], {
    rotation: [0.14, 0, 0],
  });
  // Rear bumper / diffuser mass
  rbox(chassis, 1.5, 0.19, 0.14, 0.045, blackMatte, [0, 0.35, -2.376], { receiveShadow: false });
  // Diffuser fins
  for (let i = -3; i <= 3; i += 1) {
    rbox(chassis, 0.022, 0.17, 0.15, 0.008, carbonMaterial, [i * 0.2, 0.335, -2.435], {
      segments: 2,
    });
  }
  // Rear valance between exhausts
  rbox(chassis, 1.28, 0.1, 0.04, 0.02, blackMatte, [0, 0.413, -2.443], { segments: 2 });

  // Taillights
  for (const side of [-1, 1]) {
    rbox(chassis, 0.355, 0.074, 0.04, 0.02, blackGloss, [side * 0.515, 0.76, -2.415]);
    rbox(chassis, 0.3, 0.018, 0.018, 0.008, tailMaterial, [side * 0.51, 0.764, -2.438], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    rbox(chassis, 0.025, 0.125, 0.022, 0.009, tailMaterial, [side * 0.698, 0.713, -2.437], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    rbox(chassis, 0.085, 0.016, 0.014, 0.006, reverseMaterial, [side * 0.45, 0.738, -2.439], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
    });
    // small lower bumper reflectors
    rbox(chassis, 0.16, 0.022, 0.02, 0.008, tailMaterial, [side * 0.635, 0.463, -2.45], {
      segments: 2,
      castShadow: false,
      receiveShadow: false,
      scale: [1, 1, 1],
    });
  }

  // Quad exhaust tips
  for (const side of [-1, 1]) {
    for (const offset of [0.4, 0.515]) {
      add(
        chassis,
        new THREE.CylinderGeometry(0.042, 0.046, 0.16, 20, 1, false),
        exhaustMaterial,
        [side * offset, 0.36, -2.43],
        { rotation: [Math.PI / 2, 0, 0] }
      );
      add(
        chassis,
        new THREE.CircleGeometry(0.034, 18),
        blackGloss,
        [side * offset, 0.36, -2.511],
        { rotation: [0, Math.PI, 0], castShadow: false, receiveShadow: false }
      );
    }
  }

  // Rear roundel, M4 badge and plate
  add(chassis, new THREE.CircleGeometry(0.047, 36), roundelMaterial, [0, 0.645, -2.414], {
    rotation: [0, Math.PI, 0],
    castShadow: false,
    receiveShadow: false,
  });
  const badgeMaterial = new THREE.MeshStandardMaterial({
    map: ts.m4badge,
    transparent: true,
    alphaTest: 0.25,
    metalness: 0.45,
    roughness: 0.28,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  add(chassis, new THREE.PlaneGeometry(0.33, 0.093), badgeMaterial, [0.455, 0.648, -2.414], {
    rotation: [0, Math.PI, 0],
    castShadow: false,
    receiveShadow: false,
  });
  const plateMaterial = new THREE.MeshStandardMaterial({
    map: ts.plate,
    metalness: 0.2,
    roughness: 0.35,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  add(chassis, new THREE.PlaneGeometry(0.43, 0.0965), plateMaterial, [0, 0.555, -2.414], {
    rotation: [0, Math.PI, 0],
    castShadow: false,
    receiveShadow: false,
  });

  // Shark-fin antenna
  rbox(chassis, 0.055, 0.07, 0.17, 0.027, blackGloss, [0, 1.428, -0.56], {
    rotation: [-0.25, 0, 0],
    segments: 2,
  });

  // ── Wheels ─────────────────────────────────────────────────────────────────
  const tireGeometry = new THREE.CylinderGeometry(0.36, 0.36, 0.275, 36, 1, false);
  tireGeometry.rotateZ(Math.PI / 2);
  const shoulderGeometry = new THREE.TorusGeometry(0.312, 0.056, 10, 36);
  shoulderGeometry.rotateY(Math.PI / 2);
  const rimBarrelGeometry = new THREE.CylinderGeometry(0.262, 0.262, 0.272, 34, 1, true);
  rimBarrelGeometry.rotateZ(Math.PI / 2);
  const rimBackingGeometry = new THREE.CylinderGeometry(0.245, 0.245, 0.035, 30);
  rimBackingGeometry.rotateZ(Math.PI / 2);
  const rimLipGeometry = new THREE.TorusGeometry(0.255, 0.014, 8, 40);
  rimLipGeometry.rotateY(Math.PI / 2);
  const hubGeometry = new THREE.CylinderGeometry(0.065, 0.065, 0.29, 24);
  hubGeometry.rotateZ(Math.PI / 2);
  const centerCapGeometry = new THREE.CylinderGeometry(0.038, 0.038, 0.018, 24);
  centerCapGeometry.rotateZ(Math.PI / 2);
  const discGeometry = new THREE.CylinderGeometry(0.195, 0.195, 0.027, 34);
  discGeometry.rotateZ(Math.PI / 2);
  const discHatGeometry = new THREE.CylinderGeometry(0.09, 0.09, 0.043, 24);
  discHatGeometry.rotateZ(Math.PI / 2);
  const spokeGeometry = new THREE.BoxGeometry(0.03, 0.252, 0.032);
  const caliperGeometry = new RoundedBoxGeometry(0.048, 0.15, 0.09, 2, 0.02);
  const wheelRoundelMaterial = roundelMaterial;

  const buildWheelModel = () => {
    const wheel = new THREE.Group();
    add(wheel, tireGeometry, rubber, [0, 0, 0]);
    add(wheel, shoulderGeometry, rubber, [0.121, 0, 0], { castShadow: false });
    add(wheel, shoulderGeometry, rubber, [-0.121, 0, 0], { castShadow: false });
    add(wheel, rimBarrelGeometry, rimDarkMaterial, [-0.006, 0, 0], { receiveShadow: false });
    add(wheel, rimBackingGeometry, rimDarkMaterial, [-0.095, 0, 0], { castShadow: false });
    add(wheel, rimLipGeometry, rimMaterial, [0.138, 0, 0], { castShadow: false });
    add(wheel, discGeometry, discMaterial, [0.072, 0, 0], { castShadow: false });
    add(wheel, discHatGeometry, rimDarkMaterial, [0.075, 0, 0], { castShadow: false });
    add(wheel, hubGeometry, rimMaterial, [-0.005, 0, 0]);
    add(wheel, centerCapGeometry, blackGloss, [0.147, 0, 0], { segments: 2, castShadow: false });
    add(wheel, new THREE.CircleGeometry(0.037, 24), wheelRoundelMaterial, [0.1575, 0, 0], {
      rotation: [0, Math.PI / 2, 0],
      castShadow: false,
      receiveShadow: false,
    });
    // Brake caliper
    add(wheel, caliperGeometry, caliperMaterial, [0.086, 0.045, -0.148], {
      rotation: [0.5, 0, 0],
      castShadow: false,
    });
    // 10 spokes with a subtle directional twist
    for (let i = 0; i < 10; i += 1) {
      const holder = new THREE.Group();
      holder.rotation.x = (i / 10) * Math.PI * 2;
      const spoke = add(holder, spokeGeometry, rimMaterial, [0.141, 0.132, 0]);
      spoke.rotation.y = 0.24;
      // near-hub weight reduction / dark inset
      rbox(holder, 0.034, 0.028, 0.04, 0.008, rimDarkMaterial, [0.158, 0.02, 0], {
        segments: 2,
        castShadow: false,
      });
      wheel.add(holder);
    }
    return wheel;
  };

  const wheels = [];
  const wheelDefs = [
    { key: 'fl', front: true, side: -1 },
    { key: 'fr', front: true, side: 1 },
    { key: 'rl', front: false, side: -1 },
    { key: 'rr', front: false, side: 1 },
  ];
  for (const def of wheelDefs) {
    const center = wheelCenters[def.key];
    const pivot = new THREE.Group();
    pivot.name = `wheel pivot ${def.key}`;
    pivot.position.set(center[0], center[1], center[2]);
    visual.add(pivot);

    const orientation = new THREE.Group();
    orientation.rotation.y = def.side < 0 ? Math.PI : 0;
    pivot.add(orientation);

    const spin = new THREE.Group();
    spin.name = `wheel spin ${def.key}`;
    spin.add(buildWheelModel());
    orientation.add(spin);

    wheels.push({
      key: def.key,
      front: def.front,
      side: def.side,
      pivot,
      spin,
      spinSign: def.side < 0 ? -1 : 1,
      position: new THREE.Vector3(center[0], center[1], center[2]),
      radius: 0.36,
    });
  }

  // ── Contact shadow ─────────────────────────────────────────────────────────
  const contactShadow = add(
    group,
    new THREE.PlaneGeometry(3.05, 6.2),
    shadowMaterial,
    [0, 0.022, 0],
    { rotation: [-Math.PI / 2, 0, 0], castShadow: false, receiveShadow: false }
  );
  contactShadow.name = 'Contact shadow';
  contactShadow.renderOrder = 1;
  contactShadow.visible = shadow;

  // Ensure every wheel/spoke part that should cast does, and body parts that should
  // receive do. Some tiny trim pieces opt out for performance and shadow quality.
  chassis.traverse((child) => {
    if (child.isMesh) {
      if (child.material === glass) {
        child.castShadow = false;
      }
    }
  });

  // ── Public API ─────────────────────────────────────────────────────────────
  const setPaint = (nextPaintId) => {
    const next = getPaint(nextPaintId);
    paintMaterial.color.set(next.color);
    paintMaterial.metalness = next.metalness;
    paintMaterial.roughness = next.roughness;
    paintMaterial.needsUpdate = true;
    return next;
  };

  const setBrakes = (brakeInput, reverse = false) => {
    tailMaterial.emissiveIntensity = 1.15 + brakeInput * 3.1;
    reverseMaterial.emissiveIntensity = reverse ? 2.6 : 0;
  };

  return {
    group,
    visual,
    chassis,
    wheels,
    paintMaterial,
    paintTargets,
    setPaint,
    setBrakes,
    contactShadow,
    materials: {
      paintMaterial,
      carbonMaterial,
      blackGloss,
      glass,
      drlMaterial,
      tailMaterial,
      reverseMaterial,
      rimMaterial,
    },
    dimensions: {
      length: 4.8,
      width: 1.92,
      height: 1.43,
      wheelbase: 2.857,
    },
  };
}
