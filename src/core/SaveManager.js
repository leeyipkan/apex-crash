import {
  PAINTS,
  CAMERA_MODES,
  CARS,
  DEFAULT_CAR_ID,
  STARTER_CAR_IDS,
  getCar,
} from '../vehicles/CarCatalog.js';
import {
  UPGRADE_IDS,
  MAX_UPGRADE_LEVEL,
  emptyUpgrades,
  normalizeUpgrades,
  upgradeLevelsTotal,
} from '../vehicles/Performance.js';
import { ZONES } from '../world/StartPark.js';

const STORAGE_KEY = 'apex-crash-save-v1';
const MANUAL_KEY = 'apex-crash-manual-save-v1';
const SAVE_VERSION = 2;
const DEFAULT_STARTING_MONEY = 2000000;
// Older saves (v1 and v2 before the balance change) have no starterGrant and
// are topped up to the new starting bank once when they are first loaded.
const STARTER_GRANT = 2;

function freshPaints() {
  const paints = {};
  for (const id of STARTER_CAR_IDS) {
    paints[id] = getCar(id).paintDefault;
  }
  return paints;
}

function freshSave() {
  return {
    version: SAVE_VERSION,
    money: DEFAULT_STARTING_MONEY,
    starterGrant: STARTER_GRANT,
    carId: DEFAULT_CAR_ID,
    ownedCars: [...STARTER_CAR_IDS],
    paint: getCar(DEFAULT_CAR_ID).paintDefault,
    paints: freshPaints(),
    upgrades: {},
    cameraMode: 'chase',
    soundOn: true,
    quality: 'auto',
    visited: [],
    bestSpeedMph: 0,
    distanceM: 0,
    racesCompleted: 0,
    racesWon: 0,
    bestLapAlpine: null,
    topSpeedRunBest: 0,
    crashes: 0,
    repairTotal: 0,
    createdAt: new Date().toISOString(),
    savedAt: null,
  };
}

/**
 * Versioned localStorage save for APEX CRASH.
 *
 * v1 (Phase 0–2): money, one active car, paints, visited landmarks.
 * v2 (Phases 3–6): owned garage, per-car upgrades, race records and crash stats.
 * Older v1 saves are migrated in memory and upgraded on the next write.
 */
export class SaveManager {
  constructor() {
    this.available = true;
    this.hasSave = false;
    this.data = freshSave();
    this.load();
  }

  migrate(parsed) {
    const data = { ...freshSave(), ...parsed };
    data.version = SAVE_VERSION;

    // ── v1 → v2: build a starter garage and empty upgrade table ───────────────
    const owned = new Set(STARTER_CAR_IDS);
    if (Array.isArray(parsed.ownedCars)) {
      for (const id of parsed.ownedCars) {
        if (Object.prototype.hasOwnProperty.call(CARS, id)) owned.add(id);
      }
    }
    if (parsed.carId && Object.prototype.hasOwnProperty.call(CARS, parsed.carId)) owned.add(parsed.carId);
    owned.add(DEFAULT_CAR_ID);
    data.ownedCars = [...owned];

    if (!parsed.upgrades || typeof parsed.upgrades !== 'object') data.upgrades = {};
    // v1 records simply get the new stat defaults from freshSave().
    return data;
  }

  /**
   * Validate, migrate and rebuild a plain-data save snapshot. Accepts the
   * current schema or a legacy v1 save. Returns null when the payload is
   * unusable (for example a save written by a newer build).
   */
  sanitize(parsed) {
    if (!parsed || typeof parsed !== 'object') return null;
    const sourceVersion = Number(parsed.version) || 1;
    if (sourceVersion > SAVE_VERSION) return null;

    const data = this.migrate(parsed);
    const paintIds = new Set(PAINTS.map((p) => p.id));
    const zoneIds = new Set(ZONES.map((z) => z.id));

    // ── Validate and rebuild the plain-data snapshot ─────────────────────────
    data.version = SAVE_VERSION;
    data.money =
      Number.isFinite(Number(parsed.money)) && Number(parsed.money) >= 0
        ? Math.floor(Number(parsed.money))
        : 0;
    // One-time top-up for saves created before the $2,000,000 starting bank.
    if (!(Number(parsed.starterGrant) >= STARTER_GRANT)) {
      data.money = Math.max(data.money, DEFAULT_STARTING_MONEY);
    }
    data.starterGrant = STARTER_GRANT;

    data.ownedCars = [...new Set(data.ownedCars.filter((id) => Object.prototype.hasOwnProperty.call(CARS, id)))];
    if (!data.ownedCars.includes(DEFAULT_CAR_ID)) data.ownedCars.unshift(DEFAULT_CAR_ID);

    data.carId =
      parsed.carId && data.ownedCars.includes(parsed.carId)
        ? parsed.carId
        : data.ownedCars.includes(DEFAULT_CAR_ID)
          ? DEFAULT_CAR_ID
          : data.ownedCars[0];

    const paints = freshPaints();
    if (parsed.paints && typeof parsed.paints === 'object') {
      for (const carId of data.ownedCars) {
        if (paintIds.has(parsed.paints[carId])) paints[carId] = parsed.paints[carId];
      }
    }
    const activePaint = paintIds.has(parsed.paint) ? parsed.paint : getCar(data.carId).paintDefault;
    data.paint = activePaint;
    data.paints = paints;
    data.paints[data.carId] = activePaint;

    const upgrades = {};
    if (parsed.upgrades && typeof parsed.upgrades === 'object') {
      for (const [carId, rawUpgrades] of Object.entries(parsed.upgrades)) {
        if (!Object.prototype.hasOwnProperty.call(CARS, carId)) continue;
        const clean = normalizeUpgrades(rawUpgrades);
        if (upgradeLevelsTotal(clean) > 0) upgrades[carId] = clean;
      }
    }
    // Only owned cars can keep upgrades in a valid save.
    for (const carId of Object.keys(upgrades)) {
      if (!data.ownedCars.includes(carId)) delete upgrades[carId];
    }
    data.upgrades = upgrades;

    if (CAMERA_MODES.includes(parsed.cameraMode)) data.cameraMode = parsed.cameraMode;
    if (typeof parsed.soundOn === 'boolean') data.soundOn = parsed.soundOn;
    if (['auto', 'high', 'balanced', 'performance'].includes(parsed.quality)) {
      data.quality = parsed.quality;
    }
    if (Array.isArray(parsed.visited)) {
      data.visited = [...new Set(parsed.visited.filter((id) => zoneIds.has(id)))];
    }
    if (Number.isFinite(parsed.bestSpeedMph) && parsed.bestSpeedMph >= 0) {
      data.bestSpeedMph = Math.min(420, parsed.bestSpeedMph);
    }
    if (Number.isFinite(parsed.distanceM) && parsed.distanceM >= 0) {
      data.distanceM = parsed.distanceM;
    }
    if (Number.isFinite(parsed.racesCompleted) && parsed.racesCompleted >= 0) {
      data.racesCompleted = Math.floor(parsed.racesCompleted);
    }
    if (Number.isFinite(parsed.racesWon) && parsed.racesWon >= 0) {
      data.racesWon = Math.floor(parsed.racesWon);
    }
    if (Number.isFinite(parsed.bestLapAlpine) && parsed.bestLapAlpine > 0) {
      data.bestLapAlpine = parsed.bestLapAlpine;
    }
    if (Number.isFinite(parsed.topSpeedRunBest) && parsed.topSpeedRunBest >= 0) {
      data.topSpeedRunBest = Math.min(360, parsed.topSpeedRunBest);
    }
    if (Number.isFinite(parsed.crashes) && parsed.crashes >= 0) data.crashes = Math.floor(parsed.crashes);
    if (Number.isFinite(parsed.repairTotal) && parsed.repairTotal >= 0) {
      data.repairTotal = Math.floor(parsed.repairTotal);
    }
    if (typeof parsed.createdAt === 'string') data.createdAt = parsed.createdAt;
    if (typeof parsed.savedAt === 'string') data.savedAt = parsed.savedAt;

    return data;
  }

  load() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      const data = this.sanitize(parsed);
      if (!data) return false;
      this.data = data;
      this.hasSave = Boolean(parsed.savedAt);
      return true;
    } catch {
      this.available = false;
      this.data = freshSave();
      this.hasSave = false;
      return false;
    }
  }

  get() {
    return this.data;
  }

  patch(partial) {
    Object.assign(this.data, partial);
    return this.save();
  }

  save() {
    if (!this.available) return false;
    this.data.version = SAVE_VERSION;
    this.data.savedAt = new Date().toISOString();
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
      this.hasSave = true;
      return true;
    } catch {
      this.available = false;
      return false;
    }
  }

  // ── Manual save slot (Esc pause menu) ───────────────────────────────────────

  /**
   * Write an explicit manual snapshot. Unlike the constant autosave, this slot
   * only changes when the player presses "Save game" in the pause menu, so
   * "Load game" can genuinely restore an earlier career and Start Park spot.
   */
  manualSave(runtime = {}) {
    if (!this.available) return null;
    if (!this.save()) return null;

    let position = null;
    const p = runtime.position;
    if (p && [p.x, p.z, p.yaw].every((value) => Number.isFinite(value))) {
      position = { x: p.x, z: p.z, yaw: p.yaw };
    }
    const snapshot = {
      version: SAVE_VERSION,
      savedAt: this.data.savedAt || new Date().toISOString(),
      data: JSON.parse(JSON.stringify(this.data)),
      position,
      // Mid-race / mid-speed-run resume payload (plain JSON state); null for a
      // Start Park snapshot.
      session:
        runtime.session && ['race', 'speed'].includes(runtime.session.mode)
          ? JSON.parse(JSON.stringify(runtime.session))
          : null,
    };
    try {
      window.localStorage.setItem(MANUAL_KEY, JSON.stringify(snapshot));
      return snapshot;
    } catch {
      return null;
    }
  }

  /** Read and validate the manual slot; returns { savedAt, data, position } or null. */
  readManual() {
    try {
      const raw = window.localStorage.getItem(MANUAL_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.data) return null;
      const data = this.sanitize(parsed.data);
      if (!data) return null;

      let position = null;
      const p = parsed.position;
      if (p && [p.x, p.z, p.yaw].every((value) => Number.isFinite(value))) {
        position = { x: p.x, z: p.z, yaw: p.yaw };
      }
      const session =
        parsed.session && typeof parsed.session === 'object' && ['race', 'speed'].includes(parsed.session.mode)
          ? parsed.session
          : null;
      return {
        savedAt: typeof parsed.savedAt === 'string' ? parsed.savedAt : data.savedAt,
        data,
        position,
        session,
      };
    } catch {
      return null;
    }
  }

  hasManualSave() {
    try {
      const raw = window.localStorage.getItem(MANUAL_KEY);
      if (!raw) return false;
      const parsed = JSON.parse(raw);
      return Boolean(parsed && parsed.data);
    } catch {
      return false;
    }
  }

  clearManual() {
    try {
      window.localStorage.removeItem(MANUAL_KEY);
      return true;
    } catch {
      return false;
    }
  }

  /** Replace the primary save with an already validated snapshot and persist it. */
  adopt(data) {
    const clean = this.sanitize({ ...data });
    if (!clean) return false;
    this.data = clean;
    this.hasSave = true;
    return this.save();
  }

  // ── Landmarks ───────────────────────────────────────────────────────────────

  markVisited(id) {
    if (!ZONES.some((zone) => zone.id === id)) return false;
    if (this.data.visited.includes(id)) return false;
    this.data.visited.push(id);
    this.save();
    return true;
  }

  // ── Garage ──────────────────────────────────────────────────────────────────

  ownsCar(carId) {
    return this.data.ownedCars.includes(carId);
  }

  getPaintFor(carId) {
    const saved = this.data.paints?.[carId];
    return PAINTS.some((paint) => paint.id === saved) ? saved : getCar(carId).paintDefault;
  }

  setPaint(paintId) {
    if (!PAINTS.some((paint) => paint.id === paintId)) return false;
    this.data.paint = paintId;
    if (!this.data.paints) this.data.paints = freshPaints();
    this.data.paints[this.data.carId] = paintId;
    this.save();
    return true;
  }

  setCar(carId) {
    if (!Object.prototype.hasOwnProperty.call(CARS, carId)) return false;
    if (!this.data.ownedCars.includes(carId)) return false;
    if (!this.data.paints) this.data.paints = freshPaints();
    this.data.carId = carId;
    this.data.paint = this.getPaintFor(carId);
    this.data.paints[carId] = this.data.paint;
    this.save();
    return true;
  }

  addOwnedCar(carId) {
    if (!Object.prototype.hasOwnProperty.call(CARS, carId)) return false;
    if (this.data.ownedCars.includes(carId)) return false;
    this.data.ownedCars.push(carId);
    if (!this.data.paints) this.data.paints = freshPaints();
    this.data.paints[carId] = getCar(carId).paintDefault;
    this.save();
    return true;
  }

  // ── Money ───────────────────────────────────────────────────────────────────

  canAfford(amount) {
    return Number.isFinite(amount) && amount >= 0 && this.data.money >= amount;
  }

  spend(amount) {
    if (!this.canAfford(amount)) return false;
    this.data.money = Math.floor(this.data.money - amount);
    this.save();
    return true;
  }

  earn(amount) {
    if (!Number.isFinite(amount) || amount <= 0) return false;
    this.data.money = Math.floor(this.data.money + amount);
    this.save();
    return true;
  }

  // ── Upgrades ────────────────────────────────────────────────────────────────

  getUpgrades(carId) {
    return normalizeUpgrades(this.data.upgrades?.[carId]);
  }

  setUpgrade(carId, upgradeId, level) {
    if (!Object.prototype.hasOwnProperty.call(CARS, carId)) return false;
    if (!UPGRADE_IDS.includes(upgradeId)) return false;
    const next = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(level)));
    const upgrades = this.getUpgrades(carId);
    upgrades[upgradeId] = next;
    if (!this.data.upgrades) this.data.upgrades = {};
    if (upgradeLevelsTotal(upgrades) === 0) delete this.data.upgrades[carId];
    else this.data.upgrades[carId] = upgrades;
    this.save();
    return true;
  }

  upgradeLevels(carId) {
    return upgradeLevelsTotal(this.getUpgrades(carId));
  }

  // ── Records ─────────────────────────────────────────────────────────────────

  recordRaceResult({ position, bestLap = null }) {
    this.data.racesCompleted = (this.data.racesCompleted || 0) + 1;
    if (position === 1) this.data.racesWon = (this.data.racesWon || 0) + 1;
    if (Number.isFinite(bestLap) && bestLap > 0) {
      if (!this.data.bestLapAlpine || bestLap < this.data.bestLapAlpine) {
        this.data.bestLapAlpine = bestLap;
      }
    }
    this.save();
  }

  recordSpeedRunBest(speedMph) {
    if (!Number.isFinite(speedMph) || speedMph <= 0) return false;
    if (speedMph <= (this.data.topSpeedRunBest || 0)) return false;
    this.data.topSpeedRunBest = Math.min(360, speedMph);
    this.save();
    return true;
  }

  recordCrash({ repairCost = 0, paid = 0 }) {
    this.data.crashes = (this.data.crashes || 0) + 1;
    this.data.repairTotal = (this.data.repairTotal || 0) + Math.max(0, Math.floor(paid));
    this.save();
  }

  // ── Settings ────────────────────────────────────────────────────────────────

  setCamera(mode) {
    if (!CAMERA_MODES.includes(mode)) return;
    this.data.cameraMode = mode;
    this.save();
  }

  setSound(on) {
    this.data.soundOn = Boolean(on);
    this.save();
  }

  setQuality(level) {
    if (!['auto', 'high', 'balanced', 'performance'].includes(level)) return;
    this.data.quality = level;
    this.save();
  }

  reset() {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      this.available = false;
    }
    this.data = freshSave();
    this.hasSave = false;
    this.save();
    return this.data;
  }
}

export { STORAGE_KEY, MANUAL_KEY, SAVE_VERSION };
