import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:net';
import { chromium } from 'playwright-core';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ARTIFACTS = join(ROOT, 'test-artifacts');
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
    const readSlot = () =>
      page.evaluate((key) => {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      }, MANUAL_KEY);
    const waitPark = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'playing' && s.mode === 'park' && !window.__APEX__.ui.isModalOpen();
        },
        null,
        { timeout: 30000 }
      );
    const waitPlayingRace = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'playing' && s.mode === 'race';
        },
        null,
        { timeout: 8000 }
      );
    const waitPlayingSpeed = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return s.state === 'playing' && s.mode === 'speed';
        },
        null,
        { timeout: 8000 }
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
      await sleep(540);
    };
    const waitSaved = () =>
      page.waitForFunction(
        () => (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('SAVED JUST NOW'),
        null,
        { timeout: 5000 }
      );
    const waitLoaded = () =>
      page.waitForFunction(
        () => {
          const s = window.__APEX__.getState();
          return (
            s.state === 'modal' &&
            s.modalKind === 'pause' &&
            (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('LOADED MANUAL SAVE')
          );
        },
        null,
        { timeout: 15000 }
      );
    const runtime = () =>
      page.evaluate(() => {
        const g = window.__APEX__.game;
        const rm = g.raceManager;
        const v = g.vehicle;
        return {
          mode: g.mode,
          state: g.state,
          sceneIsRace: g.renderPass?.scene === g.raceScene?.scene,
          aiVisible: Boolean(rm.aiGroup?.visible),
          phase: rm.phase,
          countdown: rm.countdown,
          goTimer: rm.goTimer,
          raceTime: rm.raceTime,
          player: {
            s: rm.player.s,
            prevS: rm.player.prevS,
            lateral: rm.player.lateral,
            lapsCrossed: rm.player.lapsCrossed,
            checkpoints: rm.player.checkpoints,
            bestLap: rm.player.bestLap,
            lapTimes: [...rm.player.lapTimes],
            lastLapStart: rm.player.lastLapStart,
            collisions: rm.player.collisions,
            position: rm.player.position,
          },
          ais: rm.ais.map((ai) => ({
            s: ai.s,
            prevS: ai.prevS,
            lateral: ai.lateral,
            lapsCrossed: ai.lapsCrossed,
            speed: ai.speed,
            finished: ai.finished,
            finishOrder: ai.finishOrder,
            carId: ai.car.id,
          })),
          speed: { ...rm.speed },
          vehicle: v.getSnapshot(),
        };
      });
    const closeTo = (a, b, tolerance = 0.001) => Math.abs(a - b) <= tolerance;
    const assertVehicleRestored = (got, saved, label) => {
      assert.ok(closeTo(got.pos.x, saved.pos.x, 0.01) && closeTo(got.pos.y, saved.pos.y, 0.01), `${label}: position mismatch`);
      assert.ok(closeTo(got.velocity.x, saved.velocity.x, 0.01) && closeTo(got.velocity.y, saved.velocity.y, 0.01), `${label}: velocity mismatch`);
      assert.ok(closeTo(got.yaw, saved.yaw, 0.001), `${label}: yaw mismatch`);
      assert.ok(closeTo(got.speedMph, saved.speedMph, 0.01), `${label}: speed mismatch`);
      assert.ok(closeTo(got.nitroFuel, saved.nitroFuel, 0.001), `${label}: nitro fuel mismatch`);
      assert.equal(got.gearIndex, saved.gearIndex, `${label}: gear index mismatch`);
      assert.equal(got.displayGear, saved.displayGear, `${label}: display gear mismatch`);
      assert.ok(closeTo(got.steer, saved.steer, 0.001), `${label}: steer mismatch`);
      assert.ok(closeTo(got.distanceM, saved.distanceM, 0.05), `${label}: distance mismatch`);
      assert.ok(closeTo(got.bestSpeedMph, saved.bestSpeedMph, 0.05), `${label}: best speed mismatch`);
    };
    const assertAiRestored = (gotList, savedList, label) => {
      assert.equal(gotList.length, savedList.length, `${label}: AI count mismatch`);
      for (let i = 0; i < savedList.length; i += 1) {
        const a = gotList[i];
        const b = savedList[i];
        assert.ok(closeTo(a.s, b.s, 0.001), `${label}: AI ${i} s ${a.s} != ${b.s}`);
        assert.ok(closeTo(a.prevS, b.prevS, 0.001), `${label}: AI ${i} prevS mismatch`);
        assert.ok(closeTo(a.lateral, b.lateral, 0.001), `${label}: AI ${i} lateral mismatch`);
        assert.equal(a.lapsCrossed, b.lapsCrossed, `${label}: AI ${i} laps mismatch`);
        assert.ok(closeTo(a.speed, b.speed, 0.001), `${label}: AI ${i} speed mismatch`);
        assert.equal(a.finished, b.finished, `${label}: AI ${i} finished mismatch`);
        assert.equal(a.finishOrder, b.finishOrder, `${label}: AI ${i} finish order mismatch`);
        assert.equal(a.carId, b.carId, `${label}: AI ${i} car mismatch`);
      }
    };

    // ── 1. Boot and enter Start Park ─────────────────────────────────────────
    await page.goto(BASE_URL, { waitUntil: 'load' });
    await page.waitForFunction(() => Boolean(window.__APEX__), null, { timeout: 60000 });
    await page.waitForFunction(() => window.__APEX__.getState().state === 'title', null, { timeout: 60000 });
    await page.click('#btn-start');
    await waitPark();
    await sleep(400);

    // ── 2. Race snapshot: save inside Esc pause, then load within the race ────
    await page.evaluate(() => window.__APEX__.startRace());
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.mode === 'race' && s.racePhase === 'countdown';
      },
      null,
      { timeout: 10000 }
    );
    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.raceTime > 2.6 && s.speedMph > 35;
      },
      null,
      { timeout: 15000 }
    );
    // Make the snapshot distinctive: lap times, checkpoints, contact count and position.
    await page.evaluate(() => {
      window.__APEX__.setPlayerRaceState({
        lapsCrossed: 2,
        checkpoints: 0x55,
        bestLap: 54.25,
        lapTimes: [55.1, 54.25],
        lastLapStart: 12.3,
        collisions: 1,
      });
    });
    await sleep(150);
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(200);
    assert.ok((await page.locator('.pause-save').innerText()).toLowerCase().includes('resumable snapshot'));
    assert.equal(await page.locator('[data-action="save-game"]').count(), 1, 'race pause must expose Save game');
    assert.equal(await page.locator('[data-action="load-game"]').count(), 1, 'race pause must expose Load game');
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), true, 'fresh slot should start disabled');
    await page.locator('[data-action="save-game"]').click();
    await waitSaved();
    const raceSaveLabel = await page.locator('#pause-save-status').textContent();
    assert.ok(raceSaveLabel.toUpperCase().includes('RACE'), raceSaveLabel);
    const raceSlot = await readSlot();
    assert.equal(raceSlot.session?.mode, 'race');
    assert.equal(raceSlot.session.race.kind, 'race');
    assert.equal(raceSlot.position, null);
    assert.equal(raceSlot.data.carId, 'bmw_m4');
    assert.ok(raceSlot.session.race.player.lapsCrossed === 2);
    assert.ok(Array.isArray(raceSlot.session.race.ais) && raceSlot.session.race.ais.length === 7);
    const savedRaceTime = raceSlot.session.race.raceTime;
    const savedVehicle = raceSlot.session.vehicle;
    assert.ok(savedRaceTime > 2.5);
    assert.ok(savedVehicle.speedMph > 25, 'saved race vehicle should be moving');
    await page.screenshot({ path: join(ARTIFACTS, 'save-race-pause.png') });

    // Resume, drive on, pause again and Load: the race must rewind to the snapshot.
    await page.locator('[data-action="resume"]').click();
    await waitPlayingRace();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (savedTime) => {
        const s = window.__APEX__.getState();
        return s.state === 'playing' && s.raceTime > savedTime + 1.1;
      },
      savedRaceTime,
      { timeout: 15000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(520);
    const alteredRace = await runtime();
    assert.ok(alteredRace.raceTime > savedRaceTime + 1.0, 'race should have advanced before the second load');
    assert.ok((await page.locator('.pause-stats').innerText()).length > 0);
    await page.locator('[data-action="load-game"]').click();
    await waitLoaded();
    await sleep(550);
    const restoredRace = await runtime();
    assert.equal(restoredRace.state, 'modal');
    assert.equal(restoredRace.mode, 'race');
    assert.equal(restoredRace.phase, 'racing');
    assert.equal(restoredRace.sceneIsRace, true);
    assert.equal(restoredRace.aiVisible, true);
    assert.ok(closeTo(restoredRace.raceTime, savedRaceTime, 0.02), `race clock ${restoredRace.raceTime} != ${savedRaceTime}`);
    assert.ok(closeTo(restoredRace.raceTime, raceSlot.session.race.raceTime, 0.02));
    assert.equal(restoredRace.player.lapsCrossed, raceSlot.session.race.player.lapsCrossed);
    assert.equal(restoredRace.player.checkpoints, raceSlot.session.race.player.checkpoints);
    assert.equal(restoredRace.player.bestLap, raceSlot.session.race.player.bestLap);
    assert.deepEqual(restoredRace.player.lapTimes, raceSlot.session.race.player.lapTimes);
    assert.equal(restoredRace.player.collisions, raceSlot.session.race.player.collisions);
    assert.ok(closeTo(restoredRace.player.lastLapStart, raceSlot.session.race.player.lastLapStart, 0.001));
    assert.ok(closeTo(restoredRace.player.s, raceSlot.session.race.player.s, 0.05));
    assertAiRestored(restoredRace.ais, raceSlot.session.race.ais, 'in-race load');
    assertVehicleRestored(restoredRace.vehicle, savedVehicle, 'in-race load');
    const raceUi = await page.evaluate(() => ({
      mode: document.getElementById('app').dataset.mode,
      location: document.getElementById('hud-location').textContent,
      raceHudVisible: !document.getElementById('race-hud').classList.contains('is-hidden'),
      minimapVisible: getComputedStyle(document.querySelector('.minimap-panel')).display !== 'none',
      raceTimeText: document.getElementById('race-c-value').textContent,
      lapText: document.getElementById('race-b-value').textContent,
      loadedLabel: document.getElementById('pause-save-status').textContent,
      pauseStats: document.querySelector('.pause-stats').textContent,
    }));
    assert.equal(raceUi.mode, 'race');
    assert.ok(raceUi.location.includes('Alpine Loop'));
    assert.equal(raceUi.raceHudVisible, true);
    assert.equal(raceUi.minimapVisible, true);
    assert.ok(raceUi.raceTimeText.startsWith('0:0'), raceUi.raceTimeText);
    assert.ok(raceUi.lapText.startsWith('2 /'), raceUi.lapText);
    assert.ok(raceUi.loadedLabel.toUpperCase().includes('LOADED MANUAL SAVE'));
    assert.ok(raceUi.pauseStats.toUpperCase().includes('ALPINE LOOP'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-race-loaded.png') });

    // Resume the restored race and confirm it continues.
    await page.locator('[data-action="resume"]').click();
    await waitPlayingRace();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (savedTime) => {
        const s = window.__APEX__.getState();
        return s.state === 'playing' && s.raceTime > savedTime + 0.55;
      },
      savedRaceTime,
      { timeout: 12000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(300);
    // Leave this race and return to Start Park.
    await page.locator('[data-action="exit-session"]').click();
    await waitPark();
    await sleep(250);

    // ── 3. Load that same race snapshot from Start Park's Esc menu ───────────
    await openPause();
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false);
    assert.ok((await page.locator('#pause-save-status').textContent()).toUpperCase().includes('RACE'));
    await page.locator('[data-action="load-game"]').click();
    await waitLoaded();
    await sleep(600);
    const crossLoadedRace = await runtime();
    assert.equal(crossLoadedRace.state, 'modal');
    assert.equal(crossLoadedRace.mode, 'race');
    assert.equal(crossLoadedRace.phase, 'racing');
    assert.equal(crossLoadedRace.sceneIsRace, true);
    assert.equal(crossLoadedRace.aiVisible, true);
    assert.ok(closeTo(crossLoadedRace.raceTime, savedRaceTime, 0.02));
    assert.equal(crossLoadedRace.player.lapsCrossed, raceSlot.session.race.player.lapsCrossed);
    assert.equal(crossLoadedRace.player.checkpoints, raceSlot.session.race.player.checkpoints);
    assertAiRestored(crossLoadedRace.ais, raceSlot.session.race.ais, 'park-to-race load');
    assertVehicleRestored(crossLoadedRace.vehicle, savedVehicle, 'park-to-race load');
    assert.ok((await page.locator('.pause-stats').innerText()).toUpperCase().includes('ALPINE LOOP'));
    await page.locator('[data-action="resume"]').click();
    await waitPlayingRace();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (savedTime) => window.__APEX__.getState().raceTime > savedTime + 0.4,
      savedRaceTime,
      { timeout: 12000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(250);
    await page.locator('[data-action="exit-session"]').click();
    await waitPark();
    await sleep(250);

    // ── 4. Speed-run snapshot: save, alter, load, verify exact state ─────────
    await page.evaluate(() => window.__APEX__.startSpeedRun());
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.mode === 'speed' && s.racePhase === 'countdown';
      },
      null,
      { timeout: 10000 }
    );
    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.speedTime > 1.3 && s.speedMph > 50;
      },
      null,
      { timeout: 15000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(250);
    await page.locator('[data-action="save-game"]').click();
    await waitSaved();
    const speedSaveLabel = await page.locator('#pause-save-status').textContent();
    assert.ok(speedSaveLabel.toUpperCase().includes('SPEED RUN'), speedSaveLabel);
    const speedSlot = await readSlot();
    assert.equal(speedSlot.session?.mode, 'speed');
    assert.equal(speedSlot.session.speed.kind, 'speed');
    assert.equal(speedSlot.position, null);
    assert.ok(speedSlot.session.speed.speed.time > 1.2);
    const savedSpeedTime = speedSlot.session.speed.speed.time;
    const savedSpeedState = speedSlot.session.speed.speed;
    const savedSpeedVehicle = speedSlot.session.vehicle;
    assert.ok((await page.locator('.pause-stats').innerText()).toUpperCase().includes('APEX SPEEDWAY'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-speed-pause.png') });

    // Resume and drive further, then load the speed-run snapshot back.
    await page.locator('[data-action="resume"]').click();
    await waitPlayingSpeed();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (savedTime) => window.__APEX__.getState().speedTime > savedTime + 0.8,
      savedSpeedTime,
      { timeout: 15000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(520);
    const alteredSpeed = await runtime();
    assert.ok(alteredSpeed.speed.time > savedSpeedTime + 0.6);
    await page.locator('[data-action="load-game"]').click();
    await waitLoaded();
    await sleep(550);
    const restoredSpeed = await runtime();
    assert.equal(restoredSpeed.state, 'modal');
    assert.equal(restoredSpeed.mode, 'speed');
    assert.equal(restoredSpeed.phase, 'racing');
    assert.equal(restoredSpeed.sceneIsRace, true);
    assert.ok(closeTo(restoredSpeed.speed.time, savedSpeedState.time, 0.02), `speed clock ${restoredSpeed.speed.time} != ${savedSpeedState.time}`);
    assert.ok(closeTo(restoredSpeed.speed.topSpeedMph, savedSpeedState.topSpeedMph, 0.01));
    assert.ok(closeTo(restoredSpeed.speed.distance, savedSpeedState.distance, 0.05));
    assertVehicleRestored(restoredSpeed.vehicle, savedSpeedVehicle, 'speed load');
    const speedUi = await page.evaluate(() => ({
      mode: document.getElementById('app').dataset.mode,
      location: document.getElementById('hud-location').textContent,
      minimapHidden: getComputedStyle(document.querySelector('.minimap-panel')).display === 'none',
      runTimeText: document.getElementById('race-c-value').textContent,
      loadedLabel: document.getElementById('pause-save-status').textContent,
    }));
    assert.equal(speedUi.mode, 'speed');
    assert.ok(speedUi.location.includes('Apex Speedway'));
    assert.equal(speedUi.minimapHidden, true, 'speed run minimap should stay hidden');
    assert.ok(speedUi.runTimeText.length > 0);
    assert.ok(speedUi.loadedLabel.toUpperCase().includes('LOADED MANUAL SAVE'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-speed-loaded.png') });
    await page.locator('[data-action="resume"]').click();
    await waitPlayingSpeed();
    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (savedTime) => window.__APEX__.getState().speedTime > savedTime + 0.45,
      savedSpeedTime,
      { timeout: 12000 }
    );
    await page.keyboard.press('Escape');
    await waitPaused();
    await page.keyboard.up('KeyW');
    await sleep(250);
    await page.locator('[data-action="exit-session"]').click();
    await waitPark();
    await sleep(250);

    // ── 5. Park snapshot loaded from inside a race pause (reverse switch) ────
    await openPause();
    await page.locator('[data-action="save-game"]').click();
    await waitSaved();
    const parkSaveLabel = await page.locator('#pause-save-status').textContent();
    assert.ok(parkSaveLabel.toUpperCase().includes('START PARK'), parkSaveLabel);
    const parkSlot = await readSlot();
    assert.equal(parkSlot.session, null);
    assert.ok(parkSlot.position, 'park snapshot should store a position');
    const savedParkPos = parkSlot.position;
    await page.locator('[data-action="resume"]').click();
    await waitPark();
    await page.evaluate(() => window.__APEX__.startRace());
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.mode === 'race' && s.racePhase === 'countdown';
      },
      null,
      { timeout: 10000 }
    );
    await page.evaluate(() => window.__APEX__.skipCountdown());
    await page.waitForFunction(() => window.__APEX__.getState().racePhase === 'racing', null, { timeout: 5000 });
    await sleep(450);
    await openPause();
    assert.equal(await page.locator('[data-action="load-game"]').isDisabled(), false);
    await page.locator('[data-action="load-game"]').click();
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.state === 'modal' && s.modalKind === 'pause' && s.mode === 'park' && (document.getElementById('pause-save-status')?.textContent || '').toUpperCase().includes('LOADED MANUAL SAVE');
      },
      null,
      { timeout: 15000 }
    );
    await sleep(550);
    const backInPark = await page.evaluate(() => {
      const g = window.__APEX__.game;
      return {
        mode: g.mode,
        state: g.state,
        modalKind: g.ui.modalKind,
        sceneIsPark: g.renderPass?.scene === g.scene,
        appMode: document.getElementById('app').dataset.mode,
        raceHudHidden: document.getElementById('race-hud').classList.contains('is-hidden'),
        minimapDisplay: getComputedStyle(document.querySelector('.minimap-panel')).display,
        raceMode: g.raceManager.mode,
        racePhase: g.raceManager.phase,
        aiVisible: Boolean(g.raceManager.aiGroup?.visible),
        pos: { x: g.vehicle.pos.x, z: g.vehicle.pos.y, yaw: g.vehicle.yaw },
        pauseStats: document.querySelector('.pause-stats').textContent,
        saveLabel: document.getElementById('pause-save-status').textContent,
      };
    });
    assert.equal(backInPark.mode, 'park');
    assert.equal(backInPark.state, 'modal');
    assert.equal(backInPark.modalKind, 'pause');
    assert.equal(backInPark.sceneIsPark, true);
    assert.equal(backInPark.appMode, 'park');
    assert.equal(backInPark.raceHudHidden, true);
    assert.notEqual(backInPark.minimapDisplay, 'none');
    assert.equal(backInPark.raceMode, 'park');
    assert.equal(backInPark.racePhase, 'idle');
    assert.equal(backInPark.aiVisible, false);
    assert.ok(closeTo(backInPark.pos.x, savedParkPos.x, 0.05) && closeTo(backInPark.pos.z, savedParkPos.z, 0.05), 'park position should be restored when unwinding a race');
    assert.ok(backInPark.pauseStats.toUpperCase().includes('START PARK'));
    assert.ok(backInPark.saveLabel.toUpperCase().includes('LOADED MANUAL SAVE'));
    await page.screenshot({ path: join(ARTIFACTS, 'save-race-to-park-loaded.png') });
    await page.locator('[data-action="resume"]').click();
    await waitPark();
    const afterParkResume = await getState();
    assert.equal(afterParkResume.mode, 'park');
    assert.equal(afterParkResume.state, 'playing');

    if (pageErrors.length || consoleErrors.length) {
      console.error('pageErrors:', pageErrors);
      console.error('consoleErrors:', consoleErrors);
    }
    assert.equal(pageErrors.length, 0, `uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(' | ')}`);

    console.log('\nAPEX CRASH mid-race save/resume test passed.');
    console.log(
      'Checked: race snapshot save from Esc, exact in-race load (clock, laps, checkpoints, best lap, AI state, car motion, nitrous/gear), park→race load, speed-run snapshot save/load, cross-mode park snapshot from race pause, and resuming each restored session.'
    );
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

run().catch((error) => {
  console.error('\nMID-RACE SAVE/RESUME TEST FAILED');
  console.error(error);
  process.exitCode = 1;
});
