import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { getPaint } from './CarCatalog.js';
import { getCarTextures } from './CarFactory.js';

// Shared geometry cache. Dozens of cars are generated from the same handful of
// body profiles, so caching keeps the dealership/race grid cheap to spawn.
const geometryCache = new Map();

function cached(key, build) {
  if (!geometryCache.has(key)) geometryCache.set(key, build());
  return geometryCache.get(key);
}

function loftGeometry(stations, ringFn, options = {}) {
  const { closed = true, caps = true } = options;
  const rings = stations.map((station) => ringFn(station));
  const cols = rings[0].length;
  const rows = stations.length;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let i = 0; i < rows; i += 1) {
    for (let j = 0; j < cols; j += 1) {
      const p = rings[i][j];
      positions.push(p[0], p[1], stations[i].z);
      uvs.push(j / (cols - (closed ? 1 : 0)), i / (rows - 1));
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
    const backCenter = positions.length / 3;
    positions.push(0, (stations[0].bottom + stations[0].top) / 2, stations[0].z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < cols; j += 1) indices.push(backCenter, j === cols - 1 ? 0 : j + 1, j);

    const last = (rows - 1) * cols;
    const frontCenter = positions.length / 3;
    positions.push(0, (stations[rows - 1].bottom + stations[rows - 1].top) / 2, stations[rows - 1].z);
    uvs.push(0.5, 0.5);
    for (let j = 0; j < cols; j += 1) indices.push(frontCenter, last + j, last + (j === cols - 1 ? 0 : j + 1));
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

function superellipseRing(station, count, exponent) {
  const cy = (station.bottom + station.top) / 2;
  const hy = (station.top - station.bottom) / 2;
  const ring = [];
  for (let j = 0; j < count; j += 1) {
    const a = (j / count) * Math.PI * 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    ring.push([
      Math.sign(c) * Math.pow(Math.abs(c), exponent) * station.halfW,
      cy + Math.sign(s) * Math.pow(Math.abs(s), exponent) * hy,
    ]);
  }
  return ring;
}

function upperRing(station, count, exponent) {
  const ring = [];
  const base = station.base;
  for (let j = 0; j < count; j += 1) {
    const t = (j / (count - 1)) * Math.PI;
    const c = Math.cos(t);
    const s = Math.max(0, Math.sin(t));
    ring.push([
      Math.sign(c) * Math.pow(Math.abs(c), exponent) * station.halfW,
      base + Math.pow(s, exponent) * (station.top - base),
    ]);
  }
  return ring;
}

const GH_PROFILES = {
  coupe: { rear: -0.62, roofStart: -0.24, roofEnd: 0.12, front: 0.5, baseW: 0.82, roofW: 0.67, rearTopExtra: 0.02 },
  supercar: { rear: -0.58, roofStart: -0.2, roofEnd: 0.06, front: 0.44, baseW: 0.8, roofW: 0.63, rearTopExtra: 0.015 },
  hypercar: { rear: -0.56, roofStart: -0.16, roofEnd: 0.05, front: 0.42, baseW: 0.78, roofW: 0.6, rearTopExtra: 0.015 },
  sedan: { rear: -0.6, roofStart: -0.34, roofEnd: 0.14, front: 0.48, baseW: 0.82, roofW: 0.66, rearTopExtra: 0.015 },
  hatch: { rear: -0.86, roofStart: -0.72, roofEnd: 0.07, front: 0.48, baseW: 0.82, roofW: 0.68, rearTopExtra: 0.02 },
  suv: { rear: -0.9, roofStart: -0.78, roofEnd: 0.06, front: 0.45, baseW: 0.84, roofW: 0.74, rearTopExtra: 0.03 },
  wagon: { rear: -0.86, roofStart: -0.72, roofEnd: 0.1, front: 0.47, baseW: 0.82, roofW: 0.68, rearTopExtra: 0.02 },
};

function buildStyleGeometry(style, dims) {
  const { hl, halfW, height, detail } = dims;
  const key = `body:${style}:${hl.toFixed(2)}:${halfW.toFixed(2)}:${height.toFixed(2)}:${detail}`;
  return cached(key, () => {
    const sp = GH_PROFILES[style] || GH_PROFILES.coupe;
    const bottom = style === 'suv' ? 0.32 : 0.23;
    const belt = height * (style === 'suv' ? 0.66 : style === 'hatch' ? 0.62 : style === 'sedan' ? 0.61 : 0.6);
    const hood = belt - height * 0.065;
    const nose = height * (style === 'suv' ? 0.53 : 0.47);
    const deck = belt + height * (style === 'hypercar' ? 0.035 : 0.015);
    const isLow = style === 'hypercar' || style === 'supercar';

    // Longitudinal stations from rear (−hl) to nose (+hl).
    const bodyStations = [
      { z: -hl, halfW: halfW * 0.72, bottom: bottom + 0.1, top: deck - 0.04 * height },
      { z: -hl * 0.96, halfW: halfW * 0.86, bottom: bottom + 0.04, top: deck },
      { z: -hl * 0.86, halfW: halfW * 0.96, bottom, top: deck + 0.012 * height },
      { z: -hl * 0.64, halfW: halfW * 0.99, bottom, top: belt },
      { z: -hl * 0.25, halfW: halfW * 0.985, bottom, top: belt },
      { z: hl * 0.22, halfW: halfW * 0.97, bottom, top: belt - 0.012 * height },
      { z: hl * 0.55, halfW: halfW * 0.95, bottom, top: hood },
      { z: hl * 0.8, halfW: halfW * 0.92, bottom, top: hood - 0.015 * height },
      { z: hl * 0.94, halfW: halfW * 0.86, bottom: bottom + 0.01, top: nose + 0.035 * height },
      { z: hl * 0.99, halfW: halfW * 0.78, bottom: bottom + 0.05, top: nose + 0.015 * height },
      { z: hl, halfW: halfW * 0.66, bottom: bottom + 0.1, top: nose - 0.02 * height },
    ];
    const bodyGeo = loftGeometry(
      bodyStations,
      (st) => superellipseRing(st, 22, isLow ? 0.4 : 0.45),
      { closed: true, caps: true }
    );

    // Greenhouse stations.
    const ghBaseY = belt - 0.01 * height;
    const zRear = hl * sp.rear;
    const zRS = hl * sp.roofStart;
    const zRE = hl * sp.roofEnd;
    const zFront = hl * sp.front;
    const rearTop = belt + height * sp.rearTopExtra;
    const ghFrontTop = belt + height * 0.015;
    const p = (z, top, halfWFactor) => ({ z, halfW: halfW * halfWFactor, top });
    const ghStations = [
      p(zRear, rearTop, sp.baseW * 0.9),
      p(THREE.MathUtils.lerp(zRear, zRS, 0.4), THREE.MathUtils.lerp(rearTop, height - 0.02 * height, 0.55), sp.baseW * 0.9 + (sp.roofW - sp.baseW * 0.9) * 0.35),
      p(zRS, height - 0.025 * height, sp.roofW),
      p(THREE.MathUtils.lerp(zRS, zRE, 0.5), height, sp.roofW * 0.97),
      p(zRE, height - 0.032 * height, sp.roofW * 0.95),
      p(THREE.MathUtils.lerp(zRE, zFront, 0.55), THREE.MathUtils.lerp(height - 0.032 * height, ghFrontTop, 0.55), sp.roofW * 0.95 + (sp.baseW - sp.roofW * 0.95) * 0.45),
      p(zFront, ghFrontTop, sp.baseW),
    ].map((st) => ({ ...st, base: ghBaseY }));
    const ghGeo = loftGeometry(ghStations, (st) => upperRing(st, 16, 0.4), {
      closed: false,
      caps: false,
    });

    const roofLen = (zRE - zRS) * 0.84;
    const roofZ = (zRE + zRS) / 2;
    const roofWidth = halfW * sp.roofW * 1.86;
    const roofY = height + 0.006;
    const roofGeo = new RoundedBoxGeometry(roofWidth, 0.032, Math.max(0.5, roofLen), 2, 0.014);

    // Front / rear details sized from the body.
    const noseTop = nose + 0.015 * height;
    const grilleW = halfW * (style === 'hypercar' ? 1.1 : style === 'supercar' ? 0.9 : style === 'suv' ? 1.15 : 0.72);
    const grilleH = Math.max(0.14, (noseTop - bottom) * 0.3);
    const grilleGeo = new RoundedBoxGeometry(grilleW, grilleH, 0.06, 2, 0.025);
    const grilleY = bottom + (noseTop - bottom) * 0.42;

    const splitterW = halfW * 1.84;
    const splitterGeo = new RoundedBoxGeometry(splitterW, 0.045, 0.24, 2, 0.018);
    const headGeo = new RoundedBoxGeometry(halfW * 0.42, 0.075, 0.06, 2, 0.025);
    const tailGeo = new RoundedBoxGeometry(halfW * (isLow ? 0.62 : 0.42), 0.055, 0.035, 2, 0.018);
    const diffuserGeo = new RoundedBoxGeometry(halfW * 1.72, 0.16, 0.16, 2, 0.035);
    const underGeo = new RoundedBoxGeometry(halfW * 1.65, 0.16, hl * 1.7, 2, 0.05);

    const wheelRadius = style === 'suv' ? 0.39 : style === 'hypercar' ? 0.335 : style === 'supercar' ? 0.345 : style === 'sedan' ? 0.35 : 0.34;
    const wheelWidth = style === 'suv' || style === 'hatch' ? 0.26 : 0.275;
    const tireGeo = cached(`tire:${wheelRadius}:${wheelWidth}`, () => {
      const g = new THREE.CylinderGeometry(wheelRadius, wheelRadius, wheelWidth, 22, 1, false);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    const rimGeo = cached(`rim:${wheelRadius}:${wheelWidth}`, () => {
      const g = new THREE.CylinderGeometry(wheelRadius * 0.66, wheelRadius * 0.66, wheelWidth + 0.012, 18, 1, false);
      g.rotateZ(Math.PI / 2);
      return g;
    });
    const hubGeo = cached(`hub:${wheelRadius}:${wheelWidth}`, () => {
      const g = new THREE.CylinderGeometry(wheelRadius * 0.16, wheelRadius * 0.16, wheelWidth + 0.03, 14, 1, false);
      g.rotateZ(Math.PI / 2);
      return g;
    });

    return {
      sp,
      bodyGeo,
      ghGeo,
      roofGeo,
      roofLen,
      roofZ,
      roofY,
      grilleGeo,
      grilleY,
      splitterGeo,
      headGeo,
      tailGeo,
      diffuserGeo,
      underGeo,
      wheelRadius,
      wheelWidth,
      tireGeo,
      rimGeo,
      hubGeo,
      bottom,
      belt,
      nose,
      deck,
      hood,
      zFront,
      zRear,
      zRS,
      zRE,
      frontTop: ghFrontTop,
      noseTop,
      rearTop,
    };
  });
}

/**
 * Create a lightweight procedural car sharing the same public interface as the
 * hero M4 model. `detail: 'low'` strips small trim for AI grids.
 */
export function createGenericCar(options = {}) {
  const {
    renderer,
    car,
    paintId = car?.paintDefault || 'alpineWhite',
    shadow = true,
    name = car?.fullName || 'Car',
    detail = 'normal',
  } = options;

  if (!car) throw new Error('createGenericCar requires a car definition');

  const ts = renderer ? getCarTextures(renderer) : null;
  const paint = getPaint(paintId);
  const L = Math.max(3.4, (car.specs.lengthMm || 4600) / 1000);
  const W = Math.max(1.55, (car.specs.widthMm || 1900) / 1000);
  const H = Math.max(1.0, (car.specs.heightMm || 1350) / 1000);
  const hl = L / 2;
  const halfW = W / 2;
  const style = car.style || 'coupe';
  const low = detail === 'low';

  const g = buildStyleGeometry(style, { hl, halfW, height: H, detail });
  const p = g.sp;

  // ── Materials ───────────────────────────────────────────────────────────────
  const paintMaterial = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(paint.color),
    metalness: paint.metalness,
    roughness: paint.roughness,
    clearcoat: 1,
    clearcoatRoughness: 0.085,
    envMapIntensity: 1.1,
  });
  const carbonMaterial = new THREE.MeshStandardMaterial({
    color: 0x14171a,
    roughness: 0.44,
    metalness: 0.4,
    envMapIntensity: 0.7,
  });
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0x0a1118,
    metalness: 0.22,
    roughness: 0.075,
    clearcoat: 0.6,
    clearcoatRoughness: 0.06,
    transparent: true,
    opacity: 0.93,
    envMapIntensity: 1.25,
    depthWrite: false,
  });
  const blackMatte = new THREE.MeshStandardMaterial({ color: 0x0a0b0c, roughness: 0.82, metalness: 0.05 });
  const rimMaterial = new THREE.MeshStandardMaterial({
    color: style === 'suv' ? 0x70757c : 0xa2a8ae,
    roughness: 0.28,
    metalness: 0.94,
    envMapIntensity: 1.05,
  });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x0c0d0e, roughness: 0.94, metalness: 0 });
  const headMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff1d6,
    emissive: 0xffdca8,
    emissiveIntensity: 3.0,
    roughness: 0.3,
  });
  const tailMaterial = new THREE.MeshStandardMaterial({
    color: 0x4a0505,
    emissive: 0xff160e,
    emissiveIntensity: 1.15,
    roughness: 0.28,
  });
  const roofMaterial = style === 'hypercar' || style === 'supercar' ? carbonMaterial : paintMaterial;
  const paintTargets = [paintMaterial];
  if (roofMaterial === paintMaterial) paintTargets.push(paintMaterial);

  // ── Scene graph ─────────────────────────────────────────────────────────────
  const group = new THREE.Group();
  group.name = name;
  const visual = new THREE.Group();
  visual.name = 'visual';
  group.add(visual);
  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  visual.add(chassis);

  const add = (parent, geometry, material, x, y, z, opts = {}) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    parent.add(mesh);
    return mesh;
  };

  // Main body + glass canopy + roof.
  add(chassis, g.bodyGeo, paintMaterial, 0, 0, 0);
  const greenhouse = add(chassis, g.ghGeo, glass, 0, 0, 0, { receiveShadow: false, castShadow: false });
  greenhouse.renderOrder = 2;
  add(chassis, g.roofGeo, roofMaterial, 0, g.roofY, g.roofZ, { castShadow: !low });

  // Underbody.
  add(chassis, g.underGeo, blackMatte, 0, 0.3, 0, { castShadow: false, receiveShadow: false });

  // Front end.
  add(chassis, g.grilleGeo, blackMatte, 0, g.grilleY, hl + 0.025, { receiveShadow: false });
  add(chassis, g.splitterGeo, carbonMaterial, 0, g.bottom + 0.035, hl - 0.04, { castShadow: !low });
  const headZ = hl - 0.035;
  const headY = g.frontTop - 0.095;
  const headX = halfW * 0.62;
  add(chassis, g.headGeo, headMaterial, -headX, headY, headZ, { rotation: [0, -0.22, 0], castShadow: false, receiveShadow: false });
  add(chassis, g.headGeo, headMaterial, headX, headY, headZ, { rotation: [0, 0.22, 0], castShadow: false, receiveShadow: false });

  // Rear end.
  const tailY = g.rearTop - 0.085;
  const tailX = halfW * (style === 'hypercar' || style === 'supercar' ? 0.38 : 0.55);
  add(chassis, g.tailGeo, tailMaterial, -tailX, tailY, -hl - 0.012, { castShadow: false, receiveShadow: false });
  add(chassis, g.tailGeo, tailMaterial, tailX, tailY, -hl - 0.012, { castShadow: false, receiveShadow: false });
  add(chassis, g.diffuserGeo, blackMatte, 0, g.bottom + 0.17, -hl + 0.03, { castShadow: false });

  // Rear wing for supercars / hypercars.
  if (style === 'supercar' || style === 'hypercar') {
    const wingY = g.deck + (style === 'hypercar' ? 0.16 : 0.09);
    const wingZ = -hl + 0.16;
    const wingGeo = cached(`wing:${style}:${halfW.toFixed(2)}`, () => {
      const wing = new THREE.BoxGeometry(halfW * 1.7, 0.035, 0.34);
      return wing;
    });
    add(chassis, wingGeo, carbonMaterial, 0, wingY, wingZ, { castShadow: !low });
    if (!low) {
      const strutGeo = cached(`strut:${style}:${g.deck.toFixed(2)}`, () =>
        new THREE.BoxGeometry(0.045, Math.max(0.08, style === 'hypercar' ? 0.16 : 0.09), 0.18)
      );
      add(chassis, strutGeo, carbonMaterial, -halfW * 0.55, (wingY + g.deck) / 2, wingZ + 0.02, { castShadow: false });
      add(chassis, strutGeo, carbonMaterial, halfW * 0.55, (wingY + g.deck) / 2, wingZ + 0.02, { castShadow: false });
    }
  }

  // Mirrors / exhaust tips on normal-detail cars.
  if (!low) {
    const mirrorGeo = new RoundedBoxGeometry(0.19, 0.085, 0.13, 2, 0.04);
    const mirrorY = g.belt + 0.035;
    add(chassis, mirrorGeo, paintMaterial, -halfW - 0.06, mirrorY, hl * 0.28, { castShadow: false });
    add(chassis, mirrorGeo, paintMaterial, halfW + 0.06, mirrorY, hl * 0.28, { castShadow: false });
    const pipeGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.15, 12);
    pipeGeo.rotateX(Math.PI / 2);
    add(chassis, pipeGeo, rimMaterial, -halfW * 0.52, g.bottom + 0.2, -hl - 0.075, { castShadow: false });
    add(chassis, pipeGeo, rimMaterial, halfW * 0.52, g.bottom + 0.2, -hl - 0.075, { castShadow: false });
  }

  // ── Wheels ──────────────────────────────────────────────────────────────────
  const wheels = [];
  const wheelbase = Math.max(1.9, (car.specs.wheelbaseMm || L * 610) / 1000);
  const wheelX = halfW - 0.075;
  const wheelZ = wheelbase / 2;
  const wheelDefs = [
    { key: 'fl', side: -1, front: true, x: -wheelX, z: wheelZ },
    { key: 'fr', side: 1, front: true, x: wheelX, z: wheelZ },
    { key: 'rl', side: -1, front: false, x: -wheelX, z: -wheelZ },
    { key: 'rr', side: 1, front: false, x: wheelX, z: -wheelZ },
  ];

  for (const def of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(def.x, g.wheelRadius, def.z);
    visual.add(pivot);
    const orientation = new THREE.Group();
    orientation.rotation.y = def.side < 0 ? Math.PI : 0;
    pivot.add(orientation);
    const spin = new THREE.Group();
    orientation.add(spin);

    add(spin, g.tireGeo, rubber, 0, 0, 0, { castShadow: !low ? true : true });
    add(spin, g.rimGeo, rimMaterial, 0.018, 0, 0, { castShadow: false });
    add(spin, g.hubGeo, blackMatte, 0, 0, 0, { castShadow: false });

    wheels.push({
      key: def.key,
      front: def.front,
      side: def.side,
      pivot,
      spin,
      spinSign: def.side < 0 ? -1 : 1,
      position: new THREE.Vector3(def.x, g.wheelRadius, def.z),
      radius: g.wheelRadius,
    });
  }

  // ── Contact shadow ──────────────────────────────────────────────────────────
  let contactShadow = null;
  if (shadow && ts) {
    const shadowMaterial = new THREE.MeshBasicMaterial({
      map: ts.contactShadow,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
      toneMapped: false,
    });
    contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.65, L * 1.3), shadowMaterial);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.022;
    contactShadow.renderOrder = 1;
    contactShadow.castShadow = false;
    contactShadow.receiveShadow = false;
    group.add(contactShadow);
  }

  const setPaint = (nextPaintId) => {
    const next = getPaint(nextPaintId);
    paintMaterial.color.set(next.color);
    paintMaterial.metalness = next.metalness;
    paintMaterial.roughness = next.roughness;
    paintMaterial.needsUpdate = true;
    return next;
  };

  const setBrakes = (brakeInput, reverse = false) => {
    tailMaterial.emissiveIntensity = 1.15 + brakeInput * 3.0 + (reverse ? 0.7 : 0);
  };
  setPaint(paintId);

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
      blackGloss: blackMatte,
      glass,
      drlMaterial: headMaterial,
      tailMaterial,
      rimMaterial,
    },
    dimensions: {
      length: L,
      width: W,
      height: H,
      wheelbase,
    },
    car,
    source: 'procedural',
    style,
    lowDetail: low,
  };
}

export { geometryCache };
