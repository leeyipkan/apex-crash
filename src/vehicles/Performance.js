// Shared catalogue + performance model for Phases 3–6.
// Every screen (dealership, garage, lab, race grid, vehicle physics) reads the
// same upgrade definitions and derived numbers from this file.

export const UPGRADE_DEFS = [
  {
    id: 'turbo',
    name: 'Turbo',
    description: 'Quick-spooling bolt-on turbo. Strong mid-range pull and a little extra top end.',
    maxLevel: 3,
    baseCost: 18000,
    effect: '+5% power · +2.5% top speed per stage',
  },
  {
    id: 'twin',
    name: 'Twin-turbo',
    description: 'Twin-charger kit with forged internals. The big-power route for any build.',
    maxLevel: 3,
    baseCost: 32000,
    effect: '+6.5% power · +3% top speed per stage',
  },
  {
    id: 'supercharger',
    name: 'Supercharger',
    description: 'Twin-screw blower. Instant response and a supercharger whine you can hear in the cabin.',
    maxLevel: 3,
    baseCost: 28000,
    effect: '+5% power · +2% top speed per stage',
  },
  {
    id: 'nitrous',
    name: 'Nitrous',
    description: 'A bottle of laughing gas for overtakes and the 300 mph club. Drains fast, recharges over time.',
    maxLevel: 3,
    baseCost: 22000,
    effect: '+4% top speed and more thrust while boosting',
  },
  {
    id: 'street',
    name: 'Street tyres',
    description: 'Balanced performance tyres for daily driving around Start Park and mixed conditions.',
    maxLevel: 3,
    baseCost: 9000,
    effect: '+4% lateral grip · +3% cornering per stage',
  },
  {
    id: 'slick',
    name: 'Slick tyres',
    description: 'Soft-compound motorsport slicks. Huge dry grip for qualifying laps and late braking.',
    maxLevel: 3,
    baseCost: 16000,
    effect: '+8% lateral grip · +6% cornering per stage',
  },
  {
    id: 'bigger',
    name: 'Bigger tyres',
    description: 'Wider wheels and larger contact patches. Adds stance, grip and a little top speed.',
    maxLevel: 3,
    baseCost: 12000,
    effect: '+3% grip · +3% cornering · +1% top speed per stage',
  },
  {
    id: 'suspension',
    name: 'Suspension',
    description: 'Adjustable coilovers and stiffer anti-roll bars. Flatter cornering and quicker steering.',
    maxLevel: 3,
    baseCost: 14000,
    effect: '+4% cornering · +4% steering response per stage',
  },
  {
    id: 'brakes',
    name: 'Brake kit',
    description: 'Carbon-ceramic discs and uprated calipers. Shorter, more consistent stops.',
    maxLevel: 3,
    baseCost: 16000,
    effect: '+7% braking per stage',
  },
];

export const UPGRADE_BY_ID = new Map(UPGRADE_DEFS.map((def) => [def.id, def]));
export const UPGRADE_IDS = UPGRADE_DEFS.map((def) => def.id);
export const MAX_UPGRADE_LEVEL = 3;

export function emptyUpgrades() {
  const obj = {};
  for (const id of UPGRADE_IDS) obj[id] = 0;
  return obj;
}

export function normalizeUpgrades(source) {
  const out = emptyUpgrades();
  if (!source || typeof source !== 'object') return out;
  for (const id of UPGRADE_IDS) {
    const value = Number(source[id]);
    if (Number.isFinite(value)) out[id] = Math.min(MAX_UPGRADE_LEVEL, Math.max(0, Math.floor(value)));
  }
  return out;
}

export function upgradeLevelsTotal(upgrades) {
  const u = normalizeUpgrades(upgrades);
  return UPGRADE_IDS.reduce((sum, id) => sum + u[id], 0);
}

/**
 * Cost of the next stage for a given part on a given car. More expensive cars
 * have proportionally more expensive parts; each stage gets progressively
 * pricier.
 */
export function upgradeCost(car, upgradeId, level = 1) {
  const def = UPGRADE_BY_ID.get(upgradeId);
  if (!def) return 0;
  const carFactor = Math.min(3.3, Math.max(0.6, Math.pow((car?.price || 60000) / 90000, 0.33)));
  const stageFactor = 1 + 0.6 * Math.max(0, level - 1);
  const raw = def.baseCost * carFactor * stageFactor;
  return Math.max(500, Math.round(raw / 500) * 500);
}

/**
 * Apply the full upgrade tree for one car to its base physics and specs.
 * Stock cars simply receive zeroes and keep their original numbers.
 */
export function computePerformance(car, upgradesInput) {
  const u = normalizeUpgrades(upgradesInput);
  const p = car.physics;

  const powerMult = 1 + 0.05 * u.turbo + 0.065 * u.twin + 0.05 * u.supercharger;
  const topMult = 1 + 0.025 * u.turbo + 0.03 * u.twin + 0.02 * u.supercharger + 0.01 * u.bigger;
  const gripMult = 1 + 0.04 * u.street + 0.08 * u.slick + 0.03 * u.bigger;
  const latMult = 1 + 0.03 * u.street + 0.06 * u.slick + 0.03 * u.bigger + 0.04 * u.suspension;
  const brakeMult = 1 + 0.07 * u.brakes;
  const steerRateMult = 1 + 0.04 * u.suspension;

  const nitroInstalled = u.nitrous > 0;
  const nitro = {
    installed: nitroInstalled,
    level: u.nitrous,
    // A full stage-3 bottle lasts 8 seconds; refilling takes 8 seconds. That
    // gives players a forgiving window: launch on bottle one, release SHIFT to
    // let it refill, then fire bottle two on the run up to the Smash Zone.
    capacitySeconds: 2.0 + 2.0 * u.nitrous,
    rechargeSeconds: 8,
    accelMult: 1.18 + 0.13 * u.nitrous,
    topSpeedMult: 1 + 0.04 * u.nitrous,
  };

  const maxSpeedMps = p.maxSpeedMps * topMult;
  const gears = p.gears.map((gear) => ({
    ...gear,
    upMph: gear.upMph >= 999 ? 999 : gear.upMph * topMult,
  }));

  const physics = {
    ...p,
    launchAccel: p.launchAccel * powerMult,
    maxSpeedMps,
    maxSpeedMph: p.maxSpeedMph * topMult,
    brakeDecel: p.brakeDecel * brakeMult,
    lateralGrip: p.lateralGrip * gripMult,
    maxLatAccel: p.maxLatAccel * latMult,
    steerRate: p.steerRate * steerRateMult,
    gears,
  };

  const powerHp = Math.round(car.specs.powerHp * powerMult);
  const torqueNm = Math.round(car.specs.torqueNm * powerMult);
  const topSpeedMph = Math.round(car.specs.topSpeedMph * topMult);
  const nitroTopSpeedMph = nitroInstalled
    ? Math.round(car.specs.topSpeedMph * topMult * nitro.topSpeedMult)
    : null;
  const zeroToSixty = Math.max(
    1.4,
    Math.round((car.specs.zeroToSixty * Math.pow(p.launchAccel / physics.launchAccel, 0.85)) * 10) / 10
  );

  return {
    upgrades: u,
    physics,
    nitro,
    powerMult,
    topMult,
    gripMult,
    latMult,
    brakeMult,
    stats: {
      ...car.specs,
      powerHp,
      torqueNm,
      zeroToSixty,
      topSpeedMph,
      topSpeedStockMph: car.specs.topSpeedMph,
      topSpeedNitroMph: nitroTopSpeedMph,
      weightKg: car.specs.weightKg,
    },
  };
}

/** Compact description of a part at a given stage. */
export function upgradeEffectLabel(upgradeId) {
  return UPGRADE_BY_ID.get(upgradeId)?.effect || '';
}
