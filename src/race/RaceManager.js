import * as THREE from 'three';
import { RACE_CONFIG, SPEED_RUN } from './RaceScene.js';
import { CAR_LIST, getCar } from '../vehicles/CarCatalog.js';
import { createGenericCar } from '../vehicles/GenericCarFactory.js';
import { clamp } from '../utils/noise.js';

const AI_CAR_IDS = [
  'toyota_gr_supra_rz',
  'ferrari_296_gtb',
  'porsche_911_turbo_s',
  'nissan_gt_r_nismo',
  'bmw_m4_csl',
  'lamborghini_huracan_sto',
  'mclaren_720s',
];

const PRIZES = [500000, 250000, 125000, 60000, 40000, 30000, 22500, 15000];
const CLEAN_RACE_BONUS = 50000;
const OFFROAD_SURFACE = { grip: 0.55, drag: 2.3, accel: 0.55 };
const ROAD_SURFACE = { grip: 1, drag: 1, accel: 1 };
const IDLE_CONTROLS = Object.freeze({ throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });

export function formatLapTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(2).padStart(5, '0')}`;
}

export function formatRunTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = seconds - mins * 60;
  return `${mins}:${secs.toFixed(1).padStart(4, '0')}`;
}

/**
 * Owns both timed sessions:
 *  - Alpine Loop: 3-lap race against 7 AI drivers with checkpoints, standings,
 *    countdown, damage-free bonus and prize payout.
 *  - Apex Speedway: a 2.2 km top-speed run that ends in the smash wall (and
 *    the 300 mph crash if you arrive fast enough).
 */
export class RaceManager {
  constructor(game) {
    this.game = game;
    this.mode = 'park';
    this.phase = 'idle';
    this.countdown = 0;
    this.raceTime = 0;
    this.goTimer = 0;
    this.uiTimer = 0;
    this.lastCountdownText = null;
    this.aiGroup = null;
    this.aiPool = [];
    this.ais = [];
    this.raceScene = game.raceScene;
    this.track = this.raceScene.track;
    this.results = null;
    this.finishedCount = 0;
    this.ccP = {};

    this.player = this.freshPlayerState();
    this.speed = this.freshSpeedState();
    this.lastCountdown = -1;
    this.bestLap = null;
    this.collisionFlash = 0;
  }

  freshPlayerState() {
    return {
      s: 0,
      prevS: 0,
      lateral: 0,
      lapsCrossed: 0,
      checkpoints: 0,
      lapTimes: [],
      bestLap: null,
      lastLapStart: 0,
      collisions: 0,
      offTrackTime: 0,
      finished: false,
      finishTime: null,
      finishOrder: null,
      startS: 0,
      position: 1,
      contactCooldown: 0,
    };
  }

  freshSpeedState() {
    return {
      startX: SPEED_RUN.startX,
      topSpeedMph: 0,
      distance: 0,
      time: 0,
      best: this.game.save.data.topSpeedRunBest || 0,
    };
  }

  // ── AI pool ─────────────────────────────────────────────────────────────────

  ensureAiPool() {
    if (this.aiPool.length) return;
    const ids = AI_CAR_IDS.filter((id) => CAR_LIST.some((car) => car.id === id));
    const fallback = CAR_LIST.filter((car) => !car.assetUrl && car.id !== 'bmw_m4');
    while (ids.length < 7) {
      const candidate = fallback[(ids.length * 17 + 9) % fallback.length];
      if (!ids.includes(candidate.id)) ids.push(candidate.id);
    }

    this.aiGroup = new THREE.Group();
    this.aiGroup.name = 'AI racers';
    this.aiGroup.visible = false;
    this.raceScene.scene.add(this.aiGroup);

    ids.slice(0, RACE_CONFIG.gridCount - 1).forEach((id) => {
      const car = getCar(id);
      const model = createGenericCar({
        renderer: this.game.renderer,
        car,
        paintId: car.paintDefault,
        shadow: true,
        name: car.fullName,
        detail: 'low',
      });
      model.group.visible = false;
      this.aiGroup.add(model.group);
      this.aiPool.push({ car, model });
    });
  }

  // ── Session setup ───────────────────────────────────────────────────────────

  beginRace(playerCarData, performance) {
    this.ensureAiPool();
    this.mode = 'race';
    this.phase = 'countdown';
    this.countdown = 3.0;
    this.goTimer = 0;
    this.raceTime = 0;
    this.uiTimer = 0;
    this.lastCountdown = -1;
    this.lastCountdownText = null;
    this.finishedCount = 0;
    this.results = null;
    this.player = this.freshPlayerState();
    this.speed = this.freshSpeedState();

    const track = this.track;
    const total = RACE_CONFIG.gridCount;
    const playerSlot = RACE_CONFIG.playerGridSlot;

    // Player grid.
    const grid = track.gridSlot(playerSlot);
    const p = track.pointAt(grid.s, grid.lateral, this.ccP);
    const vehicle = this.game.vehicle;
    vehicle.world = this.raceScene.raceWorld;
    vehicle.surface = { ...ROAD_SURFACE };
    vehicle.reset({ x: p.x, z: p.z, yaw: p.yaw });
    vehicle.nitroFuel = 1;
    this.player.startS = grid.s;
    this.player.s = grid.s;
    this.player.prevS = grid.s;
    this.player.lapsCrossed = 0;
    this.game.cameraRig.snapDrive();

    // AI grid + performance.
    const basePhys = vehicle.physics;
    const aiSlots = [];
    for (let slot = 0; slot < total; slot += 1) if (slot !== playerSlot) aiSlots.push(slot);

    this.ais = [];
    this.aiGroup.visible = true;
    const carModels = this.aiPool;
    aiSlots.forEach((slot, index) => {
      const entry = carModels[index % carModels.length];
      const g = track.gridSlot(slot);
      const pos = track.pointAt(g.s, g.lateral, {});
      const speedFactor = 0.956 - slot * 0.008 + (index % 2 ? -0.003 : 0.002);
      const cornerFactor = clamp(
        Math.sqrt(basePhys.maxLatAccel / 11.2) * (0.93 + (index % 3) * 0.018),
        0.86,
        1.1
      );
      const ai = {
        index,
        slot,
        car: entry.car,
        model: entry.model,
        s: g.s,
        prevS: g.s,
        lateralBase: g.lateral,
        lateral: g.lateral,
        lapsCrossed: 0,
        speed: 0,
        speedFactor,
        cornerFactor,
        maxSpeed: basePhys.maxSpeedMps * speedFactor,
        accel: Math.max(3.5, basePhys.launchAccel * 0.83),
        brake: Math.max(8, basePhys.brakeDecel * 0.8),
        finished: false,
        finishTime: null,
        finishOrder: null,
        progress: 0,
        phase: index * 1.37,
        color: entry.car.paintDefault,
        group: entry.model.group,
      };
      ai.group.visible = true;
      ai.group.position.set(pos.x, 0, pos.z);
      ai.group.rotation.y = pos.yaw;
      this.ais.push(ai);
    });
    // Hide any pooled cars not needed for this grid.
    this.aiPool.forEach((entry, index) => {
      if (index >= aiSlots.length) entry.model.group.visible = false;
    });

    this.raceScene.setStartLights(-1);
    this.updateHud(true);
    this.game.ui.setCountdown('3');
  }

  beginSpeedRun(playerCarData, performance) {
    this.mode = 'speed';
    this.phase = 'countdown';
    this.countdown = 3.0;
    this.goTimer = 0;
    this.raceTime = 0;
    this.uiTimer = 0;
    this.lastCountdown = -1;
    this.lastCountdownText = null;
    this.results = null;
    this.player = this.freshPlayerState();
    this.speed = this.freshSpeedState();
    this.speed.best = this.game.save.data.topSpeedRunBest || 0;

    if (this.aiGroup) this.aiGroup.visible = false;
    this.raceScene.setStartLights(-1);

    const vehicle = this.game.vehicle;
    vehicle.world = this.raceScene.speedWorld;
    vehicle.surface = { ...ROAD_SURFACE };
    vehicle.reset({ x: SPEED_RUN.startX, z: SPEED_RUN.z, yaw: Math.PI / 2 });
    vehicle.nitroFuel = 1;
    this.game.cameraRig.snapDrive();
    this.updateHud(true);
    this.game.ui.setCountdown('3');
  }

  // ── Manual save snapshots (Esc pause) ───────────────────────────────────────

  /** Plain-JSON race state for the manual save slot. Null unless paused mid-race. */
  exportSnapshot() {
    if (this.mode !== 'race' || !['countdown', 'racing'].includes(this.phase)) return null;
    return {
      version: 1,
      kind: 'race',
      phase: this.phase,
      countdown: this.countdown,
      goTimer: this.goTimer,
      raceTime: this.raceTime,
      finishedCount: this.finishedCount,
      player: { ...this.player, lapTimes: [...this.player.lapTimes] },
      ais: this.ais.map((ai) => ({
        index: ai.index,
        slot: ai.slot,
        carId: ai.car?.id || null,
        s: ai.s,
        prevS: ai.prevS,
        lateralBase: ai.lateralBase,
        lateral: ai.lateral,
        lapsCrossed: ai.lapsCrossed,
        speed: ai.speed,
        speedFactor: ai.speedFactor,
        cornerFactor: ai.cornerFactor,
        maxSpeed: ai.maxSpeed,
        accel: ai.accel,
        brake: ai.brake,
        finished: ai.finished,
        finishTime: ai.finishTime,
        finishOrder: ai.finishOrder,
        progress: ai.progress,
        phase: ai.phase,
      })),
    };
  }

  /** Plain-JSON Top Speed Run state for the manual save slot. */
  exportSpeedSnapshot() {
    if (this.mode !== 'speed' || !['countdown', 'racing'].includes(this.phase)) return null;
    return {
      version: 1,
      kind: 'speed',
      phase: this.phase,
      countdown: this.countdown,
      goTimer: this.goTimer,
      speed: { ...this.speed },
    };
  }

  /** Refresh countdown text and start-light pods after restoring any snapshot. */
  applyRestoredClockUi() {
    const ui = this.game.ui;
    if (this.phase === 'countdown') {
      const c = this.countdown;
      ui.setCountdown(c > 2 ? '3' : c > 1 ? '2' : '1');
      if (this.mode === 'race') {
        const elapsed = 3.0 - c;
        this.raceScene.setStartLights(clamp(Math.floor(Math.max(0, elapsed) / 0.52), 0, 5));
      } else {
        this.raceScene.setStartLights(-1);
      }
      return;
    }
    ui.setCountdown(this.goTimer > 0 ? 'GO!' : null);
    this.raceScene.setStartLights(this.mode === 'race' && this.goTimer > 0 ? 6 : -1);
  }

  /**
   * Restore a saved Alpine Loop race. The player's vehicle motion is applied
   * separately by Game through Vehicle.applySnapshot(); this method rebuilds
   * the race clock, checkpoints, standings inputs and every AI driver.
   */
  restoreRaceSnapshot(snapshot) {
    if (
      !snapshot ||
      snapshot.kind !== 'race' ||
      !['countdown', 'racing'].includes(snapshot.phase) ||
      !snapshot.player ||
      typeof snapshot.player !== 'object' ||
      !Array.isArray(snapshot.ais)
    ) {
      return false;
    }
    const num = (value, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };
    const track = this.track;
    const L = track.length;

    this.ensureAiPool();
    this.mode = 'race';
    this.phase = snapshot.phase;
    this.countdown = this.phase === 'countdown' ? clamp(num(snapshot.countdown, 0), 0, 3) : 0;
    this.goTimer = clamp(num(snapshot.goTimer, 0), 0, 1.2);
    this.raceTime = this.phase === 'racing' ? Math.max(0, num(snapshot.raceTime, 0)) : 0;
    this.finishedCount = Math.max(0, Math.floor(num(snapshot.finishedCount, 0)));
    this.uiTimer = 0;
    this.results = null;
    this.lastCountdown = -1;
    this.lastCountdownText = null;
    this.speed = this.freshSpeedState();

    // ── Player race progress ──────────────────────────────────────────────────
    const src = snapshot.player;
    if (!Number.isFinite(Number(src.s)) || !Number.isFinite(Number(src.prevS))) return false;
    const p = this.freshPlayerState();
    p.s = num(src.s, 0);
    p.prevS = num(src.prevS, 0);
    p.lateral = num(src.lateral, 0);
    p.lapsCrossed = Math.max(0, Math.floor(num(src.lapsCrossed, 0)));
    p.checkpoints = Math.floor(num(src.checkpoints, 0)) & 0x7f;
    p.lapTimes = Array.isArray(src.lapTimes)
      ? src.lapTimes.filter((t) => Number.isFinite(Number(t))).map((t) => Number(t)).slice(-20)
      : [];
    p.bestLap = Number.isFinite(Number(src.bestLap)) && src.bestLap !== null ? Number(src.bestLap) : null;
    p.lastLapStart = Math.max(0, num(src.lastLapStart, 0));
    p.collisions = Math.max(0, Math.floor(num(src.collisions, 0)));
    p.offTrackTime = Math.max(0, num(src.offTrackTime, 0));
    p.finished = Boolean(src.finished);
    p.finishTime = Number.isFinite(Number(src.finishTime)) && src.finishTime !== null ? Number(src.finishTime) : null;
    p.finishOrder = Number.isFinite(Number(src.finishOrder)) && src.finishOrder !== null ? Number(src.finishOrder) : null;
    p.startS = num(src.startS, p.s);
    p.position = clamp(Math.floor(num(src.position, 1)), 1, RACE_CONFIG.gridCount);
    p.contactCooldown = Math.max(0, num(src.contactCooldown, 0));
    this.player = p;

    // ── AI drivers, mapped back onto the fixed AI model pool ──────────────────
    const basePhys = this.game.vehicle.physics;
    const playerSlot = RACE_CONFIG.playerGridSlot;
    const aiSlots = [];
    for (let slot = 0; slot < RACE_CONFIG.gridCount; slot += 1) {
      if (slot !== playerSlot) aiSlots.push(slot);
    }
    const count = Math.min(this.aiPool.length, aiSlots.length);
    this.ais = [];
    this.aiGroup.visible = true;
    for (let index = 0; index < count; index += 1) {
      const entry = this.aiPool[index];
      const a = snapshot.ais[index] && typeof snapshot.ais[index] === 'object' ? snapshot.ais[index] : {};
      const slot = aiSlots[index];
      const grid = track.gridSlot(slot);
      const speedFactor = num(a.speedFactor, 0.956 - slot * 0.008 + (index % 2 ? -0.003 : 0.002));
      const cornerFactor = clamp(
        num(
          a.cornerFactor,
          Math.sqrt(basePhys.maxLatAccel / 11.2) * (0.93 + (index % 3) * 0.018)
        ),
        0.5,
        1.4
      );
      const ai = {
        index,
        slot,
        car: entry.car,
        model: entry.model,
        s: (((num(a.s, grid.s) % L) + L) % L),
        prevS: (((num(a.prevS, grid.s) % L) + L) % L),
        lateralBase: num(a.lateralBase, grid.lateral),
        lateral: num(a.lateral, grid.lateral),
        lapsCrossed: Math.max(0, Math.floor(num(a.lapsCrossed, 0))),
        speed: Math.max(0, num(a.speed, 0)),
        speedFactor,
        cornerFactor,
        maxSpeed: Math.max(10, num(a.maxSpeed, basePhys.maxSpeedMps * speedFactor)),
        accel: Math.max(2, num(a.accel, Math.max(3.5, basePhys.launchAccel * 0.83))),
        brake: Math.max(4, num(a.brake, Math.max(8, basePhys.brakeDecel * 0.8))),
        finished: Boolean(a.finished),
        finishTime: Number.isFinite(Number(a.finishTime)) && a.finishTime !== null ? Number(a.finishTime) : null,
        finishOrder: Number.isFinite(Number(a.finishOrder)) && a.finishOrder !== null ? Number(a.finishOrder) : null,
        progress: num(a.progress, 0),
        phase: num(a.phase, index * 1.37),
        color: entry.car.paintDefault,
        group: entry.model.group,
      };
      const pos = track.pointAt(ai.s, ai.lateral, {});
      ai.group.visible = true;
      ai.group.position.set(pos.x, 0, pos.z);
      ai.group.rotation.y = pos.yaw;
      this.ais.push(ai);
    }
    this.aiPool.forEach((entry, poolIndex) => {
      if (poolIndex >= count) entry.model.group.visible = false;
    });
    this.finishedCount = Math.max(
      this.finishedCount,
      this.ais.filter((ai) => ai.finished).length + (p.finished ? 1 : 0)
    );

    // The player's world, pos/yaw/speed/nitrous were restored by Game.
    this.raceScene.updateSun(this.game.vehicle.group.position);
    this.applyRestoredClockUi();
    this.updateHud(true);
    return true;
  }

  /** Restore a saved Top Speed Run clock, distance and records. */
  restoreSpeedSnapshot(snapshot) {
    if (
      !snapshot ||
      snapshot.kind !== 'speed' ||
      !['countdown', 'racing'].includes(snapshot.phase) ||
      !snapshot.speed ||
      typeof snapshot.speed !== 'object' ||
      !Number.isFinite(Number(snapshot.speed.time))
    ) {
      return false;
    }
    const num = (value, fallback) => {
      const n = Number(value);
      return Number.isFinite(n) ? n : fallback;
    };
    this.ensureAiPool();
    this.mode = 'speed';
    this.phase = snapshot.phase;
    this.countdown = this.phase === 'countdown' ? clamp(num(snapshot.countdown, 0), 0, 3) : 0;
    this.goTimer = clamp(num(snapshot.goTimer, 0), 0, 1.2);
    this.raceTime = 0;
    this.finishedCount = 0;
    this.uiTimer = 0;
    this.results = null;
    this.lastCountdown = -1;
    this.lastCountdownText = null;
    this.player = this.freshPlayerState();
    this.ais = [];
    if (this.aiGroup) this.aiGroup.visible = false;

    const maxDistance = SPEED_RUN.endWallX - SPEED_RUN.startX;
    const s = snapshot.speed;
    this.speed = {
      startX: SPEED_RUN.startX,
      topSpeedMph: Math.max(0, num(s.topSpeedMph, 0)),
      distance: clamp(num(s.distance, 0), 0, maxDistance),
      time: Math.max(0, num(s.time, 0)),
      best: Math.max(0, num(s.best, this.game.save.data.topSpeedRunBest || 0)),
    };

    this.raceScene.setStartLights(-1);
    this.applyRestoredClockUi();
    this.updateHud(true);
    return true;
  }

  endSession() {
    this.mode = 'park';
    this.phase = 'idle';
    this.ais = [];
    this.raceTime = 0;
    this.goTimer = 0;
    this.countdown = 0;
    this.lastCountdown = -1;
    if (this.aiGroup) this.aiGroup.visible = false;
    if (this.raceScene?.setStartLights) this.raceScene.setStartLights(-1);
    this.game.ui.setCountdown(null);
  }

  isControlLocked() {
    return this.mode !== 'park' && (this.phase === 'countdown' || this.phase === 'finished');
  }

  onCrash() {
    if (this.mode !== 'park') {
      this.phase = 'crashed';
      this.game.ui.setCountdown(null);
    }
  }

  // ── Player recovery / reset ─────────────────────────────────────────────────

  recoverPlayer(penalty = 0) {
    if (this.mode !== 'race' || this.phase !== 'racing') return;
    const vehicle = this.game.vehicle;
    const proj = this.track.project(vehicle.pos.x, vehicle.pos.y);
    const p = this.track.pointAt(proj.s, 0);
    vehicle.pos.set(p.x, p.z);
    vehicle.velocity.set(0, 0);
    vehicle.vF = 0;
    vehicle.vR = 0;
    vehicle.speedMps = 0;
    vehicle.speedMph = 0;
    vehicle.steer = 0;
    vehicle.yaw = p.yaw;
    vehicle.surface = { ...ROAD_SURFACE };
    vehicle.place();
    this.player.s = proj.s;
    this.player.prevS = proj.s;
    this.player.offTrackTime = 0;
    if (penalty > 0) this.raceTime += penalty;
    this.game.cameraRig.chaseYaw = vehicle.yaw;
    this.game.cameraRig.snapDrive();
    this.game.audio.collision(0.2);
  }

  // ── Update loop ─────────────────────────────────────────────────────────────

  update(dt) {
    if (this.mode === 'park') return;

    if (this.phase === 'countdown' || this.phase === 'racing' || this.phase === 'finished') {
      const vehicle = this.game.vehicle;
      this.raceScene.updateSun(vehicle.group.position);
    }

    if (this.mode === 'race') this.updateRace(dt);
    else if (this.mode === 'speed') this.updateSpeed(dt);
  }

  handleCountdown(dt) {
    const ui = this.game.ui;
    const previous = this.countdown;
    this.countdown = Math.max(0, this.countdown - dt);
    const c = this.countdown;
    const text = c > 2.0 ? '3' : c > 1.0 ? '2' : c > 0 ? '1' : 'GO!';
    if (text !== this.lastCountdownText) {
      this.lastCountdownText = text;
      ui.setCountdown(text);
    }
    if (this.mode === 'race') {
      const elapsed = 3.0 - c;
      const lights = c > 0 ? clamp(Math.floor(Math.max(0, elapsed) / 0.52), 0, 5) : 6;
      if (lights !== this.lastCountdown) {
        this.lastCountdown = lights;
        this.raceScene.setStartLights(lights);
      }
    }
    if (previous > 0 && c <= 0) {
      this.phase = 'racing';
      this.goTimer = 0.95;
      this.raceTime = 0;
      this.player.lastLapStart = 0;
      if (this.mode === 'race') this.raceScene.setStartLights(6);
    }
    return c > 0;
  }

  updateCountdownExtras(dt) {
    if (this.goTimer > 0) {
      this.goTimer = Math.max(0, this.goTimer - dt);
      if (this.goTimer === 0) {
        this.game.ui.setCountdown(null);
        this.raceScene.setStartLights(-1);
        this.lastCountdownText = null;
      }
    }
  }

  // ── Alpine Loop race ────────────────────────────────────────────────────────

  updateRace(dt) {
    if (this.phase === 'countdown') {
      this.handleCountdown(dt);
      if (this.phase !== 'racing') {
        this.updateHud(false);
        return;
      }
      this.player.lastLapStart = 0;
      this.player.s = this.track.project(this.game.vehicle.pos.x, this.game.vehicle.pos.y).s;
      this.player.prevS = this.player.s;
    }

    if (this.phase !== 'racing' && this.phase !== 'finished') {
      this.updateCountdownExtras(dt);
      return;
    }

    this.raceTime += dt;
    this.updateCountdownExtras(dt);
    const track = this.track;
    const L = track.length;
    const vehicle = this.game.vehicle;
    const player = this.player;

    // ── Player track progress ──────────────────────────────────────────────────
    if (this.phase === 'racing') {
      const proj = track.project(vehicle.pos.x, vehicle.pos.y);
      const s = proj.s;
      player.lateral = proj.lateral;
      const wrap = player.prevS > L * 0.8 && s < L * 0.2;

      if (wrap && s < player.prevS) {
        if (player.lapsCrossed === 0) {
          // The grid sits behind the line; this first crossing starts lap 1.
          player.lapsCrossed = 1;
          player.checkpoints = 0;
          player.lastLapStart = this.raceTime;
        } else if ((player.checkpoints & 0x7f) === 0x7f) {
          const lapTime = this.raceTime - player.lastLapStart;
          player.lapTimes.push(lapTime);
          if (!player.bestLap || lapTime < player.bestLap) player.bestLap = lapTime;
          player.lapsCrossed += 1;
          player.checkpoints = 0;
          player.lastLapStart = this.raceTime;
          if (player.lapsCrossed - 1 >= RACE_CONFIG.laps) {
            this.finishRace();
            return;
          }
        }
      } else if (player.lapsCrossed > 0) {
        for (let k = 0; k < 7; k += 1) {
          const cpS = ((k + 1) / 8) * L;
          if (player.prevS < cpS && s >= cpS) player.checkpoints |= 1 << k;
        }
      }

      player.s = s;
      player.prevS = s;

      // Soft track-limit barrier: the guardrail visually sits at barrierOffset,
      // so push the car back before its centre reaches the stripe.
      const maxLateral = RACE_CONFIG.barrierOffset - 0.92;
      if (proj.dist > maxLateral) {
        const sign = proj.lateral >= 0 ? 1 : -1;
        const overshoot = proj.dist - maxLateral;
        const centre = track.pointAt(proj.s, 0);
        const outX = centre.rx * sign;
        const outZ = centre.rz * sign;
        vehicle.pos.x -= outX * overshoot;
        vehicle.pos.y -= outZ * overshoot;
        const outward = vehicle.velocity.x * outX + vehicle.velocity.y * outZ;
        if (outward > 0) {
          vehicle.velocity.x -= outX * outward * 1.15;
          vehicle.velocity.y -= outZ * outward * 1.15;
        }
        vehicle.velocity.multiplyScalar(0.97);
        if (outward > 2.2 && player.contactCooldown <= 0) {
          player.collisions += 1;
          player.contactCooldown = 0.6;
          this.game.cameraRig.addShake(Math.min(0.5, 0.12 + outward * 0.02));
          this.game.audio.collision(Math.min(0.7, outward / 28));
        }
      }

      // Off-track surface: the strip of grass/kerb outside the white line slows
      // the car and reduces grip, so track limits matter.
      const offRoad = proj.dist > RACE_CONFIG.halfWidth + 1.15;
      vehicle.surface = offRoad ? { ...OFFROAD_SURFACE } : { ...ROAD_SURFACE };
      player.offTrackTime = offRoad ? player.offTrackTime + dt : 0;

      if (player.contactCooldown > 0) player.contactCooldown = Math.max(0, player.contactCooldown - dt);
    }

    // ── AI drivers ─────────────────────────────────────────────────────────────
    const playerTotal = player.lapsCrossed * L + player.s;
    for (const ai of this.ais) {
      if (this.phase === 'racing') {
        if (ai.finished) {
          ai.speed = Math.max(18, ai.speed - ai.brake * 0.35 * dt);
          ai.lateral = clamp(ai.lateralBase + Math.sign(ai.lateralBase || 1) * 1.3, -(track.halfWidth - 1.5), track.halfWidth - 1.5);
        } else {
          let target = this.aiTargetSpeed(ai);
          // Gentle rubber band keeps the pack in touch without erasing skill.
          const aiTotal = ai.lapsCrossed * L + ai.s;
          if (aiTotal > playerTotal + 180) target *= 0.955;
          else if (aiTotal < playerTotal - 180) target *= 1.045;
          target = Math.min(target, ai.maxSpeed);
          if (ai.speed < target) ai.speed = Math.min(target, ai.speed + ai.accel * dt);
          else ai.speed = Math.max(target, ai.speed - ai.brake * 1.15 * dt);
          ai.lateral = clamp(
            ai.lateralBase + Math.sin(ai.s * 0.011 + ai.phase) * 0.95,
            -(track.halfWidth - 1.7),
            track.halfWidth - 1.7
          );
        }

        ai.prevS = ai.s;
        ai.s = (ai.s + ai.speed * dt) % L;
        if (ai.prevS > L * 0.8 && ai.s < L * 0.2) {
          ai.lapsCrossed += 1;
          if (!ai.finished && ai.lapsCrossed - 1 >= RACE_CONFIG.laps) {
            ai.finished = true;
            ai.finishTime = this.raceTime;
            this.finishedCount += 1;
            ai.finishOrder = this.finishedCount;
          }
        }
        ai.progress = ai.lapsCrossed * L + ai.s;
      } else {
        // Finish cool-down / display: keep rolling slowly.
        ai.s = (ai.s + ai.speed * dt) % L;
      }

      const p = track.pointAt(ai.s, ai.lateral, this.ccP);
      ai.group.position.set(p.x, 0, p.z);
      ai.group.rotation.y = p.yaw;
      const spin = (ai.speed * dt) / (ai.model.wheels[0]?.radius || 0.34);
      for (const w of ai.model.wheels) {
        w.spin.rotation.x += spin * w.spinSign;
        if (w.front) w.pivot.rotation.y = clamp((this.aiLookYaw(ai) - p.yaw) * 0.5, -0.3, 0.3);
      }
    }

    // ── Player vs AI contact ───────────────────────────────────────────────────
    if (this.phase === 'racing' && player.contactCooldown <= 0) {
      for (const ai of this.ais) {
        const dx = vehicle.pos.x - ai.group.position.x;
        const dz = vehicle.pos.y - ai.group.position.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > 0.001 && d2 < 2.05 * 2.05) {
          const dist = Math.sqrt(d2);
          const nx = dx / dist;
          const nz = dz / dist;
          const overlap = 2.05 - dist;
          vehicle.pos.x += nx * overlap * 0.75;
          vehicle.pos.y += nz * overlap * 0.75;
          vehicle.velocity.multiplyScalar(0.86);
          ai.speed *= 0.9;
          player.collisions += 1;
          player.contactCooldown = 0.65;
          this.game.cameraRig.addShake(0.45);
          this.game.audio.collision(0.4);
          break;
        }
      }
    }

    // ── Standings ──────────────────────────────────────────────────────────────
    const racers = [
      { isPlayer: true, finished: player.finished, finishOrder: player.finishOrder, progress: player.lapsCrossed * L + player.s, racer: player },
      ...this.ais.map((ai) => ({ isPlayer: false, finished: ai.finished, finishOrder: ai.finishOrder, progress: ai.progress, racer: ai })),
    ];
    racers.sort((a, b) => {
      if (a.finished && b.finished) return a.finishOrder - b.finishOrder;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    player.position = racers.findIndex((r) => r.isPlayer) + 1;
    this.standings = racers;

    this.updateHud(false);
  }

  aiTargetSpeed(ai) {
    const track = this.track;
    const L = track.length;
    const N = track.count;
    const step = track.step;
    const lookDistance = Math.max(28, ai.speed * 2.1 + 18);
    const lookSamples = Math.min(N - 1, Math.ceil(lookDistance / step));
    const base = Math.floor((((ai.s % L) + L) % L) / step) % N;
    let target = ai.maxSpeed;
    for (let k = 0; k <= lookSamples; k += 1) {
      const cs = track.cornerSpeed[(base + k) % N] * ai.cornerFactor;
      if (cs < target) target = cs;
    }
    return Math.max(12, target);
  }

  aiLookYaw(ai) {
    const p = this.track.pointAt(ai.s + 10, 0, {});
    return p.yaw;
  }

  finishRace() {
    const player = this.player;
    this.finishedCount += 1;
    player.finished = true;
    player.finishOrder = this.finishedCount;
    player.finishTime = this.raceTime;
    this.phase = 'finished';
    this.game.ui.setCountdown(null);
    this.raceScene.setStartLights(-1);

    const racers = [
      { isPlayer: true, finished: true, finishOrder: player.finishOrder, progress: player.lapsCrossed * this.track.length + player.s, racer: player },
      ...this.ais.map((ai) => ({ isPlayer: false, finished: ai.finished, finishOrder: ai.finishOrder, progress: ai.progress, racer: ai })),
    ];
    racers.sort((a, b) => {
      if (a.finished && b.finished) return a.finishOrder - b.finishOrder;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    const position = racers.findIndex((r) => r.isPlayer) + 1;
    player.position = position;

    const basePrize = PRIZES[Math.min(PRIZES.length - 1, position - 1)];
    const clean = player.collisions === 0;
    const cleanBonus = clean ? CLEAN_RACE_BONUS : 0;
    const prize = basePrize + cleanBonus;

    this.results = {
      mode: 'race',
      position,
      totalRacers: racers.length,
      raceTime: this.raceTime,
      bestLap: player.bestLap,
      lapTimes: [...player.lapTimes],
      basePrize,
      cleanBonus,
      prize,
      collisions: player.collisions,
      clean,
      standings: racers.map((r, index) => ({
        position: index + 1,
        name: r.isPlayer ? this.game.carData.fullName : r.racer?.car?.fullName || 'AI',
        isPlayer: r.isPlayer,
        finished: r.finished,
        finishTime: r.finished ? (r.isPlayer ? player.finishTime : r.racer?.finishTime ?? null) : null,
        progress: r.progress,
      })),
      player: { ...player },
      aiCars: this.ais.map((ai) => ai.car.fullName),
    };

    this.game.completeRace(this.results);
  }

  // ── Top Speed Run ───────────────────────────────────────────────────────────

  updateSpeed(dt) {
    if (this.phase === 'countdown') {
      this.handleCountdown(dt);
      this.updateHud(false);
      if (this.phase !== 'racing') {
        this.updateCountdownExtras(dt);
        return;
      }
    }
    if (this.phase !== 'racing' && this.phase !== 'finished') {
      this.updateCountdownExtras(dt);
      return;
    }

    this.updateCountdownExtras(dt);
    if (this.phase === 'racing') {
      this.speed.time += dt;
      const vehicle = this.game.vehicle;
      const speedMph = vehicle.speedMph;
      if (speedMph > this.speed.topSpeedMph) this.speed.topSpeedMph = speedMph;
      this.speed.distance = clamp(vehicle.pos.x - SPEED_RUN.startX, 0, SPEED_RUN.endWallX - SPEED_RUN.startX);
      if (speedMph > (this.game.save.data.topSpeedRunBest || 0)) {
        this.game.save.data.topSpeedRunBest = Math.min(360, speedMph);
      }
      vehicle.surface = { ...ROAD_SURFACE };
    } else if (this.phase === 'finished') {
      this.speed.time += dt * 0; // frozen for the results screen
    }
    this.updateHud(false);
  }

  finishSpeedRun(reason = 'wall') {
    if (this.mode !== 'speed' || this.phase !== 'racing') return;
    this.phase = 'finished';
    this.goTimer = 0;
    this.game.ui.setCountdown(null);
    const savedBest = Math.max(this.game.save.data.topSpeedRunBest || 0, this.speed.topSpeedMph);
    this.game.save.data.topSpeedRunBest = Math.min(360, savedBest);
    this.results = {
      mode: 'speed',
      reason,
      topSpeedMph: this.speed.topSpeedMph,
      distance: this.speed.distance,
      time: this.speed.time,
      best: Math.min(360, savedBest),
    };
    this.game.completeSpeedRun(this.results);
  }

  // ── HUD ─────────────────────────────────────────────────────────────────────

  updateHud(force) {
    const ui = this.game.ui;
    if (!ui || typeof ui.updateRaceHud !== 'function') return;
    this.uiTimer -= 1 / 60;
    if (!force && this.uiTimer > 0) return;
    this.uiTimer = 0.08;
    const vehicle = this.game.vehicle;

    if (this.mode === 'race') {
      const player = this.player;
      const completedLaps = Math.max(0, player.lapsCrossed - 1);
      const currentLap = Math.min(RACE_CONFIG.laps, completedLaps + 1);
      const track = this.track;
      const p = track.pointAt(player.s, 0, {});
      const playerWorld = { x: vehicle.group.position.x, z: vehicle.group.position.z };
      const aisWorld = this.ais.map((ai) => ({ x: ai.group.position.x, z: ai.group.position.z }));
      ui.updateRaceHud({
        mode: 'race',
        phase: this.phase,
        aLabel: 'POSITION',
        aValue: `${player.position} / ${RACE_CONFIG.gridCount}`,
        bLabel: 'LAP',
        bValue: `${currentLap} / ${RACE_CONFIG.laps}`,
        cLabel: 'RACE TIME',
        cValue: formatLapTime(this.raceTime),
        dLabel: 'BEST LAP',
        dValue: player.bestLap ? formatLapTime(player.bestLap) : '—',
        dots: { player: playerWorld, ais: aisWorld },
        leaderS: player.s,
      });
    } else if (this.mode === 'speed') {
      const remaining = Math.max(0, SPEED_RUN.endWallX - SPEED_RUN.startX - this.speed.distance);
      ui.updateRaceHud({
        mode: 'speed',
        phase: this.phase,
        aLabel: 'TOP SPEED',
        aValue: `${Math.round(this.speed.topSpeedMph)} MPH`,
        bLabel: 'DISTANCE',
        bValue: `${Math.round(this.speed.distance)} M`,
        cLabel: 'RUN TIME',
        cValue: formatRunTime(this.speed.time),
        dLabel: 'TO SMASH WALL',
        dValue: `${Math.round(remaining)} M`,
        dots: null,
      });
    }
  }
}
