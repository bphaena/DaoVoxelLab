/**
 * Renders the articulated entities and wearables with the game's own sky, lights and post-processing.
 *
 *   node scripts/entity-gallery.mjs                     # every sheet
 *   node scripts/entity-gallery.mjs golden-hour         # only this one (sheet names, entity or wearable ids)
 *   node scripts/entity-gallery.mjs details             # one six-view sheet per entity and wearable
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   entity-gallery-golden-hour.png       every entity in the evening sun
 *   entity-gallery-night-lantern.png     the same views at night
 *   entity-gallery-scale-comparison.png  everyone beside the 1.8-voxel cultivator, all at one scale
 *   entity-gallery-wardrobe.png          every wearable on the cultivator
 *   entity-gallery-villager-fit.png      the same gear on the game's real VillagerAvatar rig
 *   entity-gallery-cargo.png             the cart bed filling up
 *   entity-gallery-walk-cycle.png        one stride, frame by frame
 *   entity-gallery-trade-road.png        a caravan and an ambush, by day and by night
 *   entity-gallery-silhouettes.png       flat black shapes: can you still name them?
 *   entity-gallery-detail-<id>.png       one model from all sides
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

const VIRTUAL = 'virtual:entity-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { VillagerAvatar } from '/src/npc/VillagerAvatar.ts';
import { ENTITIES, WEARABLES, WornItem, applyPose, buildEntity, createEntityMaterial, getEntity, getWearable, hitch, poseFrame, socketsFromHinges } from '/src/voxel/entities/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1200, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, STONE: 4, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, LANTERN: 17 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
renderer.setSize(TILE_W, TILE_H);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, TILE_W / TILE_H, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.resize(TILE_W, TILE_H);
const material = createEntityMaterial(materials.uniforms);
const cast = new THREE.Group();
scene.add(cast);

// ---------------------------------------------------------------------------- stage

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
const lamp = (x, z) => { world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER); world.setBlock(x, FLOOR + 2, z, B.LANTERN); };

/** Paved terrace; at night with lantern posts around the edge. */
const terrace = (night = false) => onStage(night ? 'terrace-night' : 'terrace', () => {
  world.fill(MID - 12, GROUND, MID - 12, MID + 12, GROUND, MID + 12, B.TILE);
  if (night) for (const [x, z] of [[MID - 6, MID + 2], [MID + 6, MID + 2], [MID - 2, MID - 8], [MID + 6, MID - 5]]) lamp(x, z);
});
/** A dirt trade road running left to right through the meadow. */
const road = () => onStage('road', () => {
  world.fill(0, GROUND, MID - 3, SIZE - 1, GROUND, MID + 3, B.DIRT);
  for (let x = MID - 24; x <= MID + 24; x += 12) lamp(x, MID - 5);
});

// ---------------------------------------------------------------------------- cast

const clear = () => cast.clear();
/** Models face -z; the gallery turns them to face the camera side (+z). */
function put(id, { x = 0, z = 0, yaw = Math.PI, pose = 'idle', t = 1.3, gear, lights = false, cargo } = {}) {
  const rig = buildEntity(id, { material, gear, lights });
  rig.root.position.set(MID + x, FLOOR, MID + z);
  rig.root.rotation.y = yaw;
  if (cargo !== undefined) rig.fillCargo(cargo);
  applyPose(rig, t, pose);
  cast.add(rig.root);
  return rig;
}
/** Every visible vertex, for framing that hugs the model rather than its box. */
function pointsOf(o) {
  cast.updateMatrixWorld(true);
  const out = [];
  o.traverseVisible((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}
const boundsOf = (o) => { cast.updateMatrixWorld(true); return new THREE.Box3().setFromObject(o, true); };

/** The look a model is shown with on the sheets. */
const SHOW = {
  merchant_cart: { cargo: 1 },
  bandit_marauder: { t: 0.5 },
  wilderness_wolf: { pose: 'walk', t: 0.16 },
  spirit_boar: { pose: 'walk', t: 0.1 },
};

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, fov = 30) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 6; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

const view = { w: TILE_W, h: TILE_H };
/** Closest view from a direction that keeps every point in frame. */
function frame(points, azimuth, elevation, night, margin = 1.1, fov = 30) {
  const dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (view.w / view.h);
  const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()), v = new THREE.Vector3();
  let dist = 0;
  // Centre on what the lens sees, then back off until it fits; two rounds settle the perspective.
  for (let round = 0; round < 3; round++) {
    let l = Infinity, r = -Infinity, b = Infinity, t = -Infinity;
    for (const p of points) {
      v.copy(p).sub(target);
      const depth = round ? dist - v.dot(dir) : 1, x = v.dot(right) / depth, y = v.dot(up) / depth;
      l = Math.min(l, x); r = Math.max(r, x); b = Math.min(b, y); t = Math.max(t, y);
    }
    target.addScaledVector(right, ((l + r) / 2) * (round ? dist : 1)).addScaledVector(up, ((b + t) / 2) * (round ? dist : 1));
    dist = 0;
    for (const p of points) {
      v.copy(p).sub(target);
      dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
    }
  }
  return shoot(target.clone().addScaledVector(dir, dist * margin), target, night, fov);
}

/** Draw one picture at another shape. */
function wide(w, h, draw) {
  const resize = (a, b) => { view.w = a; view.h = b; renderer.setSize(a, b); env.resize(a, b); camera.aspect = a / b; };
  resize(w, h);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  c.getContext('2d').drawImage(draw(), 0, 0);
  resize(TILE_W, TILE_H);
  return c;
}

/** Lay out captioned tiles, optionally under one full-width banner; each draws itself in turn. */
function sheet(columns, tileW, tiles, banner, aspect = TILE_W / TILE_H) {
  const tileH = Math.round(tileW / aspect), cap = 34, rows = Math.ceil(tiles.length / columns);
  const c = document.createElement('canvas');
  c.width = columns * tileW;
  const top = banner ? Math.round(c.width / banner.aspect) + cap : 0;
  c.height = top + rows * (tileH + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  const put = (picture, caption, x, y, w, h) => {
    g.drawImage(picture, x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '19px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(caption, x + 14, y + h + cap * 0.5, w - 28);
  };
  if (banner) put(wide(c.width, top - cap, banner.draw), banner.caption, 0, 0, c.width, top - cap);
  tiles.forEach((t, i) => put(t.draw(), t.caption, (i % columns) * tileW, top + Math.floor(i / columns) * (tileH + cap), tileW, tileH));
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- views

const AZ = 0.42, EL = 0.26;
/** Azimuths for models whose best side is not three-quarter front. */
const VIEW = { merchant_cart: 1.75, courier_horse: 0.95, pack_mule: 0.95, draft_ox: 0.85, wilderness_wolf: 0.95, spirit_boar: 0.85 };
const CAST = ENTITIES.filter((e) => e.category !== 'reference');
const trisOf = (id) => buildEntity(id, { material }).triangles;

/** One model alone on the terrace. */
function solo(id, night, extra = {}) {
  terrace(night);
  clear();
  const isGear = WEARABLES.some((w) => w.id === id);
  if (!isGear) return put(id, { ...SHOW[id], ...extra, lights: night }).root;
  const def = getWearable(id);
  return put(def.slot === 'saddle' ? (id === 'mule_panniers' ? 'pack_mule' : 'courier_horse') : 'cultivator', { ...extra, gear: [id], lights: night }).root;
}

const overview = (night) => sheet(4, 800, [
  ...CAST.map((e) => ({ caption: e.name + '  ·  ' + trisOf(e.id) + ' triangles', draw: () => frame(pointsOf(solo(e.id, night)), VIEW[e.id] ?? AZ, EL, night) })),
  { caption: 'Hitched up and rolling', draw: () => { road(); clear(); team(-2, 0, 1, night, { yaw: -Math.PI / 2 }); return frame(pointsOf(cast), 0.45, 0.24, night); } },
]);

/** Cart, ox and driver on the move. */
function team(x, z, cargo, night, { yaw = Math.PI, t = 1.1, steer = 0, animal = 'draft_ox' } = {}) {
  const pose = { clip: 'walk', speed: 1.6 };
  const cart = put('merchant_cart', { x, z, yaw, cargo, lights: night, t, pose: { ...pose, steer } });
  const beast = put(animal, { pose, t });
  hitch(cart, beast);
  const driver = buildEntity('cultivator', { material, gear: ['bamboo_douli', 'peasant_linen'] });
  applyPose(driver, t, 'sit');
  driver.root.position.y = -0.86;
  cart.sockets.get('driver').add(driver.root);
}

/** Everyone at the same camera distance, with the cultivator and a metre rule. */
function beside(id) {
  terrace();
  clear();
  const rig = put(id, { ...SHOW[id], yaw: Math.PI + (getEntity(id).family === 'humanoid' ? -0.35 : 1.15) });
  const b = boundsOf(rig.root), w = b.max.x - b.min.x, total = w + 0.45 + 0.8;
  rig.root.position.x += MID - total / 2 - b.min.x;
  put('cultivator', { x: total / 2 - 0.4, yaw: Math.PI - 0.35 });
  const target = new THREE.Vector3(MID, FLOOR + 1.42, MID);
  const far = id === 'merchant_cart' ? 10.4 : 7.8;
  return shoot(target.clone().addScaledVector(dirOf(0, 0.14), far), target, false);
}

function lineup() {
  road();
  clear();
  let x = 0;
  const row = ['cultivator', 'bandit_marauder', 'cultist_acolyte', 'cultist_elder', 'royal_soldier', 'guard_captain', 'wilderness_wolf', 'spirit_boar', 'pack_mule', 'courier_horse', 'draft_ox'];
  const rigs = row.map((id) => {
    const rig = put(id, { ...SHOW[id], yaw: Math.PI + (getEntity(id).family === 'humanoid' ? -0.3 : 1.2) });
    const b = boundsOf(rig.root);
    rig.root.position.x += MID + x - b.min.x;
    x += b.max.x - b.min.x + 0.3;
    return rig;
  });
  for (const r of rigs) r.root.position.x -= x / 2;
  return frame(pointsOf(cast), 0, 0.07, false, 1.04, 20);
}

/** Gear on the game's own avatar: the hinges are private, but they are the ones being copied. */
function villager(role, ids, night = false) {
  terrace();
  clear();
  const v = new VillagerAvatar({ id: 3, name: 'Fit check', role });
  const sockets = socketsFromHinges(v);
  const items = ids.map((id) => new WornItem(getWearable(id), sockets, material));
  // Hide the tool, not its pivot: held gear hangs from the pivot and is aimed by the avatar.
  if (ids.some((id) => getWearable(id).slot === 'hand')) v.toolMesh.visible = false;
  else v.setTool(false);
  v.update(0.1, { x: MID, y: FLOOR, z: MID, yaw: Math.PI, walkSpeed: 0, onGround: true }, camera, 5);
  for (const i of items) i.pose(poseFrame(getEntity('cultivator'), 1, 'idle'));
  v.root.traverse((o) => { if (o.isSprite) o.visible = false; });
  cast.add(v.root);
  return frame(pointsOf(v.root), ids.some((id) => getWearable(id).slot === 'back') ? 2.4 : 0.55, 0.2, night);
}

function ambush(night) {
  road();
  clear();
  const east = -Math.PI / 2;
  team(-3, 0, 1, night, { yaw: east, steer: 0.05 });
  put('pack_mule', { x: -7.6, z: 0.6, yaw: east, pose: 'walk', t: 0.7 });
  put('courier_horse', { x: -6.4, z: -2, yaw: east, pose: 'walk', t: 0.4 });
  put('royal_soldier', { x: 3.3, z: 2.4, yaw: Math.PI + 0.75, lights: night });
  put('guard_captain', { x: 4.5, z: 0.9, yaw: Math.PI + 0.7, t: 2, lights: night });
  put('bandit_marauder', { x: 7, z: 2, yaw: Math.PI - 0.7, lights: night });
  put('cultist_elder', { x: 10.2, z: 0.9, yaw: Math.PI - 0.5, lights: night });
  put('cultist_acolyte', { x: 8.5, z: -0.3, yaw: Math.PI - 0.5, lights: night, t: 2.6 });
  put('wilderness_wolf', { x: 5.6, z: 3.8, yaw: Math.PI - 1.1, pose: 'walk', t: 0.16 });
  put('spirit_boar', { x: 9.2, z: 3.4, yaw: Math.PI - 0.9, pose: 'walk', t: 0.1, lights: night });
  return frame(pointsOf(cast), 0.1, 0.22, night, 1.06, 26);
}

const BLACK = new THREE.MeshBasicMaterial({ color: 0x0c0a10, fog: false });
function silhouette(id) {
  const root = solo(id, false), box = pointsOf(root);
  root.traverse((o) => { if (o.isMesh) o.material = BLACK; });
  frame(box, getEntity(id).family === 'humanoid' ? -0.35 : 1.4, 0.12, false);
  // Straight render: no sky, no ground, no bloom.
  chunks.group.visible = false;
  const bg = scene.background, fog = scene.fog, hidden = scene.children.filter((o) => o !== cast && !o.isLight && o.visible);
  hidden.forEach((o) => { o.visible = false; });
  scene.background = new THREE.Color(0xd8cdb4); scene.fog = null;
  renderer.render(scene, camera);
  scene.background = bg; scene.fog = fog;
  hidden.forEach((o) => { o.visible = true; });
  chunks.group.visible = true;
  return renderer.domElement;
}

const OUTFIT_SET = {
  peasant_linen: ['bamboo_douli', 'cloth_pack'], jade_sect_robes: ['sword_scabbard'], blacksmith_apron: [], magistrate_coat: ['scholar_cap'], royal_brocade: ['princess_crown'],
};
const dressed = (gear, night, az = -0.5) => { terrace(night); clear(); put('cultivator', { gear, t: 1 }); return frame(pointsOf(cast), az, 0.2, night); };

const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'scale-comparison': () => sheet(4, 800, [
    ...CAST.map((e) => { const b = boundsOf(buildEntity(e.id, { material }).root); return { caption: e.name + '  ·  ' + (b.max.y - b.min.y).toFixed(2) + ' tall beside the 1.8 cultivator', draw: () => beside(e.id) }; }),
  ], { caption: 'The whole cast in one line-up, cultivator (1.8) on the left', aspect: 4.6, draw: lineup }),
  wardrobe: () => sheet(4, 640, [
    ...WEARABLES.filter((w) => w.slot === 'head').map((w) => ({ caption: w.name, draw: () => dressed([w.id], false) })),
    ...WEARABLES.filter((w) => w.slot === 'back').map((w) => ({ caption: w.name, draw: () => dressed([w.id], false, Math.PI - 0.55) })),
    ...WEARABLES.filter((w) => w.slot === 'outfit').map((w) => ({ caption: w.name, draw: () => dressed([w.id], false) })),
    ...WEARABLES.filter((w) => w.slot === 'hand').map((w) => ({ caption: w.name, draw: () => dressed([w.id], false) })),
    ...Object.entries(OUTFIT_SET).map(([o, extra]) => ({ caption: [o, ...extra].map((id) => getWearable(id).name).join(' + '), draw: () => dressed([o, ...extra], false, 0.5) })),
  ]),
  'villager-fit': () => sheet(4, 640, [
    ['blacksmith', ['iron_guard_helm', 'curved_saber']], ['builder', ['bamboo_douli', 'explorer_backpack']], ['builder', ['jade_sect_robes', 'sword_scabbard']], ['blacksmith', ['blacksmith_apron']],
    ['builder', ['magistrate_coat', 'scholar_cap']], ['builder', ['royal_brocade', 'princess_crown']], ['builder', ['peasant_linen', 'cloth_pack']], ['guard', ['sect_cloak', 'halberd']],
  ].map(([role, ids]) => ({ caption: 'VillagerAvatar (' + role + '): ' + ids.map((id) => getWearable(id).name).join(' + '), draw: () => villager(role, ids) }))),
  cargo: () => sheet(4, 800, [0, 0.25, 0.6, 1].map((share) => ({
    caption: Math.round(share * 100) + '% loaded',
    draw: () => { terrace(); clear(); const r = put('merchant_cart', { cargo: 1 }), b = pointsOf(r.root); r.fillCargo(share); return frame(b, Math.PI - 0.75, 0.42, false); },
  }))),
  'walk-cycle': () => sheet(6, 480, ['bandit_marauder', 'cultist_elder', 'draft_ox', 'courier_horse', 'wilderness_wolf', 'merchant_cart'].flatMap((id) => [0, 1, 2, 3, 4, 5].map((i) => {
    const def = getEntity(id), cycle = def.gait.leg ? (4 * def.gait.leg * Math.sin(def.gait.swing)) / def.gait.speed : 1.2;
    return { caption: def.name + ' ' + (i + 1) + '/6', draw: () => { terrace(); clear(); const r = put(id, { pose: 'walk', t: (i / 6) * cycle, yaw: Math.PI + 1.35 }); return frame(pointsOf(r.root), 0, 0.12, false, 1.15); } };
  }))),
  'trade-road': () => sheet(1, 2600, [false, true].map((night) => ({ caption: night ? 'The trade road by lantern light' : 'The trade road at golden hour', draw: () => wide(2600, 760, () => ambush(night)) })), undefined, 2600 / 760),
  silhouettes: () => sheet(4, 600, CAST.map((e) => ({ caption: e.name, draw: () => silhouette(e.id) }))),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: [...CAST, ...WEARABLES].map((d) => d.id),
  triangles: CAST.map((e) => trisOf(e.id)),
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 800, [
    ['front', 0, 0.1, false], ['three-quarter', AZ, EL, false], ['side', Math.PI / 2, 0.1, false], ['back', Math.PI - 0.5, 0.25, false], ['from above', -0.4, 0.9, false], ['night', 0.6, 0.2, true],
  ].map(([name, az, el, night]) => ({ caption: id + ', ' + name, draw: () => frame(pointsOf(solo(id, night)), az, el, night) }))),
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
    include: ['three', ...['postprocessing/EffectComposer', 'postprocessing/RenderPass', 'postprocessing/UnrealBloomPass', 'postprocessing/OutputPass', 'utils/BufferGeometryUtils'].map((n) => `three/examples/jsm/${n}.js`)],
  },
  plugins: [{
    name: 'entity-gallery',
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
  const page = await browser.newPage({ viewport: { width: 1200, height: 960 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 30000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, triangles } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, triangles: __gallery.triangles }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `entity-gallery-${isSheet ? name : `detail-${name}`}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log(`${triangles.length} entities, ${Math.min(...triangles)}-${Math.max(...triangles)} triangles each, ${triangles.reduce((a, b) => a + b, 0)} in all`);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
