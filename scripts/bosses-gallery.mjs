/**
 * Renders the bosses and dungeon creatures with the game's own sky, lights and post-processing.
 *
 *   node scripts/bosses-gallery.mjs                      # every sheet
 *   node scripts/bosses-gallery.mjs golden-hour          # only this one (sheet names or boss ids)
 *   node scripts/bosses-gallery.mjs details              # one six-view sheet per boss
 *   node scripts/bosses-gallery.mjs --draft poses        # half-size tiles, for a quick look
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   bosses-gallery-golden-hour.png       every boss in the evening sun
 *   bosses-gallery-night-lantern.png     the same at night: Qi cores, silk sacs, wings, abdomens
 *   bosses-gallery-scale-comparison.png  everyone beside the 1.8-voxel cultivator, all at one scale
 *   bosses-gallery-dragon-phases.png     grounded with folded wings, then airborne with them spread
 *   bosses-gallery-tree-evolution.png    caterpillar, cocoon (three stages, wasps), butterfly
 *   bosses-gallery-poses.png             every state, frame by frame
 *   bosses-gallery-hit-boxes.png         hit boxes and weak points over the models
 *   bosses-gallery-detail-<id>.png       one boss from all sides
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
const DRAFT = process.argv.includes('--draft');
const ONLY = process.argv.slice(2).filter((a) => a !== '--draft');

// ============================================================================ the page

const VIRTUAL = 'virtual:bosses-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { applyPose as poseEntity, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { BOSSES, applyPose, buildBoss, getBoss } from '/src/voxel/bosses/index.ts';

const K = ${DRAFT ? 0.5 : 1};
const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1200 * K, TILE_H = 900 * K;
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
/** A paved court in the meadow; at night with lantern posts standing r voxels out. */
function court(night = false, r = 7) {
  const name = night ? 'night' + r : 'day';
  if (stage === name) return;
  stage = name;
  world.restore(meadow);
  world.fill(MID - 14, GROUND, MID - 14, MID + 14, GROUND, MID + 14, B.TILE);
  if (night) for (const [x, z] of [[-r, -r], [r, -r], [-r - 3, 3], [r + 3, 3]]) {
    world.fill(MID + x, FLOOR, MID + z, MID + x, FLOOR + 1, MID + z, B.TIMBER);
    world.setBlock(MID + x, FLOOR + 2, MID + z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- cast

function clear() {
  for (const o of cast.children) o.userData.rig?.dispose?.();
  cast.clear();
}
/** Models face -z; the gallery turns them to face the camera side (+z). */
function put(id, { x = 0, y = 0, z = 0, yaw = Math.PI, pose, t = 0.4, lights = false } = {}) {
  const rig = buildBoss(id, { material, lights });
  rig.root.userData.rig = rig;
  rig.root.position.set(MID + x, FLOOR + y, MID + z);
  rig.root.rotation.y = yaw;
  applyPose(rig, t, pose);
  cast.add(rig.root);
  return rig;
}
function cultivator(x, z = 0, yaw = Math.PI, pose = 'idle') {
  const rig = buildEntity('cultivator', { material, gear: ['jade_sect_robes', 'sword_scabbard'] });
  rig.root.position.set(MID + x, FLOOR, MID + z);
  rig.root.rotation.y = yaw;
  poseEntity(rig, 1, pose);
  cast.add(rig.root);
  return rig;
}
/** Visible vertices, for framing that hugs the model rather than its box. */
function pointsOf(o, every = 7) {
  o.updateWorldMatrix(true, true);
  const out = [];
  o.traverseVisible((m) => {
    if (!m.isMesh) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += every) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}
const boundsOf = (o) => new THREE.Box3().setFromPoints(pointsOf(o, 1));

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, fov = 30) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 4; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

const view = { w: TILE_W, h: TILE_H };
/** Closest view from a direction that keeps every point in frame. */
function frame(points, azimuth, elevation, night, margin = 1.08, fov = 30) {
  const dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (view.w / view.h);
  const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()), v = new THREE.Vector3();
  let dist = 0;
  // Centre on what the lens sees, then back off until it fits; a few rounds settle the perspective.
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
  const eye = target.clone().addScaledVector(dir, dist * margin);
  eye.y = Math.max(eye.y, FLOOR + 0.35);
  return shoot(eye, target, night, fov);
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
function sheet(columns, tileW, tiles, banner) {
  tileW = Math.round(tileW * K);
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = Math.round(38 * K), rows = Math.ceil(tiles.length / columns);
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
    g.font = Math.round(21 * K) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(caption, x + 14, y + h + cap * 0.5, w - 28);
  };
  if (banner) put(wide(c.width, top - cap, banner.draw), banner.caption, 0, 0, c.width, top - cap);
  tiles.forEach((t, i) => put(t.draw(), t.caption, (i % columns) * tileW, top + Math.floor(i / columns) * (tileH + cap), tileW, tileH));
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- views

/** The pose, moment and camera side that show each boss best. */
const SHOW = {
  sky_breaker_dragon: { pose: 'air_hover', t: 0.04, az: 0.45, el: 0.12, lamps: 9 },
  silk_wurm_caterpillar: { pose: 'crawl', t: 0.9, az: 0.85, el: 0.3, lamps: 6 },
  spirit_cocoon: { pose: { state: 'pulse', stage: 'intact' }, t: 0.36, az: 0.12, el: 0.12, lamps: 6 },
  monarch_spirit_butterfly: { pose: 'air_hover', t: 0.1, az: 0.16, el: 0.14, lamps: 8 },
  bomber_wasp: { pose: 'armed', t: 1.35, az: 0.95, el: 0.16, lamps: 5 },
  canopy_spider: { pose: 'walk', t: 0.1, az: 0.6, el: 0.36, lamps: 5 },
};
const IDS = BOSSES.map((b) => b.id);
const trisOf = (id) => { const r = buildBoss(id, { material }), n = r.triangles; r.dispose(); return n; };

function solo(id, night, extra = {}) {
  court(night, SHOW[id].lamps);
  clear();
  return put(id, { ...SHOW[id], ...extra, lights: night }).root;
}
const portrait = (id, night, extra = {}) => frame(pointsOf(solo(id, night, extra)), extra.az ?? SHOW[id].az, extra.el ?? SHOW[id].el, night);
const state = (caption, id, pose, t, az, el, night = false, more = {}) => ({ caption, draw: () => portrait(id, night, { pose, t, az, el, ...more }) });

const overview = (night) => sheet(3, 1200, IDS.map((id) => ({ caption: getBoss(id).name + '  ·  ' + trisOf(id) + ' triangles', draw: () => portrait(id, night) })));

/** Everyone in one line, the cultivator between them, one scale. */
function lineup() {
  court();
  clear();
  let x = 0;
  const row = ['bomber_wasp', 'canopy_spider', 'spirit_cocoon', 'cultivator', 'silk_wurm_caterpillar', 'sky_breaker_dragon', 'cultivator', 'monarch_spirit_butterfly'];
  const YAW = { silk_wurm_caterpillar: 0.95, sky_breaker_dragon: 1.0, bomber_wasp: 0.8, canopy_spider: 0.4 };
  const roots = row.map((id) => {
    const rig = id === 'cultivator' ? cultivator(0, 0, Math.PI - 0.3) : put(id, { ...SHOW[id], pose: id === 'sky_breaker_dragon' ? 'ground_idle' : SHOW[id].pose, yaw: Math.PI + (YAW[id] ?? 0) });
    const b = boundsOf(rig.root);
    rig.root.position.x += MID + x - b.min.x;
    x += b.max.x - b.min.x + 0.35;
    return rig.root;
  });
  for (const r of roots) r.position.x -= x / 2;
  return frame(pointsOf(cast), 0, 0.06, false, 1.02, 16);
}
/** One boss beside the cultivator, every tile from the same distance. */
function beside(id) {
  court();
  clear();
  const pose = id === 'sky_breaker_dragon' ? 'air_hover' : SHOW[id].pose;
  const rig = put(id, { ...SHOW[id], pose, yaw: Math.PI + ({ silk_wurm_caterpillar: 1.2, bomber_wasp: 1, canopy_spider: 0.5, sky_breaker_dragon: 0.15 }[id] ?? 0) });
  const b = boundsOf(rig.root), w = b.max.x - b.min.x, total = w + 1.2;
  rig.root.position.x += MID - total / 2 - b.min.x;
  cultivator(total / 2 - 0.45, Math.max(0, b.max.z - MID - 2), Math.PI - 0.35);
  const target = new THREE.Vector3(MID, FLOOR + 3.5, MID);
  return shoot(target.clone().addScaledVector(dirOf(0, 0.1), 19.5), target, false);
}

/** The dragon over the court with a cultivator below, before and after it leaves the floor. */
function dragonScene(night, airborne) {
  court(night, 10);
  clear();
  put('sky_breaker_dragon', airborne ? { pose: 'air_hover', t: 0.1, y: 0.8, yaw: Math.PI - 0.3, lights: night } : { pose: 'ground_idle', t: 1.4, yaw: Math.PI - 0.75, lights: night });
  cultivator(airborne ? 3.2 : 4.3, 4.6, airborne ? 0.5 : 0.7);
  return frame(pointsOf(cast), 0.05, 0.09, night, 1.03);
}
/** The tree boss's three bodies side by side, wasps about the cocoon. */
function evolution(night) {
  court(night, 11);
  clear();
  put('silk_wurm_caterpillar', { x: -6.6, z: 0, pose: 'rear', t: 1.0, yaw: Math.PI + 0.75, lights: night });
  put('spirit_cocoon', { x: -0.9, pose: { state: 'pulse', stage: 'cracked' }, t: 0.23, lights: night });
  for (const [x, y, z, t, pose, yaw] of [[-2.9, 2.2, 1, 0.4, 'buzz', 0.9], [0.9, 2.7, 0.6, 1.07, 'armed', -0.5], [1.6, 0.8, 1.6, 1.35, 'armed', 0.6]]) put('bomber_wasp', { x, y, z, t, pose, yaw: Math.PI + yaw, lights: night });
  put('monarch_spirit_butterfly', { x: 6, y: 0.4, pose: 'air_hover', t: 0.2, yaw: Math.PI - 0.15, lights: night });
  cultivator(2.5, 3, 0.3);
  return frame(pointsOf(cast), 0, 0.09, night, 1.02, 22);
}

const BOX = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.55 }), WEAK = new THREE.MeshBasicMaterial({ color: 0xff3048, wireframe: true });
function hitBoxes(id) {
  const root = solo(id, false), rig = root.userData.rig, pts = pointsOf(root);
  for (const h of rig.hitBoxes) {
    const line = new THREE.Box3Helper(h.local);
    line.material = BOX;
    h.node.add(line);
  }
  for (const { sphere } of rig.weakPoints()) {
    const ball = new THREE.Mesh(new THREE.SphereGeometry(sphere.radius, 12, 8), WEAK);
    ball.position.copy(sphere.center);
    cast.add(ball);
  }
  return frame(pts, SHOW[id].az, SHOW[id].el, false);
}

const D = 'sky_breaker_dragon', C = 'silk_wurm_caterpillar', N = 'spirit_cocoon', M = 'monarch_spirit_butterfly', W = 'bomber_wasp', S = 'canopy_spider';
const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'scale-comparison': () => sheet(3, 1200, IDS.map((id) => { const r = buildBoss(id, { material }); applyPose(r, SHOW[id].t, SHOW[id].pose); const s = boundsOf(r.root).getSize(new THREE.Vector3()); return { caption: getBoss(id).name + '  ·  ' + [s.x, s.y, s.z].map((v) => v.toFixed(1)).join(' × ') + ' (width × height × length) beside the 1.8 cultivator', draw: () => beside(id) }; }),
    { caption: 'The whole pack at one scale. The cultivator, 1.8 voxels tall, stands in line twice', aspect: 4.6, draw: lineup }),
  'dragon-phases': () => sheet(3, 1200, [
    state('Phase 1 · ground_idle: wings folded tight', D, 'ground_idle', 1.4, 1.1, 0.16),
    state('Phase 1 · ground_lunge: the coil', D, 'ground_lunge', 0.6, 1.1, 0.14),
    state('Phase 1 · ground_lunge: the bite', D, 'ground_lunge', 0.79, 1.1, 0.14),
    state('Phase 2 · air_hover', D, 'air_hover', 0.33, 0.0, 0.12),
    state('Phase 2 · air_dive', D, 'air_dive', 0.5, 0.8, 0.3),
    state('Phase 2 · breath', D, 'breath', 1.9, 0.7, 0.05),
    state('Taking off: ground_idle fading into air_hover', D, { state: 'air_hover', from: { state: 'ground_idle' }, blend: 0.45 }, 0.33, 0.7, 0.14),
    state('From above', D, 'air_hover', 0.9, 0.4, 1.0),
    state('From below', D, 'air_hover', 0.9, 0.3, -0.02, true, { y: 3 }),
  ], { caption: 'One boss, two fights: coiled on the spire floor, then broken out into the sky', aspect: 2.7, draw: () => {
    const c = document.createElement('canvas'), w = view.w, h = view.h;
    c.width = w; c.height = h;
    const g = c.getContext('2d');
    g.drawImage(wideHalf(w, h, () => dragonScene(false, false)), 0, 0);
    g.drawImage(wideHalf(w, h, () => dragonScene(false, true)), w / 2, 0);
    return c;
  } }),
  'tree-evolution': () => sheet(3, 1200, [
    state('Phase 1 · caterpillar, crawl', C, 'crawl', 0.9, 0.85, 0.3),
    state('Phase 1 · caterpillar, rear', C, 'rear', 1.1, 0.6, 0.12),
    state('Phase 2 · bomber wasp, armed', W, 'armed', 2.2, 0.95, 0.16, true),
    state('Phase 2 · cocoon, intact', N, { state: 'pulse', stage: 'intact' }, 0.36, 0.25, 0.14, true),
    state('Phase 2 · cocoon, cracked', N, { state: 'pulse', stage: 'cracked' }, 0.23, 0.25, 0.14, true),
    state('Phase 2 · cocoon, bursting', N, { state: 'pulse', stage: 'bursting' }, 0.13, 0.25, 0.2, true),
    state('Phase 3 · butterfly, air_hover', M, 'air_hover', 0.2, 0.0, 0.3, true),
    state('Phase 3 · butterfly, wing_gust', M, 'wing_gust', 1.3, 0.5, 0.15, true),
    state('Phase 3 · butterfly, dive', M, 'dive', 0.5, 0.7, 0.4, true),
  ], { caption: 'Caterpillar, cocoon with its bomber wasps, and the butterfly', aspect: 3, draw: () => evolution(true) }),
  poses: () => sheet(6, 600, [
    [D, 'ground_lunge', 1.8, 1.25, 0.12], [D, 'air_hover', 1.5, 0.35, 0.12], [D, 'breath', 3.2, 1.0, 0.08],
    [C, 'crawl', 2.2, 1.35, 0.15], [C, 'rear', 2.4, 1.2, 0.1], [M, 'air_hover', 1.25, 0.3, 0.25], [M, 'wing_gust', 2.2, 0.6, 0.15],
    [S, 'walk', 0.38, 0.5, 0.5], [S, 'lunge', 1.5, 1.2, 0.15], [W, 'armed', 2.4, 1.0, 0.15],
  ].flatMap(([id, pose, period, az, el]) => [0, 1, 2, 3, 4, 5].map((i) => state(getBoss(id).name + ' · ' + pose + ' ' + (i + 1) + '/6', id, pose, (i / 6) * period + 0.02, az, el)))),
  'hit-boxes': () => sheet(3, 1200, IDS.map((id) => ({ caption: getBoss(id).name + '  ·  ' + getBoss(id).hitBoxes.length + ' hit boxes, weak points in red', draw: () => hitBoxes(id) }))),
};
/** Half of a banner. */
function wideHalf(w, h, draw) {
  const full = { ...view }, set = (a, b) => { view.w = a; view.h = b; renderer.setSize(a, b); env.resize(a, b); camera.aspect = a / b; };
  set(Math.floor(w / 2), h);
  const c = document.createElement('canvas');
  c.width = Math.floor(w / 2); c.height = h;
  c.getContext('2d').drawImage(draw(), 0, 0);
  set(full.w, full.h);
  return c;
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: IDS,
  triangles: IDS.map(trisOf),
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 1000, [
    ['front', 0, 0.1, false], ['three-quarter', 0.6, 0.22, false], ['side', Math.PI / 2, 0.1, false], ['back', Math.PI - 0.5, 0.25, false], ['from above', -0.4, 0.95, false], ['night', -0.6, 0.18, true],
  ].map(([name, az, el, night]) => ({ caption: id + ', ' + name, draw: () => portrait(id, night, { az, el }) }))),
};
`;

// ============================================================================ driver

const vite = await createServer({
  root: ROOT,
  configFile: false,
  appType: 'custom',
  logLevel: 'warn',
  // One cache per run, so several sheets can render side by side.
  cacheDir: path.join(ROOT, 'node_modules', `.vite-bosses-gallery${ONLY.length ? `-${ONLY.join('-')}` : ''}`),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: {
    entries: [],
    include: ['three', ...['postprocessing/EffectComposer', 'postprocessing/RenderPass', 'postprocessing/UnrealBloomPass', 'postprocessing/OutputPass', 'utils/BufferGeometryUtils'].map((n) => `three/examples/jsm/${n}.js`)],
  },
  plugins: [{
    name: 'bosses-gallery',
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
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, triangles } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, triangles: __gallery.triangles }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `bosses-gallery-${isSheet ? name : `detail-${name}`}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log(ids.map((id, i) => `${id} ${triangles[i]}`).join(', '), 'triangles');
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
