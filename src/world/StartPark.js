import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { createM4 } from '../vehicles/CarFactory.js';
import { LOT } from './Terrain.js';
import {
  makeArrowDecal,
  makeAsphaltTextures,
  makeBrandBoardTexture,
  makeCheckeredDecal,
  makeCircuitSignTexture,
  makeClosedBarrierTexture,
  makeConcreteTexture,
  makeDealershipSignTexture,
  makeGarageSignTexture,
  makeHazardTexture,
  makeLabSignTexture,
  makeM4BayDecal,
  makePlaqueTexture,
  makeStartParkSignTexture,
} from '../utils/textures.js';

export const SPAWN = Object.freeze({ x: 0, z: -9.2, yaw: 0 });

// Interaction points in Start Park. Shared by the world, HUD minimap and input.
export const ZONES = [
  {
    id: 'garage',
    short: 'Garage',
    name: 'M4 Garage',
    kicker: 'PAINT & DETAILING',
    x: -26.2,
    z: 6.0,
    radius: 4.7,
  },
  {
    id: 'dealership',
    short: 'Dealership',
    name: 'Apex Dealership',
    kicker: 'SHOWROOM · 186 CARS',
    x: 25.4,
    z: 7.0,
    radius: 4.8,
  },
  {
    id: 'lab',
    short: 'Upgrades',
    name: 'Apex Performance Lab',
    kicker: 'TUNING · 9 PARTS',
    x: 26.6,
    z: -23.0,
    radius: 4.5,
  },
  {
    id: 'race',
    short: 'Race',
    name: 'Apex Circuit Gate',
    kicker: 'ALPINE LOOP · 3 LAPS',
    x: 0,
    z: 38.7,
    radius: 5.2,
  },
];

export const MAP_BUILDINGS = [
  { x: -36, z: 6, w: 12, d: 14, label: 'G' },
  { x: 36, z: 7, w: 12, d: 18, label: 'D' },
  { x: 36.5, z: -23, w: 10, d: 14, label: 'L' },
];

function roundedBoxGeometry(w, h, d, r, segments = 3) {
  return new RoundedBoxGeometry(w, h, d, segments, Math.min(r, Math.min(w, h, d) * 0.46));
}

export class StartPark {
  constructor(scene, renderer) {
    this.scene = scene;
    this.renderer = renderer;
    this.group = new THREE.Group();
    this.group.name = 'Start Park';
    scene.add(this.group);

    this.colliders = [];
    this.markers = [];
    this.showroom = null;
    this.time = 0;
    this.zoneStates = new Map(ZONES.map((zone) => [zone.id, { ...zone, visited: false }]));

    this.createMaterials();
    this.buildLot();
    this.buildGuardrails();
    this.buildGroundGraphics();
    this.buildStartParkArch();
    this.buildGarage();
    this.buildDealership();
    this.buildLab();
    this.buildRaceGate();
    this.buildLamps();
    this.buildProps();
    this.buildMarkers();
  }

  // ── Materials ───────────────────────────────────────────────────────────────

  createMaterials() {
    const anisotropy = Math.min(this.renderer.capabilities.getMaxAnisotropy(), 16);
    this.tex = {
      asphalt: makeAsphaltTextures(this.renderer),
      concrete: makeConcreteTexture(this.renderer),
      hazard: makeHazardTexture(),
      garageSign: makeGarageSignTexture(),
      dealershipSign: makeDealershipSignTexture(),
      labSign: makeLabSignTexture(),
      circuitSign: makeCircuitSignTexture(),
      startParkSign: makeStartParkSignTexture(),
      brandBoard: makeBrandBoardTexture(),
      closedBanner: makeClosedBarrierTexture(),
      garagePlaque: makePlaqueTexture('M4 GARAGE', 'SERVICE BAY 01 · PAINT & DETAILING'),
    };
    this.tex.asphalt.map.repeat.set(11, 11);
    this.tex.asphalt.bumpMap.repeat.set(11, 11);
    this.tex.concrete.anisotropy = anisotropy;

    this.mat = {
      asphalt: new THREE.MeshStandardMaterial({
        map: this.tex.asphalt.map,
        bumpMap: this.tex.asphalt.bumpMap,
        bumpScale: 0.065,
        roughness: 0.87,
        metalness: 0.06,
        envMapIntensity: 0.42,
        dithering: true,
      }),
      concrete: new THREE.MeshStandardMaterial({
        map: this.tex.concrete,
        color: 0xc9c3b9,
        roughness: 0.93,
        metalness: 0.0,
        envMapIntensity: 0.28,
      }),
      concreteDark: new THREE.MeshStandardMaterial({
        map: this.tex.concrete,
        color: 0x565454,
        roughness: 0.92,
        metalness: 0.0,
        envMapIntensity: 0.25,
      }),
      polishedConcrete: new THREE.MeshStandardMaterial({
        map: this.tex.concrete,
        color: 0xbcb3a6,
        roughness: 0.36,
        metalness: 0.12,
        envMapIntensity: 0.62,
      }),
      interiorWall: new THREE.MeshStandardMaterial({
        map: this.tex.concrete,
        color: 0x8c857c,
        roughness: 0.86,
        metalness: 0.02,
        envMapIntensity: 0.3,
      }),
      charcoal: new THREE.MeshStandardMaterial({
        color: 0x15181b,
        roughness: 0.67,
        metalness: 0.42,
        envMapIntensity: 0.55,
      }),
      cladding: new THREE.MeshStandardMaterial({
        color: 0x1d2125,
        roughness: 0.58,
        metalness: 0.55,
        envMapIntensity: 0.6,
      }),
      darkMetal: new THREE.MeshStandardMaterial({
        color: 0x171b1f,
        roughness: 0.43,
        metalness: 0.82,
        envMapIntensity: 0.8,
      }),
      steel: new THREE.MeshStandardMaterial({
        color: 0xa2a7ac,
        roughness: 0.4,
        metalness: 0.9,
        envMapIntensity: 0.9,
      }),
      roofMetal: new THREE.MeshStandardMaterial({
        color: 0x1c1f22,
        roughness: 0.72,
        metalness: 0.45,
      }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xa6c0d4,
        metalness: 0.0,
        roughness: 0.055,
        transparent: true,
        opacity: 0.24,
        envMapIntensity: 1.45,
        clearcoat: 1,
        clearcoatRoughness: 0.04,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
      rubber: new THREE.MeshStandardMaterial({
        color: 0x0c0d0e,
        roughness: 0.92,
        metalness: 0.0,
      }),
      orangePaint: new THREE.MeshStandardMaterial({
        color: 0xf26b16,
        roughness: 0.58,
        metalness: 0.05,
      }),
      whitePaint: new THREE.MeshStandardMaterial({
        color: 0xeeeae0,
        roughness: 0.55,
        metalness: 0.05,
      }),
      hazard: new THREE.MeshStandardMaterial({
        map: this.tex.hazard,
        roughness: 0.6,
        metalness: 0.2,
      }),
      lightWarm: new THREE.MeshStandardMaterial({
        color: 0xfff0d8,
        emissive: 0xffc88e,
        emissiveIntensity: 3.0,
        roughness: 0.3,
      }),
      lightCool: new THREE.MeshStandardMaterial({
        color: 0xeaf3ff,
        emissive: 0xd8e8ff,
        emissiveIntensity: 2.6,
        roughness: 0.3,
      }),
      lightAmber: new THREE.MeshStandardMaterial({
        color: 0xffb257,
        emissive: 0xff8a36,
        emissiveIntensity: 2.8,
        roughness: 0.4,
      }),
      lightRed: new THREE.MeshStandardMaterial({
        color: 0xff3b24,
        emissive: 0xff1a10,
        emissiveIntensity: 3.2,
        roughness: 0.4,
      }),
      toolRed: new THREE.MeshStandardMaterial({
        color: 0x8d1414,
        roughness: 0.42,
        metalness: 0.4,
      }),
      toolDark: new THREE.MeshStandardMaterial({
        color: 0x202428,
        roughness: 0.5,
        metalness: 0.5,
      }),
      displayGlass: new THREE.MeshStandardMaterial({
        color: 0x0b1118,
        roughness: 0.08,
        metalness: 0.85,
        envMapIntensity: 1.1,
      }),
      bannerCloth: new THREE.MeshStandardMaterial({
        color: 0xffffff,
        roughness: 0.9,
        metalness: 0,
        side: THREE.DoubleSide,
      }),
      grass: new THREE.MeshStandardMaterial({
        color: 0x6c6a3d,
        roughness: 0.94,
        metalness: 0,
      }),
    };
  }

  // ── Low-level helpers ───────────────────────────────────────────────────────

  addBox(parent, w, h, d, x, y, z, material, opts = {}) {
    const geometry = opts.rounded
      ? roundedBoxGeometry(w, h, d, opts.rounded, opts.segments || 3)
      : new THREE.BoxGeometry(w, h, d);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    parent.add(mesh);
    return mesh;
  }

  addMesh(parent, geometry, material, x, y, z, opts = {}) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
    if (opts.scale) mesh.scale.setScalar(opts.scale);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    parent.add(mesh);
    return mesh;
  }

  signMaterial(texture, emissive = 0.58, options = {}) {
    return new THREE.MeshStandardMaterial({
      map: texture,
      emissiveMap: texture,
      emissive: 0xffffff,
      emissiveIntensity: emissive,
      roughness: options.roughness ?? 0.48,
      metalness: options.metalness ?? 0.16,
      transparent: options.transparent ?? false,
      side: options.side ?? THREE.FrontSide,
      envMapIntensity: 0.7,
    });
  }

  addSign(parent, texture, width, height, x, y, z, rotationY, emissive = 0.58) {
    const material = this.signMaterial(texture, emissive);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), material);
    mesh.position.set(x, y, z);
    mesh.rotation.y = rotationY;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    parent.add(mesh);
    return mesh;
  }

  addGroundDecal(parent, texture, width, depth, x, z, options = {}) {
    const material = new THREE.MeshStandardMaterial({
      map: texture,
      transparent: true,
      roughness: 0.82,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      depthWrite: false,
      side: THREE.FrontSide,
      opacity: options.opacity ?? 1,
      color: options.color ?? 0xffffff,
    });
    const geometry = new THREE.PlaneGeometry(width, depth);
    geometry.rotateX(-Math.PI / 2);
    geometry.rotateY(Math.PI + (options.rotationY || 0));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, options.y ?? 0.028, z);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    mesh.renderOrder = 1;
    parent.add(mesh);
    return mesh;
  }

  addPaintLine(parent, width, depth, x, z, material) {
    const geometry = new THREE.PlaneGeometry(width, depth);
    geometry.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, 0.026, z);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    parent.add(mesh);
    return mesh;
  }

  addColliderBox(minX, maxX, minZ, maxZ) {
    this.colliders.push({ type: 'box', minX, maxX, minZ, maxZ });
  }

  addColliderCircle(x, z, r) {
    this.colliders.push({ type: 'circle', x, z, r });
  }

  // ── Asphalt slab ────────────────────────────────────────────────────────────

  buildLot() {
    const geometry = new THREE.BoxGeometry(LOT.width, 0.56, LOT.depth);
    const sideMaterials = [
      this.mat.concreteDark,
      this.mat.concreteDark,
      this.mat.asphalt,
      this.mat.concreteDark,
      this.mat.concreteDark,
      this.mat.concreteDark,
    ];
    const lot = new THREE.Mesh(geometry, sideMaterials);
    lot.position.set(0, -0.28, LOT.centerZ);
    lot.receiveShadow = true;
    lot.castShadow = false;
    this.group.add(lot);

    // A slim concrete kerb edge catches warm light around the tarmac.
    const edgeMat = this.mat.concreteDark;
    this.addBox(this.group, LOT.width + 0.5, 0.14, 0.28, 0, 0.03, LOT.minZ - 0.15, edgeMat, {
      castShadow: false,
    });
    this.addBox(this.group, LOT.width + 0.5, 0.14, 0.28, 0, 0.03, LOT.maxZ + 0.15, edgeMat, {
      castShadow: false,
    });
    this.addBox(this.group, 0.28, 0.14, LOT.depth, LOT.minX - 0.15, 0.03, LOT.centerZ, edgeMat, {
      castShadow: false,
    });
    this.addBox(this.group, 0.28, 0.14, LOT.depth, LOT.maxX + 0.15, 0.03, LOT.centerZ, edgeMat, {
      castShadow: false,
    });
  }

  // ── W-beam guardrails around the plateau ───────────────────────────────────

  buildGuardrails() {
    const group = new THREE.Group();
    group.name = 'Perimeter guardrails';
    this.group.add(group);

    const railRuns = [
      // South edge behind the Start Park arch / spawn
      { axis: 'x', fixed: -31.95, from: -44.6, to: 44.6 },
      // East & west
      { axis: 'z', fixed: -44.55, from: -31.9, to: 51.2 },
      { axis: 'z', fixed: 44.55, from: -31.9, to: 51.2 },
      // North shoulders either side of the circuit barriers
      { axis: 'x', fixed: 50.9, from: -44.6, to: -15.8 },
      { axis: 'x', fixed: 50.9, from: 15.8, to: 44.6 },
    ];

    const postPositions = [];
    for (const run of railRuns) {
      const length = run.to - run.from;
      const center = (run.from + run.to) / 2;
      if (run.axis === 'x') {
        this.addBox(group, length, 0.3, 0.085, center, 0.6, run.fixed, this.mat.steel, {
          rounded: 0.035,
          castShadow: true,
        });
        this.addBox(group, length, 0.09, 0.055, center, 0.35, run.fixed, this.mat.darkMetal, {
          castShadow: false,
        });
        for (let x = run.from + 1.5; x < run.to; x += 3.9) {
          postPositions.push([x, run.fixed]);
        }
      } else {
        this.addBox(group, 0.085, 0.3, length, run.fixed, 0.6, center, this.mat.steel, {
          rounded: 0.035,
          castShadow: true,
        });
        this.addBox(group, 0.055, 0.09, length, run.fixed, 0.35, center, this.mat.darkMetal, {
          castShadow: false,
        });
        for (let z = run.from + 1.5; z < run.to; z += 3.9) {
          postPositions.push([run.fixed, z]);
        }
      }
    }

    const postGeometry = new THREE.BoxGeometry(0.108, 1.04, 0.108);
    const postMaterial = this.mat.darkMetal;
    const posts = new THREE.InstancedMesh(postGeometry, postMaterial, postPositions.length);
    const dummy = new THREE.Object3D();
    postPositions.forEach(([x, z], index) => {
      dummy.position.set(x, 0.5, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      posts.setMatrixAt(index, dummy.matrix);
    });
    posts.instanceMatrix.needsUpdate = true;
    posts.castShadow = true;
    posts.receiveShadow = true;
    group.add(posts);

    // Small amber reflectors make the boundary readable at speed.
    const reflectorGeometry = new THREE.BoxGeometry(0.2, 0.075, 0.03);
    const reflectorMaterial = this.mat.lightAmber;
    const reflectors = [];
    for (const run of railRuns) {
      for (let t = run.from + 6; t < run.to - 2; t += 11.5) {
        reflectors.push(
          run.axis === 'x'
            ? { x: t, z: run.fixed, ry: 0 }
            : { x: run.fixed, z: t, ry: Math.PI / 2 }
        );
      }
    }
    reflectors.forEach((r) => {
      const mesh = this.addBox(group, 0.2, 0.075, 0.035, r.x, 0.61, r.z, reflectorMaterial, {
        castShadow: false,
        receiveShadow: false,
      });
      mesh.rotation.y = r.ry;
    });
  }

  // ── Painted ground graphics ─────────────────────────────────────────────────

  buildGroundGraphics() {
    const g = new THREE.Group();
    g.name = 'Tarmac graphics';
    this.group.add(g);

    const bayTexture = makeM4BayDecal();
    this.addGroundDecal(g, bayTexture, 3.85, 8.1, 0, -9.2, { y: 0.03 });

    const laneMaterial = new THREE.MeshStandardMaterial({
      color: 0xe6b35f,
      roughness: 0.8,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.addPaintLine(g, 0.14, 32.5, -3.6, 18.2, laneMaterial);
    this.addPaintLine(g, 0.14, 32.5, 3.6, 18.2, laneMaterial);

    const arrowTexture = makeArrowDecal('rgba(255,178,87,0.86)', true);
    for (const z of [7.2, 18.0, 28.8]) {
      this.addGroundDecal(g, arrowTexture, 2.15, 4.3, 0, z, { y: 0.03 });
    }

    const checker = makeCheckeredDecal(18, 2);
    this.addGroundDecal(g, checker, 18, 2.0, 0, 37.6, { y: 0.032 });

    // Faint side lane edges in front of the buildings.
    const edgeMaterial = new THREE.MeshStandardMaterial({
      color: 0xd8d2c4,
      roughness: 0.84,
      metalness: 0.0,
      transparent: true,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    for (let i = 0; i < 10; i += 1) {
      const z = -26 + i * 7.2;
      this.addPaintLine(g, 0.11, 2.8, -28.6, z, edgeMaterial);
      this.addPaintLine(g, 0.11, 2.8, 28.6, z, edgeMaterial);
    }

    // Orange hatched keep-clear pads at the workshop fronts.
    const hazardPaint = new THREE.MeshStandardMaterial({
      map: this.tex.hazard,
      transparent: true,
      opacity: 0.78,
      roughness: 0.8,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    const hatchPad = (x, z, w, d) => {
      const geometry = new THREE.PlaneGeometry(w, d);
      geometry.rotateX(-Math.PI / 2);
      const mesh = new THREE.Mesh(geometry, hazardPaint);
      mesh.position.set(x, 0.027, z);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    };
    hatchPad(-31.2, -23.0, 2.6, 7.2);
    hatchPad(-31.2, 6.0, 2.6, 7.2);
  }

  // ── Start Park entrance arch ────────────────────────────────────────────────

  buildStartParkArch() {
    const g = new THREE.Group();
    g.name = 'Start Park arch';
    this.group.add(g);

    const archZ = -43.0;
    const pylonX = 8.75;

    // Concrete apron so the gateway sits cleanly where the lot meets the meadow.
    this.addBox(g, 20.0, 0.32, 5.0, 0, -0.1, archZ, this.mat.concreteDark, { castShadow: false });

    for (const side of [-1, 1]) {
      this.addBox(g, 1.1, 7.4, 1.1, side * pylonX, 3.68, archZ, this.mat.charcoal, {
        rounded: 0.04,
      });
      this.addBox(g, 1.75, 0.36, 1.75, side * pylonX, 0.24, archZ, this.mat.concreteDark);
      // Vertical amber guide strip on each pylon's inner face
      this.addBox(g, 0.08, 5.0, 0.08, side * (pylonX - 0.58), 3.3, archZ + 0.6, this.mat.lightAmber, {
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Sign backing board and structural rails
    this.addBox(g, 16.7, 3.86, 0.42, 0, 5.0, archZ + 0.35, this.mat.charcoal, {
      castShadow: true,
    });
    this.addBox(g, 16.9, 0.24, 0.56, 0, 3.04, archZ + 0.38, this.mat.darkMetal);
    this.addBox(g, 16.7, 0.16, 0.56, 0, 6.96, archZ + 0.38, this.mat.darkMetal);

    this.addSign(g, this.tex.startParkSign, 16.0, 3.333, 0, 5.0, archZ + 0.8, 0, 0.62);

    // Small architectural uplights grazing the sign from below.
    for (const side of [-1, 1]) {
      this.addBox(g, 0.3, 0.11, 0.3, side * 5.3, 3.2, archZ + 0.98, this.mat.lightWarm, {
        castShadow: false,
        receiveShadow: false,
      });
    }
  }

  // ── M4 Garage ───────────────────────────────────────────────────────────────

  buildGarage() {
    const g = new THREE.Group();
    g.name = 'M4 Garage';
    this.group.add(g);

    const xBack = -42.05;
    const xFront = -29.85;
    const zMin = -1.25;
    const zMax = 13.25;
    const wallTop = 6.45;
    const bayMin = 2.45;
    const bayMax = 9.55;
    const bayTop = 4.62;

    // Floor
    this.addBox(g, 12.5, 0.09, 14.7, -35.95, 0.07, 6.0, this.mat.interiorWall, {
      castShadow: false,
    });
    // Back wall + side walls + roof
    this.addBox(g, 0.42, wallTop, 14.7, xBack, wallTop / 2, 6.0, this.mat.charcoal);
    this.addBox(g, 12.8, wallTop, 0.42, -35.95, wallTop / 2, zMin, this.mat.charcoal);
    this.addBox(g, 12.8, wallTop, 0.42, -35.95, wallTop / 2, zMax, this.mat.charcoal);
    this.addBox(g, 13.1, 0.38, 15.0, -35.85, wallTop + 0.16, 6.0, this.mat.roofMetal);

    // Interior lining panels
    this.addBox(g, 0.08, 4.6, 7.2, xBack + 0.26, 3.0, 6.0, this.mat.interiorWall, {
      castShadow: false,
    });
    this.addBox(g, 11.7, 4.5, 0.08, -35.95, 2.9, zMin + 0.26, this.mat.interiorWall, {
      castShadow: false,
    });
    this.addBox(g, 11.7, 4.5, 0.08, -35.95, 2.9, zMax - 0.26, this.mat.interiorWall, {
      castShadow: false,
    });

    // Front piers and lintel (leaving a 7.1 m-wide, 4.6 m-tall bay opening)
    const pierWidthA = bayMin - zMin;
    const pierWidthB = zMax - bayMax;
    this.addBox(g, 0.42, wallTop, pierWidthA, xFront, wallTop / 2, zMin + pierWidthA / 2, this.mat.cladding);
    this.addBox(g, 0.42, wallTop, pierWidthB, xFront, wallTop / 2, bayMax + pierWidthB / 2, this.mat.cladding);
    const lintelH = wallTop - bayTop;
    this.addBox(g, 0.42, lintelH, bayMax - bayMin, xFront, bayTop + lintelH / 2, 6.0, this.mat.cladding);

    // Concrete base course on the piers
    this.addBox(g, 0.5, 0.8, pierWidthA, xFront + 0.02, 0.4, zMin + pierWidthA / 2, this.mat.concreteDark);
    this.addBox(g, 0.5, 0.8, pierWidthB, xFront + 0.02, 0.4, bayMax + pierWidthB / 2, this.mat.concreteDark);

    // Glowing amber threshold and bay light strips
    this.addBox(g, 0.08, 0.07, bayMax - bayMin - 0.15, xFront + 0.22, bayTop - 0.04, 6.0, this.mat.lightAmber, {
      castShadow: false,
      receiveShadow: false,
    });
    for (const z of [4.0, 6.0, 8.0]) {
      this.addBox(g, 0.14, 0.06, 1.15, -35.4, wallTop - 0.05, z, this.mat.lightCool, {
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Service bay ceiling
    this.addBox(g, 11.7, 0.08, 7.0, -35.95, bayTop + 0.2, 6.0, this.mat.charcoal, {
      castShadow: false,
    });

    // The sign above the bay
    this.addBox(g, 7.4, 1.9, 0.2, xFront + 0.24, 5.52, 6.0, this.mat.charcoal, {
      rounded: 0.035,
    });
    this.addSign(g, this.tex.garageSign, 7.0, 1.75, xFront + 0.56, 5.52, 6.0, Math.PI / 2, 0.7);

    // Warm work lights inside the bay
    const bayLight = new THREE.PointLight(0xffb277, 170, 24, 2.0);
    bayLight.position.set(-35.0, 4.2, 6.0);
    g.add(bayLight);

    // Back-wall plaque
    this.addSign(g, this.tex.garagePlaque, 3.4, 0.85, xBack + 0.46, 4.15, 6.0, Math.PI / 2, 0.42);

    // Workbench, tool chest and tyre rack silhouettes
    this.addBox(g, 0.55, 1.72, 2.1, xBack + 0.58, 0.94, 3.4, this.mat.toolRed, { rounded: 0.03 });
    for (let i = 0; i < 4; i += 1) {
      this.addBox(g, 0.035, 0.04, 1.55, xBack + 0.88, 0.34 + i * 0.4, 3.4, this.mat.darkMetal, {
        castShadow: false,
      });
    }
    this.addBox(g, 0.62, 0.09, 2.3, xBack + 0.6, 2.05, 8.1, this.mat.steel, {
      castShadow: false,
    });
    this.addBox(g, 0.5, 0.9, 1.4, xBack + 0.6, 0.6, 11.4, this.mat.toolDark, { rounded: 0.04 });
    // Tyre stack
    for (let i = 0; i < 4; i += 1) {
      this.addMesh(
        g,
        new THREE.TorusGeometry(0.36, 0.14, 10, 22),
        this.mat.rubber,
        -41.4,
        0.3 + i * 0.27,
        9.9,
        { rotation: [Math.PI / 2, 0, i * 0.4] }
      );
    }
    // Oil drums near the far corner
    for (let i = 0; i < 2; i += 1) {
      this.addMesh(
        g,
        new THREE.CylinderGeometry(0.28, 0.28, 0.86, 18),
        this.mat.toolDark,
        -41.3,
        0.56,
        1.5 + i * 0.68,
        {}
      );
    }

    // Small vertical amber beacon beside the bay
    this.addBox(g, 0.12, 0.5, 0.22, xFront + 0.3, 4.87, bayMin - 0.28, this.mat.lightAmber, {
      castShadow: false,
      receiveShadow: false,
    });

    this.addColliderBox(-42.5, -29.62, -1.55, 13.55);
  }

  // ── M Power Dealership ──────────────────────────────────────────────────────

  buildDealership() {
    const g = new THREE.Group();
    g.name = 'M Power Dealership';
    this.group.add(g);

    const xBack = 42.1;
    const xFront = 30.0;
    const zMin = -2.25;
    const zMax = 16.25;
    const glassMin = -1.75;
    const glassMax = 15.75;
    const wallTop = 5.95;

    // Floor and showroom plinth
    this.addBox(g, 12.4, 0.1, 18.7, 36.05, 0.06, 7.0, this.mat.polishedConcrete, {
      castShadow: false,
    });

    // Back and side walls
    this.addBox(g, 0.44, wallTop, 18.8, xBack, wallTop / 2, 7.0, this.mat.charcoal);
    this.addBox(g, 12.8, wallTop, 0.44, 36.05, wallTop / 2, zMin, this.mat.charcoal);
    this.addBox(g, 12.8, wallTop, 0.44, 36.05, wallTop / 2, zMax, this.mat.charcoal);
    this.addBox(g, 13.1, 0.4, 19.1, 36.1, wallTop + 0.15, 7.0, this.mat.roofMetal);

    // Interior back wall in warm concrete so the light reads inside
    this.addBox(g, 0.08, 4.9, 17.6, xBack - 0.27, 2.75, 7.0, this.mat.interiorWall, {
      castShadow: false,
    });

    // Front glass curtain wall (faces −X)
    const glassWidth = glassMax - glassMin;
    const glassHeight = 4.62;
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(glassWidth, glassHeight),
      this.mat.glass
    );
    glass.position.set(xFront + 0.06, 2.48, 7.0);
    glass.rotation.y = -Math.PI / 2;
    glass.renderOrder = 3;
    glass.castShadow = false;
    glass.receiveShadow = false;
    g.add(glass);

    // Mullions and frames
    const mullionPositions = [glassMin, -0.4, 2.6, 5.6, 8.6, 11.6, 14.6, glassMax];
    for (const z of mullionPositions) {
      const isEnd = z === glassMin || z === glassMax;
      this.addBox(
        g,
        isEnd ? 0.34 : 0.13,
        wallTop,
        isEnd ? 0.34 : 0.13,
        xFront - 0.02,
        wallTop / 2,
        z,
        isEnd ? this.mat.cladding : this.mat.darkMetal,
        { rounded: isEnd ? 0.025 : 0.01, castShadow: true }
      );
    }
    this.addBox(g, 0.34, 0.38, glassWidth + 0.5, xFront - 0.02, wallTop - 0.12, 7.0, this.mat.darkMetal);
    this.addBox(g, 0.28, 0.17, glassWidth + 0.4, xFront - 0.02, 0.18, 7.0, this.mat.darkMetal);
    this.addBox(g, 0.12, 0.1, glassWidth, xFront - 0.04, 3.18, 7.0, this.mat.darkMetal, {
      castShadow: false,
    });

    // Fascia sign
    this.addBox(g, 0.42, 3.15, 13.95, xFront - 0.1, 5.55, 7.0, this.mat.charcoal, {
      rounded: 0.035,
    });
    this.addSign(g, this.tex.dealershipSign, 13.6, 3.02, xFront - 0.58, 5.55, 7.0, -Math.PI / 2, 0.62);

    // Turntable display platform
    this.addMesh(
      g,
      new THREE.CylinderGeometry(2.62, 2.68, 0.14, 56),
      this.mat.darkMetal,
      36.2,
      0.16,
      7.0,
      { castShadow: false }
    );
    this.addMesh(
      g,
      new THREE.CylinderGeometry(2.48, 2.48, 0.055, 56),
      this.mat.polishedConcrete,
      36.2,
      0.25,
      7.0,
      { castShadow: false }
    );
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(2.63, 0.022, 6, 80),
      this.mat.lightAmber
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.set(36.2, 0.245, 7.0);
    g.add(ring);

    // The display car (the player's car stays the green M4; this one is showroom stock)
    const displayCar = createM4({
      renderer: this.renderer,
      paintId: 'saoPauloYellow',
      shadow: false,
      name: 'Showroom M4',
    });
    displayCar.group.position.set(36.15, 0.28, 7.0);
    displayCar.group.rotation.y = -Math.PI / 2 + 0.32;
    g.add(displayCar.group);
    this.showroom = { car: displayCar, baseY: 0.28 };

    // Interior lights and ceiling panels
    for (const z of [2.5, 7.0, 11.5]) {
      this.addBox(g, 0.16, 0.055, 2.6, 35.0, 5.52, z, this.mat.lightCool, {
        castShadow: false,
        receiveShadow: false,
      });
    }
    // One warm showroom light keeps the interior readable without layering on
    // extra point lights that every material in the scene would have to shade.
    const showroomLight = new THREE.PointLight(0xffc48d, 165, 20, 2.0);
    showroomLight.position.set(35.0, 4.15, 7.0);
    g.add(showroomLight);

    // Back-wall brand board
    this.addSign(g, this.tex.brandBoard, 6.6, 3.3, xBack - 0.54, 3.15, 7.0, -Math.PI / 2, 0.42);
    this.addBox(g, 0.2, 3.55, 6.9, xBack - 0.24, 3.15, 7.0, this.mat.charcoal, {
      rounded: 0.03,
    });

    // Low planters flanking the entrance
    for (const z of [-0.1, 14.1]) {
      this.addBox(g, 0.75, 0.55, 1.25, 29.1, 0.275, z, this.mat.concreteDark, { rounded: 0.04 });
      this.addBox(g, 0.62, 0.4, 1.1, 29.1, 0.62, z, this.mat.charcoal, { rounded: 0.05 });
      // low ornamental grass clumps
      for (let i = 0; i < 5; i += 1) {
        this.addMesh(
          g,
          new THREE.ConeGeometry(0.063, 0.62 + i * 0.08, 5),
          this.mat.grass,
          29.1 + (i % 2 === 0 ? 0.1 : -0.12),
          0.9,
          z - 0.35 + i * 0.17,
          { rotation: [0.2 * Math.sin(i), i, 0.2 * Math.cos(i)], castShadow: false }
        );
      }
    }

    this.addColliderBox(29.42, 42.7, -2.65, 16.65);
  }

  // ── Apex Performance Lab ────────────────────────────────────────────────────

  buildLab() {
    const g = new THREE.Group();
    g.name = 'Apex Performance Lab';
    this.group.add(g);

    const frontX = 31.55;
    const centerX = 36.55;
    const zMin = -30.3;
    const zMax = -15.7;
    const wallTop = 6.4;

    // Main shell
    this.addBox(g, 10.0, wallTop, zMax - zMin, centerX, wallTop / 2, -23.0, this.mat.cladding);
    this.addBox(g, 10.5, 0.38, 15.0, centerX, wallTop + 0.16, -23.0, this.mat.roofMetal);

    // Corrugated cladding ribs on the front and visible south wall
    for (let i = 0; i < 12; i += 1) {
      this.addBox(g, 0.055, wallTop - 0.3, 0.06, frontX - 0.02, wallTop / 2, zMin + 0.8 + i * 1.2, this.mat.darkMetal, {
        castShadow: false,
      });
    }
    for (let i = 0; i < 8; i += 1) {
      this.addBox(g, 0.07, wallTop - 0.4, 0.055, frontX + 0.8 + i * 1.15, wallTop / 2, zMax + 0.02, this.mat.darkMetal, {
        castShadow: false,
      });
    }

    // Concrete plinth
    this.addBox(g, 10.4, 0.4, zMax - zMin + 0.3, centerX, 0.2, -23.0, this.mat.concreteDark);

    // Roll-up door
    const doorZ = -23.0;
    const doorW = 3.9;
    const doorH = 4.35;
    this.addBox(g, 0.13, doorH, doorW, frontX - 0.12, doorH / 2 + 0.1, doorZ, this.mat.darkMetal);
    for (let i = 0; i < 10; i += 1) {
      this.addBox(g, 0.06, 0.035, doorW - 0.14, frontX - 0.2, 0.38 + i * 0.41, doorZ, this.mat.steel, {
        castShadow: false,
      });
    }
    // Hazard-striped door frame
    for (const side of [-1, 1]) {
      this.addBox(g, 0.18, doorH + 0.28, 0.25, frontX - 0.16, doorH / 2 + 0.1, doorZ + side * (doorW / 2 + 0.17), this.mat.hazard);
    }
    this.addBox(g, 0.18, 0.25, doorW + 0.58, frontX - 0.16, doorH + 0.24, doorZ, this.mat.hazard);
    // Door centre handle + small window
    this.addBox(g, 0.08, 0.06, 0.6, frontX - 0.22, 1.1, doorZ, this.mat.steel, {
      castShadow: false,
    });
    this.addBox(g, 0.035, 0.24, 0.55, frontX - 0.19, 3.0, doorZ, this.mat.lightCool, {
      castShadow: false,
      receiveShadow: false,
    });

    // Amber LED posts beside the door
    for (const side of [-1, 1]) {
      this.addBox(g, 0.07, 2.9, 0.065, frontX - 0.18, 2.0, doorZ + side * (doorW / 2 + 0.5), this.mat.lightAmber, {
        castShadow: false,
        receiveShadow: false,
      });
    }

    // Big illuminated fascia sign
    this.addBox(g, 0.27, 2.65, 10.2, frontX - 0.16, 5.45, -23.0, this.mat.charcoal, {
      rounded: 0.035,
    });
    this.addSign(g, this.tex.labSign, 9.7, 2.425, frontX - 0.52, 5.45, -23.0, -Math.PI / 2, 0.65);

    // Rooftop exhaust stacks, strongly silhouette against the sky
    for (const z of [-27.6, -26.6]) {
      this.addMesh(
        g,
        new THREE.CylinderGeometry(0.28, 0.34, 2.2, 16),
        this.mat.darkMetal,
        38.3,
        wallTop + 1.25,
        z,
        {}
      );
      this.addMesh(
        g,
        new THREE.CylinderGeometry(0.4, 0.36, 0.22, 16),
        this.mat.steel,
        38.3,
        wallTop + 2.42,
        z,
        { castShadow: false }
      );
    }
    // Wall-mounted external unit
    this.addBox(g, 0.45, 1.1, 1.6, frontX + 4.0, 4.9, zMax + 0.25, this.mat.darkMetal, {
      rounded: 0.05,
    });
    for (let i = 0; i < 5; i += 1) {
      this.addBox(g, 0.02, 0.07, 1.3, frontX + 3.76, 4.52 + i * 0.16, zMax + 0.25, this.mat.steel, {
        castShadow: false,
      });
    }

    this.addColliderBox(31.15, 41.85, -30.55, -15.45);
  }

  // ── Apex Circuit gantry and start barriers ──────────────────────────────────

  buildRaceGate() {
    const g = new THREE.Group();
    g.name = 'Apex Circuit gate';
    this.group.add(g);

    const gateZ = 44.0;
    const columnTop = 6.25;

    // Columns
    for (const side of [-1, 1]) {
      this.addBox(g, 0.62, columnTop, 0.7, side * 11.35, columnTop / 2, gateZ, this.mat.darkMetal, {
        rounded: 0.04,
      });
      this.addBox(g, 1.15, 0.38, 1.15, side * 11.35, 0.19, gateZ, this.mat.concreteDark, {
        rounded: 0.035,
      });
      // Amber blade down the inner face
      this.addBox(g, 0.075, 4.9, 0.085, side * 11.02, 2.8, gateZ - 0.36, this.mat.lightAmber, {
        castShadow: false,
        receiveShadow: false,
      });
      // Diagonal truss gussets near the top
      const brace = this.addBox(g, 0.16, 2.0, 0.16, side * 10.25, 5.3, gateZ, this.mat.steel);
      brace.rotation.z = side * 0.72;
      this.addColliderCircle(side * 11.35, gateZ, 0.7);
    }

    // Top beam and truss braces
    this.addBox(g, 23.3, 0.56, 0.72, 0, columnTop + 0.18, gateZ, this.mat.darkMetal, {
      rounded: 0.045,
    });
    for (const x of [-8.5, -5.8, -3.0, 3.0, 5.8, 8.5]) {
      this.addBox(g, 0.11, 0.5, 0.11, x, columnTop - 0.15, gateZ, this.mat.steel, {
        castShadow: false,
      });
    }
    for (let i = 0; i < 5; i += 1) {
      const zx = -9.6 + i * 4.8;
      const brace = this.addBox(g, 0.11, 1.8, 0.11, zx, columnTop + 0.25, gateZ, this.mat.steel, {
        castShadow: false,
      });
      brace.rotation.z = i % 2 === 0 ? 0.65 : -0.65;
    }

    // Sign board and illuminated face
    this.addBox(g, 16.8, 2.86, 0.3, 0, 7.95, gateZ + 0.1, this.mat.charcoal, {
      rounded: 0.04,
    });
    this.addSign(g, this.tex.circuitSign, 16.2, 2.7, 0, 7.95, gateZ - 0.3, Math.PI, 0.68);
    for (const x of [-6.2, -2.1, 2.1, 6.2]) {
      this.addBox(g, 0.12, 1.85, 0.12, x, 7.0, gateZ + 0.34, this.mat.darkMetal, { castShadow: false });
    }

    // Five starting-light pods under the beam
    for (let i = 0; i < 5; i += 1) {
      const x = -2.4 + i * 1.2;
      this.addBox(g, 0.52, 0.76, 0.34, x, columnTop - 0.46, gateZ - 0.28, this.mat.charcoal, {
        rounded: 0.065,
      });
      for (const dy of [-0.17, 0.17]) {
        this.addMesh(
          g,
          new THREE.CylinderGeometry(0.105, 0.105, 0.055, 22),
          this.mat.lightRed,
          x,
          6.68 + dy + 0.06,
          gateZ - 0.47,
          { rotation: [Math.PI / 2, 0, 0], castShadow: false, receiveShadow: false }
        );
      }
    }

    // Circuit-closed concrete barriers across the lane beyond the gate
    const concreteBarrier = new THREE.MeshStandardMaterial({
      map: this.tex.concrete,
      color: 0xb2ada3,
      roughness: 0.93,
      metalness: 0.02,
    });
    for (const x of [-12, -8, -4, 0, 4, 8, 12]) {
      this.addBox(g, 3.95, 0.95, 0.72, x, 0.48, 50.65, concreteBarrier, { rounded: 0.075 });
      this.addBox(g, 3.3, 0.16, 0.05, x, 0.62, 50.26, this.mat.hazard, { castShadow: false });
    }
    // Stop the car at the barrier face itself rather than at the outer boundary.
    this.addColliderBox(-15.9, 15.9, 50.2, 51.2);
    // Banner on posts above the barriers
    for (const x of [-5.4, 5.4]) {
      this.addBox(g, 0.14, 3.1, 0.14, x, 1.85, 50.96, this.mat.darkMetal);
    }
    this.addSign(g, this.tex.closedBanner, 11.0, 2.06, 0, 2.55, 50.7, Math.PI, 0.45);

    // Tyre walls at the circuit mouth
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row += 1) {
        for (let col = 0; col < 3; col += 1) {
          this.addMesh(
            g,
            new THREE.TorusGeometry(0.36, 0.14, 10, 22),
            this.mat.rubber,
            side * (14.3 + col * 0.78),
            0.3 + row * 0.27,
            49.9 + (row % 2) * 0.14,
            { rotation: [Math.PI / 2, 0, col * 0.5] }
          );
        }
      }
    }
  }

  // ── Lamp posts ──────────────────────────────────────────────────────────────

  buildLamps() {
    const lamps = [
      [-26.8, -19.0],
      [26.8, -19.0],
      [-26.8, 27.0],
      [26.8, 27.0],
      [-18.2, 42.0],
      [18.2, 42.0],
    ];
    const group = new THREE.Group();
    group.name = 'Lamp posts';
    this.group.add(group);

    for (const [x, z] of lamps) {
      const inward = x > 0 ? -1 : 1;
      this.addBox(group, 0.16, 6.7, 0.16, x, 3.35, z, this.mat.darkMetal, { rounded: 0.035 });
      this.addBox(group, 0.42, 0.24, 0.42, x, 0.12, z, this.mat.concreteDark, { rounded: 0.03 });
      // gently arched arm
      const arm = this.addBox(group, 1.55, 0.1, 0.11, x + inward * 0.74, 6.78, z, this.mat.darkMetal, {
        rounded: 0.03,
      });
      arm.rotation.z = inward * 0.13;
      this.addBox(group, 0.72, 0.085, 0.3, x + inward * 1.55, 6.65, z, this.mat.darkMetal, {
        rounded: 0.035,
      });
      // Emissive lens underneath
      const lens = this.addMesh(
        group,
        new THREE.PlaneGeometry(0.58, 0.22),
        this.mat.lightWarm,
        x + inward * 1.55,
        6.598,
        z,
        { rotation: [Math.PI / 2, 0, 0], castShadow: false, receiveShadow: false }
      );
      lens.renderOrder = 0;
      this.addColliderCircle(x, z, 0.38);
    }
  }

  // ── Cones, tyres and smaller props ──────────────────────────────────────────

  buildProps() {
    const g = new THREE.Group();
    g.name = 'Start Park props';
    this.group.add(g);

    // Traffic cones
    const conePositions = [
      [-29.2, 1.6, 0.1],
      [-29.2, 10.4, -0.2],
      [29.3, -1.15, 0.3],
      [29.3, 15.15, -0.15],
      [30.6, -27.0, 0.4],
      [30.6, -19.0, -0.3],
      [9.6, 41.3, 0.2],
      [-9.6, 41.3, -0.2],
      [9.6, 46.8, 0.1],
      [-9.6, 46.8, 0.2],
    ];
    for (const [x, z, yaw] of conePositions) {
      const cone = new THREE.Group();
      const body = this.addMesh(
        cone,
        new THREE.ConeGeometry(0.18, 0.56, 14),
        this.mat.orangePaint,
        0,
        0.32,
        0,
        {}
      );
      this.addBox(cone, 0.42, 0.035, 0.42, 0, 0.018, 0, this.mat.orangePaint, {
        rounded: 0.012,
        castShadow: false,
      });
      const band = this.addMesh(
        cone,
        new THREE.CylinderGeometry(0.095, 0.125, 0.11, 14, 1, true),
        this.mat.whitePaint,
        0,
        0.34,
        0,
        { castShadow: false, receiveShadow: false }
      );
      if (body) body.castShadow = true;
      if (band) band.castShadow = false;
      cone.position.set(x, 0.01, z);
      cone.rotation.y = yaw;
      g.add(cone);
    }

    // A tyre stack beside the lab front, adding garage-yard texture.
    for (let i = 0; i < 4; i += 1) {
      this.addMesh(
        g,
        new THREE.TorusGeometry(0.36, 0.14, 10, 22),
        this.mat.rubber,
        30.35,
        0.3 + i * 0.27,
        -28.3,
        { rotation: [Math.PI / 2, 0, i * 0.5] }
      );
    }
    this.addColliderCircle(30.35, -28.3, 0.55);
    for (let i = 0; i < 3; i += 1) {
      this.addMesh(
        g,
        new THREE.TorusGeometry(0.36, 0.14, 10, 22),
        this.mat.rubber,
        30.35 + (i === 2 ? 0.0 : 0.72),
        0.3 + (i === 2 ? 0.54 : 0.0),
        -28.3 + (i === 1 ? 0.62 : 0),
        { rotation: [Math.PI / 2, 0, i * 0.5] }
      );
    }

    // A few concrete wheel stops near the dealership frontage
    for (const z of [1.6, 6.0, 10.4]) {
      this.addBox(g, 0.22, 0.13, 1.0, 27.4, 0.065, z, this.mat.concreteDark, {
        rounded: 0.04,
        castShadow: true,
      });
    }
  }

  // ── Glowing interaction markers ─────────────────────────────────────────────

  buildMarkers() {
    const group = new THREE.Group();
    group.name = 'Zone markers';
    this.group.add(group);

    for (const zone of ZONES) {
      const ringMaterial = new THREE.MeshStandardMaterial({
        color: 0xffb257,
        emissive: 0xff8a36,
        emissiveIntensity: 1.7,
        roughness: 0.4,
        metalness: 0.1,
        transparent: true,
        opacity: 0.8,
      });
      const diamondMaterial = new THREE.MeshStandardMaterial({
        color: 0xffc275,
        emissive: 0xff8d3d,
        emissiveIntensity: 2.0,
        roughness: 0.35,
        metalness: 0.2,
      });

      const marker = new THREE.Group();
      marker.position.set(zone.x, 0, zone.z);

      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.05, 0.036, 8, 72), ringMaterial);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = 0.045;
      marker.add(ring);

      const ringInner = new THREE.Mesh(new THREE.TorusGeometry(1.82, 0.012, 6, 64), ringMaterial);
      ringInner.rotation.x = Math.PI / 2;
      ringInner.position.y = 0.043;
      marker.add(ringInner);

      const diamond = new THREE.Mesh(new THREE.OctahedronGeometry(0.25, 0), diamondMaterial);
      diamond.position.y = 3.65;
      marker.add(diamond);

      const stemGeometry = new THREE.CylinderGeometry(0.02, 0.13, 2.85, 12, 1, true);
      const stemMaterial = new THREE.MeshBasicMaterial({
        color: 0xffad64,
        transparent: true,
        opacity: 0.14,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const stem = new THREE.Mesh(stemGeometry, stemMaterial);
      stem.position.y = 1.75;
      marker.add(stem);

      group.add(marker);
      this.markers.push({
        id: zone.id,
        group: marker,
        ring,
        ringInner,
        diamond,
        stem,
        ringMaterial,
        diamondMaterial,
      });
    }
  }

  // ── Public API ──────────────────────────────────────────────────────────────

  setZoneVisited(id, visited) {
    const state = this.zoneStates.get(id);
    if (state) state.visited = visited;
    const marker = this.markers.find((m) => m.id === id);
    if (marker) {
      marker.ringMaterial.color.set(visited ? 0x9ee6a0 : 0xffb257);
      marker.ringMaterial.emissive.set(visited ? 0x6fe58b : 0xff8a36);
      marker.ringMaterial.emissiveIntensity = visited ? 1.25 : 1.7;
      marker.diamondMaterial.color.set(visited ? 0xb5f0ba : 0xffc275);
      marker.diamondMaterial.emissive.set(visited ? 0x76db8e : 0xff8d3d);
      marker.diamondMaterial.emissiveIntensity = visited ? 1.3 : 2.0;
    }
  }

  setAllVisited(ids) {
    for (const zone of ZONES) this.setZoneVisited(zone.id, ids.has(zone.id));
  }

  update(dt, elapsed) {
    this.time = elapsed;
    // Markers breathe and rotate gently.
    for (let i = 0; i < this.markers.length; i += 1) {
      const marker = this.markers[i];
      const pulse = 1 + Math.sin(elapsed * 1.8 + i * 1.3) * 0.035;
      marker.ring.scale.setScalar(pulse);
      marker.ringInner.scale.setScalar(1.06 - (pulse - 1) * 0.2);
      marker.diamond.rotation.y = elapsed * 0.9 + i;
      marker.diamond.position.y = 3.65 + Math.sin(elapsed * 1.35 + i * 0.8) * 0.13;
    }

    // Slow turntable rotation for the showroom display car.
    if (this.showroom) {
      this.showroom.car.group.rotation.y += dt * 0.14;
    }
  }
}
