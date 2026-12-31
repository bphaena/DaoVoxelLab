/**
 * Renders the six mega-structures with the game's own mesher, materials, props and lighting.
 *
 *   node scripts/megastructures-gallery.mjs                       # every sheet
 *   node scripts/megastructures-gallery.mjs golden-hour palettes  # only these (sheet names)
 *   node scripts/megastructures-gallery.mjs details               # one eight-view sheet per building
 *   node scripts/megastructures-gallery.mjs imperial_throne_palace   # one of those
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   megastructures-golden-hour.png       all six in the evening sun (the vault cut open)
 *   megastructures-night-lantern.png     the same views by lantern light
 *   megastructures-interior-cutaway.png  every building opened up: roof lifted, front sliced away
 *   megastructures-interiors.png         the great rooms at eye level, cultivators for scale
 *   megastructures-scale-comparison.png  front elevations at one scale, beside the 1.8-voxel cultivator
 *   megastructures-palettes.png          palace and pagoda in all five regional palettes
 *   megastructures-detail-<id>.png       one building from every side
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

const VIRTUAL = 'virtual:megastructures-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { stampBlueprint } from '/src/voxel/prefabs/index.ts';
import { PropRenderer, getProp, propBounds } from '/src/voxel/props/index.ts';
import { MEGA_STRUCTURES, PALETTE_THEME_IDS, getMegaStructure, megaProps, withPalette } from '/src/voxel/megastructures/index.ts';

const SIZE = 160, GROUND = 16, TILE_W = 1600, TILE_H = 1200;
const GRASS = 2, DIRT = 3, STONE = 4, CAVE = 33;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(TILE_W, TILE_H);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, TILE_W / TILE_H, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.resize(TILE_W, TILE_H);
const props = new PropRenderer({ uniforms: materials.uniforms });
scene.add(props.group);

// ---------------------------------------------------------------------------- cultivators

/** Blocky swordsman, exactly 1.8 units tall, feet at y = 0, facing +z. */
function makeCultivator(robe) {
  const g = new THREE.Group();
  const box = (color, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const TRIM = 0xf0e6cf, SKIN = 0xf0cfa8, HAIR = 0x1c1a22, GOLD = 0xe9b949;
  for (const s of [-1, 1]) {
    box(0x26272d, 0.17, 0.12, 0.26, s * 0.12, 0, 0.03);
    box(0xe6dcc6, 0.16, 0.36, 0.18, s * 0.12, 0.12, 0);
    box(robe, 0.15, 0.52, 0.2, s * 0.325, 0.86, 0);
    box(TRIM, 0.17, 0.08, 0.22, s * 0.325, 0.8, 0);
    box(SKIN, 0.11, 0.1, 0.13, s * 0.325, 0.7, 0);
  }
  box(robe, 0.46, 0.46, 0.3, 0, 0.42, 0);
  box(TRIM, 0.06, 0.46, 0.31, 0.06, 0.42, 0.005);
  box(0xb22e28, 0.5, 0.09, 0.32, 0, 0.86, 0);
  box(robe, 0.48, 0.45, 0.28, 0, 0.95, 0);
  box(TRIM, 0.12, 0.45, 0.29, 0, 0.95, 0.005);
  box(SKIN, 0.32, 0.3, 0.3, 0, 1.4, 0);
  box(HAIR, 0.36, 0.1, 0.34, 0, 1.63, -0.01);
  box(HAIR, 0.36, 0.34, 0.08, 0, 1.34, -0.17);
  box(GOLD, 0.14, 0.03, 0.14, 0, 1.73, 0);
  box(HAIR, 0.1, 0.04, 0.1, 0, 1.76, 0);
  return g;
}
const crowd = [0x3f66b8, 0xb8483f, 0x4d9a6a, 0xe0d8c4, 0x7a4fa8, 0x3f66b8, 0xb8483f, 0x4d9a6a].map(makeCultivator);
crowd.forEach((c) => scene.add(c));

// ---------------------------------------------------------------------------- stages

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, GRASS);
const meadow = world.snapshot();

/** What is on the stage: list of { mega, origin }. */
let stage = [];

/** Rock around and over a buried building, with a grassy top. */
function hill(m, o) {
  for (let z = o.z - 14; z <= o.z + m.dims.z + 13; z++)
    for (let x = o.x - 14; x <= o.x + m.dims.x + 13; x++) {
      const out = Math.hypot(Math.max(o.x - 2 - x, 0, x - o.x - m.dims.x - 1), Math.max(o.z - 2 - z, 0, z - o.z - m.dims.z - 1));
      const h = Math.round(o.y - GROUND + m.dims.y + 3 + Math.sin(x * 0.42) + Math.cos(z * 0.37 + x * 0.15) - out * 1.5);
      for (let y = 1; y <= h; y++) world.setBlock(x, GROUND + y, z, y === h ? GRASS : Math.sin(x * 0.9 + y * 1.7) + Math.cos(z * 1.1 - y) > 0.9 ? CAVE : STONE);
    }
}

/** Fresh meadow with the given buildings on it; cut = { lift } | { slice } | { side } opens them up. */
function build(list, cut) {
  world.restore(meadow);
  stage = list.map(({ mega, x, z }) => ({ mega, origin: { x, y: mega.placement === 'underground' ? 4 : GROUND + 1 - mega.groundY, z } }));
  let furniture = [];
  for (const s of stage) {
    if (s.mega.placement === 'underground') hill(s.mega, s.origin);
    stampBlueprint(world, s.mega, s.origin, 0);
    furniture.push(...megaProps(s.mega, s.origin));
    if (!cut) continue;
    const { mega: m, origin: o } = s;
    const y0 = cut.lift !== undefined ? o.y + cut.lift : o.y + m.groundY + 1;
    const z0 = cut.slice !== undefined ? o.z + cut.slice : 0;
    const deep = m.placement === 'underground';
    const from = deep && cut.slice !== undefined ? 1 : y0;
    for (let y = from; y < 64; y++) for (let z = z0; z < SIZE; z++) for (let x = deep ? 0 : o.x - 1; x < (deep ? SIZE : o.x + m.dims.x + 1); x++) world.setBlock(x, y, z, 0);
    furniture = furniture.filter((p) => {
      const b = propBounds(getProp(p.propId), p);
      return b.max.y <= y0 + 0.01 || (cut.slice !== undefined && b.max.z <= z0 + 0.01);
    });
  }
  props.setProps(furniture);
  crowd.forEach((c) => { c.visible = false; });
  env.lanterns.rescan();
  chunks.flush();
}
const centred = (mega) => [{ mega, x: Math.floor((SIZE - mega.dims.x) / 2), z: Math.floor((SIZE - mega.dims.z) / 2) }];

/** Stand people about, in local feet coordinates of the first building: [x, y, z, facing in radians]. */
function people(list) {
  const o = stage[0].origin;
  crowd.forEach((c, i) => {
    c.visible = i < list.length;
    if (!c.visible) return;
    const [x, y, z, turn = 0] = list[i];
    c.position.set(o.x + x + 0.5, o.y + y, o.z + z + 0.5);
    c.rotation.y = turn;
  });
}

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, cave, fov) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(cave);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 30; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Three-quarter view framing a box. azimuth 0 = from the south, positive = from the east. */
function frame(min, max, azimuth, elevation, night, margin = 1.04, fov = 32) {
  const target = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const v = new THREE.Vector3(x, y, z).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * margin), target, night, 0, fov);
}

function orbit(azimuth, elevation, night, cut) {
  const { mega: m, origin: o } = stage[0];
  const bottom = m.placement === 'underground' ? 0 : m.groundY * (cut ? 0 : 0.6);
  const top = cut && cut.lift !== undefined ? cut.lift : m.dims.y;
  const back = cut && cut.slice !== undefined ? cut.slice : m.dims.z;
  return frame({ x: o.x, y: o.y + bottom, z: o.z }, { x: o.x + m.dims.x, y: o.y + top, z: o.z + back }, azimuth, elevation, night);
}

function inside(v, night) {
  const { mega: m, origin: o } = stage[0];
  const p = (i) => new THREE.Vector3(o.x + v.eye[i], o.y + v.eye[i + 1], o.z + v.eye[i + 2]);
  people(v.people ?? []);
  return shoot(p(0), p(3), night, m.placement === 'underground' ? 1 : 0, v.fov ?? 72);
}

// ---------------------------------------------------------------------------- views per building

const VIEWS = {
  imperial_throne_palace: {
    az: 0.5, el: 0.3, cuts: [{ lift: 13 }, { slice: 14 }],
    inside: [
      { name: 'the audience nave', eye: [22.5, 7.6, 21.5, 22.5, 11, 5], people: [[21, 5, 13, Math.PI], [24, 5, 13, Math.PI], [14, 5, 15, 1.2], [30, 5, 15, -1.2], [22, 6, 9, 0]] },
      { name: 'from the west gallery', eye: [10.4, 14, 16.5, 26, 7.5, 8], people: [[22, 5, 13, Math.PI], [9, 11, 12, 1.4], [27, 5, 16, 0]] },
    ],
  },
};
Object.assign(VIEWS, {
  nine_tier_ascension_pagoda: {
    az: 0.5, el: 0.2, cuts: [{ lift: 10 }, { slice: 15 }],
    inside: [
      { name: 'the ground hall and the spirit axis', eye: [21.6, 5, 22.4, 12, 6.6, 12], people: [[15, 3, 20, Math.PI], [18, 3, 18, -2]] },
      { name: 'on the second balcony', eye: [7.2, 17.9, 23.6, 24, 16.2, 21.4], people: [[13, 16, 22, 1.2], [16, 16, 22, 0]] },
    ],
  },
  grand_sect_citadel: {
    az: 0.5, el: 0.34, cuts: [{ lift: 11 }, { slice: 8 }],
    inside: [
      { name: 'the lecture hall', eye: [21.5, 7.4, 12.6, 21.5, 10, 2], people: [[21, 6, 6, 0], [17, 5, 10, Math.PI], [25, 5, 10, Math.PI], [12, 5, 9, 2.2]] },
      { name: 'through the ceremonial arch', eye: [21.5, 2.6, 41, 21.5, 9.5, 14], people: [[20, 1, 26, Math.PI], [23, 1, 24, Math.PI], [21, 5, 15, 0]] },
      { name: 'meditation on the tower terrace', eye: [-3, 11.4, 29, 8, 9, 19], people: [[4, 8, 22, -0.6], [2, 5, 8, 0]] },
    ],
  },
  grand_martial_amphitheater: {
    az: 0.5, el: 0.62, cuts: [{ lift: 9 }, { slice: 20 }],
    inside: [
      { name: 'a duel under the judges', eye: [19.5, 2.4, 29.4, 19.5, 6.4, 8], people: [[16, 1, 20, 1.57], [22, 1, 20, -1.57], [19, 11, 6, 0]] },
      { name: 'from the south stand', eye: [25.5, 10.4, 35.6, 17, 4, 14], people: [[16, 1, 19, 1.57], [22, 1, 19, -1.57], [20, 6, 33, Math.PI], [22, 5, 32, Math.PI], [19, 11, 6, 0]] },
      { name: "down the fighters' gate", eye: [-4, 7, 19.5, 12, 2.5, 19.5], people: [[5, 1, 18, 1.57], [15, 1, 20, -1.57]] },
    ],
  },
  grand_trading_guildhall: {
    az: 0.5, el: 0.3, cuts: [{ lift: 14 }, { slice: 14 }],
    inside: [
      { name: 'the ledger hall', eye: [19.5, 3, 21.4, 19.5, 6.6, 6], people: [[19, 1, 14, Math.PI], [16, 1, 16, 2.6], [23, 1, 13, 0], [19, 9, 8, 0]] },
      { name: 'a caravan hall', eye: [6.5, 2.8, 30, 6.5, 4, 8], people: [[4, 1, 20, 0], [8, 1, 16, 3]] },
      { name: 'from the bridge over the vault', eye: [17, 12.8, 9.4, 21, 2.5, 19], people: [[19, 1, 15, Math.PI], [22, 1, 18, 0], [21, 9, 8, 0]] },
    ],
  },
  subterranean_dragon_vault: {
    az: 0.4, el: 0.5, cuts: [{ slice: 21 }, { lift: 16 }], stand: [22, 7, 20],
    inside: [
      { name: 'down the grand stair', eye: [17.5, 17.6, 30.6, 17.5, 11.5, 6], people: [[15, 7, 22, Math.PI], [19, 7, 22, Math.PI], [17, 10, 8, 0]], fov: 80 },
      { name: 'the bridge and the skull', eye: [17.5, 11.4, 21.6, 17.5, 14.5, 3], people: [[16, 9, 15, Math.PI], [18, 9, 15, Math.PI], [17, 10, 8, 0]], fov: 84 },
      { name: 'from the hoard back to the stair', eye: [9.4, 11.4, 5, 21, 9, 26], people: [[17, 10, 8, 0.4], [17, 9, 15, 0]], fov: 80 },
    ],
  },
});
const VIEW = (id) => ({ az: 0.55, el: 0.32, cuts: [], inside: [], ...VIEWS[id] });
const cutName = (c) => (c.lift !== undefined ? 'roof lifted at y = ' + c.lift : 'front sliced away at z = ' + c.slice);
const cutView = (night, c) => (c.slice !== undefined ? orbit(0.28, 0.24, night, c) : orbit(0.4, 0.86, night, c));

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = Math.round(tileW * 0.042), rows = Math.ceil(tiles.length / columns);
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
    g.font = Math.round(cap * 0.54) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + cap * 0.5, y + tileH + cap * 0.5, tileW - cap);
  });
  return c.toDataURL('image/png');
}

const label = (m) => m.name + '  ·  ' + m.dims.x + ' x ' + m.dims.z + ', ' + m.dims.y + ' tall';
const themeName = (t) => t.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

const overview = (night) => sheet(2, 1600, MEGA_STRUCTURES.map((m) => {
  const v = VIEW(m.id), buried = m.placement === 'underground';
  return { caption: label(m), draw: () => { build(centred(m), buried ? v.cuts[0] : undefined); return buried ? cutView(night, v.cuts[0]) : orbit(v.az, v.el, night); } };
}));

/** Front elevation of one building at a fixed distance, so every tile has the same scale. */
function elevation(m) {
  build(centred(m), m.placement === 'underground' ? VIEW(m.id).cuts.find((c) => c.slice !== undefined) : undefined);
  const o = stage[0].origin, cut = m.placement === 'underground';
  const g = m.groundY + 1;
  const at = VIEW(m.id).stand ?? [m.dims.x + 1, g, m.dims.z + 1];
  people([[at[0], at[1], at[2], 0], [at[0] + 2, at[1], at[2], -0.4]]);
  const target = new THREE.Vector3(o.x + m.dims.x / 2 + 2, o.y + (cut ? 13 : m.groundY + 15), o.z + m.dims.z / 2);
  return shoot(target.clone().add(new THREE.Vector3(6, 9, 92)), target, false, 0, 30);
}

const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'interior-cutaway': () => sheet(3, 1200, MEGA_STRUCTURES.flatMap((m) => VIEW(m.id).cuts.map((c) => ({
    caption: m.name + '  ·  ' + cutName(c),
    draw: () => { build(centred(m), c); return cutView(false, c); },
  })))),
  interiors: () => sheet(3, 1200, MEGA_STRUCTURES.flatMap((m) => VIEW(m.id).inside.map((v) => ({
    caption: m.name + '  ·  ' + v.name,
    draw: () => { build(centred(m)); return inside(v, v.night ?? true); },
  })))),
  'scale-comparison': () => sheet(3, 1200, MEGA_STRUCTURES.map((m) => ({ caption: label(m) + '  ·  cultivators at the right are 1.8 tall', draw: () => elevation(m) }))),
  palettes: () => sheet(5, 1000, ['imperial_throne_palace', 'nine_tier_ascension_pagoda'].flatMap((id) => [false, true].flatMap((night) => PALETTE_THEME_IDS.map((t) => {
    const m = getMegaStructure(id);
    return { caption: m.name + '  ·  ' + themeName(t) + (night ? ', night' : ''), draw: () => { build(centred(withPalette(m, t))); return orbit(VIEW(id).az, VIEW(id).el, night); } };
  })))),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: MEGA_STRUCTURES.map((m) => m.id),
  sheet: (name) => SHEETS[name](),
  detail(id) {
    const m = getMegaStructure(id), v = VIEW(id), tiles = [], open = m.placement !== 'underground';
    if (open) {
      tiles.push({ caption: 'front, golden hour', draw: () => { build(centred(m)); return orbit(0, 0.16, false); } });
      tiles.push({ caption: 'three-quarter', draw: () => orbit(-v.az, v.el, false) });
      tiles.push({ caption: 'from behind', draw: () => orbit(v.az + Math.PI, 0.45, false) });
      tiles.push({ caption: 'night', draw: () => orbit(v.az, 0.2, true) });
    }
    for (const c of v.cuts) for (const night of open ? [false] : [false, true]) tiles.push({ caption: cutName(c) + (night ? ', night' : ''), draw: () => { build(centred(m), c); return cutView(night, c); } });
    for (const w of v.inside) for (const night of open ? [false, true] : [true]) tiles.push({ caption: w.name + (night ? ', lantern light' : ', by day'), draw: () => { build(centred(m)); return inside(w, night); } });
    return sheet(3, 1200, tiles);
  },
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
    name: 'megastructures-gallery',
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  // A building that breaks its own contract throws while the page loads: stop there and say so.
  const broken = new Promise((_, no) => page.on('pageerror', (e) => no(new Error(`page error: ${e.message}`))));
  broken.catch(() => { failed = true; });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await Promise.race([page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 }), broken]);
  await mkdir(OUT, { recursive: true });
  const { sheets, ids } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `megastructures-${isSheet ? name : `detail-${name}`}.png`);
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
