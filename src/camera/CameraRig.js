import * as THREE from 'three';
import { CAMERA_MODES } from '../vehicles/CarCatalog.js';
import { clamp, damp, lerp } from '../utils/noise.js';

const MODE_CONFIG = {
  chase: {
    distance: 7.35,
    height: 2.95,
    lookAhead: 2.6,
    lookHeight: 1.05,
    fov: 52,
    fovKick: 12,
    yawRate: 3.4,
    posRate: 5.4,
    lookRate: 7.5,
    rumble: 0.014,
  },
  close: {
    distance: 5.5,
    height: 2.12,
    lookAhead: 2.1,
    lookHeight: 1.0,
    fov: 56,
    fovKick: 12,
    yawRate: 4.4,
    posRate: 7.0,
    lookRate: 9.0,
    rumble: 0.017,
  },
  bumper: {
    distance: 2.5,
    height: 0.72,
    lookAhead: 20,
    lookHeight: 0.95,
    fov: 66,
    fovKick: 10,
    yawRate: 30,
    posRate: 30,
    lookRate: 30,
    rumble: 0.022,
  },
};

const UP = new THREE.Vector3(0, 1, 0);
const _matrix = new THREE.Matrix4();
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _desiredPos = new THREE.Vector3();
const _desiredLook = new THREE.Vector3();
const _lookQuat = new THREE.Quaternion();
const _startPos = new THREE.Vector3();

function shortestAngle(from, to) {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function quatFromLook(eye, target, out) {
  _matrix.lookAt(eye, target, UP);
  return out.setFromRotationMatrix(_matrix);
}

/**
 * Camera direction:
 *  - Title: slow hero orbit with drag-to-orbit, subject framed right of centre.
 *  - Entering: 1.65 s ease from the hero orbit into the chase camera.
 *  - Driving: chase / close chase / bumper camera, speed FOV, shake and rumble.
 */
export class CameraRig {
  constructor(camera, vehicle, canvas) {
    this.camera = camera;
    this.vehicle = vehicle;
    this.canvas = canvas;

    this.state = 'title';
    this.mode = 'chase';
    this.pointerEnabled = false;
    this.dragging = false;
    this.lastPointer = { x: 0, y: 0 };
    // The hero composition is static by default (so the arch stays framed);
    // dragging on the title scene takes over orbit control.
    this.autoOrbit = false;

    this.orbit = { theta: 0.36, elevation: 0.175, radius: 6.95, fov: 47 };

    this.chaseYaw = 0;
    this.smoothPos = new THREE.Vector3();
    this.smoothLook = new THREE.Vector3();
    this.fov = this.orbit.fov;
    this.shake = 0;
    this.time = 0;

    this.transition = null;

    this.onPointerDown = this.onPointerDown.bind(this);
    this.onPointerMove = this.onPointerMove.bind(this);
    this.onPointerUp = this.onPointerUp.bind(this);

    canvas.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);

    this.enterTitle();
  }

  // ── Pointer orbit (title only) ──────────────────────────────────────────────

  onPointerDown(event) {
    if (!this.pointerEnabled || this.state !== 'title') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    this.dragging = true;
    this.lastPointer.x = event.clientX;
    this.lastPointer.y = event.clientY;
    this.autoOrbit = false;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  onPointerMove(event) {
    if (!this.dragging) return;
    const dx = event.clientX - this.lastPointer.x;
    const dy = event.clientY - this.lastPointer.y;
    this.lastPointer.x = event.clientX;
    this.lastPointer.y = event.clientY;
    this.orbit.theta -= dx * 0.0062;
    this.orbit.elevation = clamp(this.orbit.elevation + dy * 0.0032, 0.045, 0.58);
  }

  onPointerUp(event) {
    if (!this.dragging) return;
    this.dragging = false;
    try {
      this.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // ignore
    }
  }

  setPointerEnabled(enabled) {
    this.pointerEnabled = Boolean(enabled);
    if (!enabled) this.dragging = false;
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────────

  enterTitle() {
    this.state = 'title';
    this.orbit.theta = 0.36;
    this.orbit.elevation = 0.175;
    this.orbit.radius = 6.95;
    this.orbit.fov = 47;
    this.autoOrbit = false;
    this.shake = 0;
    this.setPointerEnabled(true);
    this.updateTitle(0.016, 0);
  }

  beginEnterTransition() {
    this.state = 'entering';
    this.setPointerEnabled(false);
    this.transition = {
      elapsed: 0,
      duration: 1.65,
      fromPos: this.camera.position.clone(),
      fromQuat: this.camera.quaternion.clone(),
      fromFov: this.camera.fov,
    };
    this.chaseYaw = this.vehicle.yaw;
    this.shake = 0;
  }

  /** Advance the title→driving camera transition. Returns true when finished. */
  updateEnterTransition(dt) {
    if (!this.transition) return true;
    const t = this.transition;
    t.elapsed += dt;
    const k = easeInOutCubic(clamp(t.elapsed / t.duration, 0, 1));

    const targetMode = this.mode || 'chase';
    const cfg = MODE_CONFIG[targetMode];
    this.computeChasePose(targetMode, true);
    this.smoothPos.copy(_desiredPos);
    this.smoothLook.copy(_desiredLook);
    const toQuat = quatFromLook(_desiredPos, _desiredLook, new THREE.Quaternion());
    const toFov = cfg.fov;

    this.camera.position.lerpVectors(t.fromPos, _desiredPos, k);
    this.camera.quaternion.slerpQuaternions(t.fromQuat, toQuat, k);
    this.camera.fov = lerp(t.fromFov, toFov, k);
    this.camera.updateProjectionMatrix();
    this.fov = toFov;
    this.chaseYaw = this.vehicle.yaw;

    if (t.elapsed >= t.duration) {
      this.transition = null;
      this.state = 'drive';
      this.snapDrive();
      return true;
    }
    return false;
  }

  setMode(mode) {
    if (!CAMERA_MODES.includes(mode)) return this.mode;
    this.mode = mode;
    this.chaseYaw = this.vehicle.yaw;
    return this.mode;
  }

  cycleMode() {
    const index = CAMERA_MODES.indexOf(this.mode);
    this.mode = CAMERA_MODES[(index + 1) % CAMERA_MODES.length];
    this.chaseYaw = this.vehicle.yaw;
    return this.mode;
  }

  addShake(amount) {
    this.shake = clamp(this.shake + amount, 0, 1.6);
  }

  /** Enter the slow cinematic orbit used by the 300 mph crash. */
  beginCrash(car, speedMph = 300) {
    this.state = 'crash';
    this.setPointerEnabled(false);
    this.transition = null;
    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    const radius = 9.3 + clamp((speedMph - 300) / 100, 0, 2.5) * 1.1;
    let theta0 = Math.atan2(
      this.camera.position.x - car.pos.x,
      this.camera.position.z - car.pos.y
    );
    let startPos = this.camera.position.clone();
    const cameraDistance = Math.hypot(
      this.camera.position.x - car.pos.x,
      this.camera.position.z - car.pos.y
    );
    // In normal play the chase camera is already right behind the car. If a
    // debug jump (or a huge frame hitch) puts it far away, start the orbit at a
    // composed three-quarter angle instead of flying across the map first.
    if (!Number.isFinite(theta0) || cameraDistance > 28) {
      theta0 = car.yaw + Math.PI + 0.58;
      const elevation = 0.255;
      startPos = new THREE.Vector3(
        car.pos.x + Math.sin(theta0) * Math.cos(elevation) * radius,
        0.68 + Math.sin(elevation) * radius,
        car.pos.y + Math.cos(theta0) * Math.cos(elevation) * radius
      );
    }
    this.crashState = {
      time: 0,
      theta0,
      radius,
      targetFov: 46,
      smoothPos: startPos,
      smoothLook: new THREE.Vector3(car.pos.x + fx * 1.1, 0.95, car.pos.y + fz * 1.1),
      targetLook: new THREE.Vector3(car.pos.x + fx * 0.85, 0.95, car.pos.y + fz * 0.85),
      fx,
      fz,
    };
    this.shake = Math.max(this.shake, 1.25);
    this.fov = this.camera.fov;
  }

  updateCrash(dt, elapsed) {
    const c = this.crashState;
    if (!c) return;
    c.time += dt;
    const car = this.vehicle;

    // Orbit out and around the wreck, starting from wherever the chase camera
    // was when the impact happened.
    const theta = c.theta0 + Math.min(c.time, 9) * 0.19;
    const elevation = 0.255;
    const radius = c.radius;
    const cosEl = Math.cos(elevation);
    _desiredPos.set(
      car.pos.x + Math.sin(theta) * cosEl * radius,
      0.68 + Math.sin(elevation) * radius,
      car.pos.y + Math.cos(theta) * cosEl * radius
    );
    c.targetLook.set(car.pos.x + c.fx * 0.95, 0.95, car.pos.y + c.fz * 0.95);
    c.smoothPos.lerp(_desiredPos, 1 - Math.exp(-3.1 * dt));
    c.smoothLook.lerp(c.targetLook, 1 - Math.exp(-4.4 * dt));
    this.fov = damp(this.fov, c.targetFov, 2.2, dt);

    const amp = this.shake * 0.28;
    const t = elapsed;
    this.camera.position.set(
      c.smoothPos.x + Math.sin(t * 53.7) * amp,
      c.smoothPos.y + Math.sin(t * 71.3 + 1.2) * amp * 0.7,
      c.smoothPos.z + Math.cos(t * 61.9) * amp
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(
      c.smoothLook.x + Math.sin(t * 47.1) * amp * 0.2,
      c.smoothLook.y + Math.sin(t * 57.3) * amp * 0.14,
      c.smoothLook.z + Math.cos(t * 43.9) * amp * 0.2
    );
    this.camera.rotateZ(Math.sin(t * 49.3) * amp * 0.04);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
    this.shake *= Math.exp(-2.2 * dt);
  }

  /** Snap the driving camera to its ideal position (reset, mode change finish). */
  snapDrive() {
    this.chaseYaw = this.vehicle.yaw;
    const cfg = MODE_CONFIG[this.mode];
    if (this.mode === 'bumper') {
      this.camera.fov = cfg.fov;
      this.camera.updateProjectionMatrix();
      this.updateDriving(0.016, this.time, true);
      return;
    }
    this.computeChasePose(this.mode, true);
    this.smoothPos.copy(_desiredPos);
    this.smoothLook.copy(_desiredLook);
    this.fov = cfg.fov;
    this.camera.position.copy(this.smoothPos);
    quatFromLook(this.smoothPos, _desiredLook, this.camera.quaternion);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();
  }

  // ── Title orbit ─────────────────────────────────────────────────────────────

  updateTitle(dt, elapsed) {
    this.time = elapsed;
    if (this.autoOrbit && !this.dragging) this.orbit.theta += dt * 0.032;

    const car = this.vehicle;
    const theta = this.orbit.theta;
    const elevation = this.orbit.elevation;
    const dims = car.model?.dimensions || { length: 4.8, height: 1.43 };
    const sizeFactor = clamp(Math.max(dims.length / 4.8, dims.height / 1.52), 0.94, 1.3);
    const radius = this.orbit.radius * sizeFactor;
    const cosEl = Math.cos(elevation);

    // Centre the car in the scene, then offset the look target to the left so the
    // car sits on the right side of the title layout on wide screens.
    _desiredPos.set(
      car.pos.x + Math.sin(theta) * cosEl * radius,
      0.78 + Math.sin(elevation) * radius,
      car.pos.y + Math.cos(theta) * cosEl * radius
    );
    const targetX = car.pos.x;
    const targetY = clamp(0.78 + dims.height * 0.16, 0.9, 1.18);
    // Vehicle.pos is a Vector2: x = world X, y = world Z.
    const targetZ = car.pos.y;

    _forward.set(targetX - _desiredPos.x, 0, targetZ - _desiredPos.z).normalize();
    _right.crossVectors(_forward, UP).normalize();

    let shift = 0;
    if (window.innerWidth >= 1100) shift = 1.08 * sizeFactor;
    else if (window.innerWidth >= 860) shift = 0.62 * sizeFactor;

    this.camera.position.copy(_desiredPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(targetX - _right.x * shift, targetY, targetZ - _right.z * shift);
    this.camera.fov = this.orbit.fov;
    this.camera.updateProjectionMatrix();
  }

  // ── Driving cameras ─────────────────────────────────────────────────────────

  computeChasePose(mode, directYaw = false) {
    const car = this.vehicle;
    const cfg = MODE_CONFIG[mode];
    const maxSpeed = car.physics.maxSpeedMps;

    // Callers own chasing-yaw smoothing; directYaw is used for snaps.
    if (directYaw) this.chaseYaw = car.yaw;

    if (mode === 'bumper') {
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      _desiredPos.set(
        car.pos.x + fx * cfg.distance,
        cfg.height,
        car.pos.y + fz * cfg.distance
      );
      _desiredLook.set(
        car.pos.x + fx * cfg.lookAhead,
        cfg.lookHeight,
        car.pos.y + fz * cfg.lookAhead
      );
      return;
    }

    const cfx = Math.sin(this.chaseYaw);
    const cfz = Math.cos(this.chaseYaw);
    // A little extra pull-back at very high speed makes the M4 feel smaller and faster.
    const speedNorm = clamp(car.speedMps / maxSpeed, 0, 1);
    const extraPull = speedNorm > 0.55 ? (speedNorm - 0.55) * 0.9 : 0;

    _desiredPos.set(
      car.pos.x - cfx * (cfg.distance + extraPull),
      cfg.height + speedNorm * 0.08,
      car.pos.y - cfz * (cfg.distance + extraPull)
    );

    const fx = Math.sin(car.yaw);
    const fz = Math.cos(car.yaw);
    _desiredLook.set(
      car.pos.x + fx * cfg.lookAhead,
      cfg.lookHeight,
      car.pos.y + fz * cfg.lookAhead
    );
  }

  updateDriving(dt, elapsed, snap = false) {
    const car = this.vehicle;
    const cfg = MODE_CONFIG[this.mode];
    this.time = elapsed;

    if (this.mode === 'bumper') {
      const fx = Math.sin(car.yaw);
      const fz = Math.cos(car.yaw);
      const speedNorm = car.speedNorm;
      const smooth = snap ? 1 : 1 - Math.exp(-30 * dt);
      _desiredPos.set(car.pos.x + fx * cfg.distance, cfg.height, car.pos.y + fz * cfg.distance);
      _desiredLook.set(
        car.pos.x + fx * cfg.lookAhead,
        cfg.lookHeight,
        car.pos.y + fz * cfg.lookAhead
      );
      if (snap) {
        this.smoothPos.copy(_desiredPos);
        this.smoothLook.copy(_desiredLook);
      } else {
        this.smoothPos.lerp(_desiredPos, smooth);
        this.smoothLook.lerp(_desiredLook, smooth);
      }

      this.fov = damp(
        this.fov,
        cfg.fov + Math.pow(speedNorm, 1.35) * cfg.fovKick + (car.nitroActive ? 4.5 : 0),
        4.0,
        dt
      );

      const rumble = Math.pow(speedNorm, 2.4) * cfg.rumble;
      const shakeAmp = this.shake * 0.2 + rumble;
      const t = elapsed;
      this.camera.position.set(
        this.smoothPos.x + Math.sin(t * 61.3) * shakeAmp * 0.22,
        this.smoothPos.y +
          Math.sin(t * 84.1) * shakeAmp * 0.34 +
          Math.sin(t * 37.0) * speedNorm * 0.004,
        this.smoothPos.z + Math.cos(t * 71.7) * shakeAmp * 0.22
      );
      this.camera.up.set(0, 1, 0);
      this.camera.lookAt(this.smoothLook);
      this.camera.rotateZ(Math.sin(t * 67.1) * shakeAmp * 0.05);
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
      this.shake *= Math.exp(-3.1 * dt);
      return;
    }

    // Chase / close chase
    if (snap) {
      this.computeChasePose(this.mode, true);
    } else {
      const diff = shortestAngle(this.chaseYaw, car.yaw);
      this.chaseYaw += diff * (1 - Math.exp(-cfg.yawRate * dt));
      this.computeChasePose(this.mode, false);
    }

    const posAlpha = snap ? 1 : 1 - Math.exp(-cfg.posRate * dt);
    const lookAlpha = snap ? 1 : 1 - Math.exp(-cfg.lookRate * dt);
    this.smoothPos.lerp(_desiredPos, posAlpha);
    this.smoothLook.lerp(_desiredLook, lookAlpha);

    const speedNorm = car.speedNorm;
    const targetFov =
      cfg.fov +
      Math.pow(speedNorm, 1.35) * cfg.fovKick +
      (car.throttle > 0.3 ? 0.9 * speedNorm : 0) +
      (car.nitroActive ? 4.2 : 0);
    this.fov = damp(this.fov, targetFov, 3.4, dt);

    const rumble = Math.pow(speedNorm, 2.2) * cfg.rumble;
    const shakeAmp = this.shake * 0.32 + rumble;
    const t = elapsed;
    const nx = Math.sin(t * 73.1) * 0.7 + Math.sin(t * 47.3 + 1.7) * 0.3;
    const ny = Math.sin(t * 61.7 + 0.4) * 0.65 + Math.sin(t * 91.1) * 0.35;
    const nz = Math.cos(t * 67.9 + 2.1) * 0.6 + Math.sin(t * 53.3) * 0.4;

    this.camera.position.set(
      this.smoothPos.x + nx * shakeAmp,
      this.smoothPos.y + ny * shakeAmp * 0.75,
      this.smoothPos.z + nz * shakeAmp
    );
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(
      this.smoothLook.x + nx * shakeAmp * 0.25,
      this.smoothLook.y + ny * shakeAmp * 0.18,
      this.smoothLook.z + nz * shakeAmp * 0.25
    );
    this.camera.rotateZ(nx * shakeAmp * 0.028 + Math.sin(t * 3.1) * 0.0008 * speedNorm);
    this.camera.fov = this.fov;
    this.camera.updateProjectionMatrix();

    this.shake *= Math.exp(-3.1 * dt);
  }

  dispose() {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
  }
}
