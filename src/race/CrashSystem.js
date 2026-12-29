import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { makeGlowTexture, makeSmokeTexture } from '../utils/textures.js';
import { clamp } from '../utils/noise.js';

const REPORT_DELAY = 4.2;
const MAX_DEBRIS = 16;

/**
 * The 300 mph crash sequence.
 *
 * - Crumples the active car's chassis visually.
 * - Spawns a broken engine block, bent hood and torn bumper at the front.
 * - Throws paint/metal/glass debris with simple ballistic physics.
 * - Emits fire, smoke and sparks and lights the wreck with a flickering fire.
 * - Leaves the world in a "report" phase until the Game opens the repair bill.
 */
export class CrashSystem {
  constructor(game) {
    this.game = game;
    this.active = false;
    this.reportOpen = false;
    this.time = 0;
    this.impactSpeedMph = 0;
    this.scene = null;
    this.anchor = null;
    this.debris = [];
    this.particles = [];
    this.fireTimer = 0;
    this.smokeTimer = 0;
    this.sparkTimer = 0;
    this.fireLight = null;
    this.vehicle = null;
    this.carModel = null;
    this.savedChassis = null;
    this.repairCost = 0;
    this.carName = '';
    this.speed = 0;
    this.report = null;
    this.fireLightBase = 0;
    this.emitPosition = new THREE.Vector3();
    this.forward = new THREE.Vector3();
    this.right = new THREE.Vector3();
    this.tmp = new THREE.Vector3();
    this.sparkBurstDone = false;
    this.ownMaterials = [];
    this.ownGeometries = [];
    this.glowTex = null;
    this.smokeTex = null;
  }

  makeTextures() {
    if (!this.glowTex) this.glowTex = makeGlowTexture();
    if (!this.smokeTex) this.smokeTex = makeSmokeTexture();
  }

  /**
   * Begin a crash. `scene` must be the current render scene (speedway/race).
   * Returns the repair report, which the Game displays after REPORT_DELAY.
   */
  trigger({ scene, vehicle, carData, speedMph, repairCost, reason = 'impact' }) {
    if (this.active) return this.report;
    this.makeTextures();
    this.active = true;
    this.reportOpen = false;
    this.time = 0;
    this.impactSpeedMph = speedMph;
    this.scene = scene;
    this.vehicle = vehicle;
    this.carModel = vehicle.model;
    this.carName = carData?.fullName || 'Car';
    this.speed = speedMph;
    this.repairCost = repairCost;
    this.sparkBurstDone = false;
    this.debris = [];
    this.particles = [];
    this.ownMaterials = [];
    this.ownGeometries = [];
    this.fireTimer = 0;
    this.smokeTimer = 0;
    this.sparkTimer = 0;

    const pos = vehicle.pos;
    const yaw = vehicle.yaw;
    this.forward.set(Math.sin(yaw), 0, Math.cos(yaw));
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const halfLen = vehicle.physics?.halfLength || 2.4;
    const halfWid = vehicle.physics?.halfWidth || 0.94;
    this.emitPosition
      .set(pos.x, 0.62, pos.y)
      .addScaledVector(this.forward, halfLen * 0.55);

    // 鈹€鈹€ Crumple the chassis around the front 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    const chassis = this.carModel.chassis;
    this.savedChassis = {
      position: chassis.position.clone(),
      rotation: chassis.rotation.clone(),
      scale: chassis.scale.clone(),
    };
    chassis.scale.set(1.045, 0.9 - clamp((speedMph - 300) / 400, 0, 0.08), 0.86);
    chassis.position.set(0, -0.03, 0.1);
    chassis.rotation.x = -0.05;
    chassis.rotation.z = 0.025;
    if (this.carModel.visual) {
      this.savedVisualRotation = {
        x: this.carModel.visual.rotation.x,
        y: this.carModel.visual.rotation.y,
        z: this.carModel.visual.rotation.z,
      };
      this.carModel.visual.rotation.x = -0.025;
    }

    // 鈹€鈹€ Broken front-mounted engine + bent hood 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    this.anchor = new THREE.Group();
    this.anchor.position.set(pos.x, 0, pos.y);
    this.anchor.rotation.y = yaw;
    this.scene.add(this.anchor);

    const engine = new THREE.Group();
    engine.position.set(0, 0.58, halfLen * 0.55);
    engine.rotation.set(-0.34, 0.12, 0.18);
    this.anchor.add(engine);

    const engineMetal = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x3b3e43, roughness: 0.42, metalness: 0.88, envMapIntensity: 0.9 })
    );
    const engineDark = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.58, metalness: 0.55 })
    );
    const brokenPaint = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: this.carModel.paintMaterial?.color?.clone() || new THREE.Color(0x5a2b1e),
        metalness: 0.6,
        roughness: 0.38,
        clearcoat: 0.6,
        clearcoatRoughness: 0.3,
      })
    );
    const hotMetal = this.trackMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x2c1a12,
        emissive: 0xff5a1f,
        emissiveIntensity: 1.4,
        roughness: 0.65,
        metalness: 0.3,
      })
    );

    this.trackGeometry(engine, new RoundedBoxGeometry(0.64, 0.34, 0.6, 2, 0.05), engineDark, 0, 0, 0);
    this.trackGeometry(engine, new THREE.CylinderGeometry(0.1, 0.12, 0.62, 12), engineMetal, -0.18, 0.34, 0.12, (m) => {
      m.rotation.z = 0.35;
    });
    this.trackGeometry(engine, new THREE.CylinderGeometry(0.09, 0.11, 0.56, 12), engineMetal, 0.08, 0.35, 0.18, (m) => {
      m.rotation.z = -0.25;
      m.rotation.x = 0.4;
    });
    this.trackGeometry(engine, new THREE.CylinderGeometry(0.12, 0.12, 0.36, 12), hotMetal, 0.26, 0.2, -0.1, (m) => {
      m.rotation.z = 1.1;
    });
    this.trackGeometry(engine, new RoundedBoxGeometry(0.56, 0.06, 0.4, 2, 0.02), engineMetal, 0.02, 0.2, -0.02, (m) => {
      m.rotation.x = 0.22;
    });
    this.trackGeometry(engine, new RoundedBoxGeometry(0.22, 0.12, 0.4, 2, 0.03), hotMetal, -0.34, 0.05, 0.06, (m) => {
      m.rotation.z = -0.5;
    });

    // Bent hood popped up over the broken block.
    const hood = new THREE.Mesh(new RoundedBoxGeometry(halfWid * 1.48, 0.055, halfLen * 0.62, 2, 0.025), brokenPaint);
    hood.position.set(0.08, halfLen * 0.32, halfLen * 0.5);
    hood.rotation.set(-0.62, 0.22, 0.15);
    hood.castShadow = true;
    this.anchor.add(hood);

    // Scattered torn body panels still attached around the nose.
    const torn = new THREE.Mesh(new RoundedBoxGeometry(halfWid * 1.3, 0.05, 0.36, 2, 0.02), brokenPaint);
    torn.position.set(-0.34, 0.34, halfLen * 0.93);
    torn.rotation.set(0.5, -0.35, -0.6);
    torn.castShadow = true;
    this.anchor.add(torn);

    // 鈹€鈹€ Fire light 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    this.fireLight = new THREE.PointLight(0xff7a2a, 150, 24, 2.0);
    this.fireLight.position.copy(this.emitPosition).add(new THREE.Vector3(0, 0.45, 0));
    this.fireLightBase = 150;
    this.scene.add(this.fireLight);

    // 鈹€鈹€ Debris 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€
    this.spawnDebris({
      kind: 'hood',
      geometry: new RoundedBoxGeometry(halfWid * 1.42, 0.06, halfLen * 0.7, 2, 0.03),
      material: brokenPaint,
      offset: new THREE.Vector3(0, 0.86, halfLen * 0.45),
      velocity: this.debrisVelocity(0.9, 0.7),
      angular: new THREE.Vector3(2.2, 1.3, 3.1),
      scale: 1,
      spin: 2,
    });
    this.spawnDebris({
      kind: 'bumper',
      geometry: new THREE.BoxGeometry(halfWid * 1.82, 0.24, 0.22),
      material: engineDark,
      offset: new THREE.Vector3(0.1, 0.34, halfLen * 1.0),
      velocity: this.debrisVelocity(1.15, 0.55),
      angular: new THREE.Vector3(-2.5, 1.7, 2.2),
      scale: 1,
    });
    this.spawnDebris({
      kind: 'grille',
      geometry: new THREE.BoxGeometry(0.72, 0.3, 0.09),
      material: engineDark,
      offset: new THREE.Vector3(-0.15, 0.57, halfLen * 1.02),
      velocity: this.debrisVelocity(1.3, 0.9),
      angular: new THREE.Vector3(3.4, 2.2, -1.8),
      scale: 1,
    });
    // Wheel / tyre chunks.
    const rubberMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.94, metalness: 0 })
    );
    for (const side of [-1, 1]) {
      this.spawnDebris({
        kind: 'tyre',
        geometry: new THREE.TorusGeometry(0.33, 0.14, 8, 16),
        material: rubberMat,
        offset: new THREE.Vector3(side * halfWid, 0.33, halfLen * 0.75),
        velocity: this.debrisVelocity(0.7 + Math.random() * 0.4, 0.45, side * 2.4),
        angular: new THREE.Vector3(4, 1.5, 2.5 + side),
        scale: 1,
      });
    }
    // Glass shards.
    const glassMat = this.trackMaterial(
      new THREE.MeshPhysicalMaterial({
        color: 0xa7c9df,
        roughness: 0.08,
        metalness: 0.25,
        clearcoat: 1,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    const glassGeo = new THREE.BoxGeometry(0.36, 0.018, 0.26);
    for (let i = 0; i < 5; i += 1) {
      this.spawnDebris({
        kind: 'glass',
        geometry: glassGeo,
        material: glassMat,
        offset: new THREE.Vector3((Math.random() - 0.5) * 1.2, 0.9 + Math.random() * 0.3, halfLen * (0.35 + Math.random() * 0.3)),
        velocity: this.debrisVelocity(1.0 + Math.random() * 0.7, 0.55, (Math.random() - 0.5) * 6),
        angular: new THREE.Vector3(5 + Math.random() * 7, 4 + Math.random() * 5, 6 + Math.random() * 6),
        scale: 0.7 + Math.random() * 0.8,
      });
    }
    // Metal fragments.
    const metalGeo = new THREE.BoxGeometry(0.3, 0.09, 0.4);
    const metalMat = this.trackMaterial(
      new THREE.MeshStandardMaterial({ color: 0x6c7078, roughness: 0.42, metalness: 0.85, envMapIntensity: 0.8 })
    );
    for (let i = 0; i < 6; i += 1) {
      this.spawnDebris({
        kind: 'metal',
        geometry: metalGeo,
        material: metalMat,
        offset: new THREE.Vector3((Math.random() - 0.5) * 1.3, 0.45 + Math.random() * 0.4, halfLen * (0.55 + Math.random() * 0.3)),
        velocity: this.debrisVelocity(0.8 + Math.random() * 0.9, 0.5, (Math.random() - 0.5) * 7),
        angular: new THREE.Vector3(3 + Math.random() * 6, 2 + Math.random() * 6, 4 + Math.random() * 7),
        scale: 0.6 + Math.random() * 0.9,
      });
    }

    // Initial impact spark burst.
    this.sparkBurst(42, 1.2);
    this.spawnFireBurst(8);

    // Report returned to the Game for the repair modal.
    this.report = { reason, speedMph, repairCost, carName: this.carName };
    return this.report;
  }

  debrisVelocity(forwardScale = 1, upScale = 0.5, lateral = null) {
    const sp = this.impactSpeedMph / 2.236936;
    const fwd = Math.min(21, 3.5 + sp * 0.105) * forwardScale;
    const up = 3.2 + Math.random() * 4.2 + sp * 0.025 * upScale;
    const side = lateral ?? (Math.random() - 0.5) * 6.5;
    return new THREE.Vector3()
      .addScaledVector(this.forward, fwd)
      .addScaledVector(this.right, side)
      .setY(up);
  }

  debrisOrigin(offset) {
    return new THREE.Vector3(this.vehicle.pos.x, 0, this.vehicle.pos.y)
      .addScaledVector(this.forward, offset.z)
      .addScaledVector(this.right, offset.x)
      .setY(offset.y);
  }

  spawnDebris({ kind, geometry, material, offset, velocity, angular, scale = 1 }) {
    if (this.debris.length >= MAX_DEBRIS) return;
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(this.debrisOrigin(offset));
    mesh.rotation.set(Math.random() * 6, Math.random() * 6, Math.random() * 6);
    mesh.scale.setScalar(scale);
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    if (kind === 'glass') mesh.renderOrder = 4;
    this.ownGeometries.push(geometry);
    this.scene.add(mesh);
    this.debris.push({
      mesh,
      velocity: velocity.clone(),
      angular: angular.clone(),
      grounded: false,
      bounce: 0,
      age: 0,
    });
  }

  trackMaterial(material) {
    this.ownMaterials.push(material);
    return material;
  }

  trackGeometry(parent, geometry, material, x, y, z, adjust = null) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (adjust) adjust(mesh);
    parent.add(mesh);
    this.ownGeometries.push(geometry);
    return mesh;
  }

  // 鈹€鈹€ Particles 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  spawnSprite({ texture, color, blending, position, velocity, life, size, grow, opacity = 1, rotationSpeed = 0, rise = 0, gravity = 0 }) {
    const material = new THREE.SpriteMaterial({
      map: texture,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending,
    });
    this.ownMaterials.push(material);
    const sprite = new THREE.Sprite(material);
    sprite.position.copy(position);
    sprite.scale.setScalar(size);
    sprite.renderOrder = 5;
    this.scene.add(sprite);
    this.particles.push({
      sprite,
      material,
      velocity: velocity.clone(),
      age: 0,
      life,
      size,
      grow,
      opacity,
      rotationSpeed,
      rise,
      gravity,
    });
  }

  spawnFireBurst(count) {
    for (let i = 0; i < count; i += 1) {
      const p = this.emitPosition.clone();
      p.x += (Math.random() - 0.5) * 0.65;
      p.y += Math.random() * 0.35;
      p.z += (Math.random() - 0.5) * 0.65;
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 1.8,
        1.4 + Math.random() * 2.6,
        (Math.random() - 0.5) * 1.8
      ).addScaledVector(this.forward, Math.random() * 2.2);
      const color = Math.random() > 0.45 ? 0xff8a2a : 0xffd074;
      this.spawnSprite({
        texture: this.glowTex,
        color,
        blending: THREE.AdditiveBlending,
        position: p,
        velocity: vel,
        life: 0.45 + Math.random() * 0.65,
        size: 0.55 + Math.random() * 0.55,
        grow: 0.8,
        rotationSpeed: (Math.random() - 0.5) * 2,
      });
    }
  }

  spawnSmoke(count, dark = true) {
    for (let i = 0; i < count; i += 1) {
      const p = this.emitPosition.clone();
      p.x += (Math.random() - 0.5) * 0.8;
      p.y += 0.4 + Math.random() * 0.5;
      p.z += (Math.random() - 0.5) * 0.8;
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 1.3,
        1.3 + Math.random() * 2.4,
        (Math.random() - 0.5) * 1.3
      ).addScaledVector(this.forward, 0.8 + Math.random() * 2.0);
      this.spawnSprite({
        texture: this.smokeTex,
        color: dark ? 0x1a1a1b : 0x4a4642,
        blending: THREE.NormalBlending,
        position: p,
        velocity: vel,
        life: 1.5 + Math.random() * 1.8,
        size: 0.9 + Math.random() * 0.9,
        grow: 1.45,
        opacity: 0.62,
        rotationSpeed: (Math.random() - 0.5) * 0.8,
        rise: 0.45,
      });
    }
  }

  sparkBurst(count, power = 1) {
    for (let i = 0; i < count; i += 1) {
      const p = this.emitPosition.clone();
      p.x += (Math.random() - 0.5) * 0.7;
      p.z += (Math.random() - 0.5) * 0.7;
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 11 * power + this.forward.x * (4 + Math.random() * 10) * power,
        2.5 + Math.random() * 9 * power,
        (Math.random() - 0.5) * 11 * power + this.forward.z * (4 + Math.random() * 10) * power
      );
      this.spawnSprite({
        texture: this.glowTex,
        color: Math.random() > 0.5 ? 0xfff1c4 : 0xffb24d,
        blending: THREE.AdditiveBlending,
        position: p,
        velocity: vel,
        life: 0.35 + Math.random() * 0.6,
        size: 0.13 + Math.random() * 0.12,
        grow: -0.1,
        opacity: 1,
        gravity: 9.5,
      });
    }
  }

  // 鈹€鈹€ Update 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  update(dt) {
    if (!this.active) return;
    this.time += dt;
    const slow = this.time < 0.85 ? 0.3 : this.time < 1.5 ? 0.55 : 1;
    const pdt = dt * slow;

    // Continuous fire and smoke while the wreck burns.
    if (this.time < 3.4) {
      this.fireTimer -= pdt;
      if (this.fireTimer <= 0) {
        this.fireTimer = 0.055;
        this.spawnFireBurst(1 + (Math.random() > 0.7 ? 1 : 0));
      }
      this.smokeTimer -= pdt;
      if (this.smokeTimer <= 0) {
        this.smokeTimer = 0.075;
        this.spawnSmoke(1, true);
      }
    }
    if (this.time < 2.2) {
      this.sparkTimer -= pdt;
      if (this.sparkTimer <= 0) {
        this.sparkTimer = 0.16;
        this.sparkBurst(3, 0.5);
      }
    }
    if (!this.sparkBurstDone && this.time > 0.25) {
      this.sparkBurstDone = true;
    }

    // Flickering engine fire.
    if (this.fireLight) {
      const flicker = 0.72 + Math.random() * 0.55;
      this.fireLight.intensity = this.fireLightBase * flicker * (this.time < 3.6 ? 1 : 0.45);
    }

    // Particles.
    for (let i = this.particles.length - 1; i >= 0; i -= 1) {
      const p = this.particles[i];
      p.age += pdt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.sprite.parent?.remove(p.sprite);
        p.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      p.sprite.position.addScaledVector(p.velocity, pdt);
      p.velocity.y += (p.rise - p.gravity) * pdt;
      const scale = p.size * (1 + k * p.grow);
      p.sprite.scale.setScalar(scale);
      p.material.opacity = p.opacity * (1 - k * k);
      p.material.rotation += p.rotationSpeed * pdt;
    }

    // Debris.
    for (let i = this.debris.length - 1; i >= 0; i -= 1) {
      const d = this.debris[i];
      d.age += pdt;
      if (d.age > 9) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
        continue;
      }
      if (!d.grounded) {
        d.velocity.y -= 18 * pdt;
        d.mesh.position.addScaledVector(d.velocity, pdt);
        d.mesh.rotation.x += d.angular.x * pdt;
        d.mesh.rotation.y += d.angular.y * pdt;
        d.mesh.rotation.z += d.angular.z * pdt;
        if (d.mesh.position.y < 0.11) {
          d.mesh.position.y = 0.11;
          if (Math.abs(d.velocity.y) > 1.2 && d.bounce < 2) {
            d.velocity.y = -d.velocity.y * 0.32;
            d.velocity.x *= 0.6;
            d.velocity.z *= 0.6;
            d.angular.multiplyScalar(0.55);
            d.bounce += 1;
          } else {
            d.grounded = true;
            d.velocity.set(0, 0, 0);
            d.angular.set(0, 0, 0);
          }
        }
      }
    }
  }

  // 鈹€鈹€ Cleanup 鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€鈹€

  cleanup() {
    if (!this.active) return;
    // Particles.
    for (const p of this.particles) {
      p.sprite.parent?.remove(p.sprite);
      p.material.dispose();
    }
    this.particles.length = 0;

    // Debris.
    for (const d of this.debris) this.scene.remove(d.mesh);
    this.debris.length = 0;

    if (this.fireLight) {
      this.scene.remove(this.fireLight);
      this.fireLight = null;
    }
    if (this.anchor) {
      this.scene.remove(this.anchor);
      this.anchor = null;
    }
    for (const mat of this.ownMaterials) mat.dispose?.();
    for (const geo of this.ownGeometries) geo.dispose?.();
    this.ownMaterials = [];
    this.ownGeometries = [];

    // Restore the car.
    const chassis = this.carModel?.chassis;
    if (chassis && this.savedChassis) {
      chassis.position.copy(this.savedChassis.position);
      chassis.rotation.copy(this.savedChassis.rotation);
      chassis.scale.copy(this.savedChassis.scale);
    }
    if (this.carModel?.visual && this.savedVisualRotation) {
      this.carModel.visual.rotation.x = this.savedVisualRotation.x;
      this.carModel.visual.rotation.y = this.savedVisualRotation.y;
      this.carModel.visual.rotation.z = this.savedVisualRotation.z;
    }
    if (this.vehicle) {
      this.vehicle.model.setBrakes(0, false);
      this.vehicle.nitroActive = false;
    }

    this.active = false;
    this.reportOpen = false;
    this.time = 0;
    this.scene = null;
    this.vehicle = null;
    this.carModel = null;
    this.savedChassis = null;
    this.savedVisualRotation = null;
    this.report = null;
  }
}

export { REPORT_DELAY };
