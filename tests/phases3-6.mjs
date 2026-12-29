import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import {
  CAR_LIST,
  CARS,
  FASTEST_CAR_ID,
  CORE_BRANDS,
  STARTER_CAR_IDS,
  fastestStockCar,
} from '../src/vehicles/CarCatalog.js';
import { computePerformance, UPGRADE_DEFS, upgradeCost } from '../src/vehicles/Performance.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = join(ROOT, 'test-artifacts');
let PORT = 0;
let BASE_URL = '';

// Ask the OS for a free ephemeral port. Fixed "random" ranges collide with
// Windows services on some machines (we have seen svchost own 5040/5061).
async function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}
const STORAGE_KEY = 'apex-crash-save-v1';

function findChromium() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;
  try {
    const bundled = chromium.executablePath();
    if (bundled && existsSync(bundled)) return bundled;
  } catch {
    // fall through
  }
  const cache = join(process.env.LOCALAPPDATA || '', 'ms-playwright');
  if (existsSync(cache)) {
    const dirs = readdirSync(cache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse();
    for (const dir of dirs) {
      const candidate = join(cache, dir, 'chrome-win64', 'chrome.exe');
      if (existsSync(candidate)) return candidate;
    }
  }
  for (const candidate of [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not up yet
    }
    await sleep(120);
  }
  throw new Error(`Test server did not start at ${url}`);
}

function assertCatalogueInvariants() {
  assert.ok(CAR_LIST.length >= 100, `expected 100+ cars, found ${CAR_LIST.length}`);
  for (const brand of ['Toyota', 'BMW', 'Ferrari', 'Lamborghini', 'Mercedes-AMG']) {
    assert.ok(CORE_BRANDS.includes(brand), `core brand missing: ${brand}`);
    assert.ok(CAR_LIST.some((car) => car.brand === brand), `no cars for brand ${brand}`);
  }
  assert.equal(new Set(CAR_LIST.map((car) => car.id)).size, CAR_LIST.length, 'car ids must be unique');
  const ids = new Set(CAR_LIST.map((car) => car.id));
  assert.equal(ids.size, CAR_LIST.length);

  const svj = CARS[FASTEST_CAR_ID];
  assert.ok(svj, 'Aventador SVJ must exist');
  const fastest = fastestStockCar();
  assert.equal(fastest.id, FASTEST_CAR_ID, 'Aventador SVJ must be the fastest stock car');
  for (const car of CAR_LIST) {
    if (car.id === FASTEST_CAR_ID) continue;
    assert.ok(
      car.specs.topSpeedMph < svj.specs.topSpeedMph,
      `${car.id} (${car.specs.topSpeedMph}) must not match or beat SVJ top speed (${svj.specs.topSpeedMph})`
    );
    assert.ok(
      car.specs.zeroToSixty > svj.specs.zeroToSixty,
      `${car.id} (${car.specs.zeroToSixty}s) must be slower to 60 than SVJ (${svj.specs.zeroToSixty}s)`
    );
    // The SVJ is the flagship: nothing stock may be more expensive either.
    assert.ok(car.price <= svj.price, `${car.id} is priced above the SVJ`);
  }
  assert.equal(svj.specs.topSpeedMph, 217);
  assert.equal(svj.specs.zeroToSixty, 2.5);
  assert.deepEqual([...STARTER_CAR_IDS], ['bmw_m4', 'bmw_m2_racing']);

  // Fully upgraded: the SVJ is the only car whose nitrous top speed reaches 300.
  const full = Object.fromEntries(UPGRADE_DEFS.map((def) => [def.id, 3]));
  const club = CAR_LIST.filter((car) => computePerformance(car, full).stats.topSpeedNitroMph >= 300).map((car) => car.id);
  assert.deepEqual(club, [FASTEST_CAR_ID], `300 mph club should contain only the SVJ, got ${club}`);
  const svjFull = computePerformance(svj, full);
  assert.ok(svjFull.stats.topSpeedNitroMph >= 300);
  assert.ok(svjFull.stats.topSpeedMph < 300, 'SVJ needs nitrous to reach 300');
  assert.ok(svjFull.physics.maxSpeedMps > svj.physics.maxSpeedMps);
  const m4 = computePerformance(CARS.bmw_m4, {});
  assert.equal(m4.physics.launchAccel, CARS.bmw_m4.physics.launchAccel);
  assert.equal(computePerformance(CARS.bmw_m4, { turbo: 1 }).physics.maxSpeedMps > CARS.bmw_m4.physics.maxSpeedMps, true);
  assert.equal(computePerformance(CARS.bmw_m4, { turbo: 1 }).stats.powerHp > CARS.bmw_m4.specs.powerHp, true);
}

async function run() {
  mkdirSync(ARTIFACTS, { recursive: true });
  PORT = await findFreePort();
  BASE_URL = `http://127.0.0.1:${PORT}/`;
  assertCatalogueInvariants();
  console.log(`catalogue: ${CAR_LIST.length} cars, ${new Set(CAR_LIST.map((car) => car.brand)).size} brands`);

  const server = spawn(process.execPath, ['server.mjs'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1' },
    stdio: 'ignore',
  });

  let browser;
  const consoleErrors = [];
  const pageErrors = [];

  try {
    await waitForServer(BASE_URL);
    browser = await chromium.launch({
      headless: true,
      executablePath: findChromium(),
      args: ['--ignore-gpu-blocklist', '--enable-webgl'],
    });
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));

    const getState = () => page.evaluate(() => window.__APEX__.getState());
    const waitState = (state, timeout = 30000) =>
      page.waitForFunction((value) => window.__APEX__.getState().state === value, state, { timeout });
    const waitPlaying = (timeout = 30000) =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'playing' && s.mode === 'park';
        },
        null,
        { timeout }
      );
    const waitModal = (kind, timeout = 10000) =>
      page.waitForFunction(
        (value) => {
          const s = window.__APEX__.getState();
          return s.state === 'modal' && s.modalKind === value;
        },
        kind,
        { timeout }
      );
    const waitModalClosed = (timeout = 6000) =>
      page.waitForFunction(() => !window.__APEX__.ui.isModalOpen(), null, { timeout });
    const teleport = (x, z, yaw = 0) => page.evaluate(([px, pz, py]) => window.__APEX__.teleport(px, pz, py), [x, z, yaw]);
    const openZoneAt = async (x, z, yaw, zone, kind) => {
      await teleport(x, z, yaw);
      await page.waitForFunction((id) => window.__APEX__.getState().nearestZone === id, zone, { timeout: 5000 });
      await page.keyboard.press('e');
      await waitModal(kind);
      await page.waitForTimeout(350);
    };

    // ── 1. Boot, title, Start Park ──────────────────────────────────────────
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await waitState('title', 60000);
    let state = await getState();
    assert.equal(state.carId, 'bmw_m4', 'fresh save must start in the BMW M4');
    assert.equal(state.money, 2000000);
    assert.equal(state.catalogSize, CAR_LIST.length);
    assert.deepEqual([...state.ownedCars].sort(), ['bmw_m2_racing', 'bmw_m4']);
    assert.ok(state.trackLength > 1500, 'Alpine Loop must be a real circuit');
    assert.equal(await page.locator('.dealer-card').count(), 0);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-title.png') });

    await page.click('#btn-start');
    await waitPlaying(30000);
    await page.waitForTimeout(400);
    state = await getState();
    assert.equal(state.state, 'playing');
    assert.equal(state.mode, 'park');

    // Steering sanity: D / → must turn the car to screen right (yaw decreases),
    // A / ← to screen left (yaw increases); front wheels point the same way.
    const steeringProbe = async (key, turnSign) => {
      await page.evaluate(() => window.__APEX__.teleport(0, -9.2, 0));
      await page.waitForTimeout(180);
      await page.keyboard.down('KeyW');
      await page.waitForFunction(() => window.__APEX__.game.vehicle.speedMph > 15, null, { timeout: 12000 });
      const before = await page.evaluate(() => {
        const v = window.__APEX__.game.vehicle;
        return { yaw: v.yaw, speedMph: v.speedMph };
      });
      await page.keyboard.down(key);
      await page.waitForFunction(
        ({ startYaw, sign }) => {
          const yaw = window.__APEX__.game.vehicle.yaw;
          return sign > 0 ? yaw > startYaw + 0.05 : yaw < startYaw - 0.05;
        },
        { startYaw: before.yaw, sign: turnSign },
        { timeout: 8000 }
      );
      await sleep(120);
      const during = await page.evaluate(() => {
        const v = window.__APEX__.game.vehicle;
        return {
          yaw: v.yaw,
          steer: v.steer,
          wheelSteer: v.model.wheels.filter((w) => w.front).map((w) => w.pivot.rotation.y),
          speedMph: v.speedMph,
        };
      });
      await page.keyboard.up(key);
      await page.keyboard.up('KeyW');
      await page.waitForTimeout(320);
      await page.evaluate(() => window.__APEX__.teleport(0, -9.2, 0));
      await page.waitForTimeout(200);
      return { before, during };
    };
    const rightTurn = await steeringProbe('KeyD', -1);
    assert.ok(rightTurn.during.speedMph > 15, 'steering probe should be moving');
    assert.ok(
      rightTurn.during.yaw < rightTurn.before.yaw - 0.03,
      `D should decrease yaw (turn right), got ${rightTurn.before.yaw} -> ${rightTurn.during.yaw}`
    );
    assert.ok(rightTurn.during.steer > 0.05, 'D should produce a positive right-steer input');
    assert.ok(
      rightTurn.during.wheelSteer.length > 0 && rightTurn.during.wheelSteer.every((r) => r < -0.05),
      'front wheels should visually point right (negative rotation.y) for D'
    );
    const leftTurn = await steeringProbe('KeyA', 1);
    assert.ok(
      leftTurn.during.yaw > leftTurn.before.yaw + 0.03,
      `A should increase yaw (turn left), got ${leftTurn.before.yaw} -> ${leftTurn.during.yaw}`
    );
    assert.ok(leftTurn.during.steer < -0.05, 'A should produce a negative left-steer input');
    assert.ok(
      leftTurn.during.wheelSteer.length > 0 && leftTurn.during.wheelSteer.every((r) => r > 0.05),
      'front wheels should visually point left (positive rotation.y) for A'
    );
    console.log(
      `steering: D Δyaw=${(rightTurn.during.yaw - rightTurn.before.yaw).toFixed(3)} rad (wheel ${rightTurn.during.wheelSteer[0].toFixed(2)}), A Δyaw=${(leftTurn.during.yaw - leftTurn.before.yaw).toFixed(3)} rad (wheel ${leftTurn.during.wheelSteer[0].toFixed(2)})`
    );

    // ── 2. Dealership: 186 cards, filters, search, purchase ─────────────────
    await openZoneAt(23.8, 7.0, -Math.PI / 2, 'dealership', 'dealership');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Dealership'));
    assert.equal(await page.locator('.dealer-card').count(), CAR_LIST.length, 'dealership must render the full catalogue');
    assert.equal(await page.locator('[data-dealer-brand]').count(), CORE_BRANDS.length + 2);
    const initialDealerDetail = await page.locator('#dealer-detail').innerText();
    assert.ok(initialDealerDetail.includes('BMW') && initialDealerDetail.includes('M4 COMPETITION'));
    assert.ok(initialDealerDetail.includes('OWNED'));
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-dealership.png') });

    // Brand chip filter.
    await page.click('[data-dealer-brand="Toyota"]');
    await page.waitForTimeout(150);
    const toyotaCount = CAR_LIST.filter((car) => car.brand === 'Toyota').length;
    assert.equal(await page.locator('.dealer-card').count(), toyotaCount, 'Toyota chip should show only Toyotas');
    const toyotaTops = await page.locator('.dealer-card .dealer-card-top').allInnerTexts();
    assert.ok(toyotaTops.every((text) => text.startsWith('TOYOTA')), 'Toyota filter leaked another brand');
    await page.click('[data-dealer-brand="all"]');
    await page.waitForTimeout(150);
    assert.equal(await page.locator('.dealer-card').count(), CAR_LIST.length);

    // Sort by top speed: the SVJ must lead.
    await page.selectOption('#dealer-sort', 'top-desc');
    await page.waitForTimeout(200);
    assert.equal(await page.locator('.dealer-card').first().getAttribute('data-dealer-card'), FASTEST_CAR_ID);

    // Search and select the SVJ.
    await page.fill('#dealer-search', 'svj');
    await page.waitForTimeout(250);
    assert.equal(await page.locator('.dealer-card').count(), 1);
    assert.equal(await page.locator('.dealer-card').first().getAttribute('data-dealer-card'), FASTEST_CAR_ID);
    await page.locator('.dealer-card').first().click();
    await page.waitForTimeout(250);
    let detailText = await page.locator('#dealer-detail').innerText();
    assert.ok(detailText.includes('LAMBORGHINI'));
    assert.ok(detailText.includes('AVENTADOR SVJ'));
    assert.ok(detailText.includes('217'));
    assert.ok(detailText.includes('2.5'));
    assert.ok(detailText.includes('FASTEST STOCK'));
    assert.equal(await page.locator('[data-action="buy-car"]').count(), 0, 'SVJ must be unaffordable on the default $2M bank');
    assert.ok((await page.locator('#dealer-detail').innerText()).includes('NEED $150,000 MORE'));
    await page.waitForTimeout(250);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-dealership-svj.png') });

    // Grant test funds and buy through the real button.
    await page.evaluate(() => window.__APEX__.setMoney(2500000));
    await page.waitForTimeout(300);
    assert.equal(await page.locator('[data-action="buy-car"]').innerText(), 'BUY & DRIVE — $2,150,000');
    await page.locator('[data-action="buy-car"]').click();
    await page.waitForFunction(() => window.__APEX__.getState().carId === 'lamborghini_aventador_svj', null, { timeout: 30000 });
    await page.waitForTimeout(550);
    state = await getState();
    assert.equal(state.money, 350000, 'buying the SVJ must deduct exactly its price');
    assert.equal(state.carId, FASTEST_CAR_ID);
    assert.equal(state.carSource, 'procedural');
    assert.ok(state.ownedCars.includes(FASTEST_CAR_ID));
    assert.equal(state.modalKind, 'dealership', 'dealership should stay open after buying');
    assert.equal(state.maxSpeedMph, 217);
    detailText = await page.locator('#dealer-detail').innerText();
    assert.ok(detailText.includes('OWNED'));
    assert.ok(detailText.includes('YOUR CURRENT CAR'));
    assert.equal(await page.locator('[data-action="buy-car"]').count(), 0);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-dealership-bought.png') });
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitPlaying();

    // ── 3. Performance Lab: live upgrades, multi-stage, per-car ──────────────
    await openZoneAt(25.4, -23.0, -Math.PI / 2, 'lab', 'lab');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Performance'));
    assert.equal(await page.locator('.upgrade-card.upgradable').count(), UPGRADE_DEFS.length);
    const labText = await page.locator('#modal-content').textContent();
    for (const part of ['Turbo', 'Twin-turbo', 'Supercharger', 'Nitrous', 'Street tyres', 'Slick tyres', 'Bigger tyres', 'Suspension', 'Brake kit']) {
      assert.ok(labText.includes(part), `lab modal missing ${part}`);
    }
    const turboCost = upgradeCost(CARS[FASTEST_CAR_ID], 'turbo', 1);
    await page.locator('[data-action="buy-upgrade"][data-upgrade="turbo"]').click();
    await page.waitForFunction(() => window.__APEX__.getState().upgrades.turbo === 1, null, { timeout: 4000 });
    await page.waitForTimeout(300);
    state = await getState();
    assert.equal(state.money, 350000 - turboCost, 'lab purchase must deduct the part cost');
    assert.equal(state.performance.powerHp, 797);
    assert.equal(state.performance.topSpeedMph, 222);
    const turboCard = page.locator('.upgrade-card.upgradable').first();
    assert.ok((await turboCard.textContent()).includes('STAGE 1 / 3'));

    // Fully tune via the debug API (the UI refresh path is the same as clicking).
    await page.evaluate(() => window.__APEX__.setMoney(4000000));
    await page.evaluate(() => {
      const all = ['turbo', 'twin', 'supercharger', 'nitrous', 'street', 'slick', 'bigger', 'suspension', 'brakes'];
      for (const id of all) window.__APEX__.setUpgrade('lamborghini_aventador_svj', id, 3);
    });
    await page.waitForTimeout(500);
    state = await getState();
    assert.equal(state.money, 4000000);
    assert.equal(state.performance.powerHp, 1135);
    assert.equal(state.performance.topSpeedMph, 272);
    assert.equal(state.performance.topSpeedNitroMph, 305);
    assert.equal(state.performance.zeroToSixty, 1.8);
    assert.deepEqual(
      state.upgrades,
      { turbo: 3, twin: 3, supercharger: 3, nitrous: 3, street: 3, slick: 3, bigger: 3, suspension: 3, brakes: 3 }
    );
    assert.equal(await page.locator('.upgrade-card.upgradable .upgrade-buy.is-max').count(), UPGRADE_DEFS.length);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-lab.png') });
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitPlaying();

    // ── 4. Race gate + full 2.2 km Top Speed Run to the real 300 mph crash ───
    await openZoneAt(0, 37.7, 0, 'race', 'race');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Circuit'));
    assert.ok((await page.locator('.race-eligibility').textContent()).includes('300 MPH CLUB · READY'));
    assert.equal(await page.locator('[data-action="start-race"]').count(), 1);
    assert.equal(await page.locator('[data-action="start-speed-run"]').count(), 1);
    await page.waitForTimeout(300);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-race-gate.png') });

    await page.locator('[data-action="start-speed-run"]').click();
    await page.waitForFunction(() => window.__APEX__.getState().mode === 'speed', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'countdown', null, { timeout: 5000 });
    assert.equal((await getState()).state, 'playing');
    await page.waitForTimeout(500);
    assert.equal(await page.locator('#race-hud').isVisible(), true);
    assert.ok((await page.locator('#hud-location').textContent()).includes('Apex Speedway'));
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-speed-countdown.png') });

    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await page.keyboard.down('KeyW');
    let shiftDown = false;
    const speedStart = Date.now();
    let crash = null;
    while (Date.now() - speedStart < 55000) {
      const s = await page.evaluate(() => {
        const g = window.__APEX__.getState();
        return {
          speed: g.speedMph,
          fuel: g.nitroFuel,
          active: g.nitroActive,
          phase: g.racePhase,
          crash: g.crashActive,
          modal: g.modalKind,
          x: g.pos.x,
        };
      });
      if (s.crash) {
        crash = s;
        break;
      }
      if (s.modal) {
        crash = { ...s, modal: s.modal };
        break;
      }
      if (!shiftDown && s.fuel > 0.93 && s.speed > 20) {
        await page.keyboard.down('ShiftLeft');
        shiftDown = true;
      } else if (shiftDown && (!s.active || s.fuel < 0.02)) {
        await page.keyboard.up('ShiftLeft');
        shiftDown = false;
      }
      await sleep(85);
    }
    if (shiftDown) await page.keyboard.up('ShiftLeft');
    await page.keyboard.up('KeyW');
    const runSeconds = (Date.now() - speedStart) / 1000;
    assert.ok(crash, 'the full speed run should end at the Smash Zone');
    assert.equal(crash.modal, null, `the full speed run should crash, not show ${crash.modal}`);
    assert.equal(crash.crash, true, 'reaching the wall above 300 mph must trigger the crash');
    console.log(`full speed run: crash after ${runSeconds.toFixed(1)} s, best ${ (await getState()).topSpeedRunBest.toFixed(1) } mph`);

    await page.waitForTimeout(700);
    state = await getState();
    assert.equal(state.crashActive, true);
    assert.ok(state.crashDebris >= 10, 'crash should spawn debris');
    assert.ok(state.crashParticles > 15, 'crash should spawn fire/smoke/sparks');
    assert.ok(state.crashSpeedMph >= 300, `crash report speed ${state.crashSpeedMph} must be 300+`);
    assert.ok(state.topSpeedRunBest >= 300, 'best speed should record the 300+ run');
    assert.ok((await page.locator('#crash-overlay').isVisible()) === true, 'crash cinematic overlay should be visible');
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-crash-cinematic.png') });

    await waitModal('crash', 10000);
    await page.waitForTimeout(350);
    assert.ok((await page.locator('#modal-title').textContent()).includes('Engine'));
    assert.ok((await page.locator('#modal-kicker').textContent()).includes('300 MPH CLUB'));
    const repairButton = page.locator('[data-action="repair-return"]');
    assert.equal(await repairButton.isVisible(), true, 'repair CTA must be visible without scrolling');
    assert.ok((await repairButton.innerText()).includes('PAY'));
    const crashInfo = await page.evaluate(() => {
      const g = window.__APEX__.game;
      const r = g.crashSystem.report;
      return { repairCost: r.repairCost, speedMph: r.speedMph, moneyBefore: g.save.data.money, paid: Math.min(g.save.data.money, r.repairCost) };
    });
    assert.ok(crashInfo.repairCost > 2500, 'repair bill should be meaningful');
    assert.equal(await page.locator('body').evaluate((el) => el.scrollHeight >= window.innerHeight), true);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-crash-report.png') });

    await repairButton.click();
    await waitPlaying(10000);
    await page.waitForTimeout(600);
    state = await getState();
    assert.equal(state.state, 'playing');
    assert.equal(state.mode, 'park');
    assert.equal(state.crashActive, false);
    assert.equal(state.crashReportOpen, false);
    assert.equal(state.modalKind, null);
    assert.equal(state.money, crashInfo.moneyBefore - crashInfo.paid, 'repair must be charged exactly once');
    assert.equal(state.crashes, 1);
    assert.equal(state.repairTotal, crashInfo.paid);
    assert.equal(state.carId, FASTEST_CAR_ID);
    assert.ok(Math.hypot(state.pos.x, state.pos.z - -9.2) < 2, 'car should be back at the Start Park spawn');
    assert.equal(state.crashDebris, 0);
    assert.equal(state.crashParticles, 0);
    const repaired = await page.evaluate(() => {
      const c = window.__APEX__.game.carModel.chassis;
      return { scaleX: c.scale.x, rotX: c.rotation.x };
    });
    assert.ok(Math.abs(repaired.scaleX - 1) < 0.02, 'chassis deformation must be restored after repair');
    assert.ok(Math.abs(repaired.rotX) < 0.02, 'chassis rotation must be restored after repair');
    assert.ok(state.topSpeedRunBest >= 300);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-park-after-repair.png') });

    // ── 5. Below-300 wall: no crash, speed slip modal, run again, pause exit ─
    const moneyBeforeWall = state.money;
    const bestBeforeWall = state.topSpeedRunBest;
    await page.evaluate(() => window.__APEX__.startSpeedRun());
    await page.waitForFunction(() => window.__APEX__.getState().mode === 'speed', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'countdown', null, { timeout: 5000 });
    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await page.keyboard.down('KeyW');
    await sleep(700);
    await page.evaluate(() => {
      const g = window.__APEX__.game;
      const v = g.vehicle;
      const z = g.raceScene.speed.z;
      const wall = g.raceScene.speed.endWallX;
      v.pos.set(wall - 42, z);
      v.yaw = Math.PI / 2;
      v.velocity.set(58, 0);
      v.vF = 58;
      v.place();
      g.cameraRig.chaseYaw = v.yaw;
      g.cameraRig.snapDrive();
    });
    await page.waitForFunction(
      () => ['speed-result', 'crash'].includes(window.__APEX__.getState().modalKind),
      null,
      { timeout: 6000 }
    );
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(350);
    state = await getState();
    assert.equal(state.modalKind, 'speed-result', 'the wall below 300 mph should show the speed slip, not the crash report');
    assert.equal(state.crashActive, false);
    assert.equal(state.money, moneyBeforeWall, 'a below-300 wall hit must not charge a repair bill');
    assert.equal(state.topSpeedRunBest, bestBeforeWall, 'the below-300 run must not overwrite the 300+ best');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Run'));
    assert.equal(await page.locator('[data-action="run-again"]').count(), 1);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-speed-result.png') });

    await page.locator('[data-action="run-again"]').click();
    await waitModalClosed();
    await page.waitForFunction(() => window.__APEX__.getState().mode === 'speed', null, { timeout: 5000 });
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'countdown', null, { timeout: 5000 });
    await page.keyboard.press('Escape');
    await waitModal('pause');
    assert.ok((await page.locator('.pause-stats').textContent()).includes('Apex Speedway'));
    assert.equal(await page.locator('[data-action="exit-session"]').count(), 1);
    await page.locator('[data-action="exit-session"]').click();
    await waitPlaying(8000);
    await page.waitForTimeout(350);
    state = await getState();
    assert.equal(state.mode, 'park');
    assert.equal(state.money, moneyBeforeWall);

    // ── 6. Alpine Loop race: 7 AI, launch, pause/resume, finish, payout ──────
    await openZoneAt(0, 37.7, 0, 'race', 'race');
    await page.locator('[data-action="start-race"]').click();
    await page.waitForFunction(() => window.__APEX__.getState().mode === 'race', null, { timeout: 10000 });
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'countdown', null, { timeout: 5000 });
    await page.waitForTimeout(450);
    state = await getState();
    assert.equal(state.raceCount, 7, 'the Alpine Loop grid must have 7 AI drivers');
    assert.ok((await page.locator('#hud-location').textContent()).includes('Alpine Loop'));
    assert.equal(await page.locator('#race-hud').isVisible(), true);
    assert.equal(await page.locator('.minimap-panel').isVisible(), true);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-race-countdown.png') });

    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.raceTime > 2.2 && s.speedMph > 35;
      },
      null,
      { timeout: 15000 }
    );
    await page.keyboard.up('KeyW');
    state = await getState();
    assert.ok(state.speedMph > 30, `race launch should accelerate cleanly, got ${state.speedMph} mph`);
    assert.ok(state.raceTime > 2);
    assert.ok(state.racePosition >= 1 && state.racePosition <= 8);
    assert.ok(state.raceLapsCrossed >= 0);
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-race-driving.png') });

    // Pause and resume: timers freeze and the car keeps its speed.
    await page.keyboard.press('Escape');
    await waitModal('pause');
    state = await getState();
    assert.equal(state.mode, 'race');
    assert.ok((await page.locator('.pause-stats').textContent()).includes('Alpine Loop'));
    assert.ok((await page.locator('[data-action="reset-car"]').innerText()).toLowerCase().includes('restart race'));
    assert.equal(await page.locator('[data-action="exit-session"]').count(), 1);
    const pausedTime = (await getState()).raceTime;
    await sleep(500);
    assert.equal((await getState()).raceTime, pausedTime, 'race clock must not advance while paused');
    await page.locator('[data-action="resume"]').click();
    await waitModalClosed();
    await page.waitForFunction(() => window.__APEX__.getState().state === 'playing', null, { timeout: 5000 });
    assert.equal((await getState()).mode, 'race');

    // Real finish-line crossing with all checkpoints collected.
    await page.evaluate(() => {
      const g = window.__APEX__.game;
      const rm = g.raceManager;
      const v = g.vehicle;
      const t = g.raceScene.track;
      const s = t.length - 16;
      const p = t.pointAt(s, 0);
      rm.player.lapsCrossed = 3;
      rm.player.checkpoints = 0x7f;
      rm.player.lastLapStart = rm.raceTime - 51.23;
      rm.player.lapTimes = [52.4, 51.8];
      rm.player.bestLap = 51.8;
      rm.player.collisions = 0;
      rm.player.contactCooldown = 0;
      rm.player.prevS = s;
      rm.player.s = s;
      v.pos.set(p.x, p.z);
      v.yaw = p.yaw;
      v.velocity.set(p.tx * 48, p.tz * 48);
      v.vF = 48;
      v.vR = 0;
      v.steer = 0;
      v.place();
      g.cameraRig.chaseYaw = v.yaw;
      g.cameraRig.snapDrive();
    });
    await waitModal('race-result', 6000);
    await page.waitForTimeout(350);
    state = await getState();
    assert.equal(state.modalKind, 'race-result');
    assert.equal(state.racePosition, 1, 'crossing the line with all checkpoints should classify P1 here');
    assert.equal(state.racesCompleted, 1);
    assert.equal(state.racesWon, 1);
    assert.equal(state.money, moneyBeforeWall + 500000 + 50000, 'P1 purse plus clean-race bonus must be paid');
    assert.ok(state.bestLap >= 51 && state.bestLap < 53, 'lap time should be recorded from the crossing');
    assert.ok(state.bestLapAlpine >= 51 && state.bestLapAlpine < 53, 'best lap must be stored in the save');
    assert.ok((await page.locator('#modal-title').textContent()).includes('P1'));
    assert.equal(await page.locator('.standings-row').count(), 8);
    assert.ok((await page.locator('.standings-row.is-player').innerText()).includes('AVENTADOR SVJ'));
    assert.ok((await page.locator('#modal-content').textContent()).includes('500,000'));
    assert.ok((await page.locator('#modal-content').textContent()).includes('CLEAN RACE'));
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-race-result.png') });

    const moneyAfterRace = state.money;
    await page.locator('[data-action="race-again"]').click();
    await waitModalClosed();
    await page.waitForFunction(() => window.__APEX__.getState().mode === 'race', null, { timeout: 5000 });
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'countdown', null, { timeout: 5000 });
    state = await getState();
    assert.equal(state.money, moneyAfterRace, 'Race again must not pay the prize twice');
    assert.equal(state.raceLapsCrossed, 0);
    assert.equal(state.raceCount, 7);

    await page.keyboard.press('Escape');
    await waitModal('pause');
    await page.locator('[data-action="exit-session"]').click();
    await waitPlaying(8000);
    await page.waitForTimeout(350);
    state = await getState();
    assert.equal(state.mode, 'park');

    // ── 7. Reload: owned cars, upgrades, bank, records and active car persist ─
    const beforeReload = await getState();
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-park-final.png') });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await waitState('title', 60000);
    await page.waitForTimeout(500);
    state = await getState();
    assert.equal(state.hasSave, true);
    assert.equal(state.carId, FASTEST_CAR_ID);
    assert.equal(state.money, beforeReload.money);
    assert.deepEqual([...state.ownedCars].sort(), [...beforeReload.ownedCars].sort());
    assert.deepEqual(state.upgrades, beforeReload.upgrades);
    assert.equal(state.performance.topSpeedNitroMph, 305);
    assert.equal(state.topSpeedRunBest, beforeReload.topSpeedRunBest);
    assert.equal(state.racesCompleted, 1);
    assert.equal(state.racesWon, 1);
    assert.equal(state.crashes, 1);
    assert.equal(state.repairTotal, beforeReload.repairTotal);
    assert.equal(state.bestLapAlpine, beforeReload.bestLapAlpine);
    const titleSaveText = await page.locator('#title-save-text').textContent();
    assert.ok(titleSaveText.includes('SAVE FOUND'));
    assert.ok(titleSaveText.includes('3 CARS'));
    assert.ok((await page.locator('#hero-specs').textContent()).includes('LAMBORGHINI AVENTADOR SVJ'));
    await page.screenshot({ path: join(ARTIFACTS, 'phase36-title-svj-reload.png') });

    // Title garage shows the owned garage (3 cars), not the whole catalogue.
    await page.click('#btn-title-garage');
    await waitModal('garage');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.car-card').count(), 3, 'title garage should list only owned cars');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Aventador SVJ'));
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitState('title');
    assert.equal(await page.locator('#modal-layer').getAttribute('aria-hidden'), 'true');

    // ── 8. Save migration v1 → v2 ────────────────────────────────────────────
    const v1 = {
      version: 1,
      money: 123456,
      carId: 'bmw_m4',
      paint: 'torontoRed',
      paints: { bmw_m4: 'torontoRed' },
      cameraMode: 'close',
      soundOn: false,
      quality: 'performance',
      visited: ['garage', 'lab'],
      bestSpeedMph: 222,
      distanceM: 500,
      createdAt: '2025-01-01T00:00:00.000Z',
      savedAt: '2025-01-02T00:00:00.000Z',
    };
    // The old page writes its save on pagehide/reload, so inject the v1 fixture
    // into a separate browser context before the app boots.
    await context.close();
    const legacyContext = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    await legacyContext.addInitScript(
      ([key, value]) => {
        try {
          window.localStorage.setItem(key, JSON.stringify(value));
        } catch {
          // storage unavailable — the test will fail on the migration checks
        }
      },
      [STORAGE_KEY, v1]
    );
    const legacyPage = await legacyContext.newPage();
    legacyPage.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    legacyPage.on('pageerror', (error) => pageErrors.push(error.stack || error.message));
    await legacyPage.goto(BASE_URL, { waitUntil: 'load' });
    await legacyPage.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await legacyPage.waitForFunction(() => window.__APEX__.getState().state === 'title', null, { timeout: 60000 });
    await legacyPage.waitForTimeout(450);

    const migrated = await legacyPage.evaluate(() => window.__APEX__.game.save.data);
    assert.equal(migrated.version, 2, 'v1 save must be migrated to v2');
    assert.equal(migrated.money, 2000000, 'legacy saves should top up to the new default bank');
    assert.equal(migrated.starterGrant, 2);
    assert.deepEqual([...migrated.ownedCars].sort(), ['bmw_m2_racing', 'bmw_m4']);
    assert.deepEqual(migrated.upgrades, {});
    assert.deepEqual([...migrated.visited].sort(), ['garage', 'lab']);
    assert.equal(migrated.racesCompleted, 0);
    assert.equal(migrated.racesWon, 0);
    assert.equal(migrated.topSpeedRunBest, 0);
    assert.equal(migrated.crashes, 0);
    assert.equal(migrated.paint, 'torontoRed');
    assert.equal(migrated.cameraMode, 'close');
    assert.equal(migrated.soundOn, false);
    assert.equal(migrated.quality, 'performance');
    assert.equal(migrated.bestSpeedMph, 222);
    assert.equal(migrated.distanceM, 500);

    let legacyState = await legacyPage.evaluate(() => window.__APEX__.getState());
    assert.equal(legacyState.carId, 'bmw_m4');
    assert.equal(legacyState.paint, 'torontoRed');
    assert.equal(legacyState.money, 2000000);
    assert.ok((await legacyPage.locator('#title-save-text').textContent()).includes('2 CARS'));
    assert.ok((await legacyPage.locator('#title-save-text').textContent()).includes('2 / 4 LANDMARKS'));
    await legacyPage.screenshot({ path: join(ARTIFACTS, 'phase36-title-migrated-v1.png') });

    await legacyPage.click('#btn-start');
    await legacyPage.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.state === 'playing' && s.mode === 'park';
      },
      null,
      { timeout: 30000 }
    );
    legacyState = await legacyPage.evaluate(() => window.__APEX__.getState());
    assert.equal(legacyState.carId, 'bmw_m4');
    assert.equal(legacyState.paint, 'torontoRed');
    assert.equal(legacyState.money, 2000000);
    const paintHex = await legacyPage.evaluate(() => window.__APEX__.game.carModel.paintMaterial.color.getHexString());
    assert.equal(paintHex, '8e161a', 'migrated Toronto Red paint must be applied to the M4');

    // The migrated save is written back as v2 once Start Park starts.
    const persistedVersion = await legacyPage.evaluate(() => JSON.parse(window.localStorage.getItem('apex-crash-save-v1')).version);
    assert.equal(persistedVersion, 2, 'migrated save should be written back as v2');

    await legacyPage.waitForTimeout(250);
    await legacyPage.screenshot({ path: join(ARTIFACTS, 'phase36-final.png') });

    // ── 9. Error checks ─────────────────────────────────────────────────────
    if (pageErrors.length || consoleErrors.length) {
      console.error('pageErrors:', pageErrors);
      console.error('consoleErrors:', consoleErrors);
    }
    assert.equal(pageErrors.length, 0, `uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(' | ')}`);

    console.log('\nAPEX CRASH Phase 3–6 test passed.');
    console.log(
      `Checked: ${CAR_LIST.length}-car catalogue, SVJ invariants, dealership filters/search/buying, lab upgrades with live physics, full 2.2 km 300 mph run, crash cinematic + repair, below-300 wall, speed result/run again, Alpine Loop AI grid/launch/pause/finish/payout/race again, reload persistence, title garage filtering and v1→v2 save migration.`
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

run().catch((error) => {
  console.error('\nPHASE 3–6 TEST FAILED');
  console.error(error);
  process.exitCode = 1;
});
