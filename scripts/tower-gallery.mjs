/**
 * Renders the Tower's floor kit with the game's own mesher, materials, props and lantern light.
 *
 *   node scripts/tower-gallery.mjs                       # the sheets below
 *   node scripts/tower-gallery.mjs modules themes        # only these sheets
 *   node scripts/tower-gallery.mjs tower_boss_vault      # one room, close up
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   tower-gallery-modules.png       all twelve rooms, opened up
 *   tower-gallery-themes.png        three rooms in each of the five themes
 *   tower-gallery-scale.png         every room at eye level, with the 1.8-voxel cultivator in it
 *   tower-gallery-floor-a.png       an assembled floor from above, Jade Sanctum
 *   tower-gallery-floor-b.png       another, Crimson Demon Spire
 *   tower-gallery-detail-<id>.png   one room: opened from two sides, from above, and from inside
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page. Sheets
 * are drawn on up to three pages at once.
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
const PAGES = 3;

// ============================================================================ the page

const VIRTUAL = 'virtual:tower-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { setFogCurtainRadius } from '/src/voxel/FogCurtain.ts';
import { PropRenderer, propBounds, getProp } from '/src/voxel/props/index.ts';
import { TOWER_MODULES, TOWER_THEMES, TOWER_THEME_IDS, assembleTowerFloor, chestProp, getTowerModule, moduleToFloor, rotateProp, stampTowerFloor, stampTowerModule } from '/src/voxel/tower/index.ts';

const SIZE = Number(new URLSearchParams(location.search).get('size') || 64);
const TILE_W = SIZE > 64 ? 2000 : 1280, TILE_H = SIZE > 64 ? 1500 : 960;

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
setFogCurtainRadius(60); // no fog curtain between the camera and a floor seen from high above
// Indoors there is no sky and no countryside: what is not room is the theme's own dark.
const stage = new Set([chunks.group, props.group]);
const backdrop = scene.children.filter((o) => !stage.has(o) && !o.isLight && /sky|clouds|peaks|haze|outskirts/.test(o.name));
// The world's bedrock layer is not part of any room either.
renderer.clippingPlanes = [new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.01)];

/** Blocky swordsman, exactly 1.8 units tall, feet at y = 0, facing +z. */
function makeCultivator() {
  const g = new THREE.Group();
  const box = (color, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const ROBE = 0x3f66b8, TRIM = 0xf0e6cf, SKIN = 0xf0cfa8, HAIR = 0x1c1a22, GOLD = 0xe9b949;
  for (const s of [-1, 1]) {
    box(0x26272d, 0.17, 0.12, 0.26, s * 0.12, 0, 0.03);
    box(0xe6dcc6, 0.16, 0.36, 0.18, s * 0.12, 0.12, 0);
    box(ROBE, 0.15, 0.52, 0.2, s * 0.325, 0.86, 0);
    box(TRIM, 0.17, 0.08, 0.22, s * 0.325, 0.8, 0);
    box(SKIN, 0.11, 0.1, 0.13, s * 0.325, 0.7, 0);
  }
  box(ROBE, 0.46, 0.46, 0.3, 0, 0.42, 0);
  box(TRIM, 0.06, 0.46, 0.31, 0.06, 0.42, 0.005);
  box(0xb22e28, 0.5, 0.09, 0.32, 0, 0.86, 0);
  box(ROBE, 0.48, 0.45, 0.28, 0, 0.95, 0);
  box(TRIM, 0.12, 0.45, 0.29, 0, 0.95, 0.005);
  box(SKIN, 0.32, 0.3, 0.3, 0, 1.4, 0);
  box(HAIR, 0.36, 0.1, 0.34, 0, 1.63, -0.01);
  box(HAIR, 0.36, 0.34, 0.08, 0, 1.34, -0.17);
  box(GOLD, 0.14, 0.03, 0.14, 0, 1.73, 0);
  box(HAIR, 0.1, 0.04, 0.1, 0, 1.76, 0);
  for (const s of [-1, 1]) box(HAIR, 0.045, 0.06, 0.02, s * 0.08, 1.52, 0.15);
  return g;
}
const cultivator = makeCultivator();
scene.add(cultivator);

// ---------------------------------------------------------------------------- staging

const FLOOR = 14;
const empty = world.snapshot();
let look = TOWER_THEMES.jade_sanctum, placed = null, built = '';

const visible = (list) => props.setProps(list.filter((p) => {
  const b = propBounds(getProp(p.propId), p);
  // Drop what the cut left hanging or half inside nothing.
  return cutAbove(b.min.x, b.min.z) > b.max.y;
}));
let cutAbove = () => 64;

/** One room in the void. 'cut' opens it: 'top' takes the roof off from that height, and the south and east walls come down to a kerb. */
function build(id, theme, cut) {
  const key = [id, theme, JSON.stringify(cut ?? null)].join();
  look = TOWER_THEMES[theme];
  cultivator.visible = false;
  if (built === key) return;
  built = key;
  const m = getTowerModule(id), ox = (SIZE - m.dims.x) >> 1, oz = (SIZE - m.dims.z) >> 1;
  world.restore(empty);
  placed = { module: m, origin: { x: ox, y: FLOOR, z: oz }, rotation: 0 };
  stampTowerModule(world, placed, theme, undefined, { footing: 1 });
  cutAbove = () => 64;
  if (cut) {
    const top = FLOOR + cut.top, kerb = FLOOR + 1 + (cut.kerb ?? 1);
    for (let y = FLOOR - m.floorY; y < 64; y++) for (let z = oz; z < oz + m.dims.z; z++) for (let x = ox; x < ox + m.dims.x; x++) {
      // Distance in from the two walls the camera looks over (south and east, or north and west).
      const a = cut.flip ? z - oz : oz + m.dims.z - 1 - z, b = cut.flip ? x - ox : ox + m.dims.x - 1 - x;
      const front = a < (cut.deep ?? 1) || b < 1 || a + b < (cut.corner ?? 5);
      const inPit = m.floorY > 0 && y <= FLOOR && a === 0 && x > ox + 5 && x < ox + 19;
      if (y >= top || (front && y >= kerb) || inPit) world.setBlock(x, y, z, 0);
    }
    cutAbove = () => top;
  }
  visible([...m.propPlacements, ...m.chestSpots.map((c) => chestProp(c))].map((p) => ({ ...p, x: p.x + ox, y: p.y + FLOOR - m.floorY, z: p.z + oz })));
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- light and camera

/** 'open' lights a cutaway like a model on a bench; otherwise the room is lit the way a player finds it. */
function shoot(eye, target, open, fov) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(false, true);
  env.setCave(1);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 24; i++) env.update(0.05);
  for (const o of backdrop) o.visible = false;
  const fog = new THREE.Color(look.fog.color);
  scene.background = fog.clone().multiplyScalar(open ? 0.35 : 0.6);
  env.fog.color.copy(open ? scene.background : fog);
  env.fog.density = look.fog.density * (open ? 0.12 : 1);
  env.ambient.color.set(look.ambient.color);
  env.ambient.intensity = look.ambient.intensity * (open ? 1.15 : 1);
  env.hemi.intensity = open ? 0.5 : 0.3;
  env.sun.color.set(open ? 0xfff0dc : look.ambient.color);
  env.sun.intensity = open ? 1.5 : 0.12;
  renderer.toneMappingExposure = open ? 1.25 : 1.3;
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

/** Closest view from a direction that keeps the box min..max in frame. */
function frame(min, max, azimuth, elevation, fov = 30, margin = 1.03) {
  const target = min.clone().add(max).multiplyScalar(0.5), dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const v = new THREE.Vector3(x, y, z).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * margin), target, true, fov);
}

/** Roof height to open each room at: just under its vault, beams left in. */
const TOP = { tower_crossroads_rotunda: 9, tower_boss_vault: 11, tower_vertical_shaft: 21 };
const EL = { tower_vertical_shaft: 0.42, tower_chasm_bridge: 0.4, tower_combat_arena_tiered: 0.62 };
const CUT = {
  tower_entry_sanctum: { flip: true }, tower_combat_arena_tiered: { deep: 5, kerb: 3 }, tower_chasm_bridge: { kerb: 0, corner: 0 }, tower_corner_cloister: { corner: 0 }, tower_vertical_shaft: { corner: 0 },
  tower_crossroads_rotunda: { corner: 7 }, tower_boss_vault: { corner: 9 },
};
const cutOf = (id) => ({ top: TOP[id] ?? getTowerModule(id).dims.y - 1, ...CUT[id] });

function opened(id, theme, azimuth = 0.5, elevation) {
  const cut = cutOf(id);
  build(id, theme, cut);
  const { dims, floorY } = placed.module, o = placed.origin;
  return frame(new THREE.Vector3(o.x, o.y - (floorY ? 6 : 0), o.z), new THREE.Vector3(o.x + dims.x, o.y + cut.top, o.z + dims.z), azimuth + (cut.flip ? Math.PI : 0), elevation ?? EL[id] ?? 0.72);
}

/** Cultivator [x, y, z, turn] and camera [from, to], in local coordinates with y above the floor layer. */
const EYE = {
  tower_entry_sanctum: [[8, 1, 8, 2.6], [13.6, 4.2, 2.2, 7, 2.6, 13]],
  tower_combat_arena_square: [[10, 1, 16, 0.3], [13.4, 3.4, 23.2, 10.6, 4.2, 6]],
  tower_combat_arena_tiered: [[11, 1, 16, 0.3], [13.6, 3.4, 22.8, 10.6, 5.2, 6]],
  tower_pillar_gauntlet: [[16, 1, 9, 1.2], [22.8, 3.6, 10.4, 8, 3.4, 6.4]],
  tower_chasm_bridge: [[14, 1, 8, 1.2], [21.6, 4.8, 13.8, 9, 0.4, 5.6]],
  tower_vertical_shaft: [[8, 1, 9, 0.6], [12.8, 3, 13.8, 6.4, 6.6, 5]],
  tower_crossroads_rotunda: [[8, 1, 13, 0.4], [13.4, 3.4, 19, 9.4, 4.2, 8]],
  tower_corner_cloister: [[8, 1, 9, 0.6], [13.6, 3.6, 10.6, 3, 3.4, 4]],
  tower_treasure_vault: [[8, 1, 10, 0.3], [10.6, 3.8, 15.4, 7.6, 3.6, 3]],
  tower_meditation_shrine: [[8, 1, 8, 0.4], [10.6, 3.8, 15.6, 7.4, 3.2, 4]],
  tower_ascension_stair: [[8, 1, 10, 2.9], [10.8, 3.2, 15.6, 7.8, 5.2, 3]],
  tower_boss_vault: [[17, 1, 25, 3], [20, 3.4, 33.4, 16.6, 6.2, 12]],
};
function eyeLevel(id, theme) {
  build(id, theme);
  const [who, cam] = EYE[id], o = placed.origin;
  cultivator.visible = true;
  cultivator.position.set(o.x + who[0] + 0.5, o.y + who[1], o.z + who[2] + 0.5);
  cultivator.rotation.y = who[3];
  const p = (i) => new THREE.Vector3(o.x + cam[i], o.y + cam[i + 1], o.z + cam[i + 2]);
  return shoot(p(0), p(3), false, 70);
}

// ---------------------------------------------------------------------------- sheets

function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = Math.round(tileW * 0.045), rows = Math.ceil(tiles.length / columns);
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

const size = (m) => m.dims.x + 'x' + m.dims.z + ', ' + m.dims.y + ' high';
/** Each room in the theme that suits its caption sheet: jade throughout, so the rooms can be compared. */
const modules = () => sheet(3, 960, TOWER_MODULES.map((m) => ({ caption: m.name + '  ·  ' + size(m) + '  ·  arches ' + m.sockets.map((s) => s.id).join(' '), draw: () => opened(m.id, 'jade_sanctum') })));
const SHOWN = ['tower_crossroads_rotunda', 'tower_combat_arena_tiered', 'tower_boss_vault'];
const themes = () => sheet(5, 800, [
  ...SHOWN.flatMap((id) => TOWER_THEME_IDS.map((t) => ({ caption: TOWER_THEMES[t].name + '  ·  ' + getTowerModule(id).name, draw: () => opened(id, t) }))),
  ...TOWER_THEME_IDS.map((t) => ({ caption: TOWER_THEMES[t].name + '  ·  inside the Boss Vault', draw: () => eyeLevel('tower_boss_vault', t) })),
]);
const scale = () => sheet(3, 960, TOWER_MODULES.map((m, i) => {
  const t = TOWER_THEME_IDS[i % 5];
  return { caption: m.name + ', with a 1.8-voxel cultivator  ·  ' + TOWER_THEMES[t].name, draw: () => eyeLevel(m.id, t) };
}));

/** A whole floor with every room opened, numbered along the way through it. */
function floor(seed, floorNum, theme) {
  const f = assembleTowerFloor(seed, floorNum, theme);
  look = TOWER_THEMES[theme];
  built = '';
  cultivator.visible = false;
  world.restore(empty);
  const o = { x: (SIZE - f.grid.w) >> 1, y: 4, z: (SIZE - f.grid.d) >> 1 };
  stampTowerFloor(world, f, o);
  const tops = new Map(), lid = (r) => o.y + r.origin.y + (r.module.id === 'tower_vertical_shaft' ? 14 : 7);
  for (const r of f.rooms) {
    const a = moduleToFloor(r, { x: 0, y: 0, z: 0 }), b = moduleToFloor(r, { x: r.module.dims.x - 1, y: 0, z: r.module.dims.z - 1 });
    for (let z = Math.min(a.z, b.z); z <= Math.max(a.z, b.z); z++) for (let x = Math.min(a.x, b.x); x <= Math.max(a.x, b.x); x++) {
      tops.set((x + o.x) + ',' + (z + o.z), lid(r));
      for (let y = lid(r); y < 64; y++) world.setBlock(x + o.x, y, z + o.z, 0);
    }
  }
  cutAbove = (x, z) => tops.get(Math.floor(x) + ',' + Math.floor(z)) ?? 64;
  visible([...f.propPlacements, ...f.chestSpots.map((c) => chestProp(c))].map((p) => ({ ...p, x: p.x + o.x, y: p.y + o.y, z: p.z + o.z })));
  env.lanterns.rescan();
  chunks.flush();
  const el = 1.12;
  const picture = frame(new THREE.Vector3(o.x, o.y, o.z), new THREE.Vector3(o.x + f.grid.w, o.y + 16, o.z + f.grid.d), 0, el, 26, 1.02);
  const c = document.createElement('canvas'), cap = 200;
  c.width = TILE_W;
  c.height = TILE_H + cap;
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(picture, 0, 0);
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  for (const r of f.rooms) {
    // The badge sits on the room's north wall, off the floor it names.
    const a = moduleToFloor(r, { x: 0, y: 0, z: 0 }), b = moduleToFloor(r, { x: r.module.dims.x - 1, y: 0, z: r.module.dims.z - 1 });
    const v = new THREE.Vector3(o.x + Math.min(a.x, b.x) + 2.5, lid(r), o.z + Math.min(a.z, b.z) + 2.5).project(camera);
    const x = (v.x + 1) / 2 * TILE_W, y = (1 - v.y) / 2 * TILE_H;
    g.beginPath();
    g.arc(x, y, 24, 0, Math.PI * 2);
    g.fillStyle = r.critical ? '#b8321f' : '#2b6f73';
    g.fill();
    g.strokeStyle = '#ecd9ab';
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = '#fff6dc';
    g.font = 'bold 26px Georgia, serif';
    g.fillText(String(r.index + 1), x, y + 1);
  }
  g.textAlign = 'left';
  g.fillStyle = '#ecd9ab';
  g.font = '34px Georgia, serif';
  g.fillText('Tower floor ' + floorNum + ', seed ' + seed + '  ·  ' + look.name + '  ·  ' + f.grid.w + 'x' + f.grid.d + ' voxels, ' + f.rooms.length + ' rooms, ' + f.sealed.length + ' arches walled up', 30, TILE_H + 40, TILE_W - 60);
  g.font = '27px Georgia, serif';
  const name = (r) => (r.index + 1) + ' ' + r.module.name;
  g.fillText(f.rooms.filter((r) => r.critical).map(name).join('   >   '), 30, TILE_H + 100, TILE_W - 60);
  const side = f.rooms.filter((r) => !r.critical);
  if (side.length) g.fillText('Side rooms: ' + side.map((r) => name(r) + ' (off ' + (r.parent + 1) + ')').join(',  '), 30, TILE_H + 155, TILE_W - 60);
  return c.toDataURL('image/png');
}

const detail = (id) => sheet(2, 1100, [
  { caption: getTowerModule(id).name + ', opened', draw: () => opened(id, 'jade_sanctum') },
  { caption: 'from the other side of its corner', draw: () => opened(id, 'jade_sanctum', 0.95, 0.5) },
  { caption: 'from above', draw: () => opened(id, 'jade_sanctum', 0.001, 1.35) },
  { caption: 'as a player sees it', draw: () => eyeLevel(id, 'jade_sanctum') },
]);

window.__gallery = { ids: TOWER_MODULES.map((m) => m.id), modules, themes, scale, floor, detail };
`;

// ============================================================================ driver

const SHEETS = {
  modules: { call: '__gallery.modules()' },
  themes: { call: '__gallery.themes()' },
  scale: { call: '__gallery.scale()' },
  'floor-a': { call: "__gallery.floor(12, 7, 'jade_sanctum')", size: 160 },
  'floor-b': { call: "__gallery.floor(4, 9, 'crimson_demon_spire')", size: 160 },
};

const vite = await createServer({
  root: ROOT,
  configFile: false,
  appType: 'custom',
  logLevel: 'warn',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: {
    entries: [],
    include: ['three', 'EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map((n) => (n === 'three' ? n : `three/examples/jsm/postprocessing/${n}.js`)),
  },
  plugins: [{
    name: 'tower-gallery',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
  }],
});
const http = createHttpServer((req, res) => {
  if (req.url === '/' || req.url.startsWith('/?')) {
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
  await mkdir(OUT, { recursive: true });
  const jobs = (ONLY.length ? ONLY : Object.keys(SHEETS)).map((name) => {
    if (SHEETS[name]) return { name, ...SHEETS[name] };
    const seeded = /^floor:(\d+):(\d+):(\w+)$/.exec(name); // floor:<seed>:<floor number>:<theme>
    if (seeded) return { name: `floor-${seeded[1]}-${seeded[2]}`, call: `__gallery.floor(${seeded[1]}, ${seeded[2]}, '${seeded[3]}')`, size: 160 };
    if (!/^tower_\w+$/.test(name)) throw new Error(`unknown sheet '${name}'. Known: ${Object.keys(SHEETS).join(', ')}, floor:<seed>:<floor>:<theme>, or a module id`);
    return { name: `detail-${name}`, call: `__gallery.detail('${name}')` };
  });
  const work = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) {
      const t0 = Date.now();
      const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
      page.setDefaultTimeout(900000);
      page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
      page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
      await page.goto(`http://127.0.0.1:${http.address().port}/?size=${job.size ?? 64}`);
      await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
      const url = await page.evaluate(job.call);
      const file = path.join(OUT, `tower-gallery-${job.name}.png`);
      await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      await page.close();
    }
  };
  await Promise.all(Array.from({ length: Math.min(PAGES, jobs.length) }, work));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
