/**
 * Renders the three Wyvern Crag stages and the two wyverns with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/event-seed-wyvern-gallery.mjs                 # every sheet
 *   node scripts/event-seed-wyvern-gallery.mjs evolution-day   # only this one
 *
 * Writes tmp/event-seed-wyvern-<sheet>.png (needs Playwright + Chromium):
 *   evolution-day, evolution-night     stages 1, 2 and 3 side by side, and each one alone
 *   arena-scale                        at eye level with the 1.8-voxel cultivator, day and night
 *   cutaway                            each stage sliced through the middle, and straight down
 *   hoard                              nest, ledge and Hoard Alcove from close by, day and night
 *   palettes                           the same stages in other regions' materials
 *   wyverns-golden-hour, wyverns-night both wyverns from several sides
 *   poses-cliff, poses-brood           every pose at its telling moments
 *   hitboxes                           hit volumes (blue) and weak points (red) over the figures
 *   wyvern-scale                       both beside the cultivator and each other, on the crags and in the fight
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

const VIRTUAL = 'virtual:event-seed-wyvern-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { PrefabRegistry } from '/src/voxel/PrefabRegistry.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { buildWyvern } from '/src/voxel/eventSeedWyvern/rig.ts';
import { WYVERNS, wyvernGlow, getWyvern, SEED_STAGES, evolveSeed, getSeed, plantSeed, seedGlow, seedOriginY } from '/src/voxel/eventSeedWyvern/index.ts';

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
/** Three bare shoulders of the mountain in a row, their flanks falling away into pines. */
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
  p.y = GROUND - 3 + (y ?? getSeed(n).anchors.playerStart.y);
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
  stageTile('One plot, three stages: sleeping clutch, ledge roost, charred dragon roost', 2, { eye: [20, 62, 165], look: [20, 5, 14], night, fov: 25, span: 3, h: 900 }),
  ...[1, 2, 3].map((n) => stageTile(TITLES[n - 1], n, { eye: [-4, 35, 74], look: [20, n === 1 ? 5 : 7, 18], night, fov: 40 })),
]);

// ---------------------------------------------------------------------------- creatures

const YOUNG = 'cliff_wyvern', BROOD = 'brood_wyvern';
/** A wyvern in the lair, models facing the camera side (+z). Local arena coordinates. */
function summon(id, { x = 20, y = 2, z = 22, yaw = Math.PI, state, t = 1.3, lights = false } = {}) {
  const rig = buildWyvern(id, { material, lights });
  rig.root.position.copy(at(3, [x, y, z]));
  rig.root.rotation.y = yaw;
  rig.act(t, state ?? Object.keys(rig.wyvern.clips)[0]);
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
  for (const b of rig.wyvern.hitboxes) show(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.half[0] * 2, b.half[1] * 2, b.half[2] * 2)), line), b);
  for (const p of rig.wyvern.weakPoints) show(new THREE.Mesh(new THREE.SphereGeometry(p.radius, 20, 14), ball), p);
}
const label = (id) => { const d = getWyvern(id), g = wyvernGlow(d); return d.name + '  ·  ' + buildWyvern(id, { material }).triangles + ' triangles  ·  glow ' + g.body.toFixed(2) + (g.effects > g.body ? ' (' + g.effects.toFixed(1) + ' with fire)' : ''); };
const turnaround = (night) => sheet(4, 750, 700, [BROOD, YOUNG].flatMap((id) => [
  [label(id), 'hover', 0.62, 0.16], ['on the wing, from the front', 'hover', 0, 0.02], ['on the wing, from above and behind', 'hover', Math.PI - 0.4, 0.6], ['on the wing, side', 'hover', Math.PI / 2, 0.05],
  ['perched, three-quarter', 'perch', 0.62, 0.12], ['perched, front', 'perch', 0, 0.06], ['perched, side', 'perch', Math.PI / 2, 0.05], ['perched, back', 'perch', Math.PI - 0.4, 0.2],
].map(([name, clip, az, el], i) => creatureTile(i ? getWyvern(id).name + ', ' + name : name, id, { clip, k: clip === 'hover' ? undefined : 0 }, { az, el, night, t: clip === 'hover' ? (id === BROOD ? 0.1 : 0.05) : 1.3 }))));
const lineup = (caption, clip, night, h) => ({
  caption, span: 2, h,
  draw(w, hh) {
    seeds(); clear();
    summon(BROOD, { x: 17, z: 20, yaw: Math.PI - 0.35, state: clip, t: 0.1, lights: night });
    summon(YOUNG, { x: 24.5, z: 21, yaw: Math.PI - 0.35, state: clip, t: 0.05, lights: night });
    hero(3, [21.6, 2, 23, 180]);
    return frame(pointsOf(cast), 0.05, 0.06, night, w, hh, 1.05, 26);
  },
});
/** The fight as the player sees it. */
const fight = (caption, night, { eye, look, who, cast: list, fov = 58 }) => ({
  caption, span: 2,
  draw(w, h) {
    seeds(); clear();
    for (const c of list) summon(c.id, { ...c, lights: night });
    hero(3, who);
    return shoot(w, h, at(3, eye), at(3, look), night, fov);
  },
});
/** Feet on the crag, models facing the floor. */
const perchOf = (i) => { const p = getSeed(3).anchors.perchSpots[i]; return { x: p.x, y: p.y, z: p.z }; };

const SHEETS = {
  'evolution-day': () => evolution(false),
  'evolution-night': () => evolution(true),
  'arena-scale': () => sheet(3, 1000, 760, [false, true].flatMap((night) => [
    stageTile('Coming up to the clutch', 1, { eye: [24.5, 11, 41], look: [19, 8, 20], who: [21.6, null, 33], fov: 60, night }),
    stageTile('On the trampled terrace', 2, { eye: [23, 7.4, 37], look: [18.5, 10, 10], who: [21, null, 31], fov: 66, night }),
    stageTile('On the floor of the lair', 3, { eye: [24.5, 4.4, 36], look: [19, 11, 6], who: [21.6, null, 29], fov: 70, night }),
  ])),
  'cutaway': () => sheet(3, 1000, 760, [
    ...[1, 2, 3].map((n) => stageTile(getSeed(n).name + ', sliced through the middle', n, { eye: [20, 18, 72], look: [20, 9, 16], slice: n === 1 ? 23 : 21, fov: 42 })),
    ...[1, 2, 3].map((n) => stageTile(getSeed(n).name + ', straight down', n, { eye: [20, 78, 21], look: [20, 0, 20], fov: 40 })),
  ]),
  'hoard': () => sheet(3, 1000, 760, [false, true].flatMap((night) => [
    stageTile('The clutch in its ring of dragged pines', 1, { eye: [22.5, 14, 33], look: [20, 8, 20.5], fov: 50, night }),
    stageTile('The nest on the ledge', 2, { eye: [26, 17, 14.5], look: [19.5, 11, 3], who: [24, 11, 6, 50], fov: 60, night }),
    stageTile('The Hoard Alcove', 3, { eye: [22, 4.6, 17], look: [19.8, 6.6, 3], who: [18.6, 2, 8.6, -20], fov: 66, night }),
  ])),
  'palettes': () => sheet(3, 1000, 760, [['redstone_slate', 'redstone_slate', 'redstone_slate'], ['frost_stone', 'ancient_ruin', 'crimson_sect']].flatMap((p) =>
    [1, 2, 3].map((n) => stageTile(getSeed(n).name + ', ' + p[n - 1], n, { eye: [44, 35, 74], look: [20, 6, 18], palettes: p })))),
  'wyverns-golden-hour': () => turnaround(false),
  'wyverns-night': () => turnaround(true),
  'poses-cliff': () => sheet(4, 750, 640, [
    ['perch', { clip: 'perch', k: 0 }], ['hover, wings up', { clip: 'hover' }, 0.6, false, 0.1667], ['hover, wings down', { clip: 'hover' }, 0.6, false, 0.5], ['dive swoop, stoop (k 0.5)', { clip: 'dive_swoop', k: 0.5 }, 1.1],
    ['dive swoop, strike (k 0.7)', { clip: 'dive_swoop', k: 0.7 }, 0.7], ['tail whip, coiled (k 0.38)', { clip: 'tail_whip', k: 0.38 }, 0.3], ['tail whip, lash (k 0.58)', { clip: 'tail_whip', k: 0.58 }, 0.1], ['stagger (k 0.4)', { clip: 'stagger', k: 0.4 }, 0.5],
  ].map(([caption, state, az = 0.6, night = false, t = 1.3]) => creatureTile(caption, YOUNG, state, { az, night, t, el: 0.16 }))),
  'poses-brood': () => sheet(4, 750, 640, [
    ['perch', { clip: 'perch', k: 0 }], ['hover, wings up', { clip: 'hover' }, 0.6, false, 0.3125], ['hover, wings down', { clip: 'hover' }, 0.6, false, 0.9375], ['wing gust, reared (k 0.37)', { clip: 'wing_gust', k: 0.37 }, 0.7],
    ['wing gust, blow (k 0.55)', { clip: 'wing_gust', k: 0.55 }, 0.7], ['fire breath, drawing in (k 0.3)', { clip: 'fire_breath', k: 0.3 }, 0.8], ['fire breath, pouring (k 0.6)', { clip: 'fire_breath', k: 0.6 }, 1.0], ['fire breath at night', { clip: 'fire_breath', k: 0.6 }, 0.6, true],
    ['claw rake, right foot cocked (k 0.24)', { clip: 'claw_rake', k: 0.24 }, 0.6], ['claw rake, raked (k 0.38)', { clip: 'claw_rake', k: 0.38 }, 0.9], ['stagger (k 0.4)', { clip: 'stagger', k: 0.4 }, 0.5], ['stagger, from the other side', { clip: 'stagger', k: 0.4 }, -0.7],
  ].map(([caption, state, az = 0.6, night = false, t = 1.3]) => creatureTile(caption, BROOD, state, { az, night, t, el: 0.16 }))),
  'hitboxes': () => sheet(4, 750, 640, [
    ['perch', BROOD, { clip: 'perch', k: 0 }, 0.6], ['hover', BROOD, { clip: 'hover' }, 0.6], ['fire breath', BROOD, { clip: 'fire_breath', k: 0.6 }, 1.0], ['stagger', BROOD, { clip: 'stagger', k: 0.4 }, 0.5],
    ['perch', YOUNG, { clip: 'perch', k: 0 }, 0.6], ['hover', YOUNG, { clip: 'hover' }, 0.6], ['strike', YOUNG, { clip: 'dive_swoop', k: 0.7 }, 0.8], ['stagger', YOUNG, { clip: 'stagger', k: 0.4 }, 0.5],
  ].map(([caption, id, state, az]) => creatureTile(getWyvern(id).name + ': ' + caption, id, state, { az, marks: true }))),
  'wyvern-scale': () => sheet(4, 750, 700, [
    lineup('Broodmother, 1.8 cultivator, Young Cliff Wyvern: on the ground', 'perch', false), lineup('The same on the wing', 'hover', false),
    fight('The broodmother breathes', false, { eye: [22, 4.2, 35.5], look: [18.4, 5.8, 14], who: [22.6, null, 30, 20], cast: [{ id: BROOD, x: 18.5, z: 23, yaw: Math.PI - 0.3, state: { clip: 'fire_breath', k: 0.6 } }, { id: YOUNG, ...perchOf(0), yaw: Math.PI - 0.5, state: 'perch' }, { id: YOUNG, x: 25, y: 7, z: 20, yaw: Math.PI + 0.4, state: { clip: 'dive_swoop', k: 0.5 } }] }),
    fight('Brood on the crags, by night', true, { eye: [16.4, 4.2, 35.5], look: [21, 9.6, 14], who: [17.6, null, 29, -20], cast: [{ id: BROOD, x: 21, y: 5, z: 22, yaw: Math.PI - 0.2, state: 'hover', t: 0.2 }, { id: YOUNG, ...perchOf(0), yaw: Math.PI + 0.6, state: 'perch' }, { id: YOUNG, ...perchOf(1), yaw: Math.PI - 0.6, state: 'perch', t: 2 }], fov: 62 }),
  ]),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  facts: SEED_STAGES.map((s) => s.id + ': ' + seedGlow(s) + ' halo blocks, ' + JSON.stringify(s.materialCost)).concat(WYVERNS.map((d) => label(d.id))),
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
    name: 'event-seed-wyvern-gallery',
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
    const file = path.join(OUT, `event-seed-wyvern-${name}.png`);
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
