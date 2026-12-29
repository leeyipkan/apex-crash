import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSky } from '../world/Sky.js';
import { buildTerrain, PARK_BOUNDS } from '../world/Terrain.js';
import { SPAWN, StartPark, ZONES } from '../world/StartPark.js';
import { createM4 } from '../vehicles/CarFactory.js';
import { createM2Racing } from '../vehicles/M2RacingFactory.js';
import { createGenericCar } from '../vehicles/GenericCarFactory.js';
import {
  BMW_M4,
  CAMERA_LABELS,
  CARS,
  CAR_LIST,
  PAINT_BY_ID,
  FASTEST_CAR_ID,
  getCar,
} from '../vehicles/CarCatalog.js';
import {
  UPGRADE_BY_ID,
  computePerformance,
  upgradeCost,
  upgradeLevelsTotal,
} from '../vehicles/Performance.js';
import { Vehicle } from '../vehicles/Vehicle.js';
import { CameraRig } from '../camera/CameraRig.js';
import { RaceScene, RACE_CONFIG } from '../race/RaceScene.js';
import { RaceManager } from '../race/RaceManager.js';
import { CrashSystem, REPORT_DELAY } from '../race/CrashSystem.js';
import { Input } from './Input.js';
import { SaveManager } from './SaveManager.js';
import { AudioManager } from './AudioManager.js';
import { clamp } from '../utils/noise.js';

const FIXED_DT = 1 / 120;
const MAX_FRAME_DT = 0.05;
const IDLE_CONTROLS = Object.freeze({ throttle: 0, brake: 0, steer: 0, handbrake: 0, nitro: 0 });
const BEST_SPEED_CAP = 420;
const CRASH_THRESHOLD_MPH = 300;
const REPAIR_BASE = 2500;

// Graphics presets. Resolution scale multiplies the composer / renderer pixel
// ratio (which is itself capped at 1.5), MSAA reallocates the composer targets,
// and bloom can be disabled outright on the lowest tier. UI DOM stays at native
// resolution, so text and HUD remain crisp.
const QUALITY_PRESETS = {
  high: { label: 'High', scale: 1.0, msaa: 4, bloom: true },
  balanced: { label: 'Balanced', scale: 0.86, msaa: 0, bloom: true },
  performance: { label: 'Performance', scale: 0.76, msaa: 0, bloom: false },
};
const QUALITY_ORDER = ['high', 'balanced', 'performance'];

function nextFrame() {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve, 0));
  });
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Game owns renderer, world, vehicle simulation, state machine and saving.
 * States: loading → title → entering → playing; modal temporarily overlays
 * title or playing (zone panels and pause), then restores the previous state.
 */
export class Game {
  constructor(ui) {
    this.ui = ui;
    this.ui.attach(this);

    this.state = 'loading';
    this.previousState = 'title';
    this.elapsed = 0;
    this.lastTime = 0;
    this.accumulator = 0;
    this.saveTimer = 0;
    this.statsDirty = false;
    this.nearestZone = null;
    this.pendingToast = null;
    this.fps = 0;
    this._fpsSmooth = 60;
    this._disposed = false;
    this.quality = 'balanced';
    this.gpuName = '';
    this.gpuAutoQuality = 'balanced';

    // Phase 3–6 session state.
    this.mode = 'park';
    this.raceScene = null;
    this.raceManager = null;
    this.crashSystem = null;
    this._sessionStarting = false;
    this._loadingSave = false;

    this.save = new SaveManager();
    this.audio = new AudioManager();
    this.audio.enabled = this.save.data.soundOn;
    this.input = null;

    this.canvas = document.getElementById('game-canvas');
    this.onKeyDown = this.onKeyDown.bind(this);
    this.onResize = this.onResize.bind(this);
    this.onPageHide = this.onPageHide.bind(this);
    this.onVisibilityChange = this.onVisibilityChange.bind(this);
  }

  // ── Boot ────────────────────────────────────────────────────────────────────

  async initialize() {
    this.ui.setLoading(0.04, 'Booting WebGL renderer');
    await nextFrame();

    this.initRenderer();
    this.resolveQuality();
    this.ui.setLoading(0.16, 'Raising the alpine sky');
    await nextFrame();

    this.sky = createSky(this.scene, this.renderer);
    this.ui.setLoading(0.32, 'Sculpting the mountains and rocks');
    await nextFrame();

    this.terrain = buildTerrain(this.scene, this.renderer);
    this.ui.setLoading(0.56, 'Pouring the Start Park tarmac');
    await nextFrame();

    this.park = new StartPark(this.scene, this.renderer);
    this.ui.setLoading(0.64, 'Building the Alpine Loop and Apex Speedway');
    await nextFrame();

    this.raceScene = new RaceScene(this.renderer, this.sky);
    this.crashSystem = new CrashSystem(this);
    this.ui.setLoading(0.76, 'Waking the dealership and tuning floor');
    await nextFrame();

    this.carData = getCar(this.save.data.carId);
    this.ui.setLoading(0.82, `Assembling the ${this.carData.fullName}`);
    await nextFrame();

    this.carModel = await this.createCarModel(this.carData, this.save.data.paint);
    this.scene.add(this.carModel.group);
    this.vehicle = new Vehicle(this.carModel, this.park, {
      spawn: SPAWN,
      car: this.carData,
      upgrades: this.save.getUpgrades(this.carData.id),
    });
    this.vehicle.addEventListener('collision', (event) => this.onVehicleCollision(event.detail));
    this.vehicle.addEventListener('shift', () => this.audio.shift());
    this.raceManager = new RaceManager(this);

    this.camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
    this.camera.updateProjectionMatrix();
    this.camera.position.set(5, 2.2, 7);
    this.cameraRig = new CameraRig(this.camera, this.vehicle, this.canvas);
    this.cameraRig.setMode(this.save.data.cameraMode);

    this.input = new Input();
    this.ui.bindVehicle(this.vehicle);

    this.ui.setLoading(0.92, 'Polishing the glass and lights');
    await nextFrame();
    this.setupPostprocessing();

    this.ui.setMoney(this.save.data.money);
    this.ui.setObjectives(this.save.data.visited);
    this.ui.setActiveCar(this.carData.id, this.vehicle.performance);
    this.ui.setTitleSaveInfo(this.save.get());
    this.park.setAllVisited(new Set(this.save.data.visited));

    this.ui.setLoading(1, 'Ready to drive');
    await delay(260);

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('resize', this.onResize);
    window.addEventListener('pagehide', this.onPageHide);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    this.canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.ui.showFatal('The graphics context was lost. Reload the page to get back on the road.');
    });

    this.state = 'title';
    this.cameraRig.enterTitle();
    this.ui.setState('title');
    this.exposeDebug();

    this.lastTime = performance.now();
    this.renderer.setAnimationLoop((now) => this.frame(now));
  }

  initRenderer() {
    let renderer;
    try {
      renderer = new THREE.WebGLRenderer({
        canvas: this.canvas,
        antialias: false,
        powerPreference: 'high-performance',
        alpha: false,
        stencil: false,
        depth: true,
      });
    } catch (error) {
      throw new Error(
        'WebGL 2 could not start on this device. Try Chrome or Edge with hardware acceleration enabled.'
      );
    }

    this.renderer = renderer;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(window.innerWidth, window.innerHeight, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.info.autoReset = true;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(
      40,
      window.innerWidth / Math.max(1, window.innerHeight),
      0.12,
      3200
    );
  }

  // ── Graphics quality ────────────────────────────────────────────────────────

  resolveQuality() {
    try {
      const gl = this.renderer.getContext();
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
      this.gpuName = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    } catch {
      this.gpuName = '';
    }

    // Integrated graphics get the balanced tier automatically; software
    // rasterisers drop to Performance. Discrete GPUs start on High.
    if (/SwiftShader|llvmpipe|Software/i.test(this.gpuName)) this.gpuAutoQuality = 'performance';
    else if (/Intel.*(UHD|HD Graphics|Iris)/i.test(this.gpuName)) this.gpuAutoQuality = 'balanced';
    else this.gpuAutoQuality = 'high';

    const saved = this.save.data.quality;
    this.quality = saved && QUALITY_PRESETS[saved] ? saved : this.gpuAutoQuality;
  }

  getRenderPixelRatio() {
    const base = Math.min(window.devicePixelRatio || 1, 1.5);
    return Math.max(0.5, base * QUALITY_PRESETS[this.quality].scale);
  }

  applyRenderSize() {
    if (!this.renderer) return;
    const width = window.innerWidth;
    const height = Math.max(1, window.innerHeight);
    if (this.camera) {
      this.camera.aspect = width / height;
      this.camera.updateProjectionMatrix();
    }
    const pixelRatio = this.getRenderPixelRatio();
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    if (this.composer) {
      this.composer.setPixelRatio(pixelRatio);
      this.composer.setSize(width, height);
    }
  }

  applyQuality(level, initial = false) {
    if (!QUALITY_PRESETS[level]) return this.quality;
    this.quality = level;
    const preset = QUALITY_PRESETS[level];

    if (this.composer && !initial) {
      // Reallocate composer targets at the new MSAA sample count.
      if (this.composer.renderTarget1.samples !== preset.msaa) {
        this.composer.renderTarget1.samples = preset.msaa;
        this.composer.renderTarget2.samples = preset.msaa;
        this.composer.renderTarget1.dispose();
        this.composer.renderTarget2.dispose();
      }
      if (this.bloomPass) this.bloomPass.enabled = preset.bloom;
    }

    this.applyRenderSize();
    return this.quality;
  }

  cycleQuality() {
    const index = QUALITY_ORDER.indexOf(this.quality);
    const next = QUALITY_ORDER[(index + 1) % QUALITY_ORDER.length];
    this.applyQuality(next);
    this.save.setQuality(next);
    return QUALITY_PRESETS[next].label;
  }

  setupPostprocessing() {
    const renderer = this.renderer;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const preset = QUALITY_PRESETS[this.quality];

    this.composer = new EffectComposer(renderer);
    this.composer.renderTarget1.samples = preset.msaa;
    this.composer.renderTarget2.samples = preset.msaa;

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(width, height), 0.22, 0.5, 0.91);
    this.bloomPass.enabled = preset.bloom;
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);

    this.applyRenderSize();
  }

  // ── State transitions ───────────────────────────────────────────────────────

  enterStartPark() {
    if (this.state !== 'title' || this.ui.isModalOpen()) return;

    this.previousState = 'title';
    this.state = 'entering';
    this.accumulator = 0;
    this.nearestZone = null;
    this.pendingToast = null;
    this.ui.setPrompt(null);
    this.ui.setState('entering');

    this.cameraRig.beginEnterTransition();
    this.audio.start();
    this.save.save();

    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }

  finishEntering() {
    this.state = 'playing';
    this.ui.setState('playing');
    this.cameraRig.setPointerEnabled(false);
    this.accumulator = 0;
    this.ui.showToast('START PARK · Follow the amber markers. Press E to interact.', {
      amber: true,
      duration: 3800,
    });
  }

  openNearestZone() {
    if (this.state !== 'playing' || this.ui.isModalOpen()) return;
    if (this.mode !== 'park' || this.crashSystem?.active) return;
    if (!this.nearestZone) return;
    this.openZone(this.nearestZone.id);
  }

  openZone(id) {
    if (this.ui.isModalOpen()) return;
    if (this.mode !== 'park') return;
    const zone = ZONES.find((item) => item.id === id);
    if (!zone) return;
    const fromTitle = this.state === 'title';
    if (!fromTitle && this.state !== 'playing') return;

    this.previousState = fromTitle ? 'title' : 'playing';
    this.persistProgress(true);

    if (this.state === 'playing') {
      this.vehicle.halt();
      this.audio.setEngineActive(false);
      this.ui.setPrompt(null);
      this.nearestZone = null;
      this.accumulator = 0;
      this.cameraRig.setPointerEnabled(false);
    } else {
      this.cameraRig.setPointerEnabled(false);
    }

    this.state = 'modal';
    this.ui.setState('modal');

    const isNew = this.save.markVisited(zone.id);
    if (isNew) {
      this.park.setZoneVisited(zone.id, true);
      this.ui.setObjectives(this.save.data.visited);
      this.pendingToast = fromTitle
        ? null
        : { text: `LANDMARK DISCOVERED · ${zone.name.toUpperCase()}`, amber: true };
    } else {
      this.pendingToast = null;
    }
    this.ui.setMoney(this.save.data.money);

    switch (zone.id) {
      case 'garage':
        this.ui.openGarage({
          paintId: this.save.data.paint,
          carId: this.save.data.carId,
          context: fromTitle ? 'title' : 'play',
          save: this.save.data,
          performance: this.vehicle?.performance || null,
        });
        break;
      case 'dealership':
        this.ui.openDealership(this.save.data);
        break;
      case 'lab':
        this.ui.openLab({ save: this.save.data, context: fromTitle ? 'title' : 'play' });
        break;
      case 'race':
        this.ui.openRace({
          save: this.save.data,
          context: fromTitle ? 'title' : 'play',
          performance: this.vehicle?.performance || null,
        });
        break;
      default:
        break;
    }
  }

  pauseModalOptions({ saveMessage = null, saveError = false } = {}) {
    const manual = this.save.readManual();
    const manualKind = manual ? (manual.session ? manual.session.mode : 'park') : null;
    const location =
      this.mode === 'race'
        ? 'Alpine Loop · 3-lap race'
        : this.mode === 'speed'
          ? 'Apex Speedway · top-speed run'
          : 'Start Park';
    const resetLabel =
      this.mode === 'race' ? 'Restart race' : this.mode === 'speed' ? 'Restart run' : 'Reset to start bay';
    return {
      save: this.save.get(),
      speedMph: this.vehicle.bestSpeedMph,
      cameraMode: this.cameraRig.mode,
      soundOn: this.save.data.soundOn,
      qualityLabel: QUALITY_PRESETS[this.quality].label,
      mode: this.mode,
      location,
      resetLabel,
      manualSavedAt: manual?.savedAt || null,
      manualKind,
      saveMessage,
      saveError,
    };
  }

  openPause() {
    if (this.state !== 'playing' || this.ui.isModalOpen()) return;
    if (this.crashSystem?.active) return;

    this.persistProgress(true);
    this.previousState = 'playing';
    this.pendingToast = null;
    // In Start Park the car is brought to a stop while a zone panel is open.
    // In a timed session the world simply freezes; the car keeps its speed so
    // resuming a race does not hand the player a free reset.
    if (this.mode === 'park') this.vehicle.halt();
    else this.vehicle.setControls(IDLE_CONTROLS);
    this.audio.setEngineActive(false);
    this.ui.setPrompt(null);
    this.nearestZone = null;
    this.accumulator = 0;
    this.cameraRig.setPointerEnabled(false);
    this.state = 'modal';
    this.ui.setState('modal');
    this.input?.clear();

    this.ui.openPause(this.pauseModalOptions());
  }

  closeModal() {
    if (!this.ui.isModalOpen()) return;
    const kind = this.ui.modalKind;

    // The crash report is not dismissible without being paid/repaired: the
    // close button, backdrop and Escape all route through the same repair path.
    if (kind === 'crash') {
      this.finishCrashReport();
      return;
    }

    // Race/speed results dismiss to Start Park, not back to the finished
    // session. Buttons offer "Race again" / "Run again" explicitly.
    if (kind === 'race-result' || kind === 'speed-result') {
      this.previousState = null;
      if (this.mode !== 'park') this.exitSessionToPark({ toastText: 'BACK IN START PARK' });
      else this.ui.closeModal(false);
      return;
    }

    const wasTitle = this.previousState === 'title';
    this.persistProgress(true);
    this.ui.closeModal(!wasTitle);
    this.previousState = null;

    if (wasTitle) {
      this.state = 'title';
      this.ui.setState('title');
      this.cameraRig.setPointerEnabled(true);
      this.ui.setTitleSaveInfo(this.save.get());
      this.ui.setMoney(this.save.data.money);
      this.pendingToast = null;
    } else {
      this.state = 'playing';
      this.ui.setState('playing');
      this.cameraRig.setPointerEnabled(false);
      this.audio.setEngineActive(this.save.data.soundOn);
      this.accumulator = 0;
      this.input?.clear();
      this.lastTime = performance.now();
      if (this.pendingToast) {
        this.ui.showToast(this.pendingToast.text, { amber: this.pendingToast.amber, duration: 3000 });
      }
      this.pendingToast = null;
    }
  }

  // ── Manual save / load (Esc pause menu) ─────────────────────────────────────

  /** Capture the live race/speed-run state while paused. Null during countdown-go or non-session modes. */
  captureSessionSnapshot() {
    if (this.mode !== 'race' && this.mode !== 'speed') return null;
    const vehicle = this.vehicle?.getSnapshot?.();
    if (!vehicle) return null;
    const session = {
      version: 1,
      mode: this.mode,
      vehicle,
      cameraMode: this.cameraRig.mode,
      chaseYaw: this.cameraRig.chaseYaw,
    };
    if (this.mode === 'race') {
      const race = this.raceManager.exportSnapshot();
      if (!race) return null;
      session.race = race;
    } else {
      const speed = this.raceManager.exportSpeedSnapshot();
      if (!speed) return null;
      session.speed = speed;
    }
    return session;
  }

  /**
   * Re-enter the saved race/speed world and restore every driver without
   * starting a fresh session. Career data and the right car must already be
   * adopted/loaded; the pause modal is re-opened by the caller afterwards.
   */
  applySessionSnapshot(session) {
    if (!session || !['race', 'speed'].includes(session.mode)) {
      throw new Error('invalid session snapshot');
    }
    if (!this.carModel?.group) throw new Error('missing car model');
    const mode = session.mode;

    this.carModel.group.removeFromParent();
    this.raceScene.scene.add(this.carModel.group);
    if (this.renderPass) this.renderPass.scene = this.raceScene.scene;
    this.mode = mode;
    this.vehicle.world = mode === 'race' ? this.raceScene.raceWorld : this.raceScene.speedWorld;

    if (typeof this.vehicle.applySnapshot !== 'function' || !this.vehicle.applySnapshot(session.vehicle)) {
      throw new Error('invalid vehicle state in the manual save');
    }

    // Put the race/speed HUD, minimap and scene mode back before the race
    // manager republishes its restored clock and standings.
    this.ui.enterRaceHud(mode, this.raceScene);

    const restored = mode === 'race'
      ? this.raceManager.restoreRaceSnapshot(session.race)
      : this.raceManager.restoreSpeedSnapshot(session.speed);
    if (!restored) throw new Error('invalid session state in the manual save');

    // The view mode during a session may be chase even when the career setting
    // is something else; the career setting is restored again on leaving.
    const viewMode = ['chase', 'close', 'bumper'].includes(session.cameraMode)
      ? session.cameraMode
      : this.cameraRig.mode;
    this.cameraRig.setMode(viewMode);
    this.cameraRig.setPointerEnabled(false);
    this.cameraRig.state = 'drive';
    this.cameraRig.chaseYaw = this.vehicle.yaw;
    this.cameraRig.snapDrive();

    this.audio.setEnabled(this.save.data.soundOn);
    this.audio.setEngineActive(false);
    this.accumulator = 0;
    this.pendingToast = null;
    this.nearestZone = null;
    this.input?.clear();
    this.ui.setPrompt(null);
    return true;
  }

  /**
   * Explicitly write the manual save slot while paused. In Start Park this is
   * a career + position snapshot; in an Alpine Loop race or Top Speed Run it
   * also contains a resumable session snapshot (lap, clock, checkpoints, AI,
   * car motion, nitrous, speed-run timer).
   */
  manualSaveGame() {
    if (this.state !== 'modal' || this.ui.modalKind !== 'pause') return false;
    if (this._loadingSave || this._carSwitch || this._sessionStarting) return false;

    this.persistProgress(false);
    let position = null;
    let session = null;
    if (this.mode === 'park') {
      position = { x: this.vehicle.pos.x, z: this.vehicle.pos.y, yaw: this.vehicle.yaw };
    } else {
      session = this.captureSessionSnapshot();
      if (!session) {
        const existing = this.save.readManual();
        const existingKind = existing ? (existing.session ? existing.session.mode : 'park') : null;
        this.ui.updatePauseSaveStatus({
          manualSavedAt: existing?.savedAt || null,
          manualKind: existingKind,
          message: 'Save unavailable while the session is ending',
          error: true,
        });
        return false;
      }
    }

    const slot = this.save.manualSave({ position, session });
    if (!slot) {
      const existing = this.save.readManual();
      this.ui.updatePauseSaveStatus({
        manualSavedAt: existing?.savedAt || null,
        manualKind: existing ? (existing.session ? existing.session.mode : 'park') : null,
        message: 'Save failed · browser storage unavailable',
        error: true,
      });
      return false;
    }
    this.ui.updatePauseSaveStatus({
      manualSavedAt: slot.savedAt,
      manualKind: slot.session ? slot.session.mode : 'park',
      message: 'Saved just now',
    });
    return true;
  }

  /**
   * Load the manual slot in place. It can restore a Start Park career snapshot
   * or a paused race/speed-run snapshot, and it works from the pause menu of
   * any mode. The target session is rebuilt paused; Resume continues it from
   * the exact saved lap/time/AI/car state.
   */
  async loadManualGame() {
    if (this.state !== 'modal' || this.ui.modalKind !== 'pause') return false;
    if (this._loadingSave || this._carSwitch || this._sessionStarting) return false;

    const slot = this.save.readManual();
    if (!slot) {
      this.ui.updatePauseSaveStatus({
        manualSavedAt: null,
        manualKind: null,
        message: 'No manual save to load',
        error: true,
      });
      return false;
    }
    const slotKind = slot.session ? slot.session.mode : 'park';

    // Validate enough of a session snapshot up front that a bad slot cannot
    // tear down the current race before it is rejected.
    if (slot.session) {
      const s = slot.session;
      const validMode = s.mode === 'race' || s.mode === 'speed';
      const v = s.vehicle;
      const validVehicle =
        v &&
        typeof v === 'object' &&
        [v.pos?.x, v.pos?.y, v.yaw, v.velocity?.x, v.velocity?.y].every((n) => Number.isFinite(Number(n)));
      const validRace =
        s.mode === 'race' &&
        s.race &&
        s.race.kind === 'race' &&
        ['countdown', 'racing'].includes(s.race.phase) &&
        s.race.player &&
        Number.isFinite(Number(s.race.player.s)) &&
        Number.isFinite(Number(s.race.player.prevS)) &&
        Array.isArray(s.race.ais);
      const validSpeed =
        s.mode === 'speed' &&
        s.speed &&
        s.speed.kind === 'speed' &&
        ['countdown', 'racing'].includes(s.speed.phase) &&
        Number.isFinite(Number(s.speed.speed?.time));
      if (!validMode || !validVehicle || !(validRace || validSpeed)) {
        this.ui.updatePauseSaveStatus({
          manualSavedAt: slot.savedAt,
          manualKind: slotKind,
          message: 'Manual save is damaged · keeping current progress',
          error: true,
        });
        return false;
      }
    }

    const previous = JSON.parse(JSON.stringify(this.save.data));
    const unwound = this.mode !== 'park';
    this._loadingSave = true;
    try {
      // If we are currently in a timed session, unwind it cleanly first so the
      // car model can be swapped while safely in Start Park.
      if (unwound) {
        this.exitSessionToPark({ noToast: true });
        // exitSessionToPark closes the pause modal; freeze the world while the
        // snapshot is rebuilt and reopen the pause modal at the end.
        this.previousState = 'playing';
        this.state = 'modal';
        this.ui.setState('modal');
      }

      if (!this.save.adopt(slot.data)) throw new Error('invalid career snapshot in the manual save');

      if (this.carData?.id !== this.save.data.carId) {
        const switched = await this.selectCar(this.save.data.carId);
        if (!switched) throw new Error('the saved car could not be loaded');
      } else {
        // Same car: reapply loaded upgrades and paint directly.
        const upgrades = this.save.getUpgrades(this.carData.id);
        this.vehicle.applyUpgrades(this.carData, upgrades);
        this.carModel.setPaint(this.save.data.paint);
        this.ui.setActiveCar(this.carData.id, this.vehicle.performance);
      }

      // Career-level settings.
      this.audio.setEnabled(this.save.data.soundOn);
      this.audio.setEngineActive(false);
      const loadedQuality = this.save.data.quality === 'auto' ? this.gpuAutoQuality : this.save.data.quality;
      if (QUALITY_PRESETS[loadedQuality] && loadedQuality !== this.quality) {
        this.applyQuality(loadedQuality);
      }
      this.cameraRig.setMode(this.save.data.cameraMode);
      this.cameraRig.setPointerEnabled(false);

      if (slot.session) {
        // Race/speed snapshot: restores its own world, HUD, AI and car motion.
        this.applySessionSnapshot(slot.session);
      } else {
        // Start Park snapshot: restore the bounded saved position and car stats.
        const spawn = slot.position || SPAWN;
        const x = clamp(spawn.x ?? SPAWN.x, PARK_BOUNDS.minX + 1.6, PARK_BOUNDS.maxX - 1.6);
        const z = clamp(spawn.z ?? SPAWN.z, PARK_BOUNDS.minZ + 1.6, PARK_BOUNDS.maxZ - 1.6);
        const yaw = Number.isFinite(spawn.yaw) ? spawn.yaw : 0;
        this.vehicle.reset(SPAWN);
        this.vehicle.pos.set(x, z);
        this.vehicle.yaw = yaw;
        this.vehicle.velocity.set(0, 0);
        this.vehicle.vF = 0;
        this.vehicle.vR = 0;
        this.vehicle.steer = 0;
        this.vehicle.steerNormalized = 0;
        this.vehicle.place();
        // Keep future autosaves from immediately overwriting the loaded records
        // with trip stats that belonged to the discarded timeline.
        this.vehicle.bestSpeedMph = this.save.data.bestSpeedMph || 0;
        this.vehicle.distanceM = this.save.data.distanceM || 0;
        this.cameraRig.chaseYaw = yaw;
        this.cameraRig.snapDrive();
        this.nearestZone = null;
        this.ui.setPrompt(null);
      }

      // Sync every UI surface with the restored profile.
      this.accumulator = 0;
      this.pendingToast = null;
      this.input?.clear();
      this.ui.setMoney(this.save.data.money);
      this.ui.setTitleSaveInfo(this.save.get());
      this.ui.setObjectives(this.save.data.visited);
      this.ui.setActiveCar(this.carData.id, this.vehicle.performance);
      this.park.setAllVisited(new Set(this.save.data.visited));

      // The primary autosave follows the manual snapshot after a load.
      this.save.save();

      // Reopen the pause modal against the restored mode (Start Park, race or
      // speed run). Resume continues the restored session; Escape closes it.
      this.previousState = 'playing';
      this.state = 'modal';
      this.ui.setState('modal');
      this.audio.setEngineActive(false);
      this.cameraRig.setPointerEnabled(false);
      this.lastTime = performance.now();
      this.ui.openPause(this.pauseModalOptions({ saveMessage: 'Loaded manual save' }));
      return true;
    } catch (error) {
      console.error('[APEX CRASH] Manual load failed:', error);
      this.save.adopt(previous);
      if (unwound || this.mode !== 'park' || (this.renderPass && this.renderPass.scene !== this.scene)) {
        // If a session snapshot was being applied or the modal was already
        // closed by unwinding, fall back cleanly to Start Park.
        try {
          this.exitSessionToPark({ noToast: true });
        } catch {
          // best-effort cleanup
        }
        this.previousState = null;
        this.mode = 'park';
        this.state = 'playing';
        this.ui.setState('playing');
        this.audio.setEngineActive(this.save.data.soundOn);
        this.cameraRig.setPointerEnabled(false);
        this.ui.showToast('LOAD FAILED · BACK IN START PARK', { amber: true, duration: 2800 });
      } else {
        this.mode = 'park';
        this.ui.updatePauseSaveStatus({
          manualSavedAt: slot.savedAt,
          manualKind: slotKind,
          message: 'Load failed · progress kept',
          error: true,
        });
      }
      return false;
    } finally {
      this._loadingSave = false;
    }
  }

  returnToTitle() {
    // A session must be torn down (and its modal closed) before the title hero
    // scene gets the car back.
    if (this.mode !== 'park') {
      this.exitSessionToPark({ noToast: true });
    }
    this.persistProgress(true);
    if (this.ui.isModalOpen()) this.ui.closeModal(false);
    this.previousState = null;
    this.pendingToast = null;
    this.state = 'title';
    this.audio.stop();
    this.vehicle.reset(SPAWN);
    this.cameraRig.enterTitle();
    this.cameraRig.setPointerEnabled(true);
    this.nearestZone = null;
    this.accumulator = 0;
    this.input?.clear();
    this.ui.setPrompt(null);
    this.ui.setTitleSaveInfo(this.save.get());
    this.ui.setObjectives(this.save.data.visited);
    this.ui.setMoney(this.save.data.money);
    this.park.setAllVisited(new Set(this.save.data.visited));
    this.ui.setState('title');
    this.lastTime = performance.now();
    this.ui.btnStart.focus({ preventScroll: true });
  }

  resetCarToBay() {
    if (this.state !== 'playing') return;
    this.persistProgress(false);
    this.vehicle.reset(SPAWN);
    this.cameraRig.snapDrive();
    this.accumulator = 0;
    this.nearestZone = null;
    this.ui.setPrompt(null);
    this.input?.clear();
    this.ui.showToast('RESET TO START BAY', { duration: 1700 });
  }

  // ── UI actions ──────────────────────────────────────────────────────────────

  handleUIAction(action, dataset, element) {
    switch (action) {
      case 'paint':
        if (this.ui.modalKind === 'garage' && dataset.paint) {
          this.selectPaint(dataset.paint);
        }
        break;
      case 'car':
        if (this.ui.modalKind === 'garage' && dataset.car) {
          this.selectCar(dataset.car);
        }
        break;
      case 'resume':
        this.closeModal();
        break;
      case 'save-game':
        this.manualSaveGame();
        break;
      case 'load-game':
        this.loadManualGame();
        break;
      case 'reset-car':
        if (this.mode === 'race') this.restartRace();
        else if (this.mode === 'speed') this.restartSpeedRun();
        else {
          this.closeModal();
          this.resetCarToBay();
        }
        break;
      case 'return-title':
        this.returnToTitle();
        break;
      case 'buy-car':
        if (dataset.car) this.buyCar(dataset.car);
        break;
      case 'select-car':
        if (dataset.car) this.selectCar(dataset.car);
        break;
      case 'buy-upgrade':
        if (dataset.upgrade) this.buyUpgrade(dataset.upgrade);
        break;
      case 'start-race':
        this.enterRaceSession('race');
        break;
      case 'start-speed-run':
        this.enterRaceSession('speed');
        break;
      case 'race-again':
        this.restartRace();
        break;
      case 'run-again':
        this.restartSpeedRun();
        break;
      case 'exit-session':
        this.exitSessionToPark({ toastText: 'BACK IN START PARK' });
        break;
      case 'repair-return':
        this.finishCrashReport();
        break;
      case 'toggle-sound': {
        const on = this.toggleSound();
        element?.classList.toggle('is-on', on);
        const label = element?.querySelector('.toggle-label');
        if (label) label.textContent = `Engine sound: ${on ? 'On' : 'Off'}`;
        break;
      }
      case 'toggle-camera': {
        const mode = this.cycleCamera({ silent: true });
        const label = element?.querySelector('.toggle-label');
        if (label) label.textContent = `Camera: ${CAMERA_LABELS[mode] || 'Chase'}`;
        break;
      }
      case 'cycle-quality': {
        const label = this.cycleQuality();
        const target = element?.querySelector('.toggle-label');
        if (target) target.textContent = `Graphics: ${label}`;
        break;
      }
      default:
        break;
    }
  }

  // ── Phases 3–4: buying cars and fitting upgrades ─────────────────────────────

  /**
   * Purchase a car from the dealership, add it to the garage, deduct the price
   * and switch into it immediately. Returns true when the purchase completed
   * (the model may still be swapping in asynchronously for GLB cars).
   */
  async buyCar(carId) {
    if (this.mode !== 'park') return false;
    const car = CARS[carId];
    if (!car) return false;
    if (this.save.ownsCar(carId)) {
      await this.selectCar(carId);
      return true;
    }
    if (this._carSwitch) return false;
    if (!this.save.canAfford(car.price)) return false;

    this.save.spend(car.price);
    this.save.addOwnedCar(carId);
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());
    this.ui.refreshDealership({ selectedId: carId });
    await this.selectCar(carId);
    return true;
  }

  /** Install the next stage of a part on the active car and apply it live. */
  buyUpgrade(upgradeId) {
    if (this.mode !== 'park') return false;
    const car = this.carData;
    const def = UPGRADE_BY_ID.get(upgradeId);
    if (!car || !def) return false;
    const upgrades = this.save.getUpgrades(car.id);
    const level = upgrades[upgradeId] || 0;
    if (level >= def.maxLevel) return false;
    const cost = upgradeCost(car, upgradeId, level + 1);
    if (!this.save.canAfford(cost)) return false;

    this.save.spend(cost);
    this.save.setUpgrade(car.id, upgradeId, level + 1);
    const nextUpgrades = this.save.getUpgrades(car.id);
    if (this.vehicle) this.vehicle.applyUpgrades(car, nextUpgrades);
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());
    this.ui.refreshLab();
    if (this.vehicle) this.ui.setActiveCar(car.id, this.vehicle.performance);
    return true;
  }

  // ── Phases 5–6: race and speed-run sessions ─────────────────────────────────

  /** Leave Start Park for the Alpine Loop race or the Apex Speedway. */
  enterRaceSession(mode) {
    if (mode !== 'race' && mode !== 'speed') return;
    if (this._sessionStarting || this.mode !== 'park') return;
    if (!this.raceScene || !this.raceManager) return;
    this._sessionStarting = true;
    try {
      if (this.ui.isModalOpen()) this.ui.closeModal(false);
      this.previousState = null;
      this.pendingToast = null;
      this.nearestZone = null;
      this.state = 'playing';

      // Move the active car model from Start Park into the race environment and
      // point the composer at that scene.
      this.carModel.group.removeFromParent();
      this.raceScene.scene.add(this.carModel.group);
      if (this.renderPass) this.renderPass.scene = this.raceScene.scene;

      this.mode = mode;
      this.ui.setState('playing');
      this.ui.setPrompt(null);
      this.cameraRig.setPointerEnabled(false);
      this.cameraRig.setMode('chase');
      this.cameraRig.state = 'drive';
      this.accumulator = 0;
      this.lastTime = performance.now();
      this.input?.clear();
      this.audio.start();
      this.audio.setEngineActive(this.save.data.soundOn);
      this.ui.enterRaceHud(mode, this.raceScene);

      if (mode === 'race') this.raceManager.beginRace(this.carData, this.vehicle.performance);
      else this.raceManager.beginSpeedRun(this.carData, this.vehicle.performance);
    } finally {
      this._sessionStarting = false;
    }
  }

  /** Restart the current race from the grid (pause menu / result screen). */
  restartRace() {
    if (this.mode !== 'race' || !this.raceManager) return;
    if (this._sessionStarting) return;
    this._sessionStarting = true;
    try {
      if (this.ui.isModalOpen()) this.ui.closeModal(false);
      this.previousState = null;
      this.pendingToast = null;
      this.nearestZone = null;
      this.state = 'playing';
      this.ui.setState('playing');
      this.ui.setPrompt(null);
      this.cameraRig.setPointerEnabled(false);
      this.cameraRig.setMode('chase');
      this.cameraRig.state = 'drive';
      this.accumulator = 0;
      this.lastTime = performance.now();
      this.input?.clear();
      this.audio.resume?.();
      this.audio.setEngineActive(this.save.data.soundOn);
      this.ui.enterRaceHud('race', this.raceScene);
      this.raceManager.beginRace(this.carData, this.vehicle.performance);
    } finally {
      this._sessionStarting = false;
    }
  }

  /** Restart the Top Speed Run from the launch line. */
  restartSpeedRun() {
    if (this.mode !== 'speed' || !this.raceManager) return;
    if (this._sessionStarting) return;
    this._sessionStarting = true;
    try {
      if (this.ui.isModalOpen()) this.ui.closeModal(false);
      this.previousState = null;
      this.pendingToast = null;
      this.nearestZone = null;
      this.state = 'playing';
      this.ui.setState('playing');
      this.ui.setPrompt(null);
      this.cameraRig.setPointerEnabled(false);
      this.cameraRig.setMode('chase');
      this.cameraRig.state = 'drive';
      this.accumulator = 0;
      this.lastTime = performance.now();
      this.input?.clear();
      this.audio.resume?.();
      this.audio.setEngineActive(this.save.data.soundOn);
      this.ui.enterRaceHud('speed', this.raceScene);
      this.raceManager.beginSpeedRun(this.carData, this.vehicle.performance);
    } finally {
      this._sessionStarting = false;
    }
  }

  /**
   * End the current race/speed session and put the car back in Start Park.
   * Used by abandon, result screens, crash repair and return-to-title.
   */
  exitSessionToPark({ toastText = null, noToast = false } = {}) {
    const crash = this.crashSystem;
    if (crash?.active) {
      this.ui.hideCrashCinematic();
      crash.cleanup();
    }
    this.raceManager?.endSession();
    this.ui.exitRaceHud();
    if (this.ui.isModalOpen()) this.ui.closeModal(false);
    this.previousState = null;
    this.pendingToast = null;
    this.nearestZone = null;

    if (this.carModel?.group) {
      this.carModel.group.removeFromParent();
      this.scene.add(this.carModel.group);
    }
    if (this.renderPass) this.renderPass.scene = this.scene;

    if (this.vehicle) {
      this.vehicle.world = this.park;
      this.vehicle.surface = { grip: 1, drag: 1, accel: 1 };
      this.vehicle.reset(SPAWN);
      this.vehicle.nitroFuel = 1;
      this.vehicle.nitroActive = false;
    }

    this.mode = 'park';
    this.cameraRig.setMode(this.save.data.cameraMode);
    this.cameraRig.setPointerEnabled(false);
    this.cameraRig.state = 'drive';
    this.cameraRig.chaseYaw = 0;
    this.cameraRig.snapDrive();
    this.accumulator = 0;
    this.lastTime = performance.now();
    this.input?.clear();
    this.audio.resume?.();
    this.audio.setEngineActive(this.save.data.soundOn);

    this.state = 'playing';
    this.ui.setState('playing');
    this.ui.setPrompt(null);
    this.save.save();
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());
    this.ui.setObjectives(this.save.data.visited);
    this.park.setAllVisited(new Set(this.save.data.visited));
    if (!noToast && toastText) this.ui.showToast(toastText, { amber: true, duration: 2400 });
  }

  // ── Phase 6: the 300 mph crash ──────────────────────────────────────────────

  beginCrash(detail, preSpeed, reason = 'wall') {
    if (this.crashSystem?.active) return;
    this.vehicle.halt();
    this.audio.setEngineActive(false);
    this.audio.crashBoom();
    this.raceManager?.onCrash();
    this.cameraRig.beginCrash(this.vehicle, preSpeed);

    const car = this.carData;
    const repairCost = Math.max(
      2500,
      Math.round((car.price * 0.045 + REPAIR_BASE + upgradeLevelsTotal(this.vehicle.upgrades) * 900) / 100) * 100
    );
    const report = this.crashSystem.trigger({
      scene: this.raceScene.scene,
      vehicle: this.vehicle,
      carData: car,
      speedMph: preSpeed,
      repairCost,
      reason,
    });
    if (report) report.reason = reason;

    this.ui.showCrashCinematic(preSpeed);
    this.ui.setPrompt(null);
    this.nearestZone = null;
    this.accumulator = 0;
    this.cameraRig.setPointerEnabled(false);
    this.input?.clear();
  }

  updateCrash(dt) {
    const crash = this.crashSystem;
    if (!crash?.active) return;
    crash.update(dt);
    this.cameraRig.updateCrash(dt, this.elapsed);
    if (!crash.reportOpen && crash.time >= REPORT_DELAY) {
      crash.reportOpen = true;
      const report = crash.report;
      const paid = Math.min(this.save.data.money, report.repairCost);
      this.previousState = 'playing';
      this.state = 'modal';
      this.ui.setState('modal');
      this.pendingToast = null;
      this.audio.setEngineActive(false);
      this.ui.setPrompt(null);
      this.cameraRig.setPointerEnabled(false);
      this.input?.clear();
      this.ui.openCrashReport({
        speedMph: report.speedMph,
        repairCost: report.repairCost,
        paid,
        waived: report.repairCost - paid,
        moneyAfter: this.save.data.money - paid,
        carName: report.carName,
      });
    }
  }

  /** Pay the repair bill, clean up the wreck and return repaired to Start Park. */
  finishCrashReport() {
    const crash = this.crashSystem;
    if (!crash?.active || !crash.report) {
      if (this.ui.isModalOpen()) this.ui.closeModal(false);
      return;
    }
    const report = crash.report;
    const moneyBefore = this.save.data.money;
    const paid = Math.min(moneyBefore, report.repairCost);
    this.save.data.money = moneyBefore - paid;
    this.save.data.topSpeedRunBest = Math.min(
      360,
      Math.max(this.save.data.topSpeedRunBest || 0, report.speedMph || 0)
    );
    this.save.recordCrash({ repairCost: report.repairCost, paid });

    this.ui.closeModal(false);
    this.ui.hideCrashCinematic();
    crash.cleanup();
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());

    this.exitSessionToPark({
      toastText: paid > 0 ? 'REPAIRED · BACK IN START PARK' : 'REPAIRED · INSURANCE COVERED',
    });
  }

  // ── Race/speed completion (called by RaceManager) ───────────────────────────

  completeRace(result) {
    if (this.mode !== 'race' || !result) return;
    this.save.data.money += result.prize;
    this.save.recordRaceResult({ position: result.position, bestLap: result.bestLap });
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());

    this.previousState = 'playing';
    this.state = 'modal';
    this.ui.setState('modal');
    this.pendingToast = null;
    this.nearestZone = null;
    this.accumulator = 0;
    this.audio.setEngineActive(false);
    this.cameraRig.setPointerEnabled(false);
    this.input?.clear();
    this.ui.setPrompt(null);
    this.ui.openRaceResult(result);
  }

  completeSpeedRun(result) {
    if (this.mode !== 'speed' || !result) return;
    this.save.data.topSpeedRunBest = Math.min(
      360,
      Math.max(this.save.data.topSpeedRunBest || 0, result.topSpeedMph || 0)
    );
    this.save.save();
    this.ui.setMoney(this.save.data.money);
    this.ui.setTitleSaveInfo(this.save.get());

    this.previousState = 'playing';
    this.state = 'modal';
    this.ui.setState('modal');
    this.pendingToast = null;
    this.nearestZone = null;
    this.accumulator = 0;
    this.audio.setEngineActive(false);
    this.cameraRig.setPointerEnabled(false);
    this.input?.clear();
    this.ui.setPrompt(null);
    this.ui.openSpeedResult(result);
  }

  async createCarModel(car, paintId) {
    let model;
    if (car.id === 'bmw_m2_racing') {
      model = await createM2Racing({
        paintId,
        shadow: true,
        name: car.fullName,
        url: car.assetUrl,
        car,
      });
    } else if (car.id === 'bmw_m4') {
      model = createM4({
        renderer: this.renderer,
        paintId,
        shadow: true,
        name: car.fullName,
      });
    } else {
      // Every other catalogue entry is a procedural car generated from its
      // catalogue style, dimensions and paint. One shared model interface.
      model = createGenericCar({
        renderer: this.renderer,
        car,
        paintId,
        shadow: true,
        name: car.fullName,
        detail: 'normal',
      });
    }
    model.car = car;
    return model;
  }

  /**
   * Switch the active car from the garage. Sculta cars load their GLB
   * asynchronously; the swap is atomic and the old car stays active if it fails.
   */
  async selectCar(carId) {
    if (!Object.prototype.hasOwnProperty.call(CARS, carId)) return false;
    if (!this.save.ownsCar(carId)) return false;
    if (this.mode !== 'park') return false;
    const car = getCar(carId);
    if (this._carSwitch || (this.carData && this.carData.id === car.id)) return false;
    this._carSwitch = car.id;
    const previousState = this.previousState;
    const oldVehicle = this.vehicle;
    const oldCarData = this.carData;
    const keepPlace = previousState === 'playing' && this.state === 'modal';
    const savedPos = oldVehicle?.pos?.clone();
    const savedYaw = oldVehicle?.yaw ?? 0;
    try {
      this.persistProgress(false);
      const savedPaints = this.save.data.paints || {};
      const targetPaint = PAINT_BY_ID.has(savedPaints[car.id])
        ? savedPaints[car.id]
        : car.paintDefault;
      this.ui.showToast(`LOADING ${car.fullName.toUpperCase()}`, { duration: 2200 });
      const model = await this.createCarModel(car, targetPaint);
      if (this._disposed) return false;

      if (this.carModel?.group) this.carModel.group.removeFromParent();
      this.carData = car;
      this.carModel = model;
      this.scene.add(model.group);

      const nextVehicle = new Vehicle(model, this.park, {
        spawn: SPAWN,
        car,
        upgrades: this.save.getUpgrades(car.id),
      });
      if (keepPlace && savedPos) {
        nextVehicle.pos.copy(savedPos);
        nextVehicle.yaw = savedYaw;
        nextVehicle.place();
        nextVehicle.steerLimit = nextVehicle.physics.maxSteerLow;
        nextVehicle.speedMps = 0;
        nextVehicle.speedMph = 0;
        nextVehicle.rpm = nextVehicle.physics.idleRpm;
      }
      nextVehicle.addEventListener('collision', (event) => this.onVehicleCollision(event.detail));
      nextVehicle.addEventListener('shift', () => this.audio.shift());

      this.save.setCar(car.id);
      this.vehicle = nextVehicle;
      this.cameraRig.vehicle = nextVehicle;
      this.cameraRig.chaseYaw = nextVehicle.yaw;
      this.ui.bindVehicle(nextVehicle);
      this.save.setPaint(this.save.data.paint);
      this.carModel.setPaint(this.save.data.paint);
      this.ui.setActiveCar(car.id, nextVehicle.performance);
      this.ui.setMoney(this.save.data.money);
      this.ui.setTitleSaveInfo(this.save.get());
      if (this.ui.modalKind === 'garage') {
        this.ui.openGarage({
          paintId: this.save.data.paint,
          carId: car.id,
          context: previousState === 'title' ? 'title' : 'play',
          save: this.save.data,
          performance: nextVehicle.performance,
        });
      } else if (this.ui.modalKind === 'dealership') {
        this.ui.refreshDealership({ selectedId: car.id });
      }
      if (previousState === 'playing' && !this.ui.isModalOpen()) {
        this.ui.showToast(`${car.fullName.toUpperCase()} READY`, { duration: 1800 });
      }
      return true;
    } catch (error) {
      console.error('[APEX CRASH] Car switch failed:', error);
      this.save.setCar(oldCarData?.id || BMW_M4.id);
      this.ui.showToast('CAR LOAD FAILED', { amber: true, duration: 2400 });
      return false;
    } finally {
      this._carSwitch = null;
    }
  }

  selectPaint(paintId) {
    if (!PAINT_BY_ID.has(paintId)) return false;
    this.save.setPaint(paintId);
    this.carModel.setPaint(paintId);
    this.ui.updateGaragePaint(paintId);
    return true;
  }

  toggleSound() {
    const on = !this.save.data.soundOn;
    this.save.setSound(on);
    this.audio.setEnabled(on);
    return on;
  }

  cycleCamera(options = {}) {
    const { silent = false } = options;
    const mode = this.cameraRig.cycleMode();
    this.save.setCamera(mode);
    if (!silent && this.state === 'playing') {
      this.ui.showToast(`CAMERA · ${(CAMERA_LABELS[mode] || 'Chase').toUpperCase()}`, {
        duration: 1500,
      });
    }
    return mode;
  }

  toggleHud() {
    const hidden = this.ui.toggleHud();
    if (!hidden && this.state === 'playing') {
      this.ui.showToast('HUD VISIBLE', { duration: 1100 });
    }
  }

  // ── Save / stats ────────────────────────────────────────────────────────────

  persistProgress(store = false) {
    if (this._loadingSave) return;
    if (!this.vehicle) return;
    const v = this.vehicle;
    if (Number.isFinite(v.bestSpeedMph)) {
      this.save.data.bestSpeedMph = Math.min(BEST_SPEED_CAP, Math.max(this.save.data.bestSpeedMph, v.bestSpeedMph));
    }
    if (Number.isFinite(v.distanceM)) {
      this.save.data.distanceM = Math.max(this.save.data.distanceM, v.distanceM);
    }
    if (store) this.save.save();
  }

  trackStats() {
    if (!this.vehicle) return;
    if (this.vehicle.bestSpeedMph > this.save.data.bestSpeedMph + 0.25) {
      this.save.data.bestSpeedMph = Math.min(BEST_SPEED_CAP, this.vehicle.bestSpeedMph);
      this.statsDirty = true;
    }
    if (this.vehicle.distanceM > this.save.data.distanceM + 20) {
      this.save.data.distanceM = this.vehicle.distanceM;
      this.statsDirty = true;
    }
  }

  onPageHide() {
    this.persistProgress(true);
  }

  onVisibilityChange() {
    if (document.hidden) {
      this.persistProgress(true);
      this.lastTime = performance.now();
    } else {
      this.lastTime = performance.now();
    }
  }

  // ── Input ───────────────────────────────────────────────────────────────────

  onKeyDown(event) {
    if (event.repeat) return;
    const key = event.code;

    if (this.ui.isModalOpen()) {
      if (key === 'Escape') {
        event.preventDefault();
        this.closeModal();
      }
      return;
    }

    // The crash cinematic is a short non-interactive sequence; Escape, R and E
    // are ignored until the repair report opens.
    if (this.crashSystem?.active) {
      if (key === 'Escape') event.preventDefault();
      return;
    }

    if (key === 'Escape') {
      if (this.state === 'playing') {
        event.preventDefault();
        this.openPause();
      }
      return;
    }

    if (this.state === 'entering') return;

    if (this.state === 'title') {
      const target = event.target;
      const interactive =
        target instanceof Element && target.closest('button, a, input, select, textarea');
      if ((key === 'Enter' || key === 'NumpadEnter') && !interactive) {
        event.preventDefault();
        this.enterStartPark();
      }
      return;
    }

    if (this.state !== 'playing') return;

    switch (key) {
      case 'KeyE':
        event.preventDefault();
        this.openNearestZone();
        break;
      case 'KeyC':
        event.preventDefault();
        this.cycleCamera();
        break;
      case 'KeyR':
        event.preventDefault();
        this.handleRecoverReset();
        break;
      case 'KeyH':
        event.preventDefault();
        this.toggleHud();
        break;
      default:
        break;
    }
  }

  /** R key / pad reset: recover on track in a race, restart a speed run, reset to bay in the park. */
  handleRecoverReset() {
    if (this.mode === 'race') {
      const phase = this.raceManager?.phase;
      if (phase === 'racing') {
        this.raceManager.recoverPlayer(3.0);
        this.ui.showToast('BACK ON TRACK · +3.0s PENALTY', { amber: true, duration: 1700 });
      }
    } else if (this.mode === 'speed') {
      this.restartSpeedRun();
    } else {
      this.resetCarToBay();
    }
  }

  pollPadActions() {
    if (!this.input) return;
    if (this.crashSystem?.active) return;
    if (this.input.padEdge('pause')) {
      this.openPause();
      return;
    }
    if (this.input.padEdge('camera')) this.cycleCamera();
    if (this.input.padEdge('reset')) this.handleRecoverReset();
    if (this.input.padEdge('interact')) this.openNearestZone();
    if (this.input.padEdge('hud')) this.toggleHud();
  }

  onVehicleCollision(detail) {
    if (this.state !== 'playing' || this.crashSystem?.active) return;
    const preSpeed = detail?.speedMph ?? this.vehicle.speedMph;

    // Apex Speedway: the Smash Zone wall is the only collider. 300 mph+ is the
    // threshold for the full crash sequence; below it the run simply ends.
    if (this.mode === 'speed') {
      if (preSpeed >= CRASH_THRESHOLD_MPH) {
        this.beginCrash(detail, preSpeed, 'wall');
        return;
      }
      if (this.raceManager?.phase === 'racing') this.raceManager.finishSpeedRun('wall');
      return;
    }
    if (this.mode === 'race' && preSpeed >= CRASH_THRESHOLD_MPH) {
      this.beginCrash(detail, preSpeed, 'barrier');
      return;
    }

    const impact = detail?.impact ?? 0;
    const intensity = clamp(impact / 18, 0.15, 1);
    this.cameraRig.addShake(0.35 + intensity * 0.8);
    this.audio.collision(intensity);
  }

  // ── Frame loop ──────────────────────────────────────────────────────────────

  frame(now) {
    if (this._disposed) return;
    if (!this.lastTime) this.lastTime = now;
    let dt = (now - this.lastTime) / 1000;
    this.lastTime = now;
    if (!Number.isFinite(dt)) dt = 0;
    dt = clamp(dt, 0, MAX_FRAME_DT);

    if (dt > 0) {
      const instantFps = 1 / dt;
      this._fpsSmooth += (instantFps - this._fpsSmooth) * 0.05;
      this.fps = this._fpsSmooth;
    }

    this.elapsed += dt;
    this.update(dt);

    if (this.composer) this.composer.render();
    else this.renderer.render(this.renderPass?.scene || this.scene, this.camera);
  }

  update(dt) {
    switch (this.state) {
      case 'title':
        this.updateTitle(dt);
        break;
      case 'entering':
        this.updateEntering(dt);
        break;
      case 'playing':
        this.updatePlaying(dt);
        break;
      case 'modal':
        // The title scene keeps its slow hero orbit alive behind the garage.
        if (this.previousState === 'title') {
          this.park.update(dt, this.elapsed);
          this.cameraRig.updateTitle(dt, this.elapsed);
        }
        break;
      default:
        break;
    }
  }

  updateTitle(dt) {
    this.park.update(dt, this.elapsed);
    this.cameraRig.updateTitle(dt, this.elapsed);
  }

  updateEntering(dt) {
    this.park.update(dt, this.elapsed);
    this.vehicle.setControls(IDLE_CONTROLS);
    this.vehicle.updateVisual(dt, IDLE_CONTROLS);
    const finished = this.cameraRig.updateEnterTransition(dt);
    this.audio.updateEngine({
      rpmNorm: this.vehicle.rpmNorm,
      throttle: 0,
      speedNorm: 0,
      slip: 0,
    });
    if (finished) this.finishEntering();
  }

  updatePlaying(dt) {
    // Crash cinematic: physics is halted, the camera orbits, fire/debris play
    // out in slow motion, then the repair report opens automatically.
    if (this.mode !== 'park' && this.crashSystem?.active) {
      this.updateCrash(dt);
      return;
    }

    const controls = this.input.getControls();
    this.pollPadActions();
    if (this.state !== 'playing') return;

    // Countdown / finished sessions ignore throttle, brake, steering and nitro.
    const locked = this.mode !== 'park' && this.raceManager?.isControlLocked();
    const applied = locked ? IDLE_CONTROLS : controls;

    // Fixed-step physics for consistent handling at any refresh rate.
    this.accumulator = Math.min(this.accumulator + dt, 0.1);
    let steps = 0;
    while (this.accumulator >= FIXED_DT && steps < 8) {
      this.vehicle.step(FIXED_DT, applied);
      this.accumulator -= FIXED_DT;
      steps += 1;
      // A collision on the last step may have opened a modal (speed-run wall)
      // or started the crash sequence. Stop simulating immediately.
      if (this.state !== 'playing' || this.crashSystem?.active) break;
    }
    if (steps > 0) this.accumulator = Math.min(this.accumulator, FIXED_DT);
    if (this.state !== 'playing') return;
    if (this.mode !== 'park' && this.crashSystem?.active) {
      this.updateCrash(dt);
      return;
    }

    this.vehicle.updateVisual(dt, applied);
    this.cameraRig.updateDriving(dt, this.elapsed, false);

    if (this.mode === 'park') {
      this.park.update(dt, this.elapsed);
      this.updateNearestZone();
    } else {
      this.raceManager.update(dt);
      // Finishing a race/speed run can open the result modal inside the update;
      // bail out before audio/stats run against a frozen world.
      if (this.state !== 'playing') return;
    }

    const throttleForAudio =
      this.vehicle.speedMps < 1.5 && applied.throttle > 0
        ? applied.throttle
        : this.vehicle.engineThrottle;
    this.audio.updateEngine({
      rpmNorm: this.vehicle.rpmNorm,
      throttle: throttleForAudio,
      speedNorm: this.vehicle.speedNorm,
      slip: this.vehicle.vR,
      nitro: this.vehicle.nitroActive,
    });

    this.trackStats();
    this.saveTimer += dt;
    if (this.saveTimer > 8) {
      this.saveTimer = 0;
      if (this.statsDirty) {
        this.persistProgress(true);
        this.statsDirty = false;
      }
    }
  }

  updateNearestZone() {
    let nearest = null;
    let best = Infinity;
    for (let i = 0; i < ZONES.length; i += 1) {
      const zone = ZONES[i];
      const dist = Math.hypot(this.vehicle.pos.x - zone.x, this.vehicle.pos.y - zone.z);
      if (dist <= zone.radius && dist < best) {
        best = dist;
        nearest = zone;
      }
    }
    this.nearestZone = nearest;
    this.ui.setPrompt(nearest);
  }

  // ── Window ──────────────────────────────────────────────────────────────────

  onResize() {
    this.applyRenderSize();
  }

  // ── Debug / automated test API ──────────────────────────────────────────────

  debugTeleport(x, z, yaw = 0) {
    const v = this.vehicle;
    v.pos.set(x, z);
    v.velocity.set(0, 0);
    v.yaw = yaw;
    v.vF = 0;
    v.vR = 0;
    v.speedMps = 0;
    v.speedMph = 0;
    v.steer = 0;
    v.yawRate = 0;
    v.longAccel = 0;
    v.latAccel = 0;
    v.place();
    this.cameraRig.chaseYaw = yaw;
    if (this.state === 'playing') {
      this.cameraRig.snapDrive();
    }
    this.nearestZone = null;
    this.ui.setPrompt(null);
  }

  exposeDebug() {
    const game = this;

    const refreshOpenModals = () => {
      if (game.ui.modalKind === 'dealership') {
        game.ui.refreshDealership({ selectedId: game.ui.dealerState?.selectedId });
      } else if (game.ui.modalKind === 'lab') {
        game.ui.refreshLab();
      } else if (game.ui.modalKind === 'garage') {
        game.ui.openGarage({
          paintId: game.save.data.paint,
          carId: game.save.data.carId,
          context: game.previousState === 'title' ? 'title' : 'play',
          save: game.save.data,
          performance: game.vehicle?.performance || null,
        });
      }
    };

    const debugStartSession = (mode) => {
      if (mode !== 'race' && mode !== 'speed') return false;
      if (game.mode !== 'park') {
        if (mode === game.mode) return true;
        game.exitSessionToPark({ noToast: true });
      }
      // Automated tests can jump straight into the driving state; the normal
      // title button still plays the 1.65 s camera transition.
      if (game.state === 'title') {
        game.state = 'playing';
        game.ui.setState('playing');
        game.cameraRig.setPointerEnabled(false);
        game.audio.start();
        game.lastTime = performance.now();
      }
      if (game.state !== 'playing' && game.state !== 'modal') return false;
      if (game.state === 'modal') {
        game.ui.closeModal(false);
        game.previousState = null;
        game.state = 'playing';
        game.ui.setState('playing');
        game.audio.start();
        game.lastTime = performance.now();
      }
      if (game.ui.isModalOpen()) game.ui.closeModal(false);
      game.enterRaceSession(mode);
      return game.mode === mode;
    };

    window.__APEX__ = {
      game,
      teleport: (x, z, yaw = 0) => game.debugTeleport(x, z, yaw),
      openZone: (id) => game.openZone(id),
      closeModal: () => game.closeModal(),
      setPaint: (id) => game.selectPaint(id),
      selectCar: (id) => game.selectCar(id),
      buyCar: (id) => game.buyCar(id),
      buyUpgrade: (id) => game.buyUpgrade(id),
      manualSave: () => game.manualSaveGame(),
      manualLoad: () => game.loadManualGame(),
      manualSaveInfo: () => {
        const slot = game.save.readManual();
        return slot
          ? {
              savedAt: slot.savedAt,
              carId: slot.data.carId,
              money: slot.data.money,
              position: slot.position,
              sessionMode: slot.session ? slot.session.mode : null,
            }
          : null;
      },
      grantCar: (id) => {
        if (!CARS[id] || game.save.ownsCar(id)) return false;
        game.save.addOwnedCar(id);
        game.ui.setTitleSaveInfo(game.save.get());
        refreshOpenModals();
        return true;
      },
      setMoney: (amount) => {
        if (!Number.isFinite(amount) || amount < 0) return false;
        game.save.data.money = Math.floor(amount);
        game.save.save();
        game.ui.setMoney(game.save.data.money);
        game.ui.setTitleSaveInfo(game.save.get());
        refreshOpenModals();
        return true;
      },
      grantMoney: (amount) => {
        if (!Number.isFinite(amount) || amount <= 0) return false;
        game.save.data.money += Math.floor(amount);
        game.save.save();
        game.ui.setMoney(game.save.data.money);
        game.ui.setTitleSaveInfo(game.save.get());
        refreshOpenModals();
        return true;
      },
      setUpgrade: (carId, upgradeId, level) => {
        if (!CARS[carId] || !UPGRADE_BY_ID.has(upgradeId)) return false;
        game.save.setUpgrade(carId, upgradeId, level);
        if (carId === game.carData?.id && game.vehicle) {
          game.vehicle.applyUpgrades(game.carData, game.save.getUpgrades(carId));
          game.ui.setActiveCar(game.carData.id, game.vehicle.performance);
        }
        refreshOpenModals();
        game.ui.setTitleSaveInfo(game.save.get());
        return true;
      },
      startRace: () => debugStartSession('race'),
      startSpeedRun: () => debugStartSession('speed'),
      restartRace: () => game.restartRace(),
      restartSpeedRun: () => game.restartSpeedRun(),
      exitSession: (options = {}) => game.exitSessionToPark({ toastText: 'BACK IN START PARK', ...options }),
      finishCrashReport: () => game.finishCrashReport(),
      forceCrash: (speedMph = 305) => {
        if (game.mode === 'park' || game.crashSystem?.active) return false;
        game.beginCrash({ impact: 99 }, speedMph, 'debug');
        return Boolean(game.crashSystem?.active);
      },
      finishRaceNow: () => {
        if (game.mode !== 'race' || game.raceManager?.phase !== 'racing') return false;
        game.raceManager.finishRace();
        return true;
      },
      setPlayerRaceState: (patch) => {
        if (game.raceManager && patch && typeof patch === 'object') {
          Object.assign(game.raceManager.player, patch);
          return true;
        }
        return false;
      },
      skipCountdown: () => {
        if (game.raceManager && game.mode !== 'park') {
          game.raceManager.countdown = 0.001;
          return true;
        }
        return false;
      },
      getState: () => ({
        state: game.state,
        mode: game.mode,
        modalKind: game.ui.modalKind,
        speedMph: game.vehicle.speedMph,
        speed: game.vehicle.speedMph,
        rpm: game.vehicle.rpm,
        gear: game.vehicle.displayGear,
        pos: { x: game.vehicle.pos.x, z: game.vehicle.pos.y },
        yaw: game.vehicle.yaw,
        paint: game.save.data.paint,
        carId: game.save.data.carId,
        carName: game.carData?.fullName || null,
        carSource: game.carModel?.source || 'procedural',
        maxSpeedMph: game.carData?.physics?.maxSpeedMph ?? null,
        money: game.save.data.money,
        manualSaveSavedAt: game.save.readManual()?.savedAt ?? null,
        manualSaveKind: game.save.readManual()?.session?.mode ?? (game.save.hasManualSave() ? 'park' : null),
        ownedCars: [...game.save.data.ownedCars],
        upgrades: game.save.getUpgrades(game.save.data.carId),
        performance: game.vehicle.performance?.stats || null,
        nitroFuel: game.vehicle.nitroFuel,
        nitroActive: game.vehicle.nitroActive,
        visited: [...game.save.data.visited],
        cameraMode: game.cameraRig.mode,
        soundOn: game.save.data.soundOn,
        hasSave: game.save.hasSave,
        fps: game.fps,
        nearestZone: game.nearestZone?.id || null,
        qualityLevel: game.quality,
        gpuName: game.gpuName,
        racePhase: game.raceManager?.phase || 'idle',
        racePosition: game.raceManager?.player?.position ?? null,
        raceLapsCrossed: game.raceManager?.player?.lapsCrossed ?? 0,
        raceTime: game.raceManager?.raceTime ?? 0,
        raceCount: game.raceManager?.ais?.length ?? 0,
        bestLap: game.raceManager?.player?.bestLap ?? null,
        crashActive: Boolean(game.crashSystem?.active),
        crashReportOpen: Boolean(game.crashSystem?.reportOpen),
        crashTime: game.crashSystem?.time ?? 0,
        crashDebris: game.crashSystem?.debris?.length ?? 0,
        crashParticles: game.crashSystem?.particles?.length ?? 0,
        topSpeedRunBest: game.save.data.topSpeedRunBest,
        bestLapAlpine: game.save.data.bestLapAlpine ?? null,
        racesCompleted: game.save.data.racesCompleted,
        racesWon: game.save.data.racesWon,
        crashes: game.save.data.crashes,
        repairTotal: game.save.data.repairTotal,
        crashSpeedMph: game.crashSystem?.report?.speedMph ?? null,
        speedTopSpeedMph: game.raceManager?.speed?.topSpeedMph ?? 0,
        speedTime: game.raceManager?.speed?.time ?? 0,
        speedDistance: game.raceManager?.speed?.distance ?? 0,
        trackLength: game.raceScene?.track?.length ?? 0,
        catalogSize: CAR_LIST.length,
        fastestCarId: FASTEST_CAR_ID,
        quality: {
          pixelRatio: game.renderer.getPixelRatio(),
          drawCalls: game.renderer.info.render.calls,
          triangles: game.renderer.info.render.triangles,
        },
      }),
      get vehicle() {
        return game.vehicle;
      },
      cameraRig: game.cameraRig,
      ui: game.ui,
      save: game.save,
      audio: game.audio,
    };
  }
}
