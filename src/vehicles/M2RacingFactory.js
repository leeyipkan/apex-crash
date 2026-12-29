import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { getCar, getPaint } from './CarCatalog.js';

// Sculta exports Z-up millimetres as Y-up glTF metres. After wrapping the GLB
// and rotating -90 degrees around Y, the car points down +Z like createM4().
const MODEL_URL = './assets/models/bmw-m2-racing.glb';

// Wheel centres after the Y-up + forward-axis conversion. Sculta built the car
// with +X forward and +Y left; the +Y side lands on Three.js +X (driver side).
const WHEEL_DEFS = [
  { key: 'fl', x: 0.812, z: 1.47, front: true, side: 1, index: 0 },
  { key: 'fr', x: -0.812, z: 1.47, front: true, side: -1, index: 1 },
  { key: 'rl', x: 0.812, z: -1.387, front: false, side: 1, index: 2 },
  { key: 'rr', x: -0.812, z: -1.387, front: false, side: -1, index: 3 },
];

// Sculta instance groups: tyre/rim/brake parts spin with the wheel; calipers
// steer with the upright but stay fixed relative to the brake disc.
const SPIN_PART = /^(tyre|tyre_ring|tyre_goodyear|tyre_eagle|rim|cap|lugs|brake_disc|brake_hat)_(\d)$/;
const CALIPER_WHEEL = {
  caliper_l_0: 0,
  caliper_r_0: 1,
  caliper_l_1: 2,
  caliper_r_1: 3,
};

const WHEEL_RADIUS = 0.33;

/**
 * Load the Sculta-authored BMW M2 Racing GLB and return the same public
 * interface as createM4() so Vehicle, UI and CameraRig can drive either car.
 */
export async function createM2Racing(options = {}) {
  const {
    paintId = 'alpineWhite',
    shadow = true,
    name = 'BMW M2 Racing',
    url = MODEL_URL,
    car = getCar('bmw_m2_racing'),
  } = options;

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);

  const group = new THREE.Group();
  group.name = name;

  const visual = new THREE.Group();
  visual.name = 'visual';
  group.add(visual);

  const chassis = new THREE.Group();
  chassis.name = 'chassis';
  visual.add(chassis);

  // The Sculta model faces +X; rotate it to face +Z in the game's frame.
  const modelRoot = new THREE.Group();
  modelRoot.name = 'bmw-m2-racing-glb';
  modelRoot.rotation.y = -Math.PI / 2;
  chassis.add(modelRoot);
  modelRoot.add(gltf.scene);

  group.updateMatrixWorld(true);

  // ── Materials ───────────────────────────────────────────────────────────────
  const materialByName = new Map();
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of mats) {
      if (material && material.name && !materialByName.has(material.name)) {
        materialByName.set(material.name, material);
      }
    }
  });

  const paintMaterial = materialByName.get('alpine_white') || null;
  const glassNames = new Set(['race_glass', 'makrolon', 'headlight_lens']);
  for (const glassName of glassNames) {
    const glass = materialByName.get(glassName);
    if (!glass) continue;
    glass.transparent = true;
    glass.depthWrite = false;
    glass.side = THREE.DoubleSide;
  }
  const tailMaterials = ['tail_led', 'rain_led']
    .map((matName) => materialByName.get(matName))
    .filter(Boolean);

  // ── Wheels: split the Sculta wheel instances into steer/spin pivots ─────────
  const wheels = [];
  for (const def of WHEEL_DEFS) {
    const pivot = new THREE.Group();
    pivot.name = `wheel pivot ${def.key}`;
    pivot.position.set(def.x, WHEEL_RADIUS, def.z);
    visual.add(pivot);

    const spin = new THREE.Group();
    spin.name = `wheel spin ${def.key}`;
    pivot.add(spin);

    wheels.push({
      key: def.key,
      front: def.front,
      side: def.side,
      pivot,
      spin,
      spinSign: 1,
      position: new THREE.Vector3(def.x, WHEEL_RADIUS, def.z),
      radius: WHEEL_RADIUS,
    });
  }

  const wheelMeshes = [];
  gltf.scene.traverse((object) => {
    if (!object.isMesh) return;
    const meshName = object.name || '';
    const spinMatch = SPIN_PART.exec(meshName);
    if (spinMatch) {
      wheelMeshes.push({ object, wheelIndex: Number(spinMatch[2]), spin: true });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(CALIPER_WHEEL, meshName)) {
      wheelMeshes.push({ object, wheelIndex: CALIPER_WHEEL[meshName], spin: false });
    }
  });

  group.updateMatrixWorld(true);
  for (const entry of wheelMeshes) {
    const wheel = wheels[entry.wheelIndex];
    if (!wheel) continue;
    // attach() preserves the world transform, so the mesh keeps its original
    // pose relative to the wheel centre while becoming a child of the pivot.
    if (entry.spin) wheel.spin.attach(entry.object);
    else wheel.pivot.attach(entry.object);
  }
  group.updateMatrixWorld(true);

  // ── Shadows & render flags ──────────────────────────────────────────────────
  group.traverse((object) => {
    if (!object.isMesh) return;
    const mats = Array.isArray(object.material) ? object.material : [object.material];
    const isGlass = mats.some(
      (material) => material && (material.transparent || glassNames.has(material.name))
    );
    object.castShadow = !isGlass;
    object.receiveShadow = true;
    object.frustumCulled = true;
  });

  // ── Contact shadow (matches createM4's ground shadow card) ──────────────────
  const shadowMaterial = new THREE.ShadowMaterial({
    color: 0x000000,
    opacity: 0.34,
    depthWrite: false,
  });
  const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 5.9), shadowMaterial);
  contactShadow.name = 'Contact shadow';
  contactShadow.rotation.x = -Math.PI / 2;
  contactShadow.position.y = 0.022;
  contactShadow.renderOrder = 1;
  contactShadow.castShadow = false;
  contactShadow.receiveShadow = false;
  contactShadow.visible = shadow;
  group.add(contactShadow);

  // ── Paint + brake light controls ────────────────────────────────────────────
  const setPaint = (nextPaintId) => {
    const next = getPaint(nextPaintId);
    if (paintMaterial) {
      paintMaterial.color.set(next.color);
      paintMaterial.metalness = next.metalness;
      paintMaterial.roughness = next.roughness;
      paintMaterial.needsUpdate = true;
    }
    return next;
  };
  setPaint(paintId);

  const setBrakes = (brakeInput, reverse = false) => {
    for (const material of tailMaterials) {
      material.emissiveIntensity = 1.35 + brakeInput * 3.0 + (reverse ? 0.9 : 0);
    }
  };
  setBrakes(0, false);

  return {
    group,
    visual,
    chassis,
    wheels,
    paintMaterial,
    paintTargets: paintMaterial ? [paintMaterial] : [],
    setPaint,
    setBrakes,
    contactShadow,
    materials: {
      paintMaterial,
      carbonMaterial: materialByName.get('carbon'),
      blackGloss: materialByName.get('black_anodized'),
      glass: materialByName.get('race_glass'),
      drlMaterial: materialByName.get('drl_led'),
      tailMaterial: materialByName.get('tail_led'),
      reverseMaterial: materialByName.get('rain_led'),
      rimMaterial: materialByName.get('forged_black'),
    },
    dimensions: {
      length: 4.61,
      width: 2.07,
      height: 1.39,
      wheelbase: 2.857,
    },
    car,
    source: 'sculta',
  };
}
