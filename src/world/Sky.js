import * as THREE from 'three';
import { makeSkyEquirect } from '../utils/textures.js';

/**
 * Golden-hour alpine atmosphere: an equirectangular sky used both as the visible
 * backdrop and (via PMREM) as the image-based lighting for the car paint.
 * The sun sits low in the −Z direction so it backlights the Start Park sign in
 * the title composition and throws long shadows toward the race gate.
 */
export function createSky(scene, renderer) {
  const skyTexture = makeSkyEquirect(renderer);
  scene.background = skyTexture;
  scene.backgroundIntensity = 0.95;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envTarget = pmrem.fromEquirectangular(skyTexture);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 1.08;
  pmrem.dispose();

  scene.fog = new THREE.FogExp2(0xd2a984, 0.00098);

  // The low sun back-rims the Start Park arch and throws long warm shadows
  // toward the race gate. A separate broad key from the title-camera side keeps
  // the M4's front and shoulders readable rather than leaving it in silhouette.
  const sunDirection = new THREE.Vector3(-0.58, 0.3, -0.76).normalize();

  const hemi = new THREE.HemisphereLight(0x9abde6, 0x594736, 1.02);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffbc82, 2.55);
  sun.position.copy(sunDirection).multiplyScalar(340).add(new THREE.Vector3(0, 0, 5));
  sun.target.position.set(0, 0, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 80;
  sun.shadow.camera.far = 620;
  sun.shadow.camera.left = -72;
  sun.shadow.camera.right = 72;
  sun.shadow.camera.top = 72;
  sun.shadow.camera.bottom = -72;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.055;
  sun.shadow.radius = 2.2;
  scene.add(sun);
  scene.add(sun.target);

  // Broad warm key from the camera-facing (+X/+Z) side: fuses golden-hour
  // highlights onto car paint, signage and the terrain behind Start Park.
  const fill = new THREE.DirectionalLight(0xffd4b2, 2.65);
  fill.position.set(115, 66, 150);
  fill.target.position.set(0, 1, 0);
  scene.add(fill);
  scene.add(fill.target);

  // Shaded faces are kept readable by the hemisphere + image-based lighting;
  // no third directional light is needed, which keeps the fragment shader cheap.
  return {
    sun,
    hemi,
    fill,
    skyTexture,
    envTarget,
    sunDirection,
    dispose() {
      envTarget.dispose();
      skyTexture.dispose();
    },
  };
}
