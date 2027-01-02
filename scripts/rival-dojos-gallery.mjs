/**
 * Renders the two rival dojos with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/rival-dojos-gallery.mjs                # every sheet
 *   node scripts/rival-dojos-gallery.mjs iron-interior  # only this one
 *
 * Writes tmp/rival-dojos-<sheet>.png (needs Playwright + Chromium):
 *   golden-hour, night-lantern        both compounds from two sides
 *   cutaway                           sliced through the hall, along the axis, and with the roofs off
 *   iron-interior, bamboo-interior    every room at eye level, day and night
 *   iron-grounds, bamboo-grounds      gate, yard, sparring floor and anchor pads at eye level
 *   palettes                          both in other regions' materials
 *
 * Every figure is the 1.8-voxel cultivator. No dev server needed: it starts its own Vite in
 * middleware mode and serves one virtual page. Both schools use town catalog props only, so nothing
 * is added to the catalog.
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

const VIRTUAL = 'virtual:rival-dojos-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { meshChunk } from '/src/voxel/ChunkMesher.ts';
import { PropRenderer, getProp, propGeometry } from '/src/voxel/props/index.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { DOJOS, dojoGlow, dojoOriginY, dojoProps, getDojo, stampDojo } from '/src/voxel/rivalDojos/index.ts';

const SIZE = 160, GROUND = 12, FLOOR = GROUND + 1, MID = 80;
const B = { GRASS: 2, DIRT: 3, TRUNK: 21, NEEDLES: 22 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.setViewRadius(18);
const props = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 300 });
scene.add(props.group);
const hero = buildEntity('cultivator', { material: createEntityMaterial(materials.uniforms) });
applyPose(hero, 0.4, 'idle');
scene.add(hero.root);

// The game keeps its shadow map ahead of a player; from far off it has to sit on the subject.
const aimShadow = env.updateShadowFrustum.bind(env);
let far = false;
env.updateShadowFrustum = () => {
  if (!far) return aimShadow();
  const eye = camera.position.clone(), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  camera.position.set(MID, eye.y, MID).addScaledVector(f, -30);
  aimShadow();
  camera.position.copy(eye);
};

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';

function shoot(w, h, eye, look, night, fov) {
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, look);
  env.finishTransition();
  for (let i = 0; i < 12; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Captioned tiles in rows; each tile draws itself when its turn comes. */
function sheet(columns, w, h, tiles) {
  const cap = 38, rows = Math.ceil(tiles.length / columns), c = document.createElement('canvas');
  c.width = columns * w;
  c.height = rows * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  tiles.forEach((t, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(t.draw(w, h), x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '21px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + h + cap / 2, w - 28);
  });
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- compounds

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function pines() {
  for (let i = 0; i < 240; i++) {
    const x = Math.floor(5 + hash(i, 1, 1) * (SIZE - 10)), z = Math.floor(5 + hash(i, 2, 1) * (SIZE - 10)), r = Math.hypot(x - MID, z - MID);
    // None near the plot, none in front of a camera.
    if (r < 42 || (z > MID + 14 && Math.abs(x - MID) < 62) || world.getBlock(x, FLOOR, z) !== 0) continue;
    const h = 8 + Math.floor(hash(i, 3, 1) * 7);
    world.fill(x, FLOOR, z, x, FLOOR + h - 2, z, B.TRUNK);
    for (let y = 3; y <= h; y++) {
      const q = ((h - y) / h) * 3.6 * (y % 2 ? 1 : 0.7) + 0.5;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) <= q && world.getBlock(x + dx, FLOOR + y - 1, z + dz) === 0) world.setBlock(x + dx, FLOOR + y - 1, z + dz, B.NEEDLES);
    }
  }
}

let O = null, D = null;
/** Stand a school on the meadow. cut keeps only the part north of z, west of x or below y. */
function setDojo(id, palette, cut) {
  const key = JSON.stringify([id, palette, cut]);
  if (stage === key) return;
  stage = key;
  const dojo = getDojo(id);
  D = dojo.dims;
  world.restore(meadow);
  O = { x: MID - (D.x >> 1), y: dojoOriginY(dojo, FLOOR), z: MID - (D.z >> 1) };
  stampDojo(world, dojo, O, 0, palette);
  pines();
  const kept = (x, y, z) => !cut || !((cut.z && z >= O.z + cut.z) || (cut.x && x >= O.x + cut.x) || (cut.y && y >= O.y + cut.y));
  if (cut) for (let z = 0; z < SIZE; z++) for (let y = 1; y < 64; y++) for (let x = 0; x < SIZE; x++) if (!kept(x, y, z)) world.setBlock(x, y, z, 0);
  props.setProps(dojoProps(dojo, O, 0).filter((p) => kept(p.x, p.y, p.z)));
  env.lanterns.rescan();
  chunks.flush();
}

/** eye, look, who: local points of the compound; who stands on a feet cell, turned by degrees (0 = north). */
const tile = (caption, id, { eye, look, who = null, night = false, fov = 40, palette, cut }) => ({
  caption,
  draw(w, h) {
    setDojo(id, palette, cut);
    const at = (p) => new THREE.Vector3(O.x + p[0] + 0.5, O.y + p[1], O.z + p[2] + 0.5);
    // Close shots keep the shadow map where the game puts it; far ones aim it at the compound.
    far = at(eye).distanceTo(at([22, 3, 19])) > 34;
    hero.root.visible = !!who;
    if (who) { hero.root.position.copy(at(who)); hero.root.rotation.y = who[3] * Math.PI / 180; }
    return shoot(w, h, at(eye), at(look), night, fov);
  },
});
const IRON = 'iron_fist_foundry_dojo', BAMBOO = 'bamboo_mist_sword_dojo';
const NAME = { [IRON]: 'Redstone Iron-Fist Foundry Dojo', [BAMBOO]: 'Bamboo-Mist Sword Pavilion' };
const outside = (night) => sheet(2, 1500, 1050, [IRON, BAMBOO].flatMap((id) => [
  tile(NAME[id] + ', from the south-west', id, { eye: [-18, 36, 76], look: [21, 9.5, 18], night }),
  tile(NAME[id] + ', from the south-east', id, { eye: [64, 33, 71], look: [23, 9.5, 18], night }),
]));
const SHEETS = {
  'golden-hour': () => outside(false),
  'night-lantern': () => outside(true),
  cutaway: () => sheet(3, 1200, 900, [IRON, BAMBOO].flatMap((id) => [
    tile(NAME[id] + ', hall sliced open', id, { eye: [27, 15, 42], look: [22, 12.5, 4], cut: { z: 8 }, fov: 50 }),
    tile(NAME[id] + ', sliced along the axis', id, { eye: [68, 17, 21], look: [20, 8, 18], cut: { x: 23 }, fov: 46 }),
    tile(NAME[id] + ', roofs off', id, { eye: [22, 62, 44], look: [22, 2, 20], cut: { y: 9 }, fov: 42 }),
  ])),
  'iron-interior': () => sheet(2, 1400, 900, [false, true].flatMap((night) => { const t = night ? ', by night' : ''; return [
    tile('Great hall, the fist behind the master' + t, IRON, { eye: [23, 7.2, 12.4], look: [21.5, 8.6, 2], who: [22, 6, 4, 180], fov: 74, night }),
    tile('Great hall, across to the armoury' + t, IRON, { eye: [29.4, 7.4, 8.6], look: [14, 8, 4.5], who: [20, 5, 7, -60], fov: 74, night }),
    tile('Armoury' + t, IRON, { eye: [12.2, 7.4, 9], look: [7, 6.4, 3], who: [8.6, 5, 5, 40], fov: 76, night }),
    tile('Bunk room' + t, IRON, { eye: [32, 7.4, 9], look: [36.6, 6.2, 3], who: [34.4, 5, 5.4, 0], fov: 76, night }),
    tile('Forge shed' + t, IRON, { eye: [12, 6.6, 28.4], look: [3.6, 6, 20], who: [6.4, 4, 24, -80], fov: 70, night }),
  ]; }).concat([tile('Up into the clerestory', IRON, { eye: [29.4, 6.6, 8.6], look: [16, 13.5, 5], fov: 80 }), tile("Master\'s view of the pit", IRON, { eye: [22, 8, 3.4], look: [22, 4, 24], who: [22, 5, 9, 180], fov: 66 })])),
  'bamboo-interior': () => sheet(2, 1400, 900, [false, true].flatMap((night) => { const t = night ? ', by night' : ''; return [
    tile('Sword hall, the dais' + t, BAMBOO, { eye: [23, 7.2, 12.6], look: [21.6, 9, 2], who: [22, 6, 4, 180], fov: 74, night }),
    tile('Sword hall, blades on the west' + t, BAMBOO, { eye: [29.6, 7.4, 8.8], look: [13, 7.6, 3.6], who: [18, 5, 7, -50], fov: 74, night }),
    tile('Sword hall, books and tea on the east' + t, BAMBOO, { eye: [16, 7.4, 8.8], look: [31, 7, 3.6], who: [26, 5, 7, 60], fov: 74, night }),
    tile('Straight up to the lantern storey' + t, BAMBOO, { eye: [22, 6.4, 9.4], look: [22, 22, 5.6], fov: 84, night }),
    tile('Kiosk with the workbench pad' + t, BAMBOO, { eye: [39.6, 7.2, 14], look: [39, 6, 5], who: [39, 4, 6, 180], fov: 66, night }),
  ]; }).concat([tile("Master\'s view of the stage", BAMBOO, { eye: [22, 8, 3.4], look: [22, 5, 24], who: [22, 5, 9, 180], fov: 66 })])),
  'iron-grounds': () => sheet(2, 1400, 900, [
    tile('The gate from the road', IRON, { eye: [25, 4.6, 58], look: [22, 11.5, 34], who: [21, 2, 41, 0], fov: 62 }),
    tile('Sparring in the pit', IRON, { eye: [27, 3.2, 31], look: [21, 6, 12], who: [22, 1, 23, 0], fov: 66 }),
    tile('The pit by night', IRON, { eye: [22, 10.6, 32.6], look: [22, 4, 17], who: [22, 1, 23, 120], fov: 62, night: true }),
    tile('The pit from the porch', IRON, { eye: [22, 8.6, 11.5], look: [22, 1.5, 26], who: [24, 4, 13, 180], fov: 66 }),
    tile('Striking yard', IRON, { eye: [32.4, 6.6, 31], look: [40, 5.2, 19], who: [38, 4, 22, 90], fov: 66 }),
    tile('Ledge and meditation mat', IRON, { eye: [33.4, 7.4, 26.5], look: [40, 7, 33], who: [39, 6.3, 32, 200], fov: 64 }),
    tile('Stele pad and footwork stakes', IRON, { eye: [4.4, 8.2, 29.6], look: [10, 4.3, 32.8], who: [9, 4, 32, 60], fov: 66 }),
    tile('Workbench pad in the forge', IRON, { eye: [8.6, 7.6, 22.4], look: [6.6, 4.6, 28], who: [7, 4, 27, 180], fov: 66 }),
  ]),
  'bamboo-grounds': () => sheet(2, 1400, 900, [
    tile('The moon gate from the road', BAMBOO, { eye: [25, 4.6, 58], look: [22, 11.5, 34], who: [21, 2, 41, 0], fov: 62 }),
    tile('On the lotus stage', BAMBOO, { eye: [27, 7.4, 32], look: [21, 9.5, 12], who: [22, 5, 23, 0], fov: 66 }),
    tile('The stage by night', BAMBOO, { eye: [7, 10, 33], look: [25, 5, 18], who: [22, 5, 23, 120], fov: 62, night: true }),
    tile('West bridge', BAMBOO, { eye: [4.5, 7.8, 26.8], look: [14, 5.4, 21], who: [11, 7, 23, 90], fov: 64 }),
    tile('Meditation pier under the fall', BAMBOO, { eye: [4.4, 7.6, 19], look: [4, 6.9, 7], who: [4, 4.3, 13, 0], fov: 66 }),
    tile('The pier by night', BAMBOO, { eye: [4.4, 7.6, 19], look: [4, 6.9, 7], who: [4, 4.3, 13, 0], fov: 66, night: true }),
    tile('Dummies by the east grove', BAMBOO, { eye: [37.4, 7, 31.6], look: [41, 5.4, 18], who: [39, 4, 28, 90], fov: 66 }),
    tile('Stele garden', BAMBOO, { eye: [5.6, 7.6, 25.4], look: [4, 4.8, 32], who: [4, 4, 31, 120], fov: 68 }),
  ]),
  palettes: () => sheet(3, 1000, 720, [[IRON, 'crimson_sect'], [IRON, 'imperial_gold'], [IRON, 'frost_stone'], [BAMBOO, 'imperial_gold'], [BAMBOO, 'frost_stone'], [BAMBOO, 'ancient_ruin']].map(([id, palette]) => tile(NAME[id] + ', ' + palette, id, { eye: [-18, 36, 76], look: [21, 9.5, 18], palette }))),
};

/** Triangles the compound adds to the world mesh, its furniture aside. */
function triangles(id) {
  const count = () => { let q = 0; for (let y = 0; y < 4; y++) for (let z = 0; z < 10; z++) for (let x = 0; x < 10; x++) { const m = meshChunk(world, x, y, z); q += m.opaque.quadCount + m.water.quadCount; } return q * 2; };
  world.restore(meadow);
  const before = count(), dojo = getDojo(id);
  stampDojo(world, dojo, { x: 57, y: dojoOriginY(dojo, FLOOR), z: 61 });
  stage = '';
  return count() - before;
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  stats: () => DOJOS.map((d) => [d.id, triangles(d.id), dojoProps(d, { x: 0, y: 0, z: 0 }).reduce((n, p) => n + propGeometry(getProp(p.propId)).index.count / 3, 0), dojoGlow(d)]),
  sheet: (name) => SHEETS[name](),
};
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
    name: 'rival-dojos-gallery',
    enforce: 'pre',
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
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const sheets = await page.evaluate(() => __gallery.sheets);
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => __gallery.sheet(n), name);
    const file = path.join(OUT, `rival-dojos-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  for (const [id, tris, furniture, glow] of await page.evaluate(() => __gallery.stats())) {
    console.log(`${id}: ${tris} triangles + ${furniture} in props; light sources ${glow.total} (${glow.blocks} blocks, ${glow.props} props)`);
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
