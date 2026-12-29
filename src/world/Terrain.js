import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm2, fbm3, mulberry32, ridged2, smoothstep } from '../utils/noise.js';
import { makeRockBumpTexture } from '../utils/textures.js';

// Drivable bounds for the vehicle. The slab and scenery extend past these.
export const PARK_BOUNDS = Object.freeze({ minX: -44, maxX: 44, minZ: -31.5, maxZ: 49.5 });

// Asphalt slab footprint: 96 m × 94 m, centered at z = 9.
export const LOT = Object.freeze({
  minX: -48,
  maxX: 48,
  minZ: -38,
  maxZ: 56,
  centerZ: 9,
  width: 96,
  depth: 94,
});

/**
 * Height of the natural terrain at a world position. The flat pad under the lot
 * is at −0.28 m (the slab sits on top), and hills/mountains rise away from it.
 */
export function terrainHeight(x, z) {
  const dx = Math.max(Math.abs(x) - 53, 0);
  const dz = Math.max(Math.abs(z - 9) - 52, 0);
  const d = Math.hypot(dx, dz);

  // A shallow alpine bowl around Start Park, then a broad valley floor before
  // the ridgeline begins far enough away to keep the sunset sky in frame.
  const field = smoothstep(1, 75, d);
  const hills = fbm2(x * 0.010 + 11.3, z * 0.010 - 4.7, 4) - 0.48;
  const midRidge = ridged2(x * 0.02 + 2.1, z * 0.02 + 8.4, 4);
  const far = smoothstep(130, 760, d);
  const mountainShape = 24 + midRidge * 94 + fbm2(x * 0.0038 + 30, z * 0.0038 - 17, 4) * 36;

  let h = -0.28 + field * (hills * 11 + midRidge * 4.5);
  h += Math.pow(far, 1.15) * mountainShape;
  h += field * (fbm2(x * 0.06 + 5.2, z * 0.06 - 2.8, 3) - 0.5) * 1.1;
  return h;
}

function buildTerrainMesh() {
  const SIZE = 2600;
  const SEGMENTS = 200;
  const geometry = new THREE.PlaneGeometry(SIZE, SIZE, SEGMENTS, SEGMENTS);
  geometry.rotateX(-Math.PI / 2);

  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);

  const scrub = new THREE.Color().setStyle('#4b4d34');
  const scrubDry = new THREE.Color().setStyle('#7c6f51');
  const dirt = new THREE.Color().setStyle('#655442');
  const rockDark = new THREE.Color().setStyle('#463f39');
  const rockMid = new THREE.Color().setStyle('#7b6d5f');
  const rockLight = new THREE.Color().setStyle('#a39380');
  const snow = new THREE.Color().setStyle('#e0e5ec');
  const color = new THREE.Color();
  const lowColor = new THREE.Color();
  const rockColor = new THREE.Color();

  for (let i = 0; i < position.count; i += 1) {
    const x = position.getX(i);
    const z = position.getZ(i);
    const h = terrainHeight(x, z);
    position.setY(i, h);

    const step = 4.5;
    const dhx = (terrainHeight(x + step, z) - terrainHeight(x - step, z)) / (step * 2);
    const dhz = (terrainHeight(x, z + step) - terrainHeight(x, z - step)) / (step * 2);
    const slope = Math.hypot(dhx, dhz);

    const variation = fbm2(x * 0.014 + 9.1, z * 0.014 - 2.6, 4);
    const patch = fbm2(x * 0.05 - 3.2, z * 0.05 + 7.7, 3);

    lowColor.copy(scrub).lerp(scrubDry, smoothstep(0.34, 0.7, variation));
    lowColor.lerp(dirt, smoothstep(0.55, 0.9, patch) * 0.55);

    rockColor.copy(rockDark).lerp(rockMid, smoothstep(0.32, 0.68, patch));
    rockColor.lerp(rockLight, smoothstep(0.62, 0.92, variation) * 0.5);

    const rockMix = Math.max(
      smoothstep(7, 38, h),
      smoothstep(0.28, 0.8, slope) * smoothstep(1.2, 10, h)
    );
    color.copy(lowColor).lerp(rockColor, rockMix);

    let snowMix =
      smoothstep(44, 86, h) *
      (1 - smoothstep(0.58, 1.0, slope)) *
      smoothstep(0.3, 0.6, fbm2(x * 0.02 + 2.2, z * 0.02 - 8.4, 3));
    snowMix = Math.min(1, snowMix * 1.35);
    color.lerp(snow, snowMix);

    colors[i * 3] = color.r;
    colors[i * 3 + 1] = color.g;
    colors[i * 3 + 2] = color.b;
  }

  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.97,
    metalness: 0.0,
    envMapIntensity: 0.3,
    dithering: true,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = 'Alpine terrain';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.frustumCulled = true;
  return mesh;
}

// ─────────────────────────────────────────────────────────────────────────────
// Rocks
// ─────────────────────────────────────────────────────────────────────────────

function createRockGeometry(seed, widthSegments = 24, heightSegments = 16) {
  const geometry = new THREE.SphereGeometry(1, widthSegments, heightSegments);
  const position = geometry.attributes.position;
  const vertex = new THREE.Vector3();

  for (let i = 0; i < position.count; i += 1) {
    vertex.fromBufferAttribute(position, i).normalize();
    const nx = vertex.x;
    const ny = vertex.y;
    const nz = vertex.z;

    const broad = fbm3(nx * 1.45 + seed * 0.13, ny * 1.25 + seed * 0.07, nz * 1.45 - seed * 0.11, 4);
    const ridge = 1 - Math.abs(fbm3(nx * 2.9 + seed * 0.31, ny * 2.2 + seed * 0.05, nz * 2.9 + seed * 0.17, 3) * 2 - 1);
    const crag = Math.pow(ridge, 1.65);
    const angle = Math.atan2(nz, nx);
    const flutes = Math.sin(angle * 5 + seed * 0.7 + ny * 2.2);
    const ledges = Math.sin(ny * 6.5 + broad * 5.2 + seed) * 0.03;

    const radius = 0.58 + broad * 0.52 + crag * 0.34 + flutes * 0.038 + ledges;
    let x = nx * radius;
    let y = ny * radius;
    let z = nz * radius;

    // Cleaved side planes: blocky scarps rather than soap-bar curves.
    if (Math.abs(nx) > 0.6) x *= 0.85 + broad * 0.1;
    if (Math.abs(nz) > 0.6) z *= 0.87 + crag * 0.08;

    // Flatten the base into a grounded foot.
    if (y < -0.3) {
      y = -0.3 + (y + 0.3) * 0.15;
      x *= 1.06;
      z *= 1.06;
    }

    // Chop the summit at a noise-varied height; some formations become
    // ledged mesas while others keep a jagged peak.
    const cap = 0.58 + (broad - 0.5) * 0.5;
    if (y > cap) y = cap + (y - cap) * 0.32;

    position.setXYZ(i, x, y, z);
  }

  geometry.computeBoundingBox();
  const minY = geometry.boundingBox.min.y;
  const maxY = geometry.boundingBox.max.y;
  geometry.translate(0, -minY, 0);
  geometry.computeBoundingBox();
  // Keep the sphere UVs for the bump map; flat shading supplies crisp facets.
  geometry.computeVertexNormals();
  const height = Math.max(0.001, maxY - minY);

  const colors = new Float32Array(position.count * 3);
  const dark = new THREE.Color().setStyle('#463d36');
  const mid = new THREE.Color().setStyle('#7e6f61');
  const light = new THREE.Color().setStyle('#b7a48e');
  const moss = new THREE.Color().setStyle('#585238');
  const col = new THREE.Color();

  for (let i = 0; i < position.count; i += 1) {
    const px = position.getX(i);
    const py = position.getY(i);
    const pz = position.getZ(i);
    const n = fbm3(px * 1.7 + seed * 0.2, py * 1.3 + seed * 0.09, pz * 1.7, 3);
    const fine = fbm3(px * 5.4 + seed, py * 4.6, pz * 5.4 - seed, 2);
    const ridge = 1 - Math.abs(fbm3(px * 2.6 + seed * 0.4, py * 1.9, pz * 2.6, 3) * 2 - 1);
    const tone = Math.min(
      1,
      Math.max(0, 0.44 + (n - 0.5) * 1.05 + (fine - 0.5) * 0.35 + (ridge - 0.5) * 0.3)
    );

    col.copy(dark).lerp(mid, smoothstep(0.16, 0.56, tone)).lerp(light, smoothstep(0.55, 0.88, tone));
    const band = 0.5 + 0.5 * Math.sin((py / height) * 13 + n * 7.0 + seed * 0.7);
    col.multiplyScalar(0.78 + band * 0.34);
    col.multiplyScalar(0.86 + ridge * 0.24);
    const foot = 1 - smoothstep(0, 0.26, py / height);
    col.lerp(moss, foot * 0.24);

    colors[i * 3] = col.r;
    colors[i * 3 + 1] = col.g;
    colors[i * 3 + 2] = col.b;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

  return geometry;
}

const ROCK_PLACEMENTS = [
  // Near the lot perimeter (just beyond the guardrail)
  [-57.5, -12, 4.4, 4.2, 3.8, 0.4],
  [-56.5, 22, 3.3, 3.1, 3.6, 1.7],
  [-54.5, -34, 4.0, 4.2, 3.4, 2.6],
  [-62, 42, 5.8, 6.2, 5.2, 0.8],
  [57.5, -17, 4.2, 4.3, 4.0, 2.1],
  [58, 19, 3.5, 3.1, 3.8, 4.2],
  [55, -33, 3.0, 3.0, 3.2, 5.4],
  [63, 39, 5.5, 5.6, 5.0, 3.3],
  // Framing the Start Park arch, leaving the sky open in the middle
  [-47, -52, 4.2, 4.8, 3.6, 0.9],
  [46, -53, 4.6, 5.0, 3.8, 2.8],
  [-32, -64, 3.4, 3.8, 3.2, 4.7],
  [32, -68, 4.0, 4.2, 3.6, 1.3],
  // East and west walls
  [-68, 2, 6.0, 7.0, 5.0, 5.1],
  [71, 1, 6.5, 7.5, 5.4, 2.2],
  // Beyond the circuit gate
  [14, 71, 5.0, 5.2, 4.6, 0.6],
  [-25, 73, 4.6, 4.8, 4.2, 1.9],
  [49, 70, 6.0, 6.2, 5.2, 3.6],
  // Mid-distance crags, kept off the central sightline to the sky
  [-88, -64, 9, 12, 8, 0.2],
  [86, -58, 10, 13, 8, 2.0],
  [-44, -110, 11, 14, 9, 4.0],
  [58, -122, 10, 13, 9, 1.1],
];

function buildRocks(group, renderer) {
  const rockBump = makeRockBumpTexture(renderer);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.015,
    envMapIntensity: 0.34,
    bumpMap: rockBump,
    bumpScale: 0.85,
    flatShading: true,
  });

  const geometries = [
    createRockGeometry(11.3, 24, 16),
    createRockGeometry(29.7, 24, 16),
    createRockGeometry(47.1, 22, 14),
    createRockGeometry(73.9, 26, 18),
  ];

  const buckets = [[], [], [], []];
  const rand = mulberry32(0x0c4a11);
  const placements = ROCK_PLACEMENTS.map((p) => ({ x: p[0], z: p[1], sx: p[2], sy: p[3], sz: p[4], rot: p[5], tint: 0.9 + rand() * 0.22 }));

  // Scatter 26 smaller boulders around the perimeter for natural variety.
  for (let i = 0; i < 26; i += 1) {
    const angle = (i / 26) * Math.PI * 2 + rand() * 0.22;
    const radius = 62 + rand() * 26;
    const x = Math.cos(angle) * radius * 1.08;
    const z = 9 + Math.sin(angle) * radius * 0.95;
    if (x > -58 && x < 58 && z > -46 && z < 66) {
      i -= 1;
      continue;
    }
    // Keep the view corridor behind the Start Park sign open to the sky.
    if (x > -34 && x < 34 && z < -45 && z > -180) continue;
    const s = 0.8 + rand() * 2.0;
    placements.push({
      x,
      z,
      sx: s * (0.9 + rand() * 0.4),
      sy: s * (0.8 + rand() * 0.7),
      sz: s * (0.9 + rand() * 0.4),
      rot: rand() * Math.PI * 2,
      tint: 0.82 + rand() * 0.34,
    });
  }

  placements.forEach((placement, index) => {
    buckets[index % buckets.length].push(placement);
  });

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const meshes = [];

  buckets.forEach((bucket, bucketIndex) => {
    if (!bucket.length) return;
    const mesh = new THREE.InstancedMesh(geometries[bucketIndex], material, bucket.length);
    mesh.name = `Rock field ${bucketIndex + 1}`;
    for (let i = 0; i < bucket.length; i += 1) {
      const p = bucket[i];
      const groundY = terrainHeight(p.x, p.z);
      dummy.position.set(p.x, groundY - p.sy * 0.13, p.z);
      dummy.rotation.set(0, p.rot, 0);
      dummy.scale.set(p.sx, p.sy, p.sz);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      tint.setRGB(p.tint, p.tint, p.tint);
      mesh.setColorAt(i, tint);
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    meshes.push(mesh);
  });

  return { meshes, material, rockBump };
}

// ─────────────────────────────────────────────────────────────────────────────
// Trees
// ─────────────────────────────────────────────────────────────────────────────

function buildTrees(group) {
  const trunkGeometry = new THREE.CylinderGeometry(0.13, 0.24, 2.5, 7);
  trunkGeometry.translate(0, 1.25, 0);

  const c1 = new THREE.ConeGeometry(1.55, 2.9, 8);
  c1.translate(0, 3.05, 0);
  const c2 = new THREE.ConeGeometry(1.22, 2.6, 8);
  c2.translate(0, 4.3, 0);
  const c3 = new THREE.ConeGeometry(0.86, 2.25, 8);
  c3.translate(0, 5.45, 0);
  const foliageGeometry = mergeGeometries([c1, c2, c3], false);

  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: 0x3a2a1e,
    roughness: 0.95,
    metalness: 0,
  });
  const foliageMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.93,
    metalness: 0,
    envMapIntensity: 0.25,
    vertexColors: false,
  });

  const placements = [];
  const rand = mulberry32(0x7ee5);
  const addTree = (x, z, scale, tint) => {
    placements.push({ x, z, scale, tint, rot: rand() * Math.PI * 2 });
  };

  // Hand-placed groups framing the Start Park arch and the lot shoulders.
  const handPlaced = [
    [-16, -49, 1.35], [-23, -53, 1.15], [11, -50, 1.25], [18, -55, 1.4],
    [28, -49, 1.1], [-34, -52, 1.25], [-6, -58, 1.5], [6, -64, 1.35],
    [-40, -43, 1.15], [42, -45, 1.2], [-51, -22, 1.1], [52, -24, 1.05],
    [-50, 28, 1.2], [53, 29, 1.15], [-45, 52, 1.2], [44, 54, 1.25],
    [-58, 8, 1.3], [61, 7, 1.2], [11, 64, 1.15], [-13, 67, 1.25],
  ];
  for (const [x, z, scale] of handPlaced) {
    addTree(x, z, scale, 0.78 + rand() * 0.28);
  }

  // A ring of forest around the plateau.
  for (let i = 0; i < 150; i += 1) {
    const angle = rand() * Math.PI * 2;
    const radius = 72 + rand() * 115;
    const x = Math.cos(angle) * radius * 1.12;
    const z = 9 + Math.sin(angle) * radius;
    if (x > -59 && x < 59 && z > -47 && z < 67) continue;
    if (terrainHeight(x, z) > 105) continue;
    addTree(x, z, 0.82 + rand() * 1.15, 0.66 + rand() * 0.36);
  }

  // Copses on the side slopes (denser, shorter silhouettes).
  for (let i = 0; i < 70; i += 1) {
    const side = rand() > 0.5 ? 1 : -1;
    const x = side * (62 + rand() * 42);
    const z = -30 + rand() * 92;
    addTree(x, z, 0.75 + rand() * 0.85, 0.7 + rand() * 0.32);
  }

  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();
  const trunkMesh = new THREE.InstancedMesh(trunkGeometry, trunkMaterial, placements.length);
  const foliageMesh = new THREE.InstancedMesh(foliageGeometry, foliageMaterial, placements.length);
  trunkMesh.name = 'Conifer trunks';
  foliageMesh.name = 'Conifer forest';
  trunkMesh.castShadow = true;
  foliageMesh.castShadow = true;
  trunkMesh.receiveShadow = true;
  foliageMesh.receiveShadow = true;

  const greenA = new THREE.Color().setStyle('#2f3d27');
  const greenB = new THREE.Color().setStyle('#5a5632');
  const greenC = new THREE.Color().setStyle('#25362a');

  placements.forEach((p, i) => {
    const y = terrainHeight(p.x, p.z) - 0.1;
    dummy.position.set(p.x, y, p.z);
    dummy.rotation.set(0, p.rot, 0);
    dummy.scale.setScalar(p.scale);
    dummy.updateMatrix();
    trunkMesh.setMatrixAt(i, dummy.matrix);
    foliageMesh.setMatrixAt(i, dummy.matrix);

    const blend = rand();
    tint.copy(greenA).lerp(blend > 0.55 ? greenB : greenC, 0.35 + rand() * 0.45);
    tint.multiplyScalar(p.tint);
    foliageMesh.setColorAt(i, tint);
  });

  trunkMesh.instanceMatrix.needsUpdate = true;
  foliageMesh.instanceMatrix.needsUpdate = true;
  if (foliageMesh.instanceColor) foliageMesh.instanceColor.needsUpdate = true;
  trunkMesh.computeBoundingSphere();
  foliageMesh.computeBoundingSphere();

  group.add(trunkMesh, foliageMesh);
  return { trunkMesh, foliageMesh, count: placements.length };
}

// ─────────────────────────────────────────────────────────────────────────────
// Public
// ─────────────────────────────────────────────────────────────────────────────

export function buildTerrain(scene, renderer) {
  const group = new THREE.Group();
  group.name = 'Alpine terrain';
  scene.add(group);

  const terrainMesh = buildTerrainMesh();
  group.add(terrainMesh);

  const rocks = buildRocks(group, renderer);
  const trees = buildTrees(group);

  return { group, terrainMesh, rocks, trees };
}
