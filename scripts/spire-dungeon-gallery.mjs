/**
 * Renders the Sky-Breaker Dragon Spire with the game's own mesher, props, materials and lighting.
 *
 *   node scripts/spire-dungeon-gallery.mjs                  # every sheet
 *   node scripts/spire-dungeon-gallery.mjs cutaway scale    # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   spire-dungeon-golden-hour.png    the whole spire, its back, the gate and the crown in evening sun
 *   spire-dungeon-night-lantern.png  the same four views by lantern light
 *   spire-dungeon-cutaway.png        the spire cut down its axis, seals whole and seals broken
 *   spire-dungeon-floors.png         Vault, floors 1-4 and crown, each with everything above it lifted off
 *   spire-dungeon-scale.png          eye-level views, a 1.8-voxel cultivator in every one
 *   spire-dungeon-scale-night.png    the same by lantern light
 *   spire-dungeon-palettes.png       the shared palette themes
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

const VIRTUAL = 'virtual:spire-dungeon-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer } from '/src/voxel/props/index.ts';
import { FLOOR_Y, CROWN_Y, GROUND, SIZE, SPIRE_STAGES, getSpire, sealCells, spireOrigin, stampSpire } from '/src/voxel/spireDungeon/index.ts';

const LAND = 128, EARTH = 16, C = 64, TILE_W = 1280, TILE_H = 960;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, TILE_W / TILE_H, 0.1, 900);
const world = new VoxelWorld(LAND, 128, LAND);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
const props = new PropRenderer({ uniforms: materials.uniforms });
scene.add(props.group);
let W = 0, H = 0;
function size(w, h) {
  if (w === W && h === H) return;
  W = w; H = h;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
}

world.fill(0, 1, 0, LAND - 1, EARTH - 1, LAND - 1, 3);
world.fill(0, EARTH, 0, LAND - 1, EARTH, LAND - 1, 2);
const meadow = world.snapshot();

/** Blocky swordsman, exactly 1.8 units tall, feet at y = 0, facing +z. */
function makeCultivator() {
  const g = new THREE.Group();
  const box = (color, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const ROBE = 0x3f66b8, TRIM = 0xf0e6cf, SKIN = 0xf0cfa8, HAIR = 0x1c1a22;
  for (const s of [-1, 1]) {
    box(0x26272d, 0.17, 0.12, 0.26, s * 0.12, 0, 0.03);
    box(0xe6dcc6, 0.16, 0.36, 0.18, s * 0.12, 0.12, 0);
    box(ROBE, 0.15, 0.52, 0.2, s * 0.325, 0.86, 0);
    box(SKIN, 0.11, 0.1, 0.13, s * 0.325, 0.76, 0);
  }
  box(ROBE, 0.46, 0.46, 0.3, 0, 0.42, 0);
  box(0xb22e28, 0.5, 0.09, 0.32, 0, 0.86, 0);
  box(ROBE, 0.48, 0.45, 0.28, 0, 0.95, 0);
  box(TRIM, 0.12, 0.45, 0.29, 0, 0.95, 0.005);
  box(SKIN, 0.32, 0.3, 0.3, 0, 1.4, 0);
  box(HAIR, 0.36, 0.1, 0.34, 0, 1.63, -0.01);
  box(HAIR, 0.36, 0.34, 0.08, 0, 1.34, -0.17);
  box(HAIR, 0.12, 0.07, 0.12, 0, 1.73, 0);
  return g;
}
const hero = makeCultivator();
scene.add(hero);

const O = spireOrigin(C, EARTH, C);
/** Stamp the spire, then open it: 'lift' clears everything from that local y up, 'slice' everything south of the axis, 'breach' the five seals. */
function build({ lift, slice, breach, palette } = {}) {
  world.restore(meadow);
  const s = stampSpire(world, O, 0, palette);
  if (breach) for (const seal of s.breachSeals) for (const c of sealCells(seal)) world.setBlock(c.x, c.y, c.z, 0);
  const shown = (p) => (lift === undefined || p.y < O.y + lift) && (!slice || p.z < C);
  if (lift !== undefined) for (let y = O.y + lift; y < 128; y++) for (let z = O.z; z < O.z + SIZE; z++) for (let x = O.x; x < O.x + SIZE; x++) world.setBlock(x, y, z, 0);
  if (slice) for (let y = 1; y < 128; y++) for (let z = C + 1; z < LAND; z++) for (let x = O.x - 8; x < O.x + SIZE + 8; x++) world.setBlock(x, y, z, 0);
  if (lift !== undefined && O.y + lift <= EARTH) for (let y = O.y + lift; y <= EARTH; y++) for (let z = O.z - 20; z < O.z + SIZE + 40; z++) for (let x = O.x - 20; x < O.x + SIZE + 20; x++) world.setBlock(x, y, z, 0);
  const doors = s.doorPlacements.map((d) => ({ propId: 'swing_door', ...d.at }));
  props.setProps([...s.propPlacements, ...doors].filter(shown));
  env.lanterns.rescan();
  chunks.flush();
}

const at = (u, y, v) => new THREE.Vector3(C + u + 0.5, O.y + y, C + v + 0.5);
function shoot({ eye, look, night = false, cave = 0, fov = 36, who = null, w = TILE_W, h = TILE_H }) {
  size(w, h);
  hero.visible = !!who;
  if (who) {
    hero.position.copy(at(who[0], who[1], who[2]));
    hero.rotation.y = who[3] ?? 0;
  }
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(cave);
  env.setDebugCamera(at(...eye), at(...look));
  env.finishTransition();
  for (let i = 0; i < 30; i++) env.update(0.05);
  props.update(0.05, camera.position);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Captioned tiles; each draws itself when its turn comes. */
function sheet(columns, tileW, tiles, aspect = TILE_H / TILE_W) {
  const tileH = Math.round(tileW * aspect), cap = Math.round(tileW * 0.045), rows = Math.ceil(tiles.length / columns);
  const c = document.createElement('canvas');
  c.width = columns * tileW;
  c.height = rows * (tileH + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  tiles.forEach((t, i) => {
    const x = (i % columns) * tileW, y = Math.floor(i / columns) * (tileH + cap);
    g.drawImage(t.draw(), x, y, tileW, tileH);
    g.fillStyle = '#ecd9ab';
    g.font = Math.round(cap * 0.56) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + cap * 0.5, y + tileH + cap * 0.5);
  });
  return c.toDataURL('image/png');
}

const TALL = { w: 1120, h: 1400 }, F = FLOOR_Y;
const outside = (night) => sheet(3, 1120, [
  { caption: 'From the south-east', draw: () => { build(); return shoot({ eye: [78, 62, 104], look: [0, 46, 0], night, fov: 38, who: [4, 15, 28], ...TALL }); } },
  { caption: 'From the north-west', draw: () => shoot({ eye: [-84, 78, -96], look: [0, 46, 0], night, fov: 38, ...TALL }) },
  { caption: 'The gate, with a 1.8-voxel cultivator', draw: () => shoot({ eye: [11, 19.5, 45], look: [0, 23, 18], night, fov: 50, who: [2, 15, 29, 0.4], ...TALL }) },
  { caption: 'The Ruined Crown', draw: () => shoot({ eye: [34, 92, 44], look: [1, 68, 1], night, fov: 46, who: [0, CROWN_Y + 1, 8], ...TALL }) },
  { caption: 'The dragon\u2019s head over the south-east corner', draw: () => shoot({ eye: [40, 77, 46], look: [18, 72, 15], night, fov: 34, ...TALL }) },
  { caption: 'Guardian beasts at the porch', draw: () => shoot({ eye: [19, 20, 40], look: [6, 19, 21], night, fov: 50, who: [6, 15, 27, 0.5], ...TALL }) },
], TALL.h / TALL.w);

const section = { eye: [0, 46, 128], look: [0, 41, 0], fov: 40, ...TALL };
const cuts = () => sheet(3, 1120, [
  { caption: 'Cut down the axis: seals whole', draw: () => { build({ slice: true }); return shoot(section); } },
  { caption: 'Five seals broken: Vault to open sky', draw: () => { build({ slice: true, breach: true }); return shoot(section); } },
  { caption: 'The same by night', draw: () => shoot({ ...section, night: true }) },
], TALL.h / TALL.w);

const PLAN = [['Dragon Vault', 0, 13], ['1 Gate Bastion', F[0], 22], ['2 Armory Cloister', F[1], 35], ['3 Jade Archive', F[2], 48], ['4 Sky-Guard Chamber', F[3], 61], ['Ruined Crown', CROWN_Y, 80]];
const plans = () => sheet(3, 1280, PLAN.map(([name, y, lift], i) => ({
  caption: name + '  \\u00b7  ' + getSpire().glowCounts[SPIRE_STAGES[i]] + ' glow blocks',
  draw: () => { build({ lift }); return shoot({ eye: [26, y + 58, 44], look: [0, y + 1, 2], fov: 42, who: i === 0 ? [3, 1, 6] : [2, y + 1, 7] }); },
})));

// Feet y of each floor.
const [A, B2, J, S] = F.map((y) => y + 1);
const VIEWS = [
  ['Vault: the way in', { eye: [14, 4, 14], look: [-10, 5, -6], cave: 1, fov: 74, who: [4, 1, 5, 0.7] }],
  ['Vault: the sealed oculus', { eye: [0, 2.6, 16], look: [0, 11, -5], cave: 1, fov: 74, who: [3, 1, 6] }],
  ['Vault: north alcove', { eye: [6, 3, -10], look: [0, 3, -23], cave: 1, fov: 66, who: [2, 1, -16, 0.3] }],
  ['Bastion: the front gate from inside', { eye: [-5, A + 3, -14], look: [2, A + 4, 18], fov: 74, who: [0, A, 2, 3.1] }],
  ['Bastion: Vault gatehouse', { eye: [-9, A + 3.4, 17], look: [-16, A + 2.6, 9], fov: 72, who: [-14, A, 14, 2.6] }],
  ['Bastion: the stair up', { eye: [-3, A + 4, 10], look: [14, A + 5, -11], fov: 74, who: [10, A, -2, -0.6] }],
  ['Cloister: hearth and weapon wall', { eye: [7, B2 + 3, 6], look: [-18, B2 + 4, -3], fov: 74, who: [-8, B2, 2, 0.8] }],
  ['Cloister: arcade toward the stair', { eye: [-8, B2 + 3, -8], look: [12, B2 + 5, 15], fov: 74, who: [0, B2, 2, 3.6] }],
  ['Archive: the wall of books', { eye: [0, J + 3, 9], look: [0, J + 5, -16], fov: 74, who: [3, J, -4, 0.2] }],
  ['Archive: the stair to the Sky-Guard', { eye: [5, J + 4, -7], look: [-14, J + 4, 12], fov: 74, who: [-5, J, 4, -2] }],
  ['Archive: taiji seal and east stacks', { eye: [-11, J + 4, 7], look: [12, J + 2, -6], fov: 74, who: [5, J, 2, -1] }],
  ['Sky-Guard: statues and balcony door', { eye: [-8, S + 3, 8], look: [16, S + 4, -3], fov: 74, who: [5, S, 2, -1.4] }],
  ['Sky-Guard: the throne and stair', { eye: [6, S + 3, 13], look: [-5, S + 4, -12], fov: 74, who: [1, S, -4] }],
  ['South balcony', { eye: [13, S + 4, 27], look: [0, S + 2, 16], fov: 62, who: [1, S, 18, 0.4] }],
  ['Crown: the dragon over the arena', { eye: [-9, CROWN_Y + 3, -8], look: [14, CROWN_Y + 5, 12], fov: 74, who: [3, CROWN_Y + 1, 4, 3.8] }],
  ['Crown: what stands of the dome', { eye: [4, CROWN_Y + 3, 15], look: [-2, CROWN_Y + 6, -14], fov: 76, who: [-3, CROWN_Y + 1, 2] }],
];
const scale = (night) => () => sheet(3, 1120, [...VIEWS.map(([caption, v], i) => ({ caption, draw: () => { if (i === 0) build(); return shoot({ ...v, night }); } })),
  { caption: 'Breached: up the shaft from the Vault', draw: () => { build({ breach: true }); return shoot({ eye: [3, 1.6, 9], look: [0, 30, -1], cave: 0, fov: 80, night, who: [-1, 1, 3] }); } },
  { caption: 'Breached: down from the crown', draw: () => shoot({ eye: [9, CROWN_Y + 9, 11], look: [0, CROWN_Y - 6, 0], fov: 66, night, who: [0, CROWN_Y + 1, 8, 3.1] }) },
]);

const palettes = () => sheet(3, 1120, ['emerald_jade', 'redstone_slate', 'imperial_gold', 'crimson_sect', 'frost_stone', 'ancient_ruin'].map((palette) => ({
  caption: palette, draw: () => { build({ palette }); return shoot({ eye: [78, 62, 104], look: [0, 46, 0], fov: 38, ...TALL }); },
})), TALL.h / TALL.w);

window.__gallery = {
  'golden-hour': () => outside(false), 'night-lantern': () => outside(true), cutaway: cuts, floors: plans, scale: scale(false), 'scale-night': scale(true), palettes,
  triangles() {
    build();
    let n = 0;
    chunks.group.traverse((o) => { if (o.geometry?.index) n += o.geometry.index.count / 3; });
    const spire = n;
    world.restore(meadow);
    chunks.flush();
    n = 0;
    chunks.group.traverse((o) => { if (o.geometry?.index) n += o.geometry.index.count / 3; });
    return { withSpire: spire, bareMeadow: n };
  },
};
`;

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
    name: 'spire-dungeon-gallery',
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
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const SHEETS = ['golden-hour', 'night-lantern', 'cutaway', 'floors', 'scale', 'scale-night', 'palettes'];
  for (const name of ONLY) if (!SHEETS.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${SHEETS.join(', ')}`);
  for (const name of ONLY.length ? ONLY : SHEETS) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => window.__gallery[n](), name);
    const file = path.join(OUT, `spire-dungeon-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  if (!ONLY.length) console.log('triangles', await page.evaluate(() => window.__gallery.triangles()));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
