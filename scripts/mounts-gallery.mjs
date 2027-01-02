/**
 * Renders the flying mounts, swords and the air-step lotus with the game's own sky, lights and post-processing.
 *
 *   node scripts/mounts-gallery.mjs                     # every sheet
 *   node scripts/mounts-gallery.mjs golden-hour         # only this one (sheet names or mount ids)
 *   node scripts/mounts-gallery.mjs details             # one six-view sheet per mount, without a rider
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   mounts-gallery-golden-hour.png       every mount carrying the cultivator in the evening sun
 *   mounts-gallery-night-lantern.png     the same views at night
 *   mounts-gallery-scale-comparison.png  each one hovering at ground level beside the 1.8 cultivator
 *   mounts-gallery-poses-beasts.png      every pose of the crane and the qilin, ridden
 *   mounts-gallery-poses-cloud.png       every pose of the spirit cloud
 *   mounts-gallery-poses-swords.png      every pose of the three swords
 *   mounts-gallery-air-step.png          the lotus opening, and a path of them underfoot
 *   mounts-gallery-seat-check.png        rider contact seen from both sides, behind and above
 *   mounts-gallery-detail-<id>.png       one mount from all sides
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

const VIRTUAL = 'virtual:mounts-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { buildEntity, applyPose, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { MOUNTS, buildMount, createAuraMaterial, getMount, glowFlux } from '/src/voxel/mounts/index.ts';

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
const material = createEntityMaterial(materials.uniforms), aura = createAuraMaterial(materials.uniforms);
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
/** Open meadow for the aerial shots; the ground is far below. */
const meadowStage = (night) => onStage(night ? 'meadow-night' : 'meadow', () => {
  if (night) for (const [x, z] of [[MID - 6, MID - 7], [MID + 7, MID - 4], [MID, MID - 12], [MID + 4, MID + 5]]) lamp(x, z);
});

// ---------------------------------------------------------------------------- cast

const clear = () => cast.clear();
/** Models face -z; the gallery turns them to face the camera side (+z). */
function put(id, { x = 0, y = 0, z = 0, yaw = Math.PI, state = 'hover', t = 1.3, ridden = true, gear = [], lights = false } = {}) {
  const rig = buildMount(id, { material: getMount(id).translucent ? aura : material, lights });
  rig.root.position.set(MID + x, FLOOR + y, MID + z);
  rig.root.rotation.y = yaw;
  if (ridden) rig.seat(buildEntity('cultivator', { material, gear }));
  rig.fly(t, state);
  cast.add(rig.root);
  return rig;
}
function person(x, z, { gear = [], yaw = Math.PI, pose = 'idle', t = 1, y = 0 } = {}) {
  const rig = buildEntity('cultivator', { material, gear });
  rig.root.position.set(MID + x, FLOOR + y, MID + z);
  rig.root.rotation.y = yaw;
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

const IDS = MOUNTS.map((m) => m.id);
const trisOf = (id) => buildMount(id, { material }).triangles;
const label = (id) => { const g = glowFlux(getMount(id)); return getMount(id).name + '  ·  ' + trisOf(id) + ' triangles  ·  glow ' + g.flux.toFixed(2); };
const gearOf = (id) => (['beast', 'aura'].includes(getMount(id).kind) ? [] : ['jade_sect_robes']);

/** The moment each mount is shown at on the overview sheets. */
const SHOW = {
  spirit_crane_mount: { state: { clip: 'cruise', bank: 0.35 }, t: 0.22, az: 0.75, el: 0.22 },
  jade_qilin_mount: { state: 'cruise', t: 0.5, az: 1.0, el: 0.14 },
  spirit_cloud_rig: { state: 'hover', t: 1.3, az: 0.75, el: 0.3 },
  air_step_lotus: { state: { clip: 'hover', bloom: 1 }, t: 1, az: 0.4, el: 0.42 },
};
const show = (id) => SHOW[id] ?? { state: { clip: 'cruise', bank: -0.3 }, t: 1.1, az: -1.0, el: 0.4 };

/** One mount alone in the air, close enough to the ground to catch a shadow. */
function solo(id, night, extra = {}) {
  meadowStage(night);
  clear();
  return put(id, { y: 2.2, gear: gearOf(id), lights: night, ...extra });
}
const tile = (id, state, { t = 1.3, az = 0.7, el = 0.22, night = false, ridden = true, caption } = {}) => ({
  caption: caption ?? id, draw: () => frame(pointsOf(solo(id, night, { state, t, ridden }).root), az, el, night, 1.06),
});

/** All of them in one sky. */
function flight(night) {
  meadowStage(night);
  clear();
  const east = Math.PI - 0.75, robes = ['jade_sect_robes'];
  put('spirit_crane_mount', { x: -4.6, y: 6.1, z: -1, yaw: east, state: { clip: 'cruise', bank: 0.5 }, t: 0.2, lights: night });
  put('jade_qilin_mount', { x: -0.3, y: 4.2, z: 1, yaw: east, state: 'cruise', t: 0.5, lights: night });
  put('spirit_cloud_rig', { x: 4.4, y: 6, z: 0, yaw: east, gear: robes, lights: night });
  put('flying_sword_jade_leaf', { x: 1.6, y: 7.9, z: -1.5, yaw: east, state: { clip: 'cruise', bank: -0.6 }, gear: robes, lights: night });
  put('flying_sword_thunder_forged', { x: 7.2, y: 7.9, z: -1, yaw: east, state: 'sprint', gear: robes, lights: night });
  put('flying_sword_crimson_lotus', { x: 4.2, y: 3.4, z: 1.5, yaw: east, state: { clip: 'cruise', bank: 0.6 }, gear: robes, lights: night });
  icePath({ x: 8.2, y: 3.4, z: 0.5, lights: night });
  return frame(pointsOf(cast), 0, 0.02, night, 1.02, 30);
}

/** A cultivator running on air: old steps close behind, the next one opens ahead. */
function icePath({ x = 0, y = 0, z = 0, lights = false } = {}) {
  const run = person(x, z, { y: y + 0.56, yaw: Math.PI / 2, pose: { clip: 'walk', speed: 2.4, distance: 0.36 } });
  // Travelling to -x: the oldest flower is on the right.
  [[-0.95, 0.12, 0.5], [0.05, 0, 1], [1.05, -0.12, 0.72], [2.0, -0.24, 0.42], [2.8, -0.36, 0.2]].forEach(([dx, dy, bloom], i) => {
    put('air_step_lotus', { x: x + dx, y: y + dy, z: z + (i % 2 ? 0.12 : -0.12), yaw: Math.PI / 2, ridden: false, state: { clip: 'hover', bloom }, t: 1 + i, lights });
  });
  return run;
}

const overview = (night) => sheet(3, 900, [
  ...IDS.map((id) => { const s = show(id); return tile(id, s.state, { ...s, night, caption: label(id) }); }),
  { caption: 'Ice path: each step opens under the foot and closes behind it', draw: () => { meadowStage(night); clear(); icePath({ y: 2.2, lights: night }); return frame(pointsOf(cast), 0.25, 0.3, night); } },
  { caption: 'The crane from behind', draw: () => frame(pointsOf(solo('spirit_crane_mount', night, { state: 'cruise', t: 0.3 }).root), Math.PI - 0.5, 0.35, night, 1.06) },
], { caption: night ? 'Night flight' : 'The whole flight at golden hour', aspect: 2.5, draw: () => flight(night) });

/** At ground level, everyone at the same camera distance. */
function beside(id) {
  terrace();
  clear();
  const rig = put(id, { ridden: false, yaw: Math.PI + 1.15 });
  const b = boundsOf(rig.root);
  person(b.max.x - MID + 0.5, 0.3, { yaw: Math.PI - 0.35 });
  const c = boundsOf(cast).getCenter(new THREE.Vector3());
  const target = new THREE.Vector3(c.x, FLOOR + 1.35, MID);
  return shoot(target.clone().addScaledVector(dirOf(0, 0.2), 10.5), target, false);
}

const posesOf = (ids, az, el, t) => ids.flatMap((id) => Object.entries(getMount(id).poses).map(([name, state]) => tile(id, state, { t: t[name] ?? 0.9, az: typeof az === 'function' ? az(name) : az, el, caption: getMount(id).name + ', ' + name })));

const SEATS = [['left side', -Math.PI / 2, 0.05], ['right side', Math.PI / 2, 0.05], ['behind', Math.PI, 0.3], ['from above', -0.3, 1.15]];
/** Close in on the rider rather than on the wings. */
function closeUp(id, az, el) {
  const rig = solo(id, false, { state: show(id).state, t: show(id).t });
  cast.updateMatrixWorld(true);
  const at = rig.sockets.get('mountSeat').getWorldPosition(new THREE.Vector3());
  if (getMount(id).rider.stance !== 'astride') at.y += 0.7;
  return shoot(at.clone().addScaledVector(dirOf(az, el), 5.6), at, false);
}

const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'scale-comparison': () => sheet(4, 800, [
    ...IDS.map((id) => ({ caption: getMount(id).name + ' beside the 1.8 cultivator', draw: () => beside(id) })),
    { caption: 'Wingspan: three cultivators abreast under the crane', draw: () => { terrace(); clear(); put('spirit_crane_mount', { y: 1.7, state: { clip: 'sprint', from: 'cruise', mix: 0 }, t: 0 }); for (const x of [-1.6, 0, 1.6]) person(x, 0.2); return frame(pointsOf(cast), 0.2, 0.08, false); } },
  ]),
  'poses-beasts': () => sheet(3, 800, posesOf(['spirit_crane_mount', 'jade_qilin_mount'], 0.9, 0.16, { hover: 1.0, 'wing-beat': 0.3, 'sky-gallop': 0.3 })),
  'poses-cloud': () => sheet(3, 800, posesOf(['spirit_cloud_rig'], 0.75, 0.25, {})),
  'poses-swords': () => sheet(6, 560, posesOf(IDS.filter((id) => getMount(id).kind === 'sword'), -1.0, 0.35, {})),
  'air-step': () => sheet(4, 760, [0.15, 0.4, 0.65, 1].map((bloom) => tile('air_step_lotus', { clip: 'hover', bloom }, { ridden: false, az: 0.4, el: 0.5, caption: 'Bloom ' + bloom })),
    { caption: 'Running on air', aspect: 2.6, draw: () => { meadowStage(false); clear(); icePath({ y: 2.2 }); return frame(pointsOf(cast), 0.25, 0.28, false); } }),
  'seat-check': () => sheet(4, 640, IDS.flatMap((id) => SEATS.map(([name, az, el]) => ({ caption: getMount(id).name + ', ' + name, draw: () => closeUp(id, az, el) })))),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: IDS,
  triangles: IDS.map(trisOf),
  glow: IDS.map((id) => glowFlux(getMount(id))),
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 800, [
    ['front', 0, 0.1, false], ['three-quarter', 0.6, 0.3, false], ['side', Math.PI / 2, 0.08, false], ['back', Math.PI - 0.6, 0.35, false], ['from above', -0.4, 1.1, false], ['night', 0.7, 0.2, true],
  ].map(([name, az, el, night]) => tile(id, 'hover', { az, el, night, ridden: false, caption: id + ', ' + name }))),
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
    name: 'mounts-gallery',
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
  const { sheets, ids, triangles, glow } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, triangles: __gallery.triangles, glow: __gallery.glow }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `mounts-gallery-${isSheet ? name : `detail-${name}`}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  ids.forEach((id, i) => console.log(`${id}: ${triangles[i]} triangles, ${glow[i].cells} glowing cells, flux ${glow[i].flux.toFixed(2)}, peak ${glow[i].peak}`));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
