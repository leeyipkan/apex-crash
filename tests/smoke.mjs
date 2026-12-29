import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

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

function findChromium() {
  if (process.env.CHROME_PATH && existsSync(process.env.CHROME_PATH)) return process.env.CHROME_PATH;

  // Prefer the browser bundled by Playwright, then the system browsers.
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
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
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

function round(value, digits = 2) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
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

    const context = await browser.newContext({
      viewport: { width: 1600, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();

    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(message.text());
    });
    page.on('pageerror', (error) => pageErrors.push(error.stack || error.message));

    const getState = () => page.evaluate(() => window.__APEX__.getState());
    const waitState = (state, timeout = 30000) =>
      page.waitForFunction(
        (expected) => document.querySelector('#app')?.dataset.state === expected,
        state,
        { timeout }
      );
    const waitModal = (kind, timeout = 6000) =>
      page.waitForFunction(
        (expected) => window.__APEX__?.getState().modalKind === expected,
        kind,
        { timeout }
      );
    const waitModalClosed = (timeout = 6000) =>
      page.waitForFunction(
        () => window.__APEX__?.getState().modalKind === null,
        null,
        { timeout }
      );

    // A direct canvas readback (after an explicit composer render in the same
    // task) checks the 3D viewport is really producing a lit, varied image.
    const canvasStats = () =>
      page.evaluate(() => {
        const { game } = window.__APEX__;
        game.composer.render();
        const sample = document.createElement('canvas');
        sample.width = 160;
        sample.height = 90;
        const ctx = sample.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(game.canvas, 0, 0, sample.width, sample.height);
        const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
        let min = 255;
        let max = 0;
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) {
          const luminance = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
          min = Math.min(min, luminance);
          max = Math.max(max, luminance);
          sum += luminance;
        }
        return {
          avg: sum / (data.length / 4),
          min,
          max,
          range: max - min,
          drawingBuffer: [game.renderer.domElement.width, game.renderer.domElement.height],
        };
      });

    // ── 1. Boot / title ───────────────────────────────────────────────────────
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitState('title', 60000);
    await page.waitForTimeout(1150);

    let state = await getState();
    assert.equal(state.state, 'title');
    assert.equal(state.money, 2000000);
    assert.equal(state.paint, 'isleOfManGreen');
    assert.equal(state.hasSave, false);
    assert.equal(await page.locator('#title-screen').getAttribute('aria-hidden'), 'false');
    assert.ok(await page.locator('#btn-start').isVisible());
    assert.equal((await page.locator('#btn-start .btn-label').textContent()).trim(), 'Enter Start Park');

    let stats = await canvasStats();
    console.log('title canvas', stats);
    assert.ok(stats.avg > 12, `title scene is too dark (avg ${stats.avg})`);
    assert.ok(stats.range > 80, `title scene has no contrast (range ${stats.range})`);
    await page.screenshot({ path: join(ARTIFACTS, 'title.png') });

    // ── 2. Garage from title (paint is applied live behind the modal) ────────
    await page.click('#btn-title-garage');
    await waitModal('garage');
    await page.waitForTimeout(400);
    assert.ok((await page.locator('#modal-title').textContent()).includes('Garage'));
    await page.screenshot({ path: join(ARTIFACTS, 'title-garage.png') });

    await page.click('button.swatch[data-paint="sapphireBlack"]');
    await page.waitForTimeout(150);
    state = await getState();
    assert.equal(state.paint, 'sapphireBlack');
    assert.equal(await page.locator('#paint-current-name').textContent(), 'Sapphire Black');
    assert.equal(
      await page.locator('button.swatch[data-paint="sapphireBlack"]').getAttribute('aria-pressed'),
      'true'
    );

    await page.click('#modal-foot [data-modal-close]');
    await waitModalClosed();
    await waitState('title');
    await page.waitForTimeout(350);
    assert.equal(await page.locator('#title-screen').getAttribute('aria-hidden'), 'false');
    assert.ok((await page.locator('#title-save-text').textContent()).includes('SAVE FOUND'));

    // Restore the hero green for the gameplay capture.
    await page.click('#btn-title-garage');
    await waitModal('garage');
    await page.click('button.swatch[data-paint="isleOfManGreen"]');
    await page.click('#modal-foot [data-modal-close]');
    await waitModalClosed();
    await waitState('title');

    // ── 3. Enter Start Park ───────────────────────────────────────────────────
    await page.click('#btn-start');
    await waitState('playing', 30000);
    await page.waitForTimeout(800);

    state = await getState();
    assert.equal(state.state, 'playing');
    assert.equal(state.pos.x, 0);
    assert.equal(round(state.pos.z), -9.2);
    assert.ok(state.speedMph < 1);
    assert.equal(await page.locator('#title-screen').getAttribute('aria-hidden'), 'true');
    assert.equal(await page.locator('#hud').getAttribute('aria-hidden'), 'false');
    assert.equal(await page.locator('#hud-money').textContent(), '$2,000,000');
    assert.equal(await page.locator('#speed-value').textContent(), '0');
    assert.ok((await page.locator('#objective-list li.is-visited').count()) >= 1);
    await page.screenshot({ path: join(ARTIFACTS, 'start-park.png') });

    // ── 4. Drive: W accelerates, telemetry drives HUD + minimap ───────────────
    await page.keyboard.down('w');
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.speedMph > 28 && s.pos.z > 6;
      },
      null,
      { timeout: 15000 }
    );
    await page.keyboard.up('w');
    await page.waitForTimeout(160);

    state = await getState();
    console.log('after throttle', { speedMph: round(state.speedMph, 1), gear: state.gear, z: round(state.pos.z, 1), fps: round(state.fps, 1) });
    assert.ok(state.speedMph > 25, `expected the M4 to be moving, got ${state.speedMph} mph`);
    assert.ok(state.pos.z > 5, 'car should have travelled toward the circuit');
    assert.ok(Number(await page.locator('#speed-value').textContent()) > 20);
    assert.notEqual(await page.locator('#gear-value').textContent(), 'N');
    await page.screenshot({ path: join(ARTIFACTS, 'driving.png') });

    // ── 5. Camera cycling ─────────────────────────────────────────────────────
    assert.equal(state.cameraMode, 'chase');
    await page.keyboard.press('c');
    await page.waitForTimeout(300);
    assert.equal((await getState()).cameraMode, 'close');
    await page.keyboard.press('c');
    await page.waitForTimeout(300);
    const bumperState = await getState();
    assert.equal(bumperState.cameraMode, 'bumper');
    await page.screenshot({ path: join(ARTIFACTS, 'camera-bumper.png') });
    await page.keyboard.press('c');
    await page.waitForTimeout(200);
    assert.equal((await getState()).cameraMode, 'chase');

    // ── 6. Reset and HUD hide/show ────────────────────────────────────────────
    await page.keyboard.press('r');
    await page.waitForTimeout(350);
    state = await getState();
    assert.ok(Math.abs(state.pos.x) < 0.05);
    assert.equal(round(state.pos.z), -9.2);
    assert.ok(state.speedMph < 1);

    await page.keyboard.press('h');
    await page.waitForTimeout(120);
    assert.ok(await page.locator('#hud').evaluate((el) => el.classList.contains('is-ui-hidden')));
    await page.keyboard.press('h');
    await page.waitForTimeout(120);
    assert.ok(!(await page.locator('#hud').evaluate((el) => el.classList.contains('is-ui-hidden'))));

    // ── 7. Pause. Sound and camera toggles live inside the modal ──────────────
    await page.keyboard.press('Escape');
    await waitModal('pause');
    await page.waitForTimeout(350);
    assert.equal((await getState()).state, 'modal');
    assert.ok((await page.locator('#modal-title').textContent()).includes('Paused'));
    await page.screenshot({ path: join(ARTIFACTS, 'pause.png') });

    await page.click('[data-action="toggle-sound"]');
    await page.waitForTimeout(100);
    state = await getState();
    assert.equal(state.soundOn, false);
    assert.equal(await page.locator('[data-action="toggle-sound"] .toggle-label').textContent(), 'Engine sound: Off');
    assert.equal(await page.evaluate(() => window.__APEX__.audio.enabled), false);
    await page.click('[data-action="toggle-sound"]');
    await page.waitForTimeout(100);
    assert.equal((await getState()).soundOn, true);

    // cycle pause camera toggle: chase → close → bumper → chase
    for (const expected of ['Close chase', 'Bumper', 'Chase']) {
      await page.click('[data-action="toggle-camera"]');
      await page.waitForTimeout(100);
      assert.equal(
        await page.locator('[data-action="toggle-camera"] .toggle-label').textContent(),
        `Camera: ${expected}`
      );
    }
    assert.equal((await getState()).cameraMode, 'chase');

    // Graphics quality cycles through all three tiers while paused.
    const startingQuality = (await getState()).qualityLevel;
    const qualitySequence =
      startingQuality === 'balanced'
        ? ['Performance', 'High', 'Balanced']
        : startingQuality === 'performance'
          ? ['High', 'Balanced', 'Performance']
          : ['Balanced', 'Performance', 'High'];
    for (const expected of qualitySequence) {
      await page.click('[data-action="cycle-quality"]');
      await page.waitForTimeout(250);
      assert.equal(
        await page.locator('[data-action="cycle-quality"] .toggle-label').textContent(),
        `Graphics: ${expected}`
      );
      assert.equal((await getState()).qualityLevel, expected.toLowerCase());
    }
    assert.equal((await getState()).qualityLevel, startingQuality);
    assert.equal(await page.evaluate(() => window.__APEX__.game.carModel.group.visible), true);

    await page.click('[data-action="resume"]');
    await waitModalClosed();
    await waitState('playing');
    await page.waitForTimeout(250);
    assert.ok((await getState()).speedMph < 1);

    // ── 8. Hub landmarks: interactions via E ──────────────────────────────────
    // Garage (already visited from the title screen)
    await page.evaluate(() => window.__APEX__.teleport(-24.7, 6.0, -Math.PI / 2));
    await page.waitForFunction(() => window.__APEX__.getState().nearestZone === 'garage', null, { timeout: 4000 });
    assert.equal(await page.locator('#hud-prompt').isVisible(), true);
    assert.equal(await page.locator('#hud-prompt-label').textContent(), 'M4 Garage');
    await page.keyboard.press('e');
    await waitModal('garage');
    await page.waitForTimeout(400);
    await page.screenshot({ path: join(ARTIFACTS, 'garage.png') });

    await page.click('button.swatch[data-paint="portimaoBlue"]');
    await page.waitForTimeout(120);
    state = await getState();
    assert.equal(state.paint, 'portimaoBlue');
    assert.equal(await page.locator('#paint-current-name').textContent(), 'Portimão Blue');
    await page.screenshot({ path: join(ARTIFACTS, 'garage-portimao.png') });

    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitState('playing');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#hud-prompt-label').textContent(), 'M4 Garage');

    // Dealership
    await page.evaluate(() => window.__APEX__.teleport(23.8, 7.0, -Math.PI / 2));
    await page.waitForFunction(() => window.__APEX__.getState().nearestZone === 'dealership', null, { timeout: 4000 });
    await page.keyboard.press('e');
    await waitModal('dealership');
    await page.waitForTimeout(400);
    assert.ok((await page.locator('#modal-title').textContent()).includes('Dealership'));
    assert.ok((await page.locator('#modal-content').textContent()).includes('186'));
    assert.ok((await page.locator('.dealer-card').count()) >= 100, 'dealership should render the full 100+ car catalogue');
    await page.screenshot({ path: join(ARTIFACTS, 'dealership.png') });
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitState('playing');

    // Performance Lab
    await page.evaluate(() => window.__APEX__.teleport(25.4, -23.0, -Math.PI / 2));
    await page.waitForFunction(() => window.__APEX__.getState().nearestZone === 'lab', null, { timeout: 4000 });
    await page.keyboard.press('e');
    await waitModal('lab');
    await page.waitForTimeout(400);
    assert.ok((await page.locator('#modal-title').textContent()).includes('Performance'));
    const labText = await page.locator('#modal-content').textContent();
    for (const part of ['Turbo', 'Twin-turbo', 'Supercharger', 'Nitrous', 'Street tyres', 'Slick tyres', 'Bigger tyres', 'Suspension', 'Brake kit']) {
      assert.ok(labText.includes(part), `lab modal missing ${part}`);
    }
    await page.screenshot({ path: join(ARTIFACTS, 'lab.png') });
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitState('playing');

    // Circuit gate
    await page.evaluate(() => window.__APEX__.teleport(0, 37.7, 0));
    await page.waitForFunction(() => window.__APEX__.getState().nearestZone === 'race', null, { timeout: 4000 });
    await page.keyboard.press('e');
    await waitModal('race');
    await page.waitForTimeout(400);
    assert.ok((await page.locator('#modal-title').textContent()).includes('Circuit'));
    await page.screenshot({ path: join(ARTIFACTS, 'race.png') });
    await page.keyboard.press('Escape');
    await waitModalClosed();
    await waitState('playing');
    await page.waitForTimeout(200);

    const visited = (await getState()).visited;
    assert.deepEqual([...visited].sort(), ['dealership', 'garage', 'lab', 'race']);
    assert.equal(await page.locator('#objective-count').textContent(), '4 / 4');
    assert.equal(await page.locator('#objective-list li.is-visited').count(), 4);
    assert.ok((await page.locator('#hud').textContent()).includes('4 / 4'));

    // ── 9. Reload: saved paint, visited landmarks and bank persist ────────────
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitState('title', 60000);
    await page.waitForTimeout(1100);
    state = await getState();
    assert.equal(state.hasSave, true);
    assert.equal(state.paint, 'portimaoBlue');
    assert.equal(state.money, 2000000);
    assert.deepEqual([...state.visited].sort(), ['dealership', 'garage', 'lab', 'race']);
    assert.ok((await page.locator('#title-save-text').textContent()).includes('SAVE FOUND'));
    assert.ok((await page.locator('#title-save-text').textContent()).includes('4 / 4 LANDMARKS'));
    assert.equal((await page.locator('#btn-start .btn-label').textContent()).trim(), 'Continue in Start Park');
    assert.equal(
      await page.evaluate(() => window.__APEX__.game.carModel.paintMaterial.color.getHexString()),
      '0d3c8d'
    );
    await page.screenshot({ path: join(ARTIFACTS, 'title-reloaded.png') });

    // Enter again with restored state.
    await page.click('#btn-start');
    await waitState('playing', 30000);
    await page.waitForTimeout(600);
    state = await getState();
    assert.equal(state.paint, 'portimaoBlue');
    assert.deepEqual([...state.visited].sort(), ['dealership', 'garage', 'lab', 'race']);
    assert.equal(await page.locator('#objective-count').textContent(), '4 / 4');

    // ── 10. 1366×768 layout pass ──────────────────────────────────────────────
    await page.setViewportSize({ width: 1366, height: 768 });
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(ARTIFACTS, 'play-1366.png') });
    const playLayout = await page.evaluate(() => {
      const rect = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return { x: box.x, y: box.y, w: box.width, h: box.height, right: box.right, bottom: box.bottom };
      };
      return {
        viewport: { w: innerWidth, h: innerHeight },
        speedo: rect('.speedo'),
        controls: rect('.controls'),
        objective: rect('.objective'),
        wallet: rect('.wallet'),
        hud: rect('#hud'),
      };
    });
    assert.ok(playLayout.speedo.right <= playLayout.viewport.w + 1);
    assert.ok(playLayout.speedo.bottom <= playLayout.viewport.h + 1);
    assert.ok(playLayout.wallet.right <= playLayout.viewport.w + 1);
    assert.ok(playLayout.objective.right <= playLayout.viewport.w / 2);

    // Return to title via the pause menu, then verify the 1366×768 title layout.
    await page.keyboard.press('Escape');
    await waitModal('pause');
    await page.click('[data-action="return-title"]');
    await waitState('title');
    await page.waitForTimeout(500);
    await page.screenshot({ path: join(ARTIFACTS, 'title-1366.png') });
    const titleLayout = await page.evaluate(() => {
      const rect = (selector) => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const box = el.getBoundingClientRect();
        return { x: box.x, y: box.y, w: box.width, h: box.height, right: box.right, bottom: box.bottom };
      };
      return {
        viewport: { w: innerWidth, h: innerHeight },
        start: rect('#btn-start'),
        garage: rect('#btn-title-garage'),
        saveLine: rect('#title-save-line'),
        heroSpecs: rect('.hero-specs'),
        headline: rect('.title-headline'),
        top: rect('.title-top'),
      };
    });
    assert.ok(titleLayout.start.bottom < titleLayout.viewport.h);
    assert.ok(titleLayout.garage.right < titleLayout.viewport.w);
    assert.ok(titleLayout.heroSpecs.bottom <= titleLayout.viewport.h + 1);
    assert.ok(titleLayout.saveLine.bottom <= titleLayout.heroSpecs.y + 2, 'title copy overlaps the footer specs');
    assert.ok(titleLayout.headline.y >= titleLayout.top.y, 'headline overlaps the top bar');
    assert.equal((await getState()).state, 'title');
    assert.ok((await page.locator('#title-screen').getAttribute('aria-hidden')) === 'false');

    console.log('title canvas after reload', await canvasStats());

    if (pageErrors.length || consoleErrors.length) {
      console.error('pageErrors:', pageErrors);
      console.error('consoleErrors:', consoleErrors);
    }
    assert.equal(pageErrors.length, 0, `uncaught page errors: ${pageErrors.join(' | ')}`);
    assert.equal(consoleErrors.length, 0, `console errors: ${consoleErrors.join(' | ')}`);

    console.log('\nAPEX CRASH smoke test passed.');
    console.log('Checked: title, live garage paint, Start Park entry, driving, HUD, camera, pause, all 4 landmarks, objectives, save/reload, 1366×768 layouts.');
  } finally {
    if (browser) await browser.close().catch(() => {});
    server.kill();
  }
}

run().catch((error) => {
  console.error('\nSMOKE TEST FAILED');
  console.error(error);
  process.exitCode = 1;
});
