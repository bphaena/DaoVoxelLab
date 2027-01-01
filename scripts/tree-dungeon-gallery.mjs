/**
 * Renders the Giant Hollow Spirit-Tree with the game's own mesher, materials, props and lighting.
 *
 *   node scripts/tree-dungeon-gallery.mjs                 # every sheet
 *   node scripts/tree-dungeon-gallery.mjs cutaway arena   # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   tree-dungeon-golden-hour.png     the whole tree at golden hour, from the entry side and from behind
 *   tree-dungeon-night-lantern.png   the same views by lantern light
 *   tree-dungeon-cutaway.png         cut open: half the trunk sliced away, and one quarter of it
 *   tree-dungeon-climb.png           the climb at eye level, root to crown, beside the 1.8-voxel cultivator
 *   tree-dungeon-climb-night.png     the rooms and a bridge again by lantern light
 *   tree-dungeon-arena.png           the boss crown: from the gate, from above, its open sky, and at night
 *   tree-dungeon-details.png         the arches, bridges, treasury and gate up close
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page.
 */
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tmp');
const ONLY = process.argv.slice(2);

// ============================================================================ the page

const VIRTUAL = 'virtual:tree-dungeon-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { stampBlueprint } from '/src/voxel/prefabs/index.ts';
import { PropRenderer } from '/src/voxel/props/index.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { getTreeDungeon, treeProps } from '/src/voxel/treeDungeon/index.ts';

const SIZE = 192, HEIGHT = 128, GROUND = 8;
const GRASS = 2, DIRT = 3, TRUNK = 21, NEEDLES = 22, MOSS = 6;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);
const world = new VoxelWorld(SIZE, HEIGHT, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.setViewRadius(18);
const props = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 400 });
scene.add(props.group);
const hero = buildEntity('cultivator', { material: createEntityMaterial(materials.uniforms) });
applyPose(hero, 0.4, 'idle');
scene.add(hero.root);

// The game keeps its shadow map ahead of a player; from this far off it has to sit on the tree.
const aimShadow = env.updateShadowFrustum.bind(env);
env.updateShadowFrustum = () => {
  const eye = camera.position.clone(), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  camera.position.set(SIZE / 2, eye.y, SIZE / 2).addScaledVector(f, -30);
  aimShadow();
  camera.position.copy(eye);
};

// ---------------------------------------------------------------------------- the forest

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const MID = SIZE / 2;
const groundAt = (x, z) => {
  const far = Math.max(0, Math.hypot(x - MID, z - MID) - 36);
  return Math.round(GROUND + Math.min(9, far * 0.13) * (0.55 + 0.45 * Math.sin(x * 0.07 + 1) * Math.cos(z * 0.06)));
};
for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
  const g = groundAt(x, z);
  world.fill(x, 1, z, x, g - 1, z, DIRT);
  world.setBlock(x, g, z, hash(x, z, 3) < 0.05 ? MOSS : GRASS);
}
/** Where the far cameras stand, in local points: no pine may grow in front of them. */
const FAR = [[-52, 34, 140], [112, 52, -84], [22, 46, 142], [122, 62, 128]];
const inView = (x, z) => FAR.some(([ex, , ez]) => {
  const dx = ex - 22, dz = ez - 22, q = ((x - MID) * dx + (z - MID) * dz) / (dx * dx + dz * dz);
  return q > 0 && Math.hypot(x - MID - dx * q, z - MID - dz * q) < 24 - 12 * q;
});
for (let i = 0; i < 520; i++) {
  const x = Math.floor(6 + hash(i, 1, 1) * (SIZE - 12)), z = Math.floor(6 + hash(i, 2, 1) * (SIZE - 12)), d = Math.hypot(x - MID, z - MID);
  if (d < 41 || inView(x, z)) continue;
  const g = groundAt(x, z) + 1, h = 9 + Math.floor(hash(i, 3, 1) * 8);
  if (world.getBlock(x, g, z) !== 0) continue;
  world.fill(x, g, z, x, g + h - 2, z, TRUNK);
  for (let y = 3; y <= h; y++) {
    const r = ((h - y) / h) * 4 * (y % 2 ? 1 : 0.7) + 0.5;
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++)
      if (Math.hypot(dx, dz) <= r && world.getBlock(x + dx, g + y, z + dz) === 0) world.setBlock(x + dx, g + y, z + dz, NEEDLES);
  }
}

// ---------------------------------------------------------------------------- the tree

const tree = getTreeDungeon(), D = tree.dims;
// The floor layer replaces the turf, so the ways in are level with the meadow.
const O = { x: MID - 22, y: GROUND, z: MID - 22 };
stampBlueprint(world, tree, O, 0);
const whole = world.snapshot();
const furniture = treeProps({ blueprint: tree, origin: O, rotation: 0 });
let cutNow = null;

/** Open the tree: everything for which 'gone(local x, y, z)' holds is lifted out. */
function cut(gone, key) {
  if (cutNow === key) return;
  cutNow = key;
  world.restore(whole);
  if (gone) for (let y = 1; y < D.y; y++) for (let z = -1; z <= D.z; z++) for (let x = -1; x <= D.x; x++) if (gone(x, y, z)) world.setBlock(O.x + x, O.y + y, O.z + z, 0);
  props.setProps(furniture.filter((p) => !gone || !gone(p.x - O.x, p.y - O.y, p.z - O.z)));
  env.lanterns.rescan();
  chunks.flush();
}
const HALF = (x, y, z) => z > 22;
const QUARTER = (x, y, z) => z > 22 && x > 22 && y < 82;

function resize(w, h) {
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
}

const V = (p) => new THREE.Vector3(O.x + p[0] + 0.5, O.y + p[1], O.z + p[2] + 0.5);
/** One frame. 'eye' and 'look' are local points; 'who' puts the cultivator on a feet cell, turned to an angle. */
function shoot({ size = [1280, 960], eye, look, night = false, fov = 70, who = null, cave = 0, cutaway = null }) {
  cut(cutaway === 'half' ? HALF : cutaway === 'quarter' ? QUARTER : null, cutaway);
  resize(...size);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  hero.root.visible = !!who;
  if (who) { hero.root.position.copy(V(who)); hero.root.rotation.y = (who[3] ?? 0) * Math.PI / 180; }
  env.setNight(night, true);
  env.setCave(cave);
  const e = V(eye), l = V(look);
  env.setDebugCamera(e, l);
  env.finishTransition();
  for (let i = 0; i < 30; i++) env.update(0.05);
  props.update(0.016, e);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Captioned tiles in rows; each tile draws itself when its turn comes. */
function sheet(columns, tiles) {
  const [w, h] = tiles[0].size ?? [1280, 960], cap = 46, rows = Math.ceil(tiles.length / columns);
  const c = document.createElement('canvas');
  c.width = columns * w;
  c.height = rows * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  tiles.forEach((t, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(shoot(t), x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '24px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 18, y + h + cap / 2, w - 36);
  });
  return c.toDataURL('image/png');
}

const TALL = [1400, 1750], WIDE = [1600, 1100];
const exterior = (night) => [
  { caption: 'From the south-west, entry side' + (night ? ', by lantern light' : ', golden hour'), size: TALL, fov: 40, eye: FAR[0], look: [22, 41, 22], night },
  { caption: 'From the north-east: the last stair climbing to the crown', size: TALL, fov: 40, eye: FAR[1], look: [22, 42, 22], night },
];

const INSIDE = (night) => [
  { caption: '2  Root Cavern', eye: [21, 3, 33], look: [22, 6.5, 14], who: [19.5, 1, 28.5, 200], night },
  { caption: '3  Up the root stair, over the west arch', eye: [16.4, 14.6, 29.6], look: [13.5, 8.4, 16], who: [13, 9, 21, 330], night, fov: 78 },
  { caption: '4  Lower chamber: the nursery', eye: [28.5, 20, 29], look: [18, 22.5, 14], who: [24.5, 17, 24, 215], night },
  { caption: '5  Hanging bridge through the lower chamber', eye: [22, 28.6, 12.5], look: [22, 25.5, 30], who: [22, 26, 20, 0], night },
  { caption: '6  Upper chamber under the dome', eye: [16.5, 35.8, 29.5], look: [27, 42, 14], who: [21, 33, 24, 140], night, fov: 80 },
];
const SHEETS = {
  'golden-hour': () => sheet(2, exterior(false)),
  'night-lantern': () => sheet(2, exterior(true)),
  cutaway: () => sheet(2, [
    { caption: 'Sliced through the middle: cavern, two chambers, bridges outside, open crown', size: TALL, fov: 42, eye: FAR[2], look: [22, 40, 22], cutaway: 'half' },
    { caption: 'One quarter lifted out', size: TALL, fov: 35, eye: FAR[3], look: [22, 39, 22], cutaway: 'quarter' },
  ]),
  climb: () => sheet(3, [
    { caption: '1  The south root arch', eye: [25.5, 3, 53], look: [22, 6, 30], who: [22, 1, 44.5, 20], fov: 62 },
    ...INSIDE(false),
    { caption: '7  Out of the west portal', eye: [1.5, 51.2, 26.5], look: [11, 50.2, 20.6], who: [7, 48, 22.4, 100], fov: 70 },
    { caption: '8  The south hanging bridge', eye: [6, 52.4, 41], look: [26, 49, 39.5], who: [14, 49, 40, 250] },
    { caption: '9  The last stair to the crown gate', eye: [37, 55.5, 4.6], look: [16, 62, 4], who: [30, 54, 4, 90] },
  ]),
  'climb-night': () => sheet(2, [...INSIDE(true), { caption: 'The east bridge by spirit lantern', eye: [40, 53.4, 37], look: [39.5, 50, 12], who: [40, 49, 27, 180], night: true }]),
  arena: () => sheet(2, [
    { caption: 'Out of the gate onto the crown: 25 x 25 clear, open sky', size: WIDE, eye: [10.5, 65.2, 7.5], look: [27, 64, 29], who: [13.5, 62, 11.5, 215], fov: 76 },
    { caption: 'The crown from the air', size: WIDE, eye: [-16, 108, 62], look: [22, 60, 21], fov: 46 },
    { caption: 'Lying on the boss floor, looking up', size: WIDE, eye: [22, 61.6, 30], look: [22, 82, 17], fov: 96 },
    { caption: 'The crown at night', size: WIDE, eye: [8, 67, 34], look: [30, 62.5, 15], who: [17, 61, 27, 240], fov: 78, night: true },
  ]),
  details: () => sheet(2, [
    { caption: 'Roots and arch', size: WIDE, eye: [2, 7, 66], look: [22, 9, 30], fov: 56, who: [22, 1, 45, 0] },
    { caption: 'East bridge under the eaves', size: WIDE, eye: [41, 53.4, 37.5], look: [39, 50, 12], who: [40, 49, 27, 180], fov: 74 },
    { caption: 'The treasury burl in the east rim', size: WIDE, eye: [27, 64.6, 24.5], look: [40, 64, 21.8], who: [34, 61, 20, 250], fov: 62, night: true },
    { caption: 'The crown gate from the floor', size: WIDE, eye: [17, 63.4, 22], look: [11, 67, 6], who: [13.5, 61, 13, 180], fov: 66 },
  ]),
};
window.__gallery = { sheets: Object.keys(SHEETS), sheet: (name) => SHEETS[name](), shoot: (o) => shoot(o).toDataURL('image/png') };
`;

// ============================================================================ driver

const vite = await createServer({
  root: ROOT,
  configFile: false,
  appType: 'custom',
  logLevel: 'warn',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: {
    entries: [],
    include: ['three', ...['EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map((n) => `three/examples/jsm/postprocessing/${n}.js`)],
  },
  plugins: [{
    name: 'tree-dungeon-gallery',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
  }],
});
const http = createHttpServer((req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html');
    res.end(PAGE);
  } else vite.middlewares(req, res, () => { res.statusCode = 404; res.end(); });
});
await new Promise((ok) => http.listen(0, '127.0.0.1', ok));

const browser = await chromium.launch({
  args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'],
});
let failed = false;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
  page.setDefaultTimeout(900000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 180000 });
  await mkdir(OUT, { recursive: true });
  const known = await page.evaluate(() => window.__gallery.sheets);
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  for (const name of ONLY.length ? ONLY : known) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => window.__gallery.sheet(n), name);
    const file = path.join(OUT, `tree-dungeon-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
