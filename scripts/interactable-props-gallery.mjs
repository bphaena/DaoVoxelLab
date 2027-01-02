/**
 * Renders the interactable props and the Mahjong table with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/interactable-props-gallery.mjs                  # every sheet
 *   node scripts/interactable-props-gallery.mjs tavern-night     # only this one
 *
 * Writes tmp/interactable-props-<sheet>.png (needs Playwright + Chromium):
 *   candles-golden-hour, candles-night    every burn stage
 *   chests                                both chests at 0 / 0.5 / 1 open with every fill
 *   cargo-golden-hour, cargo-night        every container with every cargo, beside the 1.8 cultivator
 *   scale                                 the candles and chests beside the cultivator
 *   mahjong-phases                        the table at the start, half way and near the end of a round
 *   mahjong-poses                         the five clips, frame by frame
 *   tavern-night                          four villagers playing in a tavern by candlelight
 *   tavern-animation                      twelve moments of one lap of play in that tavern
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page. The
 * pack's props join the catalog only in that page, by a transform; no file of the game changes.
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

const VIRTUAL = 'virtual:interactable-props-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer, getProp, hangingY, propGeometry } from '/src/voxel/props/index.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import {
  BURN_STAGES, CARGO_GOODS, CARGO_PROPS, CHEST_FILLS, CLIPS, FIXTURES, MAHJONG_CLIPS, MAHJONG_PHASES, ROUND_LENGTH, MahjongRig,
  buildFixture, fixtureTriangles, glowFlux, roundAt,
} from '/src/voxel/interactableProps/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48;
const B = { GRASS: 2, DIRT: 3, STONE: 4, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, PAPER: 16, LANTERN: 17 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
const props = new PropRenderer({ uniforms: materials.uniforms });
const material = createEntityMaterial(materials.uniforms);
const cast = new THREE.Group();
scene.add(props.group, cast);

// ---------------------------------------------------------------------------- stages

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';
function onStage(name, build) {
  if (stage === name) return;
  stage = name;
  world.restore(meadow);
  build();
  env.lanterns.rescan();
  chunks.flush();
}
/** A paved terrace with lantern posts out of frame; 'wall' adds a plaster wall whose face is z = MID. */
const terrace = (wall = false) => onStage(wall ? 'wall' : 'terrace', () => {
  world.fill(MID - 9, GROUND, MID - 9, MID + 9, GROUND, MID + 9, B.TILE);
  if (wall) world.fill(MID - 5, FLOOR, MID - 1, MID + 5, FLOOR + 5, MID - 1, B.PLASTER);
  for (const x of [MID - 8, MID + 8]) { world.fill(x, FLOOR, MID + 5, x, FLOOR + 1, MID + 5, B.TIMBER); world.setBlock(x, FLOOR + 2, MID + 5, B.LANTERN); }
});
/** Inside of the tavern, in cells from its north-west corner. Open to the south and above for the camera. */
const ROOM = { x0: MID - 7, z0: MID - 6, x1: MID + 7, z1: MID + 6, h: 6 };
const tavern = () => onStage('tavern', () => {
  const { x0, z0, x1, z1, h } = ROOM;
  world.fill(x0 - 1, GROUND, z0 - 1, x1 + 1, GROUND, z1 + 1, B.PLANK);
  world.fill(x0 - 1, FLOOR, z0 - 1, x1 + 1, FLOOR + h, z0 - 1, B.PLASTER);
  world.fill(x0 - 1, FLOOR, z0 - 1, x0 - 1, FLOOR + h, z1 + 1, B.PLASTER);
  world.fill(x1 + 1, FLOOR, z0 - 1, x1 + 1, FLOOR + h, z1 + 1, B.PLASTER);
  world.fill(x0 - 1, FLOOR, z0 - 1, x1 + 1, FLOOR, z0 - 1, B.TIMBER);
  world.fill(x0 - 1, FLOOR, z0 - 1, x0 - 1, FLOOR, z1 + 1, B.TIMBER);
  world.fill(x1 + 1, FLOOR, z0 - 1, x1 + 1, FLOOR, z1 + 1, B.TIMBER);
  for (const x of [x0 - 1, MID - 3, MID + 3, x1 + 1]) world.fill(x, FLOOR, z0 - 1, x, FLOOR + h, z0 - 1, B.LACQUER);
  for (const x of [x0 - 1, x1 + 1]) for (const z of [MID - 1, z1 + 1]) world.fill(x, FLOOR, z, x, FLOOR + h, z, B.LACQUER);
  // Paper windows in the back wall, a beam to hang lanterns from.
  for (const x of [MID - 6, MID + 4]) { world.fill(x, FLOOR + 2, z0 - 1, x + 2, FLOOR + 4, z0 - 1, B.PAPER); world.fill(x + 1, FLOOR + 2, z0 - 1, x + 1, FLOOR + 4, z0 - 1, B.TIMBER); }
  world.fill(x0 - 1, FLOOR + h, z0 - 1, x1 + 1, FLOOR + h, z0 - 1, B.TIMBER);
  world.fill(x0 - 1, FLOOR + h, MID - 3, x1 + 1, FLOOR + h, MID - 3, B.TIMBER);
  // House lanterns over the front of the room, above the picture.
  for (const x of [MID - 4, MID + 4]) world.setBlock(x, FLOOR + h, MID + 4, B.LANTERN);
});

// ---------------------------------------------------------------------------- camera

let W = 800, H = 640;
function shoot(eye, look, night, fov = 30) {
  renderer.setSize(W, H);
  camera.aspect = W / H;
  env.resize(W, H);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, look);
  env.finishTransition();
  for (let i = 0; i < 8; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
/** Look at a point of the stage, given as an offset from its middle at floor level. */
const view = (x, y, z, az, el, dist, night, fov) => { const at = new THREE.Vector3(MID + x, FLOOR + y, MID + z); return shoot(at.clone().addScaledVector(dirOf(az, el), dist), at, night, fov); };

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
    W = w; H = h;
    g.drawImage(t.draw(), x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '21px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + h + cap / 2, w - 28);
  });
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- cast

const clear = () => { cast.clear(); props.setProps([]); };
/** Models face -z; yaw PI turns them to the camera side. */
function put(rig, x, y, z, yaw = Math.PI) {
  rig.root.position.set(MID + x, FLOOR + y, MID + z);
  rig.root.rotation.y = yaw;
  cast.add(rig.root);
  return rig;
}
const fixture = (id, state, lights, t = 0.7) => buildFixture(id, { material, lights }).show(t, state);
function hero(x, z, yaw = Math.PI - 0.3, gear) {
  const rig = buildEntity('cultivator', { material, gear });
  applyPose(rig, 0.4, 'idle');
  return put(rig, x, 0, z, yaw);
}

// ---------------------------------------------------------------------------- sheets

const SHOT = { brass_candelabra: [0.6, 3.6], wall_candle_sconce: [0.68, 3.4], pillar_wax_candle: [0.42, 2.7] };
const CANDLE_IDS = Object.keys(SHOT);
const nameOf = (id) => FIXTURES.find((f) => f.id === id).name;
const candleSheet = (night) => sheet(4, 620, 620, CANDLE_IDS.flatMap((id) => BURN_STAGES.map((burn) => ({
  caption: nameOf(id) + ', ' + burn,
  draw() {
    const wall = id === 'wall_candle_sconce', [y, d] = SHOT[id];
    terrace(wall); clear();
    put(fixture(id, { burn }, night), 0, wall ? 1.4 : 0, 0);
    return view(0, (wall ? 1.4 : 0) + y, 0, wall ? -0.55 : -0.4, 0.3, d, night);
  },
}))));

const CHEST_IDS = ['ironbound_storage_chest', 'lacquer_wardrobe_chest'];
const fillName = (f) => f.replace('_', ' ');
const chestSheet = () => sheet(6, 560, 480, CHEST_FILLS.flatMap((fill) => CHEST_IDS.flatMap((id) => [0, 0.5, 1].map((open) => ({
  caption: nameOf(id) + ', ' + fillName(fill) + ', open ' + open.toFixed(1),
  draw() { terrace(); clear(); put(fixture(id, { open, fill }, false), 0, 0, 0); return view(0, 0.95, 0.1, -0.42, 0.62, 5.9, false); },
})))));

const cargoSheet = (night) => sheet(6, 560, 520, CARGO_PROPS.flatMap((def) => CARGO_GOODS.map((good) => ({
  caption: def.name + ', ' + fillName(good),
  draw() {
    terrace(); clear();
    props.setProps([{ propId: def.id, variant: good, x: MID - 1.6, y: FLOOR, z: MID - 1, rot: 0 }]);
    hero(1.05, 0.1);
    return view(0, 0.95, 0, -0.25, 0.46, 6.9, night);
  },
}))));

const scaleSheet = () => sheet(5, 560, 620, [...CANDLE_IDS, ...CHEST_IDS].map((id) => ({
  caption: nameOf(id),
  draw() {
    const wall = id === 'wall_candle_sconce';
    terrace(wall); clear();
    const chest = id.endsWith('chest'), x = chest ? 1 : 0.75;
    put(fixture(id, chest ? { open: 1, fill: 'coin_hoard' } : { burn: 'tall' }, false), -x, wall ? 1.2 : 0, wall ? 0 : 0);
    hero(x, wall ? 0.5 : 0);
    return view(0, 1, 0, -0.25, 0.22, chest ? 8 : 6.2, false);
  },
})));

const VILLAGERS = [['peasant_linen'], ['jade_sect_robes'], ['royal_brocade', 'princess_crown'], ['blacksmith_apron']];
function table(t, phase, seats, gear = VILLAGERS) {
  const rig = new MahjongRig({ material });
  gear.forEach((g, i) => { if (g) rig.seat(i, buildEntity('cultivator', { material, gear: g })); });
  put(rig, 0, 0, 0, 0);
  return rig.play(t, phase, seats);
}
const phaseSheet = () => sheet(3, 900, 760, [0, 1].flatMap((row) => MAHJONG_PHASES.map((phase) => ({
  caption: 'Mahjong table, ' + phase + (row ? ', from a seat' : ''),
  draw() { terrace(); clear(); table(0, phase, [], []); return row ? view(0, 0.75, 0, 0.1, 0.42, 4.2, false) : view(0, 0.55, 0, 0.5, 0.95, 6.6, false); },
}))));

const FRAMES = { draw_tile: [0.35, 0.85, 1.7, 2.25], ponder_chin: [0.35, 1.2, 2.6, 4.6], discard_flick: [0.38, 0.88, 1.06, 1.16], meld_push: [0.35, 0.7, 1.1, 1.6], hu_slam_celebrate: [0.78, 0.96, 1.75, 2.05] };
const poseSheet = () => sheet(4, 640, 560, MAHJONG_CLIPS.flatMap((clip) => FRAMES[clip].map((at, i) => ({
  caption: clip + ', ' + at.toFixed(2) + ' s of ' + CLIPS[clip].length.toFixed(1),
  draw() { terrace(); clear(); table(at, 'mid', [{ clip, at }], [[]]); return view(0.1, 0.9, 0.62, -2.3, 0.4, 4.9, false); },
}))));

/** The tavern, furnished. */
function evening(t, phase) {
  tavern(); clear();
  const { seats } = roundAt(t), { x0, z0, x1, h } = ROOM, lantern = getProp('hanging_paper_lantern');
  const at = (propId, x, z, rot = 0, variant) => ({ propId, x: MID + x, y: FLOOR, z: MID + z, rot, variant });
  props.setProps([
    at('wine_jar_rack', -6.8, -5.8), at('bakery_bread_rack', 3.6, -5.8),
    at('display_open_barrel', -7, -3.6, 0, 'apples'), at('display_open_barrel', -7, -1.2, 0, 'silk_bolts'), at('display_grain_sack', -7, 1, 0, 'grain'),
    at('display_market_crate', 5.6, -3.4, 1, 'wine_jars'), at('display_market_crate', 5.6, -1, 1, 'apples'), at('display_grain_sack', 5.4, 1.2, 0, 'iron_ore'),
    at('small_table', -2.5, -5.8), at('small_table', 1.5, -5.8),
    ...[-4.5, 3.2].map((x) => ({ propId: 'hanging_paper_lantern', x: MID + x, y: hangingY(lantern, FLOOR + h), z: MID - 3.5, rot: 0 })),
  ]);
  const candle = (id, burn, x, y, z, yaw, seed) => put(buildFixture(id, { material, lights: true }).show(t, { burn, seed }), x, y, z, yaw);
  candle('brass_candelabra', 'tall', -2, 0.75, -5.3, Math.PI, 1);
  candle('pillar_wax_candle', 'half', 2, 0.75, -5.3, Math.PI, 2);
  candle('wall_candle_sconce', 'tall', -7, 2, 1.4, -Math.PI / 2, 3);
  candle('wall_candle_sconce', 'half', 7, 2, 1.4, Math.PI / 2, 4);
  candle('wall_candle_sconce', 'tall', 0, 2, -6, Math.PI, 5);
  put(fixture('ironbound_storage_chest', { open: 0, fill: 'empty' }), 0, 0, -5.1);
  put(fixture('lacquer_wardrobe_chest', { open: 0.9, fill: 'silk_clothes' }), -6.1, 0, 3.8, -Math.PI / 2);
  table(t, phase, seats);
  hero(3.3, -2.3, Math.PI - 0.9, ['magistrate_coat']);
}
const tavernSheet = () => sheet(1, 2200, 1400, [
  { caption: 'A late round at the tavern', draw() { evening(3.42, 'mid'); return view(0, 1.2, -1.4, 0.16, 0.33, 11, true, 36); } },
  { caption: 'Hu! Seat 2 wins', draw() { evening(26.6, 'endgame'); return view(0, 1.1, 0, -0.42, 0.36, 6.6, true, 34); } },
]);
const MOMENTS = [0.85, 1.7, 3.45, 3.75, 5.35, 9.7, 10.4, 12.15, 23.9, 25.6, 25.76, 26.6];
const animationSheet = () => sheet(4, 800, 620, MOMENTS.map((m) => ({
  caption: m.toFixed(2) + ' s: seat ' + roundAt(m).active + ', ' + roundAt(m).seats[roundAt(m).active].clip,
  draw() { evening(m, m < ROUND_LENGTH / 3 ? 'start' : m < ROUND_LENGTH * 0.75 ? 'mid' : 'endgame'); return view(0, 0.95, 0, 0.5, 0.42, 7.6, true, 32); },
})));

const SHEETS = {
  'candles-golden-hour': () => candleSheet(false), 'candles-night': () => candleSheet(true),
  chests: chestSheet, 'cargo-golden-hour': () => cargoSheet(false), 'cargo-night': () => cargoSheet(true),
  scale: scaleSheet, 'mahjong-phases': phaseSheet, 'mahjong-poses': poseSheet,
  'tavern-night': tavernSheet, 'tavern-animation': animationSheet,
};
const most = (f, of) => Math.max(...f.looks.map((l) => of(f, l)));
window.__gallery = {
  sheets: Object.keys(SHEETS),
  triangles: [
    ...FIXTURES.map((f) => [f.id, most(f, fixtureTriangles)]),
    ...CARGO_PROPS.map((p) => [p.id, Math.max(...CARGO_GOODS.map((g) => propGeometry(p, g).index.count / 3))]),
  ],
  glow: FIXTURES.map((f) => [f.id, most(f, glowFlux)]),
  sheet: (name) => SHEETS[name](),
};
`;

// ============================================================================ driver

/** Same file whatever the slashes, the drive letter's case or a query string make of its path. */
const sameFile = (id, file) => path.resolve(id.split('?')[0]).replaceAll('\\', '/').toLowerCase() === file.replaceAll('\\', '/').toLowerCase();
const CATALOG = path.join(ROOT, 'src/voxel/props/catalog/index.ts');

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
    name: 'interactable-props-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    // The renderer looks props up in the town catalog: add this pack's to it, in this page only.
    transform(code, id) {
      if (id.startsWith('\0') || !sameFile(id, CATALOG)) return null;
      const joined = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...CARGO_PROPS]');
      if (joined === code) throw new Error('the prop catalog changed shape: the pack could not be added to it');
      return `import { CARGO_PROPS } from '/src/voxel/interactableProps/cargo.ts';\n${joined}`;
    },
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
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 30000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, triangles, glow } = await page.evaluate(() => ({ sheets: __gallery.sheets, triangles: __gallery.triangles, glow: __gallery.glow }));
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => __gallery.sheet(n), name);
    const file = path.join(OUT, `interactable-props-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log('triangles:', triangles.map(([id, n]) => `${id} ${n}`).join(', '));
  console.log('glow flux (a town lantern block = 8.4):', glow.map(([id, n]) => `${id} ${n.toFixed(2)}`).join(', '));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
