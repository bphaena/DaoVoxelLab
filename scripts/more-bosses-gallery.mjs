/**
 * Renders the ape, the priest and the warlord with the game's own sky, lights and post-processing.
 *
 *   node scripts/more-bosses-gallery.mjs                      # every sheet
 *   node scripts/more-bosses-gallery.mjs golden-hour          # only this one (sheet names or boss ids)
 *   node scripts/more-bosses-gallery.mjs details              # one six-view sheet per boss
 *   node scripts/more-bosses-gallery.mjs strips               # every state of every boss, frame by frame
 *   node scripts/more-bosses-gallery.mjs --draft poses        # half-size tiles, for a quick look
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   more-bosses-golden-hour.png       all three in the evening sun
 *   more-bosses-night-lantern.png     the same at night: halos, runes, jade cores
 *   more-bosses-scale-comparison.png  beside the 1.8-voxel cultivator, all at one scale
 *   more-bosses-poses.png             the pose showcase: every state at its most telling moment
 *   more-bosses-hit-boxes.png         hit boxes and weak points over the models
 *   more-bosses-looks.png             what the ape carries, and the warlord's shield opening
 *   more-bosses-strip-<id>.png        every state of one boss, six frames each
 *   more-bosses-detail-<id>.png       one boss from all sides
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

const VIRTUAL = 'virtual:more-bosses-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { applyPose as poseEntity, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { BOSSES, applyPose, buildBoss, getBoss } from '/src/voxel/moreBosses/index.ts';

const K = ${DRAFT ? 0.5 : 1};
const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1200 * K, TILE_H = 900 * K;
const B = { GRASS: 2, DIRT: 3, TILE: 7, TIMBER: 10, LANTERN: 17 };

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
function court(night = false, r = 5) {
  const name = night ? 'night' + r : 'day';
  if (stage === name) return;
  stage = name;
  world.restore(meadow);
  world.fill(MID - 14, GROUND, MID - 14, MID + 14, GROUND, MID + 14, B.TILE);
  if (night) for (const [x, z] of [[-r, -r], [r, -r], [-r - 2, 3], [r + 2, 3]]) {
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
function put(id, { x = 0, y = 0, z = 0, yaw = Math.PI, pose, t = 0.4, lights = false, look } = {}) {
  const rig = buildBoss(id, { material, lights, look });
  rig.root.userData.rig = rig;
  rig.root.position.set(MID + x, FLOOR + y, MID + z);
  rig.root.rotation.y = yaw;
  applyPose(rig, t, pose);
  cast.add(rig.root);
  return rig;
}
function cultivator(x, z = 0, yaw = Math.PI) {
  const rig = buildEntity('cultivator', { material, gear: ['jade_sect_robes', 'sword_scabbard'] });
  rig.root.position.set(MID + x, FLOOR, MID + z);
  rig.root.rotation.y = yaw;
  poseEntity(rig, 1, 'idle');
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
  const place = (picture, caption, x, y, w, h) => {
    g.drawImage(picture, x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = Math.round(21 * K) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(caption, x + 14, y + h + cap * 0.5, w - 28);
  };
  if (banner) place(wide(c.width, top - cap, banner.draw), banner.caption, 0, 0, c.width, top - cap);
  tiles.forEach((t, i) => place(t.draw(), t.caption, (i % columns) * tileW, top + Math.floor(i / columns) * (tileH + cap), tileW, tileH));
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- views

const A = 'mountain_white_ape', P = 'crimson_eclipse_priest', W = 'jade_armored_warlord';
/** The pose, moment and camera side that show each boss best. */
const SHOW = {
  [A]: { pose: 'idle', t: 0.5, az: -0.5, el: 0.1, lamps: 4 },
  [P]: { pose: 'hover_idle', t: 0.6, az: 0.3, el: 0.06, lamps: 5 },
  [W]: { pose: 'idle', t: 0.6, az: -0.42, el: 0.06, lamps: 5 },
};
/** The camera side for each state, and its most telling moment as a share of its period (or seconds, when endless). */
const MOMENTS = {
  [A]: { idle: [0.5, -0.5], knuckle_sprint: [0.12, 1.15], acrobatic_leap: [0.33, 1.1], slam_windup: [0.58, 0.75], flurry_strike: [0.2, 0.9], stagger: [0.13, 0.7] },
  [P]: { hover_idle: [0.6, 0.3], cast_windup: [0.6, 0.35], eclipse_beam: [0.55, 0.85], summon_runes: [0.55, 0.15], blink_recoil: [0.42, 0.6], stagger: [0.2, 0.6] },
  [W]: { idle: [0.6, -0.42], march: [0.35, 0.8], halberd_sweep: [0.5, 0.3], overhead_cleave: [0.42, 1.2], shield_brace: [0.8, 0.4], stagger: [0.2, 0.6] },
};
const IDS = BOSSES.map((b) => b.id);
const SPAN = { knuckle_sprint: 2.3 / 7, march: 1.36 };
const spanOf = (id, state) => getBoss(id).states[state].period || SPAN[state] || 3;
const momentOf = (id, state) => { const [m] = MOMENTS[id][state], { period } = getBoss(id).states[state]; return period ? m * period : m; };
const trisOf = (id) => { const r = buildBoss(id, { material }), n = r.triangles; r.dispose(); return n; };

function solo(id, night, extra = {}) {
  court(night, SHOW[id].lamps);
  clear();
  return put(id, { ...SHOW[id], ...extra, lights: night }).root;
}
const portrait = (id, night, extra = {}) => frame(pointsOf(solo(id, night, extra)), extra.az ?? SHOW[id].az, extra.el ?? SHOW[id].el, night, extra.margin);
const overview = (night) => sheet(3, 1200, IDS.map((id) => ({ caption: getBoss(id).name + '  ·  ' + trisOf(id) + ' triangles', draw: () => portrait(id, night) })),
  { caption: night ? 'By lantern light' : 'Golden hour', aspect: 2.6, draw: () => together(night) });

/** The three in one picture, mid-fight. */
function together(night) {
  court(night, 6);
  clear();
  put(P, { x: 0, z: -0.9, pose: 'cast_windup', t: momentOf(P, 'cast_windup'), lights: night });
  put(A, { x: -2.9, z: 0.7, yaw: Math.PI + 0.45, pose: 'flurry_strike', t: momentOf(A, 'flurry_strike'), lights: night });
  put(W, { x: 2.9, z: 0.3, yaw: Math.PI - 0.35, pose: night ? 'shield_brace' : 'march', t: night ? 0.8 : momentOf(W, 'march'), lights: night });
  return frame(pointsOf(cast), 0, 0.05, night, 1.04, 24);
}

/** Everyone in one line, the cultivator among them, one scale. */
function lineup() {
  court();
  clear();
  let x = 0;
  const roots = ['cultivator', A, P, W].map((id) => {
    const rig = id === 'cultivator' ? cultivator(0, 0, Math.PI - 0.3) : put(id, { ...SHOW[id], yaw: Math.PI + (id === A ? 0.35 : 0.2) });
    const b = boundsOf(rig.root);
    rig.root.position.x += MID + x - b.min.x;
    x += b.max.x - b.min.x + 0.45;
    return rig.root;
  });
  for (const r of roots) r.position.x -= x / 2;
  return frame(pointsOf(cast), 0, 0.05, false, 1.04, 16);
}
/** One boss beside the cultivator, every tile from the same distance. */
function beside(id) {
  court();
  clear();
  const rig = put(id, { ...SHOW[id], yaw: Math.PI + 0.3 }), b = boundsOf(rig.root), w = b.max.x - b.min.x, total = w + 1.2;
  rig.root.position.x += MID - total / 2 - b.min.x;
  cultivator(total / 2 - 0.45, 0, Math.PI - 0.35);
  const target = new THREE.Vector3(MID, FLOOR + 1.95, MID);
  return shoot(target.clone().addScaledVector(dirOf(0, 0.07), 9.6), target, false);
}

const BOX = new THREE.LineBasicMaterial({ color: 0xffe9a0, transparent: true, opacity: 0.6 }), WEAK = new THREE.MeshBasicMaterial({ color: 0xff3048, wireframe: true });
function hitBoxes(id, pose, t) {
  const root = solo(id, false, { pose, t }), rig = root.userData.rig, pts = pointsOf(root);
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

/** Six frames of one state from a camera that stays put. */
function strip(id, state, night) {
  const span = spanOf(id, state), [, az] = MOMENTS[id][state], times = [0, 1, 2, 3, 4, 5].map((i) => (i / 6) * span + 0.01);
  let all;
  return times.map((t, i) => ({ caption: state + '  ' + t.toFixed(2) + ' s', draw: () => {
    if (!all) all = times.flatMap((s) => pointsOf(solo(id, night, { pose: state, t: s }), 23));
    solo(id, night, { pose: state, t });
    return frame(all, az, 0.1, night, 1.05);
  } }));
}

const stateTile = (id, state, night) => ({ caption: getBoss(id).name + '  ·  ' + state, draw: () => portrait(id, night, { pose: state, t: momentOf(id, state), az: MOMENTS[id][state][1], el: 0.1 }) });
const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'scale-comparison': () => sheet(3, 1200, IDS.map((id) => { const r = buildBoss(id, { material }); applyPose(r, SHOW[id].t, SHOW[id].pose); const s = boundsOf(r.root).getSize(new THREE.Vector3()); return { caption: getBoss(id).name + '  ·  ' + [s.x, s.y, s.z].map((v) => v.toFixed(1)).join(' × ') + ' (width × height × depth, weapon included)', draw: () => beside(id) }; }),
    { caption: 'At one scale: the 1.8-voxel cultivator, the ape, the priest and the warlord', aspect: 2.6, draw: lineup }),
  poses: () => sheet(6, 800, IDS.flatMap((id) => Object.keys(getBoss(id).states).map((s) => stateTile(id, s, id === P)))),
  'hit-boxes': () => sheet(3, 1200, [...IDS.map((id) => [id, SHOW[id].pose, SHOW[id].t]), ...IDS.map((id) => [id, 'stagger', momentOf(id, 'stagger')])].map(([id, pose, t]) => ({ caption: getBoss(id).name + '  ·  ' + pose + '  ·  ' + getBoss(id).hitBoxes.length + ' hit boxes, weak points in red', draw: () => hitBoxes(id, pose, t) }))),
  looks: () => sheet(3, 1200, [
    { caption: 'Ape with his staff', draw: () => portrait(A, false, { look: 'staff' }) },
    { caption: 'Ape with a boulder', draw: () => portrait(A, false, { look: 'boulder' }) },
    { caption: 'Ape with a boulder, slam_windup', draw: () => portrait(A, false, { look: 'boulder', pose: 'slam_windup', t: momentOf(A, 'slam_windup'), az: 0.75 }) },
    ...[0.15, 0.5, 1].map((blend) => ({ caption: 'Spirit shield, idle fading into shield_brace at ' + blend, draw: () => portrait(W, true, { pose: { state: 'shield_brace', from: { state: 'idle' }, blend }, az: 0.5 }) })),
  ]),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: IDS,
  triangles: IDS.map(trisOf),
  sheet: (name) => SHEETS[name](),
  strip: (id) => sheet(6, 600, Object.keys(getBoss(id).states).flatMap((s) => strip(id, s, false))),
  detail: (id) => sheet(3, 1000, [
    ['front', 0, 0.05, false], ['three-quarter', 0.6, 0.15, false], ['side', Math.PI / 2, 0.05, false], ['back', Math.PI - 0.5, 0.2, false], ['from above', -0.4, 0.95, false], ['night', -0.6, 0.12, true],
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
  cacheDir: path.join(ROOT, 'node_modules', `.vite-more-bosses${ONLY.length ? `-${ONLY.join('-')}` : ''}`),
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: {
    entries: [],
    include: ['three', ...['postprocessing/EffectComposer', 'postprocessing/RenderPass', 'postprocessing/UnrealBloomPass', 'postprocessing/OutputPass', 'utils/BufferGeometryUtils'].map((n) => `three/examples/jsm/${n}.js`)],
  },
  plugins: [{
    name: 'more-bosses-gallery',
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
  const jobs = new Map([
    ...sheets.map((s) => [s, [['sheet', s, s]]]),
    ...ids.map((id) => [id, [['detail', id, `detail-${id}`]]]),
    ...ids.map((id) => [`strip-${id}`, [['strip', id, `strip-${id}`]]]),
    ['details', ids.map((id) => ['detail', id, `detail-${id}`])],
    ['strips', ids.map((id) => ['strip', id, `strip-${id}`])],
  ]);
  for (const name of ONLY) if (!jobs.has(name)) throw new Error(`unknown sheet '${name}'. Known: ${[...jobs.keys()].join(', ')}`);
  for (const [kind, arg, name] of (ONLY.length ? ONLY : sheets).flatMap((n) => jobs.get(n))) {
    const t0 = Date.now();
    const url = await page.evaluate(([k, a]) => __gallery[k](a), [kind, arg]);
    const file = path.join(OUT, `more-bosses-${name}.png`);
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
