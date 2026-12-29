import * as THREE from 'three';
import { BMW_M4 } from './CarCatalog.js';
import { computePerformance, emptyUpgrades } from './Performance.js';
import { clamp, damp, lerp } from '../utils/noise.js';
import { PARK_BOUNDS } from '../world/Terrain.js';

const FIXED_SAMPLE_OFFSETS = [-1.46, 0, 1.46];
const COLLISION_RADIUS = 0.84;
const RESTITUTION = 0.16;

function moveToward(current, target, maxDelta) {
  if (Math.abs(target - current) <= maxDelta) return target;
  return current + Math.sign(target - current) * maxDelta;
}

/**
 * Arcade-sim vehicle simulation for the M4.
 *
 * World state is a 2D position + yaw + world velocity. Each step decomposes the
 * velocity into forward/lateral parts, applies engine/brake/drag and tyre grip,
 * rebuilds world velocity, then yaws the chassis. That makes the car slide when
 * the handbrake breaks rear grip while still feeling planted at normal speeds.
 */
export class Vehicle extends EventTarget {
  constructor(model, world, options = {}) {
    super();
    this.model = model;
    this.group = model.group;
    this.world = world;
    this.car = options.car || model.car || BMW_M4;
    this.upgrades = options.upgrades || emptyUpgrades();
    this.performance = computePerformance(this.car, this.upgrades);
    this.physics = this.performance.physics;
    this.nitro = this.performance.nitro;
    this.nitroFuel = 1;
    this.nitroActive = false;
    this.surface = { grip: 1, drag: 1, accel: 1 };
    this.wheelRadius = this.model?.wheels?.[0]?.radius || 0.36;
    this.spawn = { x: options.spawn?.x ?? 0, z: options.spawn?.z ?? 0, yaw: options.spawn?.yaw ?? 0 };

    this.pos = new THREE.Vector2(this.spawn.x, this.spawn.z);
    this.velocity = new THREE.Vector2(0, 0);
    this.yaw = this.spawn.yaw;
    this.steer = 0;
    this.steerLimit = this.physics.maxSteerLow;
    this.steerNormalized = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this.engineThrottle = 0;
    this.braking = 0;
    this.reverseDrive = 0;
    this.vF = 0;
    this.vR = 0;
    this.yawRate = 0;
    this.speedMps = 0;
    this.speedMph = 0;
    this.speedNorm = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.prevVF = 0;
    this.gearIndex = 0;
    this.displayGear = 'N';
    this.rpm = this.physics.idleRpm;
    this.rpmNorm = 0;
    this.shiftTimer = 0;
    this.shiftCount = 0;
    this.wheelSpin = 0;
    this.collisionCooldown = 0;
    this.distanceM = 0;
    this.bestSpeedMph = 0;
    this.telemetryTimer = 0;
    this._telemetryDetail = null;
    this._sinYaw = 0;
    this._cosYaw = 1;
    this._wasColliding = false;

    // deterministic-ish idle so the car feels alive at the lights
    this._idleTime = 0;

    this.place();
    this.applyWheels(1);
    this.syncTelemetrySoon();
  }

  setControls(controls) {
    this.throttle = clamp(controls.throttle ?? 0, 0, 1);
    this.brake = clamp(controls.brake ?? 0, 0, 1);
    this.handbrake = clamp(controls.handbrake ?? 0, 0, 1);
    this._steerInput = clamp(controls.steer ?? 0, -1, 1);
    this._nitroInput = clamp(controls.nitro ?? 0, 0, 1);
  }

  /**
   * Recompute all derived physics after an upgrade is bought or a tune changes.
   * The car is expected to be stationary (the lab modal freezes the world).
   */
  applyUpgrades(car, upgrades = emptyUpgrades()) {
    this.car = car;
    this.upgrades = upgrades;
    this.performance = computePerformance(car, upgrades);
    this.physics = this.performance.physics;
    this.nitro = this.performance.nitro;
    this.nitroFuel = 1;
    this.nitroActive = false;
    return this.performance;
  }

  reset(spawn = this.spawn) {
    this.spawn = { x: spawn.x, z: spawn.z, yaw: spawn.yaw ?? 0 };
    this.pos.set(this.spawn.x, this.spawn.z);
    this.velocity.set(0, 0);
    this.yaw = this.spawn.yaw;
    this.steer = 0;
    this.vF = 0;
    this.vR = 0;
    this.prevVF = 0;
    this.speedMps = 0;
    this.speedMph = 0;
    this.speedNorm = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.yawRate = 0;
    this.gearIndex = 0;
    this.displayGear = 'N';
    this.rpm = this.physics.idleRpm;
    this.rpmNorm = 0;
    this.shiftTimer = 0;
    this.wheelSpin = 0;
    this.steerLimit = this.physics.maxSteerLow;
    this.steerNormalized = 0;
    this.engineThrottle = 0;
    this.braking = 0;
    this.reverseDrive = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this._steerInput = 0;
    this._nitroInput = 0;
    this.nitroFuel = 1;
    this.nitroActive = false;
    this.surface = { grip: 1, drag: 1, accel: 1 };
    this.model.visual.rotation.x = 0;
    this.model.visual.rotation.z = 0;
    this.place();
    this.applyWheels(1);
    this.model.setBrakes(0, false);
    this.syncTelemetrySoon();
    this.emit('reset', {});
  }

  /** Instant stop, used when a modal/pause freezes the world. */
  halt() {
    this.velocity.set(0, 0);
    this.vF = 0;
    this.vR = 0;
    this.speedMps = 0;
    this.speedMph = 0;
    this.speedNorm = 0;
    this.longAccel = 0;
    this.latAccel = 0;
    this.yawRate = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this._steerInput = 0;
    this._nitroInput = 0;
    this.nitroActive = false;
    this.engineThrottle = 0;
    this.braking = 0;
    this.reverseDrive = 0;
    this.shiftTimer = 0;
    this.displayGear = 'N';
    this.rpm = this.physics.idleRpm + 70;
    this.rpmNorm = 0.012;
    this.model.setBrakes(0, false);
    this.place();
    this.syncTelemetrySoon();
  }

  place() {
    this.group.position.set(this.pos.x, 0, this.pos.y);
    this.group.rotation.y = this.yaw;
    this._sinYaw = Math.sin(this.yaw);
    this._cosYaw = Math.cos(this.yaw);
  }

  applyWheels() {
    if (!this.model?.wheels) return;
    for (let i = 0; i < this.model.wheels.length; i += 1) {
      const wheel = this.model.wheels[i];
      if (wheel.front) wheel.pivot.rotation.y = -this.steer;
      wheel.spin.rotation.x = this.wheelSpin * wheel.spinSign;
    }
  }

  syncTelemetrySoon() {
    this.telemetryTimer = 0;
  }

  emit(type, detail) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  step(dt, controls) {
    this.setControls(controls);

    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.collisionCooldown > 0) this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    this._idleTime += dt;

    const p = this.physics;
    const surface = this.surface || { grip: 1, drag: 1, accel: 1 };
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // Decompose current world velocity using the current chassis orientation.
    let vF = this.velocity.x * sinY + this.velocity.y * cosY;
    const rightX = cosY;
    const rightZ = -sinY;
    let vR = this.velocity.x * rightX + this.velocity.y * rightZ;
    const startVF = vF;

    // ── Steering ─────────────────────────────────────────────────────────────
    const speedNorm = clamp(Math.abs(vF) / p.maxSpeedMps, 0, 1);
    this.steerLimit = lerp(p.maxSteerLow, p.maxSteerHigh, Math.pow(speedNorm, 0.65));
    const steerInput = this._steerInput;
    const steerTarget = Math.abs(steerInput) > 0.025 ? steerInput * this.steerLimit : 0;
    const steerRate = Math.abs(steerInput) > 0.025 ? p.steerRate : p.steerReturnRate;
    this.steer = moveToward(this.steer, steerTarget, steerRate * dt);
    this.steerNormalized = clamp(this.steer / Math.max(0.02, this.steerLimit), -1, 1);

    // ── Pedal mapping (auto forward/reverse) ─────────────────────────────────
    let engine = 0;
    let braking = 0;
    let reverseDrive = 0;
    if (this.throttle > 0) {
      if (vF < -0.6) braking = Math.max(braking, this.throttle);
      else engine = this.throttle;
    }
    if (this.brake > 0) {
      if (vF > 0.6) {
        braking = Math.max(braking, this.brake);
      } else if (this.throttle < 0.05) {
        reverseDrive = this.brake;
      } else {
        braking = Math.max(braking, this.brake);
      }
    }

    // ── Nitrous + effective limits ───────────────────────────────────────────
    // Nitrous needs 20% in the bottle to re-light. Once lit it burns all the
    // way down, then refills. Holding SHIFT after a bottle empties therefore
    // cycles boost periods instead of getting stuck on micro-pulses at zero.
    const nitroRequested =
      this.nitro.installed &&
      this._nitroInput > 0.05 &&
      engine > 0.1 &&
      this.throttle > 0.05 &&
      vF > 1.5;
    const boosting =
      nitroRequested && (this.nitroActive ? this.nitroFuel > 0.005 : this.nitroFuel >= 0.2);
    if (boosting) {
      this.nitroActive = true;
      this.nitroFuel = Math.max(0, this.nitroFuel - dt / this.nitro.capacitySeconds);
    } else {
      this.nitroActive = false;
      if (this.nitro.installed) {
        this.nitroFuel = Math.min(1, this.nitroFuel + dt / this.nitro.rechargeSeconds);
      }
    }
    const nitroSpeedMult = this.nitroActive ? this.nitro.topSpeedMult : 1;
    const nitroAccelMult = this.nitroActive ? this.nitro.accelMult : 1;
    const effectiveMaxSpeed = p.maxSpeedMps * nitroSpeedMult;

    // ── Longitudinal forces ──────────────────────────────────────────────────
    const shiftCut = this.shiftTimer > 0 ? 0.3 : 1;
    if (engine > 0 && vF < effectiveMaxSpeed) {
      const powerFactor = Math.pow(Math.max(0, 1 - Math.max(0, vF) / effectiveMaxSpeed), 0.55);
      vF += engine * p.launchAccel * nitroAccelMult * surface.accel * powerFactor * shiftCut * dt;
    }

    if (braking > 0) {
      vF = moveToward(vF, 0, p.brakeDecel * braking * (0.55 + 0.45 * surface.grip) * dt);
    }

    if (this.handbrake > 0) {
      vF = moveToward(vF, 0, p.handbrakeDecel * this.handbrake * dt);
    }

    if (reverseDrive > 0 && vF > -p.maxReverseMps) {
      vF -= reverseDrive * 4.7 * surface.accel * dt;
      if (vF < -p.maxReverseMps) vF = -p.maxReverseMps;
    }

    // Aero drag + rolling resistance always oppose motion. Off-road surfaces
    // multiply drag to punish corner-cutting and grass excursions.
    if (Math.abs(vF) > 0.001) {
      const dragDecel = (p.airDrag * vF * vF + p.rollingDrag) * surface.drag;
      vF = moveToward(vF, 0, dragDecel * dt);
    }

    // Top-speed limiter (nitro temporarily raises this ceiling).
    if (vF > effectiveMaxSpeed) vF = moveToward(vF, effectiveMaxSpeed, 30 * dt);

    if (engine < 0.02 && braking < 0.02 && reverseDrive < 0.02 && Math.abs(vF) < 0.12) {
      vF = 0;
    }

    // ── Lateral tyre grip ───────────────────────────────────────────────────
    const gripBase = this.handbrake > 0.2 ? p.handbrakeGrip : p.lateralGrip;
    const grip = gripBase * surface.grip;
    vR *= Math.exp(-grip * dt);
    if (Math.abs(vR) < 0.015) vR = 0;

    // ── Rebuild world velocity BEFORE yaw changes (creates drift/slip) ──────
    this.velocity.set(sinY * vF + rightX * vR, cosY * vF + rightZ * vR);

    // ── Yaw / cornering ──────────────────────────────────────────────────────
    // Steer sign convention: input steer > 0 means RIGHT (D / → / stick right).
    // With forward = (sin yaw, cos yaw), a right turn on screen is a DECREASE in
    // yaw; the front wheels therefore point toward local -X, i.e. rotation.y =
    // -steer. Reversing naturally flips the yaw rate sign, as in a real car.
    const speedAbs = Math.abs(vF);
    let yawRate = -(vF / p.wheelbase) * Math.tan(this.steer);
    const yawLimit = (p.maxLatAccel * surface.grip) / Math.max(speedAbs, 3.4);
    yawRate = clamp(yawRate, -yawLimit, yawLimit);
    if (this.handbrake > 0.15 && speedAbs > 3) {
      const dir = vF >= 0 ? 1 : -1;
      yawRate +=
        -dir *
        this.steerNormalized *
        p.handbrakeYawBoost *
        this.handbrake *
        clamp(speedAbs / 16, 0, 1);
    }
    this.yawRate = yawRate;
    this.yaw += yawRate * dt;
    if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
    if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;

    // ── Integrate position ───────────────────────────────────────────────────
    this.pos.x += this.velocity.x * dt;
    this.pos.y += this.velocity.y * dt;

    // ── Collisions ───────────────────────────────────────────────────────────
    this._sinYaw = Math.sin(this.yaw);
    this._cosYaw = Math.cos(this.yaw);
    this.resolveCollisions(dt);

    // ── Recompute body-frame telemetry after collisions ──────────────────────
    const newSin = Math.sin(this.yaw);
    const newCos = Math.cos(this.yaw);
    this._sinYaw = newSin;
    this._cosYaw = newCos;
    vF = this.velocity.x * newSin + this.velocity.y * newCos;
    vR = this.velocity.x * newCos - this.velocity.y * newSin;

    this.vF = vF;
    this.vR = vR;
    this.speedMps = Math.hypot(this.velocity.x, this.velocity.y);
    this.speedMph = this.speedMps * 2.236936;
    const topReference = p.maxSpeedMps * (this.nitro.installed ? this.nitro.topSpeedMult : 1);
    this.speedNorm = clamp(this.speedMps / topReference, 0, 1);
    this.distanceM += this.speedMps * dt;
    if (this.speedMph > this.bestSpeedMph) this.bestSpeedMph = this.speedMph;

    // ── Automatic gearbox ────────────────────────────────────────────────────
    const mph = Math.abs(vF) * 2.236936;
    let desiredGear = this.gearIndex;
    for (let i = 0; i < p.gears.length; i += 1) {
      if (mph < p.gears[i].upMph) {
        desiredGear = i;
        break;
      }
      desiredGear = p.gears.length - 1;
    }
    if (desiredGear > this.gearIndex) {
      if (engine > 0.25 && this.shiftTimer <= 0) {
        this.shiftTimer = p.shiftTime;
        this.gearIndex = desiredGear;
        this.shiftCount += 1;
        this.emit('shift', { gear: this.gearIndex + 1 });
      }
    } else if (desiredGear < this.gearIndex) {
      // Downshift hysteresis: only drop a gear once the car is clearly below
      // the threshold that triggered the upshift. Without this the box hunts
      // around a boundary, keeping the shift-cut active and capping top speed.
      const downshiftAt =
        this.gearIndex > 0 ? Math.max(0, p.gears[this.gearIndex - 1].upMph - 5) : 0;
      if (mph < downshiftAt) {
        this.gearIndex = desiredGear;
        this.shiftTimer = Math.min(this.shiftTimer, 0.03);
      }
    }

    if (vF < -0.3 || (reverseDrive > 0.04 && vF < 0.35)) {
      this.displayGear = 'R';
    } else if (mph < 1.0 && this.throttle < 0.04) {
      this.displayGear = 'N';
    } else {
      this.displayGear = String(this.gearIndex + 1);
    }

    // ── RPM ──────────────────────────────────────────────────────────────────
    let rpmNorm;
    if (this.displayGear === 'R') {
      rpmNorm = 0.2 + 0.22 * this.reverseDrive + 0.05 * Math.abs(vF) / p.maxReverseMps;
    } else if (this.displayGear === 'N') {
      rpmNorm = 0.015 + Math.sin(this._idleTime * 2.1) * 0.004;
    } else {
      const gear = p.gears[this.gearIndex];
      const lower = this.gearIndex === 0 ? 0 : p.gears[this.gearIndex - 1].upMph;
      const upper = Math.min(gear.upMph, p.maxSpeedMph);
      const frac = clamp((mph - lower) / Math.max(1, upper - lower), 0, 1);
      const topNorm = 0.62 + 0.38 * gear.rpmSpan;
      rpmNorm = lerp(0.28, topNorm, frac);
      rpmNorm += (engine > 0.05 ? 0.02 : 0) + (this.shiftTimer > 0 ? -0.06 : 0);
    }
    this.rpmNorm = clamp(rpmNorm, 0, 1);
    this.rpm = p.idleRpm + (p.redlineRpm - p.idleRpm) * this.rpmNorm;

    // ── Suspension / body-motion inputs ──────────────────────────────────────
    const targetLongAccel = clamp((vF - startVF) / Math.max(dt, 0.0001), -20, 16);
    this.longAccel = damp(this.longAccel, targetLongAccel, 6.5, dt);
    this.latAccel = damp(this.latAccel, clamp(yawRate * vF, -20, 20), 6.0, dt);

    // ── Wheel roll ───────────────────────────────────────────────────────────
    const wheelRadius = this.wheelRadius || 0.36;
    this.wheelSpin = (this.wheelSpin + (vF * dt) / wheelRadius) % (Math.PI * 2);

    this.engineThrottle = engine;
    this.braking = braking;
    this.reverseDrive = reverseDrive;
  }

  resolveCollisions() {
    const bounds = this.world?.bounds || PARK_BOUNDS;
    const colliders = this.world?.colliders || [];
    const preSpeedMph = Math.hypot(this.velocity.x, this.velocity.y) * 2.236936;
    const r = COLLISION_RADIUS;
    const fx = this._sinYaw;
    const fz = this._cosYaw;
    let collided = false;
    let maxImpact = 0;
    let touchedSomething = false;

    const resolve = (px, pz, nx, nz, penetration) => {
      if (penetration <= 0) return;
      this.pos.x += nx * penetration;
      this.pos.y += nz * penetration;
      const vn = this.velocity.x * nx + this.velocity.y * nz;
      if (vn < 0) {
        const impact = -vn;
        this.velocity.x -= (1 + RESTITUTION) * vn * nx;
        this.velocity.y -= (1 + RESTITUTION) * vn * nz;
        if (impact > maxImpact) maxImpact = impact;
        collided = true;
        touchedSomething = true;
      } else if (penetration > 0.01) {
        touchedSomething = true;
      }
    };

    for (let iteration = 0; iteration < 2; iteration += 1) {
      for (let s = 0; s < FIXED_SAMPLE_OFFSETS.length; s += 1) {
        const offset = FIXED_SAMPLE_OFFSETS[s];
        let cx = this.pos.x + fx * offset;
        let cz = this.pos.y + fz * offset;

        // World bounds
        if (cx - r < bounds.minX) {
          const pen = bounds.minX - (cx - r);
          resolve(cx, cz, 1, 0, pen);
          cx += pen;
        }
        if (cx + r > bounds.maxX) {
          const pen = cx + r - bounds.maxX;
          resolve(cx, cz, -1, 0, pen);
          cx -= pen;
        }
        if (cz - r < bounds.minZ) {
          const pen = bounds.minZ - (cz - r);
          resolve(cx, cz, 0, 1, pen);
          cz += pen;
        }
        if (cz + r > bounds.maxZ) {
          const pen = cz + r - bounds.maxZ;
          resolve(cx, cz, 0, -1, pen);
          cz -= pen;
        }

        // Static world colliders
        for (let c = 0; c < colliders.length; c += 1) {
          const collider = colliders[c];
          cx = this.pos.x + fx * offset;
          cz = this.pos.y + fz * offset;

          if (collider.type === 'circle') {
            const dx = cx - collider.x;
            const dz = cz - collider.z;
            const minDist = r + collider.r;
            const d2 = dx * dx + dz * dz;
            if (d2 < minDist * minDist) {
              const dist = Math.sqrt(d2);
              let nx;
              let nz;
              if (dist > 1e-5) {
                nx = dx / dist;
                nz = dz / dist;
              } else {
                nx = -fx;
                nz = -fz;
              }
              resolve(cx, cz, nx, nz, minDist - dist);
            }
            continue;
          }

          // Axis-aligned box
          const nearestX = clamp(cx, collider.minX, collider.maxX);
          const nearestZ = clamp(cz, collider.minZ, collider.maxZ);
          let dx = cx - nearestX;
          let dz = cz - nearestZ;
          let d2 = dx * dx + dz * dz;

          if (d2 >= r * r) continue;

          if (d2 > 1e-8) {
            const dist = Math.sqrt(d2);
            resolve(cx, cz, dx / dist, dz / dist, r - dist);
          } else {
            // Circle centre inside the box: push out through the nearest face.
            const left = cx - collider.minX;
            const right = collider.maxX - cx;
            const top = cz - collider.minZ;
            const bottom = collider.maxZ - cz;
            const min = Math.min(left, right, top, bottom);
            if (min === left) resolve(cx, cz, -1, 0, left + r);
            else if (min === right) resolve(cx, cz, 1, 0, right + r);
            else if (min === top) resolve(cx, cz, 0, -1, top + r);
            else resolve(cx, cz, 0, 1, bottom + r);
          }
        }
      }
    }

    if (collided) {
      // Scrub a little speed on impact; heavy hits bleed more.
      const scrub = maxImpact > 9 ? 0.78 : maxImpact > 3 ? 0.9 : 0.95;
      this.velocity.multiplyScalar(scrub);
    }

    if (maxImpact > 0.7 && this.collisionCooldown <= 0) {
      this.collisionCooldown = 0.28;
      this.emit('collision', {
        impact: maxImpact,
        speedMph: preSpeedMph,
        x: this.pos.x,
        z: this.pos.y,
        yaw: this.yaw,
      });
    }

    // Expose this for tests / HUD state.
    this._wasColliding = touchedSomething;
  }

  /**
   * Per-frame visual update: transform, wheel spin/steer, body pitch & roll,
   * brake lights, and throttled telemetry events.
   */
  updateVisual(dt, controls) {
    this.place();

    const p = this.physics;
    const targetPitch = clamp(-this.longAccel * 0.003, -0.045, 0.045);
    const targetRoll = clamp(this.latAccel * 0.0036, -0.055, 0.055);
    this.model.visual.rotation.x = damp(this.model.visual.rotation.x, targetPitch, 7.5, dt);
    this.model.visual.rotation.z = damp(this.model.visual.rotation.z, targetRoll, 7.5, dt);

    // A tiny idle shiver keeps the car alive at rest; it vanishes under load.
    const idleShiver =
      this.speedMps < 0.4
        ? Math.sin(this._idleTime * 33) * 0.0008 * (0.5 + this.rpmNorm)
        : 0;
    this.model.visual.position.y = idleShiver;

    for (let i = 0; i < this.model.wheels.length; i += 1) {
      const wheel = this.model.wheels[i];
      if (wheel.front) wheel.pivot.rotation.y = -this.steer;
      wheel.spin.rotation.x = this.wheelSpin * wheel.spinSign;
    }

    this.model.setBrakes(this.braking, this.displayGear === 'R');

    // Telemetry is pushed at ~30 Hz; HUD and minimap only redraw on events.
    this.telemetryTimer -= dt;
    if (this.telemetryTimer <= 0) {
      this.telemetryTimer = 1 / 30;
      this.emitTelemetry();
    }
  }

  emitTelemetry() {
    const detail = {
      speedMph: this.speedMph,
      speedMps: this.speedMps,
      speedNorm: this.speedNorm,
      rpm: this.rpm,
      rpmNorm: this.rpmNorm,
      gear: this.displayGear,
      throttle: this.throttle,
      brake: this.brake,
      handbrake: this.handbrake,
      slip: this.vR,
      lateralG: this.latAccel / 9.81,
      longAccel: this.longAccel,
      x: this.pos.x,
      z: this.pos.y,
      yaw: this.yaw,
      distanceM: this.distanceM,
      bestSpeedMph: this.bestSpeedMph,
      shiftTimer: this.shiftTimer,
      nitroFuel: this.nitroFuel,
      nitroActive: this.nitroActive,
      nitroInstalled: this.nitro.installed,
      nitroLevel: this.nitro.level,
      surfaceGrip: this.surface?.grip ?? 1,
    };
    this._telemetryDetail = detail;
    this.emit('telemetry', detail);
  }

  getTelemetry() {
    return this._telemetryDetail || {
      speedMph: this.speedMph,
      speedMps: this.speedMps,
      speedNorm: this.speedNorm,
      rpm: this.rpm,
      rpmNorm: this.rpmNorm,
      gear: this.displayGear,
      throttle: this.throttle,
      brake: this.brake,
      handbrake: this.handbrake,
      slip: this.vR,
      lateralG: this.latAccel / 9.81,
      x: this.pos.x,
      z: this.pos.y,
      yaw: this.yaw,
      distanceM: this.distanceM,
      bestSpeedMph: this.bestSpeedMph,
      nitroFuel: this.nitroFuel,
      nitroActive: this.nitroActive,
      nitroInstalled: this.nitro.installed,
      nitroLevel: this.nitro.level,
    };
  }

  /** Plain-JSON motion state used by mid-race / mid-speed-run manual saves. */
  getSnapshot() {
    return {
      version: 1,
      pos: { x: this.pos.x, y: this.pos.y },
      velocity: { x: this.velocity.x, y: this.velocity.y },
      yaw: this.yaw,
      steer: this.steer,
      steerLimit: this.steerLimit,
      steerNormalized: this.steerNormalized,
      vF: this.vF,
      vR: this.vR,
      yawRate: this.yawRate,
      speedMps: this.speedMps,
      speedMph: this.speedMph,
      speedNorm: this.speedNorm,
      longAccel: this.longAccel,
      latAccel: this.latAccel,
      gearIndex: this.gearIndex,
      displayGear: this.displayGear,
      rpm: this.rpm,
      rpmNorm: this.rpmNorm,
      shiftTimer: this.shiftTimer,
      shiftCount: this.shiftCount,
      wheelSpin: this.wheelSpin,
      collisionCooldown: this.collisionCooldown,
      distanceM: this.distanceM,
      bestSpeedMph: this.bestSpeedMph,
      nitroFuel: this.nitroFuel,
      nitroActive: this.nitroActive,
      surface: { ...this.surface },
      idleTime: this._idleTime,
    };
  }

  /** Restore a getSnapshot() payload onto an already-built vehicle. */
  applySnapshot(snap) {
    if (!snap || typeof snap !== 'object') return false;
    const num = (value, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };

    this.pos.set(num(snap.pos?.x, 0), num(snap.pos?.y, 0));
    this.velocity.set(num(snap.velocity?.x, 0), num(snap.velocity?.y, 0));
    this.yaw = num(snap.yaw, 0);
    this.steer = num(snap.steer, 0);
    this.steerLimit = num(snap.steerLimit, this.physics.maxSteerLow);
    this.steerNormalized = num(snap.steerNormalized, 0);
    this.vF = num(snap.vF, 0);
    this.vR = num(snap.vR, 0);
    this.yawRate = num(snap.yawRate, 0);
    this.speedMps = num(snap.speedMps, Math.hypot(this.velocity.x, this.velocity.y));
    this.speedMph = num(snap.speedMph, this.speedMps * 2.236936);
    this.speedNorm = clamp(num(snap.speedNorm, 0), 0, 1);
    this.longAccel = num(snap.longAccel, 0);
    this.latAccel = num(snap.latAccel, 0);
    this.gearIndex = Math.min(
      this.physics.gears.length - 1,
      Math.max(0, Math.floor(num(snap.gearIndex, 0)))
    );
    this.displayGear = typeof snap.displayGear === 'string' && snap.displayGear ? snap.displayGear : 'N';
    this.rpm = Math.max(0, num(snap.rpm, this.physics.idleRpm));
    this.rpmNorm = clamp(num(snap.rpmNorm, 0), 0, 1);
    this.shiftTimer = Math.max(0, num(snap.shiftTimer, 0));
    this.shiftCount = Math.max(0, Math.floor(num(snap.shiftCount, 0)));
    this.wheelSpin = num(snap.wheelSpin, 0);
    this.collisionCooldown = Math.max(0, num(snap.collisionCooldown, 0));
    this.distanceM = Math.max(0, num(snap.distanceM, 0));
    this.bestSpeedMph = Math.max(0, num(snap.bestSpeedMph, 0));
    this.nitroFuel = clamp(num(snap.nitroFuel, 1), 0, 1);
    this.nitroActive = Boolean(snap.nitroActive) && this.nitro.installed;

    const surface = snap.surface;
    if (
      surface &&
      ['grip', 'drag', 'accel'].every((key) => Number.isFinite(Number(surface[key])))
    ) {
      this.surface = {
        grip: clamp(Number(surface.grip), 0.2, 2),
        drag: clamp(Number(surface.drag), 0.2, 4),
        accel: clamp(Number(surface.accel), 0.2, 1.5),
      };
    } else {
      this.surface = { grip: 1, drag: 1, accel: 1 };
    }
    this._idleTime = Math.max(0, num(snap.idleTime, 0));

    // Inputs are deliberately neutral: the next frame reads live controls.
    this._steerInput = 0;
    this._nitroInput = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this.engineThrottle = 0;
    this.braking = 0;
    this.reverseDrive = 0;
    this._wasColliding = false;

    this.place();
    this.applyWheels();
    this.syncTelemetrySoon();
    return true;
  }

  dispose() {
    this.group.removeFromParent();
  }
}
