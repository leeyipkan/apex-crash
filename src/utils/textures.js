import * as THREE from 'three';
import { clamp, fbm2, hash2, mulberry32, valueNoise2 } from './noise.js';

const SRGB = THREE.SRGBColorSpace;
const LINEAR = THREE.NoColorSpace;

/** Create a CanvasTexture from a draw callback. */
export function canvasTexture(width, height, draw, options = {}) {
  const {
    srgb = true,
    repeatX = 1,
    repeatY = 1,
    wrap = repeatX !== 1 || repeatY !== 1,
    anisotropy = 8,
  } = options;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  draw(ctx, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = srgb ? SRGB : LINEAR;
  texture.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = anisotropy;
  texture.needsUpdate = true;
  return texture;
}

function drawSpacedText(ctx, text, x, y, options = {}) {
  const {
    font = '800 96px "Barlow Condensed"',
    color = '#f4f1e9',
    align = 'left',
    baseline = 'alphabetic',
    spacing = 0,
    maxWidth,
    stroke = null,
    strokeWidth = 0,
    alpha = 1,
    shadow = null,
  } = options;

  ctx.save();
  ctx.font = font;
  ctx.textBaseline = baseline;
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.globalAlpha = alpha;
  if (shadow) {
    ctx.shadowColor = shadow.color || 'rgba(0,0,0,0.5)';
    ctx.shadowBlur = shadow.blur || 12;
    ctx.shadowOffsetY = shadow.y || 3;
  }
  if ('letterSpacing' in ctx) ctx.letterSpacing = `${spacing}px`;
  ctx.fillText(text, x, y, maxWidth);
  if (stroke && strokeWidth > 0) {
    ctx.lineWidth = strokeWidth;
    ctx.strokeStyle = stroke;
    ctx.lineJoin = 'round';
    ctx.strokeText(text, x, y, maxWidth);
  }
  ctx.restore();
}

function drawMStripes(ctx, x, y, width, height, skew = 0.35) {
  const colors = ['#2d8cff', '#1b2f90', '#ff3b30'];
  const gap = Math.max(2, width * 0.08);
  const stripeWidth = (width - gap * 2) / 3;
  colors.forEach((color, index) => {
    ctx.save();
    ctx.fillStyle = color;
    ctx.beginPath();
    const sx = x + index * (stripeWidth + gap);
    ctx.moveTo(sx + height * skew, y);
    ctx.lineTo(sx + height * skew + stripeWidth, y);
    ctx.lineTo(sx + stripeWidth, y + height);
    ctx.lineTo(sx, y + height);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}

function signBackground(ctx, W, H, options = {}) {
  const {
    base = '#0b0c0d',
    tint = 'rgba(255, 139, 67, 0.15)',
    border = 'rgba(255, 255, 255, 0.16)',
    edge = 4,
  } = options;
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, W, H);

  const gradient = ctx.createLinearGradient(0, 0, W, H);
  gradient.addColorStop(0, 'rgba(255,255,255,0.055)');
  gradient.addColorStop(0.4, 'rgba(255,255,255,0)');
  gradient.addColorStop(1, tint);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, W, H);

  // subtle top reflection line
  const sheen = ctx.createLinearGradient(0, 0, 0, H * 0.35);
  sheen.addColorStop(0, 'rgba(255,255,255,0.12)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(0, 0, W, H * 0.35);

  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = edge;
    ctx.strokeRect(edge / 2, edge / 2, W - edge, H - edge);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// Ground / surface materials
// ─────────────────────────────────────────────────────────────────────────────

export function makeAsphaltTextures(renderer, size = 512) {
  const mapCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  mapCanvas.width = mapCanvas.height = size;
  bumpCanvas.width = bumpCanvas.height = size;
  const mapCtx = mapCanvas.getContext('2d');
  const bumpCtx = bumpCanvas.getContext('2d');
  const mapImage = mapCtx.createImageData(size, size);
  const bumpImage = bumpCtx.createImageData(size, size);
  const rand = mulberry32(0xa5fa17);

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const broad = fbm2(x * 0.013, y * 0.013, 4) - 0.5;
      const mid = valuesNoise(x * 0.07, y * 0.07) - 0.5;
      const grain = (rand() - 0.5) * 30;
      let v = 45 + broad * 28 + mid * 12 + grain;
      if (rand() > 0.9965) v += 35;
      if (rand() < 0.0035) v -= 20;
      v = clamp(v, 18, 104);
      mapImage.data[i] = clamp(v * 1.01 + 2, 0, 255);
      mapImage.data[i + 1] = clamp(v * 0.99 + 1, 0, 255);
      mapImage.data[i + 2] = clamp(v * 0.96, 0, 255);
      mapImage.data[i + 3] = 255;

      const b = clamp(110 + grain * 2.5 + mid * 55 + broad * 40, 0, 255);
      bumpImage.data[i] = b;
      bumpImage.data[i + 1] = b;
      bumpImage.data[i + 2] = b;
      bumpImage.data[i + 3] = 255;
    }
  }

  mapCtx.putImageData(mapImage, 0, 0);
  bumpCtx.putImageData(bumpImage, 0, 0);

  // Aggregate patches
  for (let i = 0; i < 55; i += 1) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 6 + rand() * 30;
    const g = mapCtx.createRadialGradient(x, y, 0, x, y, r);
    const dark = rand() > 0.45;
    g.addColorStop(0, dark ? 'rgba(10,11,12,0.22)' : 'rgba(150,140,128,0.12)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    mapCtx.fillStyle = g;
    mapCtx.beginPath();
    mapCtx.arc(x, y, r, 0, Math.PI * 2);
    mapCtx.fill();
  }

  // Hairline cracks and tar seams
  const crack = (ctx, opacity, width) => {
    ctx.strokeStyle = `rgba(6,7,8,${opacity})`;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let c = 0; c < 11; c += 1) {
      let x = rand() * size;
      let y = rand() * size;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const steps = 4 + Math.floor(rand() * 7);
      for (let s = 0; s < steps; s += 1) {
        x += (rand() - 0.5) * 42;
        y += 14 + rand() * 34;
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  };
  crack(mapCtx, 0.56, 1.2);
  crack(mapCtx, 0.28, 2.8);
  crack(bumpCtx, 0.5, 1.6);

  // Faint warm sun-bleached patches
  const warm = mapCtx.createLinearGradient(0, 0, size, size);
  warm.addColorStop(0, 'rgba(255, 170, 105, 0.055)');
  warm.addColorStop(0.55, 'rgba(255, 170, 105, 0.0)');
  warm.addColorStop(1, 'rgba(20, 24, 32, 0.14)');
  mapCtx.fillStyle = warm;
  mapCtx.fillRect(0, 0, size, size);

  const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 16);
  const repeat = 11;

  const map = new THREE.CanvasTexture(mapCanvas);
  map.colorSpace = SRGB;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.repeat.set(repeat, repeat);
  map.anisotropy = anisotropy;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.colorSpace = LINEAR;
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(repeat, repeat);
  bumpMap.anisotropy = anisotropy;

  return { map, bumpMap };
}

function valuesNoise(x, y) {
  return valueNoise2(x, y);
}

export function makeConcreteTexture(renderer, size = 256) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  const rand = mulberry32(0xc0c0c7e);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const v = 124 + (rand() - 0.5) * 20 + (fbm2(x * 0.03, y * 0.03, 3) - 0.5) * 26;
      image.data[i] = v;
      image.data[i + 1] = v * 0.985;
      image.data[i + 2] = v * 0.95;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  // casting seams and pores
  ctx.strokeStyle = 'rgba(40,36,32,0.22)';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i += 1) {
    ctx.beginPath();
    ctx.moveTo(0, (i * size) / 4 + 0.5);
    ctx.lineTo(size, (i * size) / 4 + 0.5);
    ctx.stroke();
  }
  for (let i = 0; i < 120; i += 1) {
    ctx.fillStyle = `rgba(30,28,26,${0.08 + rand() * 0.18})`;
    ctx.beginPath();
    ctx.arc(rand() * size, rand() * size, 0.4 + rand() * 1.7, 0, Math.PI * 2);
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = SRGB;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  tex.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return tex;
}

export function makeCarbonTexture(renderer) {
  const tex = canvasTexture(
    128,
    128,
    (ctx, W, H) => {
      ctx.fillStyle = '#0a0b0c';
      ctx.fillRect(0, 0, W, H);
      const cell = 16;
      for (let y = 0; y < H / cell; y += 1) {
        for (let x = 0; x < W / cell; x += 1) {
          const flip = (x + y) % 2 === 0;
          const gx = ctx.createLinearGradient(x * cell, y * cell, (x + 1) * cell, (y + 1) * cell);
          if (flip) {
            gx.addColorStop(0, '#25282c');
            gx.addColorStop(0.5, '#0d0f11');
            gx.addColorStop(1, '#1a1c1f');
          } else {
            gx.addColorStop(0, '#101214');
            gx.addColorStop(0.5, '#2c3035');
            gx.addColorStop(1, '#0b0c0e');
          }
          ctx.fillStyle = gx;
          ctx.fillRect(x * cell + 1, y * cell + 1, cell - 2, cell - 2);
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      for (let x = 0; x < W; x += 4) ctx.fillRect(x, 0, 1, H);
    },
    { repeatX: 5, repeatY: 5, anisotropy: Math.min(renderer.capabilities.getMaxAnisotropy(), 8) }
  );
  return tex;
}

export function makeRockBumpTexture(renderer) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      const n = fbm2(x * 0.035, y * 0.035, 5) * 0.7 + fbm2(x * 0.14, y * 0.14, 3) * 0.3;
      const ridge = 1 - Math.abs(fbm2(x * 0.05, y * 0.02, 3) * 2 - 1);
      const v = clamp(40 + n * 150 + ridge * 45, 0, 255);
      image.data[i] = v;
      image.data[i + 1] = v;
      image.data[i + 2] = v;
      image.data[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = LINEAR;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2.2, 2.2);
  tex.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  return tex;
}

// ─────────────────────────────────────────────────────────────────────────────
// Car badges, decals and small props
// ─────────────────────────────────────────────────────────────────────────────

export function makeRoundelTexture() {
  return canvasTexture(
    256,
    256,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const c = W / 2;
      // black outer ring
      ctx.fillStyle = '#070809';
      ctx.beginPath();
      ctx.arc(c, c, 122, 0, Math.PI * 2);
      ctx.fill();
      // chrome ring
      const chrome = ctx.createLinearGradient(0, 0, W, H);
      chrome.addColorStop(0, '#f2f2f2');
      chrome.addColorStop(0.45, '#9da2a8');
      chrome.addColorStop(0.6, '#e9eaec');
      chrome.addColorStop(1, '#7d8288');
      ctx.strokeStyle = chrome;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(c, c, 104, 0, Math.PI * 2);
      ctx.stroke();
      // inner disc clipped to circle
      ctx.save();
      ctx.beginPath();
      ctx.arc(c, c, 99, 0, Math.PI * 2);
      ctx.clip();
      ctx.fillStyle = '#e7edf3';
      ctx.fillRect(c, 0, c, c);
      ctx.fillStyle = '#1f67c4';
      ctx.fillRect(0, 0, c, c);
      ctx.fillStyle = '#1f67c4';
      ctx.fillRect(c, c, c, c);
      ctx.fillStyle = '#e7edf3';
      ctx.fillRect(0, c, c, c);
      // subtle shading
      const shade = ctx.createLinearGradient(0, 0, 0, H);
      shade.addColorStop(0, 'rgba(255,255,255,0.25)');
      shade.addColorStop(0.45, 'rgba(255,255,255,0)');
      shade.addColorStop(1, 'rgba(0,0,0,0.28)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0, W, H);
      ctx.restore();
      // ring lettering
      drawSpacedText(ctx, 'BMW', c, 51, {
        font: '700 29px "Inter"',
        color: '#f4f4f4',
        align: 'center',
        spacing: 5,
      });
    },
    { wrap: false }
  );
}

export function makeM4BadgeTexture() {
  return canvasTexture(
    512,
    144,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      drawMStripes(ctx, 18, 31, 96, 82, 0.18);
      drawSpacedText(ctx, 'M4', 132, 108, {
        font: 'italic 800 126px "Barlow Condensed"',
        color: '#e9eaec',
        align: 'left',
        stroke: 'rgba(0,0,0,0.65)',
        strokeWidth: 4,
        spacing: 2,
      });
      drawSpacedText(ctx, 'COMPETITION', 278, 106, {
        font: '700 25px "Inter"',
        color: 'rgba(233,234,236,0.65)',
        align: 'left',
        spacing: 3,
      });
    },
    { wrap: false }
  );
}

export function makePlateTexture(text = 'APEX · M4') {
  return canvasTexture(
    640,
    144,
    (ctx, W, H) => {
      ctx.fillStyle = '#0b0c0d';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = '#d9dadd';
      ctx.lineWidth = 8;
      ctx.strokeRect(9, 9, W - 18, H - 18);
      ctx.strokeStyle = 'rgba(244,178,87,0.75)';
      ctx.lineWidth = 3;
      ctx.strokeRect(22, 22, W - 44, H - 44);
      drawSpacedText(ctx, text, W / 2, 94, {
        font: '700 68px "Barlow Condensed"',
        color: '#f2f0ea',
        align: 'center',
        spacing: 12,
      });
    },
    { wrap: false }
  );
}

export function makePlaqueTexture(title, subtitle) {
  return canvasTexture(
    1024,
    256,
    (ctx, W, H) => {
      ctx.fillStyle = '#0b0c0d';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.2)';
      ctx.lineWidth = 5;
      ctx.strokeRect(8, 8, W - 16, H - 16);
      drawSpacedText(ctx, title, 48, 138, {
        font: '800 118px "Barlow Condensed"',
        color: '#f4f1e9',
        spacing: 3,
      });
      drawSpacedText(ctx, subtitle, 50, 204, {
        font: '600 34px "Inter"',
        color: '#ffb257',
        spacing: 4,
      });
      drawMStripes(ctx, W - 150, 54, 92, 150, 0.22);
    },
    { wrap: false }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sign textures
// ─────────────────────────────────────────────────────────────────────────────

export function makeStartParkSignTexture() {
  return canvasTexture(
    1536,
    320,
    (ctx, W, H) => {
      signBackground(ctx, W, H, {
        base: '#0a0b0c',
        tint: 'rgba(255, 139, 67, 0.2)',
        border: 'rgba(255, 255, 255, 0.18)',
      });
      drawMStripes(ctx, 92, 56, 80, 208, 0.26);
      drawSpacedText(ctx, 'START PARK', 224, 172, {
        font: '900 172px "Barlow Condensed"',
        color: '#f6f3ec',
        spacing: 8,
        shadow: { color: 'rgba(0,0,0,0.5)', blur: 18, y: 6 },
      });
      drawSpacedText(ctx, 'ALPINE MOTORSPORT HUB', 232, 248, {
        font: '700 39px "Inter"',
        color: '#ffb257',
        spacing: 9,
      });
      drawSpacedText(ctx, '2,140 M', W - 66, 250, {
        font: '700 40px "Inter"',
        color: 'rgba(244,241,233,0.53)',
        align: 'right',
        spacing: 7,
      });
      ctx.fillStyle = 'rgba(244,241,233,0.26)';
      ctx.fillRect(232, 206, W - 310, 2);
    },
    { wrap: false }
  );
}

export function makeGarageSignTexture() {
  return canvasTexture(
    1200,
    300,
    (ctx, W, H) => {
      signBackground(ctx, W, H, {
        base: '#0a0b0c',
        tint: 'rgba(255, 150, 80, 0.2)',
        border: 'rgba(255, 255, 255, 0.16)',
      });
      drawMStripes(ctx, 44, 48, 78, 200, 0.24);
      drawSpacedText(ctx, 'M4 GARAGE', 164, 166, {
        font: '900 148px "Barlow Condensed"',
        color: '#f5f2eb',
        spacing: 6,
      });
      drawSpacedText(ctx, 'SERVICE BAY 01  ·  PAINTWORK  ·  DETAILING', 172, 236, {
        font: '600 31px "Inter"',
        color: '#ffb257',
        spacing: 5,
      });
      drawSpacedText(ctx, 'APEX MOTORSPORT', W - 48, 238, {
        font: '600 25px "Inter"',
        color: 'rgba(244,241,233,0.4)',
        align: 'right',
        spacing: 4,
      });
    },
    { wrap: false }
  );
}

export function makeDealershipSignTexture() {
  return canvasTexture(
    1440,
    320,
    (ctx, W, H) => {
      signBackground(ctx, W, H, {
        base: '#090a0b',
        tint: 'rgba(255, 150, 80, 0.2)',
        border: 'rgba(255, 255, 255, 0.16)',
      });
      drawSpacedText(ctx, 'APEX', 58, 154, {
        font: '900 154px "Barlow Condensed"',
        color: '#f5f2eb',
        spacing: 5,
      });
      drawSpacedText(ctx, 'DEALERSHIP', 60, 252, {
        font: 'italic 800 76px "Barlow Condensed"',
        color: '#ffb257',
        spacing: 10,
      });
      drawSpacedText(ctx, 'TOYOTA  ·  BMW  ·  FERRARI  ·  LAMBORGHINI  ·  MERCEDES', W - 48, 250, {
        font: '600 26px "Inter"',
        color: 'rgba(244,241,233,0.52)',
        align: 'right',
        spacing: 3,
      });
      drawSpacedText(ctx, '186 CARS  /  SHOWROOM OPEN', W - 48, 100, {
        font: '600 25px "Inter"',
        color: 'rgba(255,178,87,0.6)',
        align: 'right',
        spacing: 4,
      });
    },
    { wrap: false }
  );
}

export function makeLabSignTexture() {
  return canvasTexture(
    1200,
    300,
    (ctx, W, H) => {
      signBackground(ctx, W, H, {
        base: '#0b0c0d',
        tint: 'rgba(255, 90, 48, 0.18)',
        border: 'rgba(255, 255, 255, 0.16)',
      });
      drawSpacedText(ctx, 'APEX', 46, 130, {
        font: '900 128px "Barlow Condensed"',
        color: '#f5f2eb',
        spacing: 8,
      });
      drawSpacedText(ctx, 'PERFORMANCE LAB', 48, 232, {
        font: '800 90px "Barlow Condensed"',
        color: '#ffb257',
        spacing: 5,
      });
      drawSpacedText(ctx, 'TURBO · TWIN-TURBO · SUPERCHARGER · NITROUS · TIRES', 763, 124, {
        font: '600 25px "Inter"',
        color: 'rgba(244,241,233,0.52)',
        spacing: 2,
      });
      drawSpacedText(ctx, 'NINE PARTS  ·  OPEN NOW', 763, 170, {
        font: '600 23px "Inter"',
        color: 'rgba(255,178,87,0.62)',
        spacing: 4,
      });
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(763, 196, 390, 2);
    },
    { wrap: false }
  );
}

export function makeCircuitSignTexture() {
  return canvasTexture(
    1536,
    256,
    (ctx, W, H) => {
      signBackground(ctx, W, H, {
        base: '#0a0b0c',
        tint: 'rgba(255, 130, 58, 0.22)',
        border: 'rgba(255, 255, 255, 0.17)',
      });
      drawSpacedText(ctx, 'APEX CIRCUIT', W / 2, 148, {
        font: '900 154px "Barlow Condensed"',
        color: '#f6f3ec',
        align: 'center',
        spacing: 13,
      });
      drawSpacedText(ctx, 'RACE DAY  ·  3 LAPS  ·  7 AI DRIVERS', W / 2, 216, {
        font: '600 29px "Inter"',
        color: '#ffb257',
        align: 'center',
        spacing: 5,
      });
      // checkered ends
      for (let side = 0; side < 2; side += 1) {
        const ox = side === 0 ? 28 : W - 138;
        for (let row = 0; row < 4; row += 1) {
          for (let col = 0; col < 4; col += 1) {
            ctx.fillStyle = (row + col) % 2 === 0 ? '#f4f1e9' : 'rgba(244,241,233,0.08)';
            ctx.fillRect(ox + col * 26, 218 + (row - 1) * 14, 26, 14);
          }
        }
      }
    },
    { wrap: false }
  );
}

export function makeClosedBarrierTexture() {
  return canvasTexture(
    1024,
    192,
    (ctx, W, H) => {
      ctx.fillStyle = '#c88a1f';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0c0d0e';
      ctx.fillRect(0, 0, W, 22);
      ctx.fillRect(0, H - 22, W, 22);
      for (let x = -H; x < W + H; x += 120) {
        ctx.save();
        ctx.translate(x, 0);
        ctx.fillStyle = 'rgba(10,11,12,0.85)';
        ctx.beginPath();
        ctx.moveTo(0, H);
        ctx.lineTo(44, H);
        ctx.lineTo(44 + H, 0);
        ctx.lineTo(H, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = 'rgba(8,9,10,0.88)';
      ctx.fillRect(170, 36, W - 340, H - 72);
      drawSpacedText(ctx, 'ALPINE LOOP  ·  RACE DAY', W / 2, 126, {
        font: '800 74px "Barlow Condensed"',
        color: '#f4f1e9',
        align: 'center',
        spacing: 12,
      });
    },
    { wrap: false }
  );
}

export function makeBrandBoardTexture() {
  return canvasTexture(
    1024,
    512,
    (ctx, W, H) => {
      ctx.fillStyle = '#0a0b0c';
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,255,0.14)';
      ctx.lineWidth = 5;
      ctx.strokeRect(10, 10, W - 20, H - 20);
      drawSpacedText(ctx, 'THE FASTEST IS HERE', 52, 100, {
        font: '600 31px "Inter"',
        color: '#ffb257',
        spacing: 5,
      });
      drawSpacedText(ctx, 'LAMBORGHINI', 50, 224, {
        font: '900 104px "Barlow Condensed"',
        color: '#f4f1e9',
        spacing: 2,
      });
      drawSpacedText(ctx, 'AVENTADOR SVJ', 50, 344, {
        font: 'italic 800 114px "Barlow Condensed"',
        color: '#ffb257',
        spacing: 1,
      });
      drawSpacedText(ctx, 'Toyota · Ferrari · BMW · Lamborghini · 186 cars', 52, 438, {
        font: '500 29px "Inter"',
        color: 'rgba(244,241,233,0.58)',
        spacing: 1,
      });
    },
    { wrap: false }
  );
}

export function makeTextDecal(text, options = {}) {
  const {
    width = 1024,
    height = 256,
    color = '#f4f1e9',
    bg = 'rgba(0,0,0,0)',
    font = '700 150px "Barlow Condensed"',
    spacing = 6,
    border = null,
    stripes = false,
  } = options;
  return canvasTexture(
    width,
    height,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      if (bg !== 'rgba(0,0,0,0)' && bg !== 'transparent') {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, W, H);
      }
      if (border) {
        ctx.strokeStyle = border;
        ctx.lineWidth = 8;
        ctx.strokeRect(6, 6, W - 12, H - 12);
      }
      drawSpacedText(ctx, text, W / 2, H * 0.68, {
        font,
        color,
        align: 'center',
        spacing,
      });
      if (stripes) drawMStripes(ctx, 26, H * 0.22, 70, H * 0.56, 0.22);
    },
    { wrap: false }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Ground graphics
// ─────────────────────────────────────────────────────────────────────────────

export function makeM4BayDecal() {
  return canvasTexture(
    512,
    1024,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      // outer bay line, worn paint
      ctx.strokeStyle = 'rgba(238,235,225,0.78)';
      ctx.lineWidth = 12;
      ctx.beginPath();
      ctx.roundRect(26, 26, W - 52, H - 52, 8);
      ctx.stroke();
      // corner accents
      ctx.strokeStyle = 'rgba(255,178,87,0.95)';
      ctx.lineWidth = 16;
      const c = 74;
      const m = 48;
      const corners = [
        [m, m, 1, 1],
        [W - m, m, -1, 1],
        [m, H - m, 1, -1],
        [W - m, H - m, -1, -1],
      ];
      corners.forEach(([x, y, sx, sy]) => {
        ctx.beginPath();
        ctx.moveTo(x, y + sy * c);
        ctx.lineTo(x, y);
        ctx.lineTo(x + sx * c, y);
        ctx.stroke();
      });
      drawSpacedText(ctx, 'M4', W / 2, 600, {
        font: 'italic 800 320px "Barlow Condensed"',
        color: 'rgba(255,178,87,0.92)',
        align: 'center',
        spacing: 4,
      });
      drawSpacedText(ctx, 'COMPETITION', W / 2, 690, {
        font: '700 36px "Inter"',
        color: 'rgba(240,237,228,0.7)',
        align: 'center',
        spacing: 9,
      });
      drawMStripes(ctx, 132, 812, 250, 34, 0.2);
      drawSpacedText(ctx, 'RESERVED  /  START BAY', W / 2, 912, {
        font: '600 25px "Inter"',
        color: 'rgba(240,237,228,0.5)',
        align: 'center',
        spacing: 4,
      });
    },
    { wrap: false }
  );
}

export function makeGroundTextDecal(text, options = {}) {
  const {
    width = 768,
    height = 256,
    font = '800 144px "Barlow Condensed"',
    color = 'rgba(240,237,228,0.72)',
    spacing = 8,
  } = options;
  return canvasTexture(
    width,
    height,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      drawSpacedText(ctx, text, W / 2, H * 0.7, {
        font,
        color,
        align: 'center',
        spacing,
      });
    },
    { wrap: false }
  );
}

export function makeArrowDecal(color = 'rgba(255,178,87,0.88)', double = false) {
  return canvasTexture(
    256,
    512,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = color;
      const drawChevron = (y) => {
        ctx.beginPath();
        ctx.moveTo(W / 2, y);
        ctx.lineTo(W - 36, y + 150);
        ctx.lineTo(W - 86, y + 198);
        ctx.lineTo(W / 2, y + 88);
        ctx.lineTo(86, y + 198);
        ctx.lineTo(36, y + 150);
        ctx.closePath();
        ctx.fill();
      };
      if (double) drawChevron(52);
      drawChevron(double ? 216 : 128);
    },
    { wrap: false }
  );
}

export function makeCheckeredDecal(cols = 18, rows = 2) {
  const size = 128;
  return canvasTexture(
    cols * size,
    rows * size,
    (ctx, W, H) => {
      for (let row = 0; row < rows; row += 1) {
        for (let col = 0; col < cols; col += 1) {
          ctx.fillStyle = (row + col) % 2 === 0 ? 'rgba(240,237,228,0.88)' : 'rgba(10,11,12,0.9)';
          ctx.fillRect(col * size, row * size, size, size);
        }
      }
    },
    { wrap: true, repeatX: 1, repeatY: 1 }
  );
}

export function makeHazardTexture() {
  return canvasTexture(
    128,
    128,
    (ctx, W, H) => {
      ctx.fillStyle = '#e0a31e';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#0b0c0d';
      for (let x = -H; x < W + H; x += 64) {
        ctx.beginPath();
        ctx.moveTo(x, H);
        ctx.lineTo(x + 26, H);
        ctx.lineTo(x + 26 + H, 0);
        ctx.lineTo(x + H, 0);
        ctx.closePath();
        ctx.fill();
      }
    },
    { repeatX: 2, repeatY: 1, wrap: true }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Effects
// ─────────────────────────────────────────────────────────────────────────────

export function makeContactShadowTexture() {
  return canvasTexture(
    256,
    512,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W / 2, H / 2, 8, W / 2, H / 2, W * 0.58);
      g.addColorStop(0, 'rgba(0,0,0,0.82)');
      g.addColorStop(0.42, 'rgba(0,0,0,0.58)');
      g.addColorStop(0.78, 'rgba(0,0,0,0.16)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(1, 1.85);
      ctx.translate(-W / 2, -H / 2);
      ctx.fillStyle = g;
      ctx.fillRect(-W / 2, -H / 2, W * 2, H * 2);
      ctx.restore();
    },
    { wrap: false }
  );
}

export function makeSmokeTexture() {
  return canvasTexture(
    128,
    128,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const rand = mulberry32(991);
      for (let i = 0; i < 9; i += 1) {
        const x = W * (0.3 + rand() * 0.4);
        const y = H * (0.3 + rand() * 0.4);
        const r = W * (0.18 + rand() * 0.22);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, 'rgba(255,255,255,0.2)');
        g.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, W, H);
      }
    },
    { wrap: false }
  );
}

export function makeGlowTexture() {
  return canvasTexture(
    128,
    128,
    (ctx, W, H) => {
      ctx.clearRect(0, 0, W, H);
      const g = ctx.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, W / 2);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(0.25, 'rgba(255,255,255,0.65)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.16)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    },
    { wrap: false }
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Sky / environment
// ─────────────────────────────────────────────────────────────────────────────

export function makeSkyEquirect(renderer) {
  const W = 2048;
  const H = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');

  // Sky gradient (top = zenith; horizon around v = 0.5)
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0.0, '#0e2138');
  sky.addColorStop(0.2, '#1d3d62');
  sky.addColorStop(0.36, '#5b7ea5');
  sky.addColorStop(0.455, '#e8a477');
  sky.addColorStop(0.5, '#ffc78f');
  sky.addColorStop(0.535, '#8c7664');
  sky.addColorStop(0.62, '#3d3833');
  sky.addColorStop(1.0, '#171615');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // Sun direction: low on the horizon, left of the Start Park sign from the title camera.
  // Matches the DirectionalLight direction (-0.28, 0.23, -0.93).
  const sunU = 0.146;
  const sunV = 0.597;
  const sx = sunU * W;
  const sy = (1 - sunV) * H;

  // Broad warm bloom around the sun
  const warm = ctx.createRadialGradient(sx, sy, 0, sx, sy, W * 0.34);
  warm.addColorStop(0, 'rgba(255, 226, 178, 0.95)');
  warm.addColorStop(0.05, 'rgba(255, 196, 128, 0.78)');
  warm.addColorStop(0.2, 'rgba(255, 142, 82, 0.32)');
  warm.addColorStop(0.5, 'rgba(255, 120, 70, 0.08)');
  warm.addColorStop(1, 'rgba(255, 120, 70, 0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, W, H);

  // Sun core
  const core = ctx.createRadialGradient(sx, sy, 0, sx, sy, W * 0.028);
  core.addColorStop(0, 'rgba(255,253,244,1)');
  core.addColorStop(0.36, 'rgba(255,229,178,0.98)');
  core.addColorStop(0.7, 'rgba(255,167,90,0.42)');
  core.addColorStop(1, 'rgba(255,140,70,0)');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(sx, sy, W * 0.03, 0, Math.PI * 2);
  ctx.fill();

  // Soft high clouds – long streaks near the horizon and higher wisps.
  const rand = mulberry32(0x51c1);
  const cloud = (cx, cy, cw, ch, alpha, color) => {
    ctx.save();
    ctx.filter = `blur(${Math.round(10 + ch * 0.22)}px)`;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, cw * 0.55);
    g.addColorStop(0, `rgba(${color}, ${alpha})`);
    g.addColorStop(0.5, `rgba(${color}, ${alpha * 0.55})`);
    g.addColorStop(1, `rgba(${color}, 0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, ch, (rand() - 0.5) * 0.12, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  for (let i = 0; i < 26; i += 1) {
    const cx = rand() * W;
    const band = rand();
    const cy = H * (0.24 + band * 0.2);
    const nearSun = Math.exp(-((cx - sx) ** 2 + (cy - sy) ** 2) / (W * 0.13) ** 2);
    const alpha = 0.1 + rand() * 0.16 + nearSun * 0.16;
    const color = rand() > 0.55 ? '48, 63, 86' : '255, 195, 148';
    cloud(cx, cy, W * (0.035 + rand() * 0.08), H * (0.008 + rand() * 0.016), alpha, color);
  }
  // Pink-orange mackerel bands closer to the horizon
  for (let i = 0; i < 22; i += 1) {
    const cx = rand() * W;
    const cy = H * (0.4 + rand() * 0.065);
    const color = rand() > 0.4 ? '255, 190, 142' : '88, 92, 110';
    cloud(cx, cy, W * (0.025 + rand() * 0.055), H * (0.006 + rand() * 0.011), 0.2 + rand() * 0.22, color);
  }

  // Deepen the zenith after cloud pass
  const zenith = ctx.createLinearGradient(0, 0, 0, H * 0.36);
  zenith.addColorStop(0, 'rgba(7, 20, 38, 0.55)');
  zenith.addColorStop(1, 'rgba(7, 20, 38, 0)');
  ctx.fillStyle = zenith;
  ctx.fillRect(0, 0, W, H * 0.36);

  // A handful of high-altitude stars on the dark side of the sky
  for (let i = 0; i < 85; i += 1) {
    const x = rand() * W;
    const y = H * (0.02 + rand() * 0.23);
    const a = 0.2 + rand() * 0.55;
    const r = 0.6 + rand() * 1.1;
    ctx.fillStyle = `rgba(225, 235, 255, ${a})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Below horizon: dim earth tone (mostly hidden by terrain)
  const below = ctx.createLinearGradient(0, H * 0.52, 0, H);
  below.addColorStop(0, 'rgba(120, 91, 68, 0.25)');
  below.addColorStop(0.35, 'rgba(25, 23, 21, 0.9)');
  below.addColorStop(1, '#0b0b0b');
  ctx.fillStyle = below;
  ctx.fillRect(0, H * 0.5, W, H * 0.5);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = SRGB;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
  texture.needsUpdate = true;
  return texture;
}

export { drawSpacedText, drawMStripes, signBackground };
