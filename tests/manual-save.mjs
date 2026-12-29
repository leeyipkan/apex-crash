import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = join(ROOT, 'test-artifacts');
const SAVE_KEY = 'apex-crash-save-v1';
const MANUAL_KEY = 'apex-crash-manual-save-v1';

let PORT = 0;
let BASE_URL = '';

async function findFreePort() {
  return new Promise((resolvePort, reject) => {
    const probe = createServer();
    probe.unref();
    probe.on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      probe.close(() => resolvePort(port));
    });
  });
}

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
    for (const dir of readdirSync(cache)
      .filter((name) => name.startsWith('chromium-'))
      .sort()
      .reverse()) {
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

const sleep = (ms) => new Promise((resolvePromise) => setTimeout(resolvePromise, ms));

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

async function run() {
  mkdirSync(ARTIFACTS, { recursive: true });
  PORT = await findFreePort();
  BASE_URL = `http://127.0.0.1:${PORT}/`;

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
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));

    const getState = () => page.evaluate(() => window.__APEX__.getState());
    const waitTitle = () =>
      page.waitForFunction(() => window.__APEX__.getState().state === 'title', null, { timeout: 60000 });
    const waitPlaying = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'playing' && s.mode === 'park' && !window.__APEX__.ui.isModalOpen();
        },
        null,
        { timeout: 30000 }
      );
    const waitPaused = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'modal' && s.modalKind === 'pause';
        },
        null,
        { timeout: 8000 }
      );
    const openPause = async () => {
      await page.keyboard.press('Escape');
      await waitPaused();
      await sleep(520);
    };
    const waitSavedStatus = (expected) =>
      page.waitForFunction(
        (needle) =>
          (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes(needle),
        expected,
        { timeout: 5000 }
      );
    const readSlot = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }, MANUAL_KEY);
    const readPrimary = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }, SAVE_KEY);
    const near = (a, b, tolerance = 0.12) => Math.hypot(a.x - b.x, a.z - b.z) < tolerance && Math.abs(a.yaw - b.yaw) < 0.08;

    // ── 1. Boot, enter Start Park, drive, then open the Esc pause menu ───────
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await waitTitle();
    await page.click('#btn-start');
    await waitPlaying();
    await sleep(550);

    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.__APEX__.game.vehicle.speedMph > 15, null, { timeout: 12000 });
    await sleep(150);
    await page.keyboard.up('KeyW');
    await sleep(250);
    const driven = await getState();
    assert.ok(driven.pos.z > -8.2, 'car should have moved before testing manual save');

    await openPause();
    const baseline = await getState();
    assert.equal(baseline.state, 'modal');
    assert.equal(baseline.modalKind, 'pause');
    assert.equal(baseline.mode, 'park');
    assert.equal(baseline.money, 2000000);
    assert.equal(await page.locator('[data-action="save-game"]').count(), 1);
    assert.equal(await page.locator('[data-action="load-game"]').count(), 1);
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), true, 'Load should be disabled before any manual save');
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('NO MANUAL SAVE YET'));
    assert.equal(await page.evaluate((key) => window.localStorage.getItem(key), MANUAL_KEY), null);
    const savedPos = { x: baseline.pos.x, z: baseline.pos.z, yaw: baseline.yaw };
    await page.screenshot({ path: join(ARTIFACTS, 'save-pause-empty.png') });

    // ── 2. Save game from the pause menu ─────────────────────────────────────
    await page.locator('[data-action="save-game"]').click();
    await waitSavedStatus('SAVED JUST NOW');
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false, 'Load should enable after saving');
    const savedLabel = await page.locator('#pause-save-status').textContent();
    assert.ok(savedLabel.toUpperCase().includes('SAVED JUST NOW'), savedLabel);
    const firstSlot = await readSlot();
    assert.ok(firstSlot, 'manual slot should exist in localStorage');
    assert.equal(firstSlot.version, 2);
    assert.equal(firstSlot.data.version, 2);
    assert.equal(firstSlot.data.money, 2000000);
    assert.equal(firstSlot.data.carId, 'bmw_m4');
    assert.ok(firstSlot.savedAt);
    assert.ok(firstSlot.position, 'manual slot should include the Start Park position');
    assert.ok(Math.hypot(firstSlot.position.x - savedPos.x, firstSlot.position.z - savedPos.z) < 0.05);
    assert.ok(Math.abs(firstSlot.position.yaw - savedPos.yaw) < 0.02);
    const primaryAfterSave = await readPrimary();
    assert.equal(primaryAfterSave.version, 2);
    assert.equal(primaryAfterSave.carId, 'bmw_m4');
    assert.equal((await getState()).manualSaveSavedAt, firstSlot.savedAt);
    await page.screenshot({ path: join(ARTIFACTS, 'save-pause-saved.png') });

    // ── 3. Resume and change the live timeline ───────────────────────────────
    await page.locator('[data-action="resume"]').click();
    await waitPlaying();
    await page.evaluate(() => {
      const a = window.__APEX__;
      a.setMoney(999999);
      a.grantCar('toyota_gr86');
      a.setUpgrade('toyota_gr86', 'turbo', 2);
    });
    await page.evaluate(() => window.__APEX__.selectCar('toyota_gr86'));
    await page.waitForFunction(() => window.__APEX__.getState().carId === 'toyota_gr86', null, { timeout: 15000 });
    await sleep(250);
    await page.evaluate(() => {
      const a = window.__APEX__;
      a.setPaint('portimaoBlue');
      a.teleport(12, 22, 0.5);
    });
    await sleep(350);
    const altered = await getState();
    assert.equal(altered.carId, 'toyota_gr86');
    assert.equal(altered.money, 999999);
    assert.equal(altered.paint, 'portimaoBlue');
    assert.ok(altered.ownedCars.includes('toyota_gr86'));
    assert.equal(altered.upgrades.turbo, 2);
    // Opening pause (and its autosave) must not have overwritten the manual slot.
    const slotBeforeLoad = await readSlot();
    assert.equal(slotBeforeLoad.data.carId, 'bmw_m4');
    assert.equal(slotBeforeLoad.data.money, 2000000);
    assert.equal(slotBeforeLoad.data.paint, 'isleOfManGreen');
    assert.equal(slotBeforeLoad.savedAt, firstSlot.savedAt);

    // ── 4. Load game from pause: profile, car, upgrades, paint and position ──
    await openPause();
    assert.ok((await page.locator('.pause-stats').innerText()).includes('999,999'));
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false);
    await page.screenshot({ path: join(ARTIFACTS, 'save-pause-before-load.png') });
    await page.locator('[data-action="load-game"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return (
          s.carId === 'bmw_m4' &&
          s.money === 2000000 &&
          s.upgrades.turbo === 0 &&
          s.paint === 'isleOfManGreen' &&
          s.modalKind === 'pause' &&
          (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('LOADED MANUAL SAVE')
        );
      },
      null,
      { timeout: 15000 }
    );
    await sleep(450);
    const loaded = await getState();
    assert.equal(loaded.state, 'modal');
    assert.equal(loaded.modalKind, 'pause');
    assert.equal(loaded.mode, 'park');
    assert.equal(loaded.carId, 'bmw_m4');
    assert.equal(loaded.money, 2000000);
    assert.equal(loaded.paint, 'isleOfManGreen');
    assert.deepEqual([...loaded.ownedCars].sort(), ['bmw_m2_racing', 'bmw_m4']);
    assert.deepEqual(loaded.upgrades, {
      turbo: 0,
      twin: 0,
      supercharger: 0,
      nitrous: 0,
      street: 0,
      slick: 0,
      bigger: 0,
      suspension: 0,
      brakes: 0,
    });
    assert.ok(near({ x: loaded.pos.x, z: loaded.pos.z, yaw: loaded.yaw }, savedPos), `position should restore to ${savedPos.x},${savedPos.z}; got ${loaded.pos.x},${loaded.pos.z}`);
    assert.equal(loaded.maxSpeedMph, 180);
    assert.ok(Math.abs(loaded.performance.zeroToSixty - 3.9) < 0.051);
    const launchAccel = await page.evaluate(() => window.__APEX__.game.vehicle.physics.launchAccel);
    assert.ok(Math.abs(launchAccel - 8.6) < 0.05, 'loading an untuned slot must remove the Toyota/turbo upgrades from the vehicle');
    const m4Hex = await page.evaluate(() => window.__APEX__.game.carModel.paintMaterial.color.getHexString());
    assert.equal(m4Hex, '0c4b30', 'M4 paint should be restored to Isle of Man Green');
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false);
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('LOADED MANUAL SAVE'));
    assert.ok((await page.locator('.pause-stats').innerText()).includes('$2,000,000'));
    const primaryAfterLoad = await readPrimary();
    assert.equal(primaryAfterLoad.carId, 'bmw_m4');
    assert.equal(primaryAfterLoad.money, 2000000);
    assert.deepEqual([...primaryAfterLoad.ownedCars].sort(), ['bmw_m2_racing', 'bmw_m4']);
    assert.equal(primaryAfterLoad.paint, 'isleOfManGreen');
    assert.equal(await page.evaluate((key) => JSON.parse(window.localStorage.getItem(key)).savedAt, MANUAL_KEY), firstSlot.savedAt);
    await page.screenshot({ path: join(ARTIFACTS, 'save-loaded-m4.png') });

    // Resume and confirm the restored car is drivable.
    await page.locator('[data-action="resume"]').click();
    await waitPlaying();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(() => window.__APEX__.game.vehicle.speedMph > 10, null, { timeout: 12000 });
    await page.keyboard.up('KeyW');
    await sleep(200);
    const drivenAfterLoad = await getState();
    assert.ok(drivenAfterLoad.speedMph > 5, 'restored M4 should drive after loading');
    assert.ok(drivenAfterLoad.pos.z > loaded.pos.z + 0.8, 'car should move forward after loading');
    await sleep(250);

    // ── 5. Second snapshot with a different car, then load it after switching ─
    await page.evaluate(() => {
      const a = window.__APEX__;
      a.grantCar('toyota_gr86');
      a.selectCar('toyota_gr86');
    });
    await page.waitForFunction(() => window.__APEX__.getState().carId === 'toyota_gr86', null, { timeout: 15000 });
    await sleep(250);
    await page.evaluate(() => {
      const a = window.__APEX__;
      a.setMoney(424242);
      a.setUpgrade('toyota_gr86', 'nitrous', 2);
      a.setPaint('saoPauloYellow');
      a.teleport(8, -4, 0.4);
    });
    await sleep(350);
    await openPause();
    const grPause = await getState();
    const grSavedPos = { x: grPause.pos.x, z: grPause.pos.z, yaw: grPause.yaw };
    await page.locator('[data-action="save-game"]').click();
    await waitSavedStatus('SAVED JUST NOW');
    await sleep(150);
    const secondSlot = await readSlot();
    assert.equal(secondSlot.data.carId, 'toyota_gr86');
    assert.equal(secondSlot.data.money, 424242);
    assert.equal(secondSlot.data.paint, 'saoPauloYellow');
    assert.equal(secondSlot.data.upgrades.toyota_gr86.nitrous, 2);
    assert.ok(secondSlot.position);

    await page.locator('[data-action="resume"]').click();
    await waitPlaying();
    await page.evaluate(() => window.__APEX__.selectCar('bmw_m4'));
    await page.waitForFunction(() => window.__APEX__.getState().carId === 'bmw_m4', null, { timeout: 15000 });
    await sleep(250);
    await page.evaluate(() => {
      window.__APEX__.setMoney(5555);
      window.__APEX__.teleport(-5, -1, 0);
    });
    await sleep(300);
    await openPause();
    assert.ok((await page.locator('.pause-stats').innerText()).includes('5,555'));
    await page.locator('[data-action="load-game"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return (
          s.carId === 'toyota_gr86' &&
          s.money === 424242 &&
          s.upgrades.nitrous === 2 &&
          s.upgrades.turbo === 0 &&
          s.paint === 'saoPauloYellow' &&
          s.modalKind === 'pause' &&
          (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('LOADED MANUAL SAVE')
        );
      },
      null,
      { timeout: 15000 }
    );
    await sleep(550);
    const loadedGr = await getState();
    assert.equal(loadedGr.state, 'modal');
    assert.equal(loadedGr.modalKind, 'pause');
    assert.equal(loadedGr.carId, 'toyota_gr86');
    assert.equal(loadedGr.carSource, 'procedural');
    assert.equal(loadedGr.money, 424242);
    assert.equal(loadedGr.paint, 'saoPauloYellow');
    assert.equal(loadedGr.upgrades.nitrous, 2);
    assert.equal(loadedGr.upgrades.turbo, 0);
    assert.deepEqual([...loadedGr.ownedCars].sort(), ['bmw_m2_racing', 'bmw_m4', 'toyota_gr86']);
    assert.ok(near({ x: loadedGr.pos.x, z: loadedGr.pos.z, yaw: loadedGr.yaw }, grSavedPos), `GR86 position should restore; saved ${JSON.stringify(grSavedPos)}, got ${JSON.stringify({ x: loadedGr.pos.x, z: loadedGr.pos.z, yaw: loadedGr.yaw })}, slot ${JSON.stringify(secondSlot.position)}`);
    const grPhysics = await page.evaluate(() => {
      const v = window.__APEX__.game.vehicle;
      return { nitroInstalled: v.nitro.installed, nitroLevel: v.nitro.level, color: window.__APEX__.game.carModel.paintMaterial.color.getHexString() };
    });
    assert.equal(grPhysics.nitroInstalled, true, 'loaded nitrous must be fitted to the vehicle');
    assert.equal(grPhysics.nitroLevel, 2);
    assert.equal(grPhysics.color, 'c9ae11', 'GR86 paint should be restored to São Paulo Yellow');
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('LOADED MANUAL SAVE'));
    const primaryAfterGr = await readPrimary();
    assert.equal(primaryAfterGr.carId, 'toyota_gr86');
    assert.equal(primaryAfterGr.money, 424242);
    await page.screenshot({ path: join(ARTIFACTS, 'save-loaded-gr86.png') });

    // ── 6. Session pause exposes the same manual controls (deep-tested in manual-race-save.mjs) ──
    await page.locator('[data-action="resume"]').click();
    await waitPlaying();
    await page.evaluate(() => window.__APEX__.startSpeedRun());
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.mode === 'speed' && s.racePhase === 'countdown';
      },
      null,
      { timeout: 10000 }
    );
    await sleep(250);
    await openPause();
    assert.equal(await page.locator('[data-action="save-game"]').count(), 1, 'session pause should expose Save game');
    assert.equal(await page.locator('[data-action="load-game"]').count(), 1, 'session pause should expose Load game');
    assert.ok((await page.locator('.pause-save').innerText()).toLowerCase().includes('resumable snapshot'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-pause-session.png') });
    await page.locator('[data-action="exit-session"]').click();
    await waitPlaying();
    await sleep(250);

    // ── 7. Manual slot survives a page reload ────────────────────────────────
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await waitTitle();
    await sleep(450);
    const titleState = await getState();
    assert.equal(titleState.state, 'title');
    assert.equal(titleState.manualSaveSavedAt, secondSlot.savedAt, 'manual slot timestamp should survive reload');
    assert.equal((await readSlot()).data.carId, 'toyota_gr86');

    await page.click('#btn-start');
    await waitPlaying();
    await sleep(250);
    await openPause();
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false, 'Load should be available after reload');
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('MANUAL SAVE'));
    await page.locator('[data-action="load-game"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return (
          s.carId === 'toyota_gr86' &&
          s.money === 424242 &&
          s.upgrades.nitrous === 2 &&
          s.modalKind === 'pause' &&
          (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('LOADED MANUAL SAVE')
        );
      },
      null,
      { timeout: 15000 }
    );
    await sleep(550);
    const reloadedLoad = await getState();
    assert.ok(near({ x: reloadedLoad.pos.x, z: reloadedLoad.pos.z, yaw: reloadedLoad.yaw }, grSavedPos), 'position should restore from the persisted manual slot');
    assert.equal(reloadedLoad.state, 'modal');
    assert.equal(reloadedLoad.modalKind, 'pause');
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('LOADED MANUAL SAVE'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-reloaded-loaded.png') });

    // Esc closes the pause modal and resumes Start Park driving.
    await page.keyboard.press('Escape');
    await waitPlaying();
    assert.equal((await getState()).state, 'playing');

    if (pageErrors.length || consoleErrors.length) {
      console.error('pageErrors:', pageErrors);
      console.error('consoleErrors:', consoleErrors);
    }
    assert.equal(pageErrors.length, 0, `uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(' | ')}`);

    console.log('\nAPEX CRASH manual save/load test passed.');
    console.log(
      'Checked: Esc pause Save/Load controls, empty-slot state, manual snapshot creation, career/car/paint/upgrades/position restore, second-car load, autosave independence, session controls, reload persistence and returning to driving.'
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

run().catch((error) => {
  console.error('\nMANUAL SAVE/LOAD TEST FAILED');
  console.error(error);
  process.exitCode = 1;
});
