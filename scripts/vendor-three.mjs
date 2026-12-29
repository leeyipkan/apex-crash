// Copies the Three.js runtime + the dependency closure of the addons the game uses
// into vendor/three so GitHub Pages can serve the game without node_modules.
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';

const root = process.cwd();
const srcRoot = resolve(root, 'node_modules/three');
const outRoot = resolve(root, 'vendor/three');

const entries = [
  'examples/jsm/postprocessing/EffectComposer.js',
  'examples/jsm/postprocessing/RenderPass.js',
  'examples/jsm/postprocessing/UnrealBloomPass.js',
  'examples/jsm/postprocessing/OutputPass.js',
  'examples/jsm/utils/BufferGeometryUtils.js',
  'examples/jsm/geometries/RoundedBoxGeometry.js',
  'examples/jsm/loaders/GLTFLoader.js',
];

const seen = new Set();
const queue = [...entries];
const bare = new Set();
const skippedBuild = new Set();

function modulesIn(code) {
  const specs = [];
  const staticRe = /(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
  for (const m of code.matchAll(staticRe)) specs.push(m[1]);
  const dynamicRe = /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
  for (const m of code.matchAll(dynamicRe)) specs.push(m[1]);
  return specs;
}

while (queue.length) {
  const rel = queue.pop();
  if (seen.has(rel)) continue;
  seen.add(rel);
  const abs = join(srcRoot, rel);
  const code = readFileSync(abs, 'utf8');
  for (const spec of modulesIn(code)) {
    if (spec.startsWith('.')) {
      const resolved = posix.normalize(posix.join(posix.dirname(rel), spec));
      if (resolved.startsWith('build/')) {
        skippedBuild.add(`${rel} -> ${resolved}`);
        continue;
      }
      queue.push(resolved);
    } else if (spec === 'three') {
      // mapped by the import map
    } else if (spec.startsWith('three/addons/')) {
      queue.push('examples/jsm/' + spec.slice('three/addons/'.length));
    } else if (spec.startsWith('three/')) {
      bare.add(`${rel} -> ${spec}`);
    } else {
      bare.add(`${rel} -> ${spec}`);
    }
  }
}

rmSync(outRoot, { recursive: true, force: true });
mkdirSync(outRoot, { recursive: true });

const extra = ['LICENSE', 'build/three.module.js', 'build/three.core.js'];
const copied = [];
for (const rel of [...extra, ...seen]) {
  const src = join(srcRoot, rel);
  const dest = join(outRoot, rel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  copied.push(rel);
}

if (bare.size) {
  console.error('Unresolved imports:');
  for (const line of [...bare].sort()) console.error('  ' + line);
}
if (skippedBuild.size) {
  console.log('Build imports skipped (already vendored):');
  for (const line of [...skippedBuild].sort()) console.log('  ' + line);
}
writeFileSync(join(outRoot, 'VENDORED.md'), [
  '# Vendored Three.js',
  '',
  'Runtime and addon files copied from `three@' + JSON.parse(readFileSync(join(root, 'node_modules/three/package.json'), 'utf8')).version + '`',
  'for static hosting (GitHub Pages). Only the dependency closure imported by the game is included.',
  'Three.js is MIT licensed; see `LICENSE` in this folder.',
  '',
  'Files:',
  '',
  ...[...new Set(copied)].sort().map((f) => '- `' + f + '`'),
  '',
].join('\n'));

console.log(`Copied ${copied.length} files to vendor/three:`);
for (const f of copied.sort()) console.log('  ' + f);
if (bare.size) process.exitCode = 1;
