import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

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
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ]) {
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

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

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // wait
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
    const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const page = await context.newPage();
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => pageErrors.push(err.stack || err.message));

    const state = () => page.evaluate(() => window.__APEX__.getState());
    const waitState = (expected, timeout = 45000) =>
      page.waitForFunction(
        (s) => document.querySelector('#app')?.dataset.state === s,
        expected,
        { timeout }
      );
    const waitModal = (kind, timeout = 8000) =>
      page.waitForFunction(
        (k) => window.__APEX__?.getState().modalKind === k,
        kind,
        { timeout }
      );
    const waitCar = (id, timeout = 25000) =>
      page.waitForFunction((carId) => window.__APEX__?.getState().carId === carId, id, {
        timeout,
      });

    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await waitState('title', 60000);
    await page.waitForTimeout(900);
    let s = await state();
    assert.equal(s.carId, 'bmw_m4');
    assert.equal(s.carSource, 'procedural');
    assert.equal(s.paint, 'isleOfManGreen');

    // Open the title garage and inspect the two-car picker.
    await page.click('#btn-title-garage');
    await waitModal('garage');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('.car-card').count(), 2);
    assert.equal(
      await page.locator('.car-card[data-car="bmw_m4"]').getAttribute('aria-pressed'),
      'true'
    );
    await page.screenshot({ path: join(ARTIFACTS, 'm2-garage-m4.png') });

    // Switch to the Sculta BMW M2 Racing from the garage.
    await page.click('.car-card[data-car="bmw_m2_racing"]');
    await waitCar('bmw_m2_racing', 30000);
    await page.waitForFunction(() => window.__APEX__.getState().carSource === 'sculta', null, {
      timeout: 10000,
    });
    await page.waitForTimeout(500);
    s = await state();
    assert.equal(s.carId, 'bmw_m2_racing');
    assert.equal(s.carName, 'BMW M2 Racing');
    assert.equal(s.paint, 'alpineWhite');
    assert.equal(s.maxSpeedMph, 168);
    assert.equal(await page.locator('.car-card[data-car="bmw_m2_racing"]').getAttribute('aria-pressed'), 'true');
    const garageText = await page.locator('#modal-content').textContent();
    assert.ok(garageText.includes('BMW M2 Racing'));
    assert.ok(garageText.includes('313'));
    assert.ok(garageText.includes('1,498'));
    assert.ok(garageText.includes('7-speed ZF 8HP'));
    assert.ok(garageText.includes('4,587'));
    assert.equal(await page.locator('#title-desc').textContent().then((t) => t.includes('BMW M2 Racing')), true);
    await page.screenshot({ path: join(ARTIFACTS, 'm2-garage-selected.png') });

    // Close the garage, look at the title hero with the new car.
    await page.click('#modal-foot [data-modal-close]');
    await page.waitForFunction(() => window.__APEX__.getState().modalKind === null, null, { timeout: 6000 });
    await waitState('title');
    await page.waitForTimeout(700);
    assert.equal(await page.locator('#hud-car-name').textContent(), 'BMW M2 Racing');
    assert.ok((await page.locator('#btn-title-garage').textContent()).includes('M2 Racing'));
    const modelInfo = await page.evaluate(() => {
      const { game } = window.__APEX__;
      const model = game.carModel;
      return {
        visible: model.group.visible,
        wheels: model.wheels.map((w) => ({
          key: w.key,
          front: w.front,
          radius: w.radius,
          pivotChildren: w.pivot.children.length,
          spinChildren: w.spin.children.length,
          spinSpinNames: w.spin.children.map((c) => c.name),
        })),
        source: model.source,
        dimensions: model.dimensions,
        paintTargets: model.paintTargets.length,
        materials: Object.keys(model.materials).filter((k) => Boolean(model.materials[k])),
      };
    });
    assert.equal(modelInfo.visible, true);
    assert.equal(modelInfo.source, 'sculta');
    assert.equal(modelInfo.wheels.length, 4);
    for (const wheel of modelInfo.wheels) {
      assert.ok(wheel.spinChildren >= 5, `wheel ${wheel.key} should spin with tyre/rim parts`);
      assert.ok(wheel.pivotChildren >= 2, `wheel ${wheel.key} should hold a caliper`);
    }
    assert.equal(modelInfo.wheels.filter((w) => w.front).length, 2);
    assert.ok(Math.abs(modelInfo.dimensions.length - 4.61) < 0.02);
    assert.ok(modelInfo.paintTargets >= 1);
    assert.ok(modelInfo.materials.includes('paintMaterial'));
    await page.screenshot({ path: join(ARTIFACTS, 'm2-title.png') });

    // Drive the M2 Racing in Start Park.
    await page.click('#btn-start');
    await waitState('playing', 30000);
    await page.waitForTimeout(700);
    await page.keyboard.down('w');
    await page.waitForFunction(
      () => {
        const s = window.__APEX__.getState();
        return s.speedMph > 25 && s.pos.z > 4;
      },
      null,
      { timeout: 15000 }
    );
    await page.keyboard.up('w');
    await page.waitForTimeout(200);
    s = await state();
    console.log('M2 after throttle', {
      speedMph: Math.round(s.speedMph * 10) / 10,
      gear: s.gear,
      z: Math.round(s.pos.z * 10) / 10,
      fps: Math.round(s.fps),
      triangles: s.quality?.triangles,
      drawCalls: s.quality?.drawCalls,
    });
    assert.ok(s.speedMph > 20, `M2 Racing should accelerate, got ${s.speedMph} mph`);
    assert.ok(s.pos.z > 3, 'M2 Racing should move forward');
    assert.notEqual(s.gear, 'N');
    assert.ok(s.rpm > 1000);
    const wheelSpin = await page.evaluate(() => {
      const v = window.__APEX__.vehicle;
      return {
        carId: v.car.id,
        redline: v.physics.redlineRpm,
        gears: v.physics.gears.length,
        spin: v.model.wheels.map((w) => w.spin.rotation.x),
        steer: v.model.wheels.filter((w) => w.front).map((w) => w.pivot.rotation.y),
      };
    });
    assert.equal(wheelSpin.carId, 'bmw_m2_racing');
    assert.equal(wheelSpin.redline, 7200);
    assert.equal(wheelSpin.gears, 7);
    assert.ok(wheelSpin.spin.some((x) => Math.abs(x) > 0.01), 'wheels should roll');
    await page.screenshot({ path: join(ARTIFACTS, 'm2-driving.png') });

    // Paint the M2 Racing; the recolour targets the Sculta white base material.
    await page.keyboard.press('r');
    await page.waitForTimeout(400);
    await page.evaluate(() => window.__APEX__.setPaint('portimaoBlue'));
    await page.waitForTimeout(200);
    s = await state();
    assert.equal(s.paint, 'portimaoBlue');
    const painted = await page.evaluate(() => {
      const color = window.__APEX__.game.carModel.paintMaterial.color;
      return { r: color.r, g: color.g, b: color.b };
    });
    assert.ok(painted.b > painted.r, 'paint material should be blue after repaint');
    await page.screenshot({ path: join(ARTIFACTS, 'm2-repainted.png') });

    // Reload: car, per-car paint, and Sculta source persist.
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitState('title', 60000);
    await page.waitForTimeout(900);
    s = await state();
    assert.equal(s.carId, 'bmw_m2_racing');
    assert.equal(s.carName, 'BMW M2 Racing');
    assert.equal(s.carSource, 'sculta');
    assert.equal(s.paint, 'portimaoBlue');
    assert.equal(s.hasSave, true);
    await page.screenshot({ path: join(ARTIFACTS, 'm2-title-persisted.png') });

    // Switch back to the M4 and confirm the procedural car + its own paint return.
    await page.click('#btn-title-garage');
    await waitModal('garage');
    await page.waitForTimeout(250);
    await page.click('.car-card[data-car="bmw_m4"]');
    await waitCar('bmw_m4', 20000);
    await page.waitForTimeout(500);
    s = await state();
    assert.equal(s.carId, 'bmw_m4');
    assert.equal(s.carSource, 'procedural');
    assert.equal(s.paint, 'isleOfManGreen');
    assert.ok((await page.locator('#modal-content').textContent()).includes('503'));
    await page.click('#modal-foot [data-modal-close]');
    await page.waitForFunction(() => window.__APEX__.getState().modalKind === null, null, { timeout: 6000 });
    await waitState('title');
    await page.waitForTimeout(400);
    assert.equal(await page.locator('#hud-car-name').textContent(), 'BMW M4 Competition');

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(consoleErrors, []);
    console.log('BMW M2 Racing integration test passed.');
  } finally {
    if (browser) await browser.close();
    server.kill();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
