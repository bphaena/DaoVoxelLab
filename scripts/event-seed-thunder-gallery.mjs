/**
 * Renders the three Thunder Peak stages and the two storm creatures with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/event-seed-thunder-gallery.mjs                 # every sheet
 *   node scripts/event-seed-thunder-gallery.mjs evolution-day   # only this one
 *
 * Writes tmp/event-seed-thunder-<sheet>.png (needs Playwright + Chromium):
 *   evolution-day, evolution-night   stages 1, 2 and 3 side by side, and each one alone
 *   arena-scale                      at eye level with the 1.8-voxel cultivator, day and night
 *   cutaway                          each stage sliced through the middle, and straight down
 *   palettes                         the same stages in other regions' materials
 *   bosses-golden-hour, bosses-night both creatures from several sides
 *   poses-elemental, poses-god       every pose at its telling moments
 *   hitboxes                         hit volumes (blue) and weak points (red) over the figures
 *   boss-scale                       both beside the cultivator, and on the crucible's floor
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

const VIRTUAL = 'virtual:event-seed-thunder-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { PrefabRegistry } from '/src/voxel/PrefabRegistry.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { buildStormCreature } from '/src/voxel/eventSeedThunder/rig.ts';
import { STORM_CREATURES, glowFlux, getStormCreature, SEED_STAGES, evolveSeed, getSeed, plantSeed, seedGlow, seedOriginY } from '/src/voxel/eventSeedThunder/index.ts';

const SX = 224, SZ = 112, GROUND = 24, FLOOR = GROUND + 1, MZ = 56, CENTRES = [44, 112, 180];
const B = { GRASS: 2, DIRT: 3, STONE: 4, COBBLE: 5, TILE: 7, TIMBER: 10, TRUNK: 21, NEEDLES: 22 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);
const world = new VoxelWorld(SX, 80, SZ);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.setViewRadius(24);
const material = createEntityMaterial(materials.uniforms);
const cast = new THREE.Group();
scene.add(cast);

// The game keeps its shadow map ahead of a player; from far off it has to sit on the subject.
const aimShadow = env.updateShadowFrustum.bind(env);
let shadowAt = null;
env.updateShadowFrustum = () => {
  if (!shadowAt) return aimShadow();
  const eye = camera.position.clone(), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  camera.position.set(shadowAt.x, eye.y, shadowAt.z).addScaledVector(f, -30);
  aimShadow();
  camera.position.copy(eye);
};

// ---------------------------------------------------------------------------- stage

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
/** Three bare mountain tops in a row, their flanks falling away into pines. */
for (let z = 0; z < SZ; z++) for (let x = 0; x < SX; x++) {
  const r = Math.min(...CENTRES.map((c) => Math.hypot(x - c, (z - MZ) * 0.96)));
  const wob = 2.2 * Math.sin(x * 0.31) * Math.cos(z * 0.27) + 1.6 * Math.sin((x + z) * 0.17);
  const h = Math.max(6, r < 26 ? GROUND : Math.round(GROUND - Math.max(0, (r + wob - 26) * 1.1)));
  world.fillRaw(x, 1, z, x, h - 1, z, hash(x, z, 1) < 0.3 ? B.COBBLE : B.STONE);
  const steep = r > 27 && r < 40;
  world.fillRaw(x, h, z, x, h, z, steep && hash(x >> 1, z >> 1, 2) < 0.55 ? B.STONE : B.GRASS);
  if (r > 33 && z < MZ + 8 && hash(x, z, 3) < 0.035) {
    const t = 7 + Math.floor(hash(x, z, 4) * 6);
    world.fillRaw(x, h + 1, z, x, h + t - 1, z, B.TRUNK);
    for (let y = 3; y <= t; y++) {
      const q = ((t - y) / t) * 3.4 * (y % 2 ? 1 : 0.7) + 0.5;
      for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx, dz) <= q && world.inBounds(x + dx, h + y, z + dz) && world.getBlock(x + dx, h + y, z + dz) === 0) world.setBlock(x + dx, h + y, z + dz, B.NEEDLES);
    }
  }
}
const wild = world.snapshot();
let stage = '';
/** Plant each plot and let it evolve to its stage, as the game would; optionally cut away everything south of a local z. */
function seeds(palettes = [], slice = 0) {
  const key = JSON.stringify([palettes, slice]);
  if (stage === key) return;
  stage = key;
  world.restore(wild);
  const registry = new PrefabRegistry(world);
  CENTRES.forEach((c, i) => {
    let s = plantSeed(world, registry, { x: c - 20, y: seedOriginY(FLOOR), z: MZ - 20 }, 0, palettes[i]);
    while (s.stage < i + 1) s = evolveSeed(world, registry, s);
  });
  registry.dispose();
  if (slice) world.fill(0, 1, MZ - 20 + slice, SX - 1, 79, SZ - 1, 0);
  env.lanterns.rescan();
  chunks.flush();
}

function shoot(w, h, eye, look, night, fov, shadow) {
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  shadowAt = shadow ?? null;
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, look);
  env.finishTransition();
  for (let i = 0; i < 8; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Captioned tiles in rows; a tile may span several columns and draws itself when its turn comes. */
function sheet(columns, w, h, tiles) {
  const cap = 38;
  let col = 0, y = 0, rowH = 0;
  const cells = tiles.map((t) => {
    const span = t.span ?? 1, th = t.h ?? h;
    if (col + span > columns) { col = 0; y += rowH + cap; rowH = 0; }
    const cell = { t, x: col * w, y, w: w * span, h: th };
    col += span; rowH = Math.max(rowH, th);
    return cell;
  });
  const c = document.createElement('canvas');
  c.width = columns * w;
  c.height = y + rowH + cap;
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  for (const q of cells) {
    g.drawImage(q.t.draw(q.w, q.h), q.x, q.y, q.w, q.h);
    g.fillStyle = '#ecd9ab';
    g.font = '21px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(q.t.caption, q.x + 14, q.y + q.h + cap / 2, q.w - 28);
  }
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- stages

const clear = () => cast.clear();
/** World point of a local point of stage n's plot. */
const at = (n, p) => new THREE.Vector3(CENTRES[n - 1] - 20 + p[0] + 0.5, GROUND - 3 + p[1], MZ - 20 + p[2] + 0.5);
function hero(n, [x, y, z, turn = 0], pose = 'idle') {
  const rig = buildEntity('cultivator', { material });
  const p = at(n, [x, 0, z]);
  p.y = y ?? GROUND - 3 + getSeed(n).anchors.playerStart.y;
  rig.root.position.copy(p);
  rig.root.rotation.y = turn * Math.PI / 180;
  applyPose(rig, 0.4, pose);
  cast.add(rig.root);
}
const stageTile = (caption, n, { eye, look, who, night = false, fov = 40, palettes, slice, extra, ...rest }) => ({
  caption, ...rest,
  draw(w, h) {
    seeds(palettes, slice);
    clear();
    if (who) hero(n, who);
    extra?.();
    return shoot(w, h, at(n, eye), at(n, look), night, fov, fov < 60 ? at(n, [20, 0, 20]) : null);
  },
});
const TITLES = SEED_STAGES.map((s) => s.name + '  ·  ' + s.id + '  ·  ' + seedGlow(s) + ' halo blocks');
const evolution = (night) => sheet(3, 1000, 860, [
  stageTile('One plot, three stages: dormant cairn, waking shrine, wrathful crucible', 2, { eye: [20, 58, 165], look: [20, 5, 14], night, fov: 25, span: 3, h: 900 }),
  ...[1, 2, 3].map((n) => stageTile(TITLES[n - 1], n, { eye: [-6, 33, 74], look: [20, n === 1 ? 6 : 8, 19], night, fov: 40 })),
]);

// ---------------------------------------------------------------------------- creatures

const ELEMENTAL = 'lightning_elemental', GOD = 'wrathful_thunder_god';
/** A creature on the crucible's floor, models facing the camera side (+z). Local arena coordinates. */
function summon(id, { x = 20, y = 1, z = 20, yaw = Math.PI, state, t = 1.3, lights = false } = {}) {
  const rig = buildStormCreature(id, { material, lights });
  rig.root.position.copy(at(3, [x, y, z]));
  rig.root.rotation.y = yaw;
  rig.act(t, state ?? Object.keys(rig.storm.clips)[0]);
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
const dirOf = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
/** Closest view from a direction that keeps every point in frame. */
function frame(points, az, el, night, w, h, margin = 1.08, fov = 30) {
  const dir = dirOf(az, el), right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (w / h);
  const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()), v = new THREE.Vector3();
  let dist = 0;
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
  return shoot(w, h, target.clone().addScaledVector(dir, dist * margin), target, night, fov);
}
const creatureTile = (caption, id, state, { az = 0.5, el = 0.12, night = false, t = 1.3, marks = false, ...rest } = {}) => ({
  caption, ...rest,
  draw(w, h) {
    seeds(); clear();
    const rig = summon(id, { state, t, lights: night });
    const points = pointsOf(rig.root);
    if (marks) mark(rig);
    return frame(points, az, el, night, w, h);
  },
});
/** Hit volumes as blue wire boxes, weak points as red balls, drawn over the figure. */
function mark(rig) {
  const line = new THREE.LineBasicMaterial({ color: 0x4fd0ff, depthTest: false, transparent: true, opacity: 0.9 });
  const ball = new THREE.MeshBasicMaterial({ color: 0xff3048, depthTest: false, transparent: true, opacity: 0.55 });
  const show = (o, part) => { rig.anchor(part, o.matrix); o.matrixAutoUpdate = false; o.renderOrder = 9; cast.add(o); };
  for (const b of rig.storm.hitboxes) show(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.half[0] * 2, b.half[1] * 2, b.half[2] * 2)), line), b);
  for (const p of rig.storm.weakPoints) show(new THREE.Mesh(new THREE.SphereGeometry(p.radius, 20, 14), ball), p);
}
const label = (id) => { const d = getStormCreature(id), g = glowFlux(d.bones); return d.name + '  ·  ' + buildStormCreature(id, { material }).triangles + ' triangles  ·  glow ' + g.flux.toFixed(2); };
const turnaround = (night) => sheet(4, 750, 860, [GOD, ELEMENTAL].flatMap((id) => [['front', 0, 0.06], ['three-quarter', 0.65, 0.12], ['side', Math.PI / 2, 0.06], ['back', Math.PI - 0.35, 0.16]].map(([name, az, el], i) =>
  creatureTile(i ? getStormCreature(id).name + ', ' + name : label(id), id, undefined, { az, el, night }))));
const beside = (id, night, az = 0.25) => ({
  caption: getStormCreature(id).name + ' beside the 1.8 cultivator' + (night ? ', at night' : ''),
  draw(w, h) {
    seeds(); clear();
    summon(id, { x: 19, z: 18, lights: night });
    hero(3, [22, null, 19, 180]);
    const look = at(3, [20.3, 3.2, 18]);
    return shoot(w, h, look.clone().addScaledVector(dirOf(az, 0.06), 15), look, night, 26);
  },
});
/** The fight as the player sees it. */
const fight = (caption, night, { eye, look, who, god, sparks }) => ({
  caption, span: 2,
  draw(w, h) {
    seeds(); clear();
    summon(GOD, { ...god, lights: night });
    for (const s of sparks) summon(ELEMENTAL, { ...s, lights: night });
    hero(3, who);
    return shoot(w, h, at(3, eye), at(3, look), night, 58);
  },
});

const SHEETS = {
  'evolution-day': () => evolution(false),
  'evolution-night': () => evolution(true),
  'arena-scale': () => sheet(3, 1000, 760, [false, true].flatMap((night) => [
    stageTile('The knoll and its cairn', 1, { eye: [25, 11.5, 41], look: [18.5, 13.5, 20], who: [22, null, 31], fov: 62, night }),
    stageTile('On the shrine court', 2, { eye: [23, 7.6, 34], look: [18.5, 11.5, 10], who: [21, null, 28], fov: 66, night }),
    stageTile('On the crucible floor', 3, { eye: [25, 3.6, 34], look: [18.5, 10.5, 6], who: [22, null, 27], fov: 70, night }),
  ])),
  'cutaway': () => sheet(3, 1000, 760, [
    ...[1, 2, 3].map((n) => stageTile(getSeed(n).name + ', sliced through the middle', n, { eye: [20, 16, 72], look: [20, 10, 16], slice: 21, fov: 42 })),
    ...[1, 2, 3].map((n) => stageTile(getSeed(n).name + ', straight down', n, { eye: [20, 78, 21], look: [20, 0, 20], fov: 40 })),
  ]),
  'palettes': () => sheet(3, 1000, 760, [['frost_stone', 'frost_stone', 'frost_stone'], ['ancient_ruin', 'crimson_sect', 'redstone_slate']].flatMap((p) =>
    [1, 2, 3].map((n) => stageTile(getSeed(n).name + ', ' + p[n - 1], n, { eye: [46, 33, 74], look: [20, 7, 19], palettes: p })))),
  'bosses-golden-hour': () => turnaround(false),
  'bosses-night': () => turnaround(true),
  'poses-elemental': () => sheet(4, 750, 700, [
    ['idle', { clip: 'idle' }], ['dash', { clip: 'dash' }, 1.2], ['cast, drawing the charge (k 0.45)', { clip: 'cast', k: 0.45 }], ['cast, release (k 0.62)', { clip: 'cast', k: 0.62 }, 0.9],
    ['stagger, coming apart (k 0.08)', { clip: 'stagger', k: 0.08 }], ['stagger, heart open (k 0.4)', { clip: 'stagger', k: 0.4 }], ['stagger from the side', { clip: 'stagger', k: 0.4 }, 1.4], ['dash at night', { clip: 'dash' }, 0.9, true],
  ].map(([caption, state, az = 0.5, night = false]) => creatureTile(caption, ELEMENTAL, state, { az, night }))),
  'poses-god': () => sheet(4, 750, 760, [
    ['hover', { clip: 'hover' }], ['slam, gathering (k 0.4)', { clip: 'slam', k: 0.4 }], ['slam, impact (k 0.56)', { clip: 'slam', k: 0.56 }, 0.9], ['slam from the front', { clip: 'slam', k: 0.56 }, 0.1],
    ['drum barrage, right', { clip: 'barrage' }, 0.3, false, 1 / 6 + 2], ['drum barrage, left', { clip: 'barrage' }, -0.4, false, 0.5 + 2], ['stagger, on one knee (k 0.4)', { clip: 'stagger', k: 0.4 }, 0.6], ['stagger, the bared hub', { clip: 'stagger', k: 0.4 }, 2.6],
  ].map(([caption, state, az = 0.5, night = false, t = 1.3]) => creatureTile(caption, GOD, state, { az, night, t }))),
  'hitboxes': () => sheet(4, 750, 760, [
    ['rest', GOD, { clip: 'hover' }, 0.5], ['from behind: the wheel hub', GOD, { clip: 'hover' }, 2.7], ['slam impact', GOD, { clip: 'slam', k: 0.56 }, 0.8], ['stagger', GOD, { clip: 'stagger', k: 0.4 }, 0.6],
    ['idle', ELEMENTAL, { clip: 'idle' }, 0.5], ['dash', ELEMENTAL, { clip: 'dash' }, 1.1], ['cast release', ELEMENTAL, { clip: 'cast', k: 0.62 }, 0.8], ['stagger', ELEMENTAL, { clip: 'stagger', k: 0.4 }, 0.5],
  ].map(([caption, id, state, az]) => creatureTile(getStormCreature(id).name + ': ' + caption, id, state, { az, marks: true }))),
  'boss-scale': () => sheet(4, 750, 760, [
    beside(GOD, false), beside(ELEMENTAL, false), beside(GOD, true), beside(ELEMENTAL, true),
    fight('The god comes down', false, { eye: [23.5, 3.2, 32], look: [19.5, 5.6, 12], who: [22, null, 27, 20], god: { z: 17 }, sparks: [{ x: 12, z: 19, yaw: Math.PI + 0.5 }, { x: 28, z: 17, yaw: Math.PI - 0.5, state: { clip: 'cast', k: 0.45 } }] }),
    fight('Drum barrage by night', true, { eye: [16, 3, 32], look: [20.5, 5.6, 12], who: [17.5, null, 27, -20], god: { z: 16, state: 'barrage', t: 2.17 }, sparks: [{ x: 28, z: 21, yaw: Math.PI - 0.8, state: 'dash' }] }),
  ]),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  facts: SEED_STAGES.map((s) => s.id + ': ' + seedGlow(s) + ' halo blocks, ' + JSON.stringify(s.materialCost)).concat(STORM_CREATURES.map((d) => label(d.id))),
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
    name: 'event-seed-thunder-gallery',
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
  const { sheets, facts } = await page.evaluate(() => ({ sheets: __gallery.sheets, facts: __gallery.facts }));
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => __gallery.sheet(n), name);
    const file = path.join(OUT, `event-seed-thunder-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  for (const f of facts) console.log(f);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
