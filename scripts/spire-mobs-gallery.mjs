/**
 * Renders the Dragon Spire's four floor guardians with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/spire-mobs-gallery.mjs            # every sheet
 *   node scripts/spire-mobs-gallery.mjs scale day  # only these
 *
 * Writes tmp/spire-mobs-<sheet>.png (needs Playwright + Chromium):
 *   day, night                       all four from the front, three-quarter, side and back
 *   scale                            each beside the 1.8-voxel cultivator, and all in a row, day and night
 *   poses-<sentinel|hound|wraith|lancer>   every clip at its telling moments
 *   tells                            each attack as warning, strike and hold, from the player's side
 *   hitboxes                         body volumes (blue), live striking volumes (orange), weak points (red)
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

const VIRTUAL = 'virtual:spire-mobs-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { BlockId as B } from '/src/voxel/blocks.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { buildSpireMob } from '/src/voxel/spireMobs/rig.ts';
import { SPIRE_MOBS, getSpireMob, glowFlux, liveStrikes } from '/src/voxel/spireMobs/index.ts';

const SIZE = 96, GROUND = 6, Y = GROUND + 1;
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);
const world = new VoxelWorld(SIZE, 48, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.setViewRadius(8);
const material = createEntityMaterial(materials.uniforms);
const cast = new THREE.Group();
scene.add(cast);

// ---------------------------------------------------------------------------- stage: one open court per storey, floored as in the spire

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const MOBS = SPIRE_MOBS.map((m) => m.id);
const [SENTINEL, HOUND, WRAITH, LANCER] = MOBS;
const COURTS = [[24, 24], [72, 24], [24, 72], [72, 72]];
const FLOORS = [
  (u, v) => (u % 5 === 0 || v % 5 === 0 ? B.Cobble : hash(u, v, 1) < 0.15 ? B.Cobble : B.Stone),
  (u, v) => (v % 6 === 0 ? B.WoodDark : B.WoodPlank),
  (u, v) => ((u + v) % 4 === 0 ? B.CobbleMossy : B.PlazaTile),
  (u, v) => ((u + v) % 2 === 0 ? B.PlazaTile : B.Stone),
];
const WALLS = [[B.Stone, B.FortressStone], [B.PlasterWarm, B.WoodDark], [B.Plaster, B.CobbleMossy], [B.PlasterWarm, B.Vermilion]];
world.fillRaw(0, 1, 0, SIZE - 1, GROUND, SIZE - 1, B.Stone);
COURTS.forEach(([cx, cz], f) => {
  for (let v = -22; v <= 22; v++) for (let u = -22; u <= 22; u++) world.setBlock(cx + u, GROUND, cz + v, FLOORS[f](u + 60, v + 60));
  // Low wall all round, a post every seven voxels: something behind the figure from any side, and plenty of sky.
  for (let a = -23; a <= 23; a++) for (const [x, z] of [[cx + a, cz - 23], [cx + a, cz + 23], [cx - 23, cz + a], [cx + 23, cz + a]]) {
    const post = (a + 23) % 7 === 0;
    for (let y = Y; y < Y + (post ? 5 : 3); y++) world.setBlock(x, y, z, post || y === Y + 2 ? WALLS[f][1] : WALLS[f][0]);
  }
});
chunks.flush();

let shadowAt = null;
const aimShadow = env.updateShadowFrustum.bind(env);
env.updateShadowFrustum = () => {
  if (!shadowAt) return aimShadow();
  const eye = camera.position.clone(), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  camera.position.set(shadowAt.x, eye.y, shadowAt.z).addScaledVector(f, -30);
  aimShadow();
  camera.position.copy(eye);
};
function shoot(w, h, eye, look, night, fov) {
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  shadowAt = look;
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, look);
  env.finishTransition();
  for (let i = 0; i < 4; i++) env.update(0.05);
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

// ---------------------------------------------------------------------------- figures

const at = (f, x, y, z) => new THREE.Vector3(COURTS[f - 1][0] + 0.5 + x, Y + y, COURTS[f - 1][1] + 0.5 + z);
/** A guardian on its own floor, facing the camera side (+z) unless turned. */
function summon(id, { x = 0, z = 0, yaw = Math.PI, state, t = 1.3, lights = false, floor } = {}) {
  const rig = buildSpireMob(id, { material, lights });
  rig.root.position.copy(at(floor ?? rig.mob.floor, x, 0, z));
  rig.root.rotation.y = yaw;
  rig.act(t, state ?? { clip: RESTS[id], k: 0 });
  cast.add(rig.root);
  return rig;
}
const RESTS = { [SENTINEL]: 'dormant_statue', [HOUND]: 'pounce_windup', [WRAITH]: 'hover_drift', [LANCER]: 'guard_stance' };
function hero(floor, x, z, yaw = Math.PI) {
  const rig = buildEntity('cultivator', { material });
  rig.root.position.copy(at(floor, x, 0, z));
  rig.root.rotation.y = yaw;
  applyPose(rig, 0.4, 'idle');
  cast.add(rig.root);
  return rig;
}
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
const mobTile = (caption, id, state, { az = 0.5, el = 0.1, night = false, t = 1.3, marks = false, ...rest } = {}) => ({
  caption, ...rest,
  draw(w, h) {
    cast.clear();
    const rig = summon(id, { state, t, lights: night });
    const points = pointsOf(rig.root);
    if (marks) mark(rig, state);
    return frame(points, az, el, night, w, h);
  },
});
/** Body volumes blue, live striking volumes orange, weak points red. */
function mark(rig, state) {
  const line = (color) => new THREE.LineBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 });
  const ball = new THREE.MeshBasicMaterial({ color: 0xff3048, depthTest: false, transparent: true, opacity: 0.55 });
  const show = (o, part) => { rig.anchor(part, o.matrix); o.matrixAutoUpdate = false; o.renderOrder = 9; cast.add(o); };
  const box = (b, color) => show(new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(b.half[0] * 2, b.half[1] * 2, b.half[2] * 2)), line(color)), b);
  for (const b of rig.body) box(b, 0x4fd0ff);
  for (const b of liveStrikes(rig.mob, state.clip, state.k)) box(b, 0xffa020);
  for (const p of rig.mob.weakPoints) show(new THREE.Mesh(new THREE.SphereGeometry(p.radius, 20, 14), ball), p);
}
const label = (id) => { const d = getSpireMob(id), g = glowFlux(d.bones); return d.name + '  ·  floor ' + d.floor + '  ·  ' + buildSpireMob(id, { material }).mob.bones.length + ' bones  ·  glow ' + g.flux.toFixed(2); };
const AWAKE = { [SENTINEL]: { clip: 'overhead_chop', k: 0 }, [HOUND]: { clip: 'flame_bark', k: 0 }, [WRAITH]: { clip: 'hover_drift', k: 0 }, [LANCER]: { clip: 'guard_stance', k: 0 } };
const turnaround = (night) => sheet(4, 700, 760, MOBS.flatMap((id) => [['front', 0.08, 0.06], ['three-quarter', 0.7, 0.12], ['side', Math.PI / 2, 0.06], ['back', Math.PI - 0.4, 0.16]].map(([name, az, el], i) =>
  mobTile(i ? getSpireMob(id).name + ', ' + name : label(id), id, AWAKE[id], { az, el, night }))));

const beside = (id, night) => ({
  caption: getSpireMob(id).name + ' and the 1.8 cultivator',
  draw(w, h) {
    cast.clear();
    summon(id, { x: -0.9, state: AWAKE[id], lights: night, yaw: Math.PI + 0.35 });
    hero(getSpireMob(id).floor, 1.3, 0.2);
    const look = at(getSpireMob(id).floor, 0, 1.35, 0);
    return shoot(w, h, look.clone().addScaledVector(dirOf(0.12, 0.05), 10), look, night, 24);
  },
});
const lineup = (night) => ({
  caption: 'Floors one to four, left to right, with the cultivator in the middle' + (night ? ', at night' : ''), span: 4, h: 800,
  draw(w, h) {
    cast.clear();
    [-5.4, -2.7, 2.5, 5.2].forEach((x, i) => summon(MOBS[i], { x, floor: 1, state: AWAKE[MOBS[i]], lights: night, yaw: Math.PI - 0.06 * x }));
    hero(1, 0, 0.3);
    const look = at(1, 0, 1.3, 0);
    return shoot(w, h, look.clone().addScaledVector(dirOf(0, 0.07), 9.6), look, night, 24);
  },
});
/** What the player sees: from just behind and beside the cultivator. */
const facing = (caption, id, state) => ({
  caption,
  draw(w, h) {
    cast.clear();
    const f = getSpireMob(id).floor;
    summon(id, { z: -2.6, state });
    hero(f, -1.15, 0.5, -0.4);
    return shoot(w, h, at(f, 1, 2.3, 4.6), at(f, -0.35, 1.4, -2.2), false, 42);
  },
});

const pose = (id, list) => sheet(4, 700, 640, list.map(([caption, clip, k, az = 0.7, opt = {}]) => mobTile(caption, id, { clip, k }, { az, ...opt })));
const SHEETS = {
  'day': () => turnaround(false),
  'night': () => turnaround(true),
  'scale': () => sheet(4, 700, 700, [lineup(false), ...MOBS.map((id) => beside(id, false)), lineup(true), ...MOBS.map((id) => beside(id, true))]),
  'poses-sentinel': () => pose(SENTINEL, [
    ['dormant_statue: seal dark', 'dormant_statue', 0, 0.35], ['patrol, left foot falling', 'patrol', 0.02], ['patrol, right foot falling', 'patrol', 0.52, 0.9], ['shield_advance', 'shield_advance', 0.2, 0.6],
    ['shield_advance from the side', 'shield_advance', 0.7, 1.5], ['overhead_chop: warning (k 0.38)', 'overhead_chop', 0.38, 1.1], ['overhead_chop: halfway (k 0.47)', 'overhead_chop', 0.47, 1.1], ['overhead_chop: blow (k 0.5)', 'overhead_chop', 0.5, 1.1],
    ['overhead_chop: held (k 0.66)', 'overhead_chop', 0.66, 0.5], ['shatter_stagger: reeling (k 0.08)', 'shatter_stagger', 0.08, 0.6], ['shatter_stagger: kiln open (k 0.45)', 'shatter_stagger', 0.45, 0.3], ['the same at night', 'shatter_stagger', 0.45, 0.5, { night: true }],
  ]),
  'poses-hound': () => pose(HOUND, [
    ['prowl (k 0.1)', 'prowl', 0.1, 1.2], ['prowl (k 0.6)', 'prowl', 0.6, 0.6], ['pounce_windup: held (k 0.9)', 'pounce_windup', 0.9, 1.1], ['pounce_windup from the front', 'pounce_windup', 0.9, 0.25],
    ['lunge_bite: in the air (k 0.24)', 'lunge_bite', 0.24, 1.2], ['lunge_bite: jaws shut (k 0.4)', 'lunge_bite', 0.4, 0.9], ['flame_bark: drawing breath (k 0.38)', 'flame_bark', 0.38, 1.1], ['flame_bark (k 0.6)', 'flame_bark', 0.6, 1.1],
    ['flame_bark from the front', 'flame_bark', 0.6, 0.3], ['flame_bark at night', 'flame_bark', 0.6, 0.9, { night: true }], ['stagger: reeling (k 0.08)', 'stagger', 0.08, 0.8], ['stagger: vent bared (k 0.45)', 'stagger', 0.45, 1.4],
  ]),
  'poses-wraith': () => pose(WRAITH, [
    ['hover_drift', 'hover_drift', 0.2, 0.5], ['scroll_whip: warning (k 0.42)', 'scroll_whip', 0.42, 1.1], ['scroll_whip: over the top (k 0.48)', 'scroll_whip', 0.48, 1.1], ['scroll_whip: crack (k 0.54)', 'scroll_whip', 0.54, 1.0],
    ['rune_cast: calling the slips (k 0.45)', 'rune_cast', 0.45, 0.45], ['rune_cast: pushed out (k 0.6)', 'rune_cast', 0.6, 0.8], ['rune_cast at night', 'rune_cast', 0.6, 0.35, { night: true }], ['blink_fade: wrapping (k 0.28)', 'blink_fade', 0.28, 0.4],
    ['blink_fade: going (k 0.38)', 'blink_fade', 0.38, 0.4], ['blink_fade: only the heart left (k 0.44)', 'blink_fade', 0.44, 0.4], ['stagger: torn open (k 0.12)', 'stagger', 0.12, 0.7], ['stagger: heart out (k 0.5)', 'stagger', 0.5, 0.6],
  ]),
  'poses-lancer': () => pose(LANCER, [
    ['guard_stance', 'guard_stance', 0.2, 0.6], ['thrust_lunge: warning (k 0.38)', 'thrust_lunge', 0.38, 1.1], ['thrust_lunge: blow (k 0.48)', 'thrust_lunge', 0.48, 1.1], ['thrust_lunge from the front', 'thrust_lunge', 0.5, 0.35],
    ['sweeping_halberd: warning (k 0.4)', 'sweeping_halberd', 0.4, 0.6], ['sweeping_halberd: across (k 0.48)', 'sweeping_halberd', 0.48, 0.6, { el: 0.35 }], ['sweeping_halberd: through (k 0.56)', 'sweeping_halberd', 0.56, 0.6, { el: 0.35 }], ['jump_slam: crouch (k 0.2)', 'jump_slam', 0.2, 0.9],
    ['jump_slam: warning at the peak (k 0.46)', 'jump_slam', 0.46, 1.1], ['jump_slam: blow (k 0.58)', 'jump_slam', 0.58, 1.1], ['stagger: reeling (k 0.09)', 'stagger', 0.09, 0.7], ['stagger: on one knee (k 0.45)', 'stagger', 0.45, 0.7],
  ]),
  'tells': () => sheet(6, 600, 520, [
    [SENTINEL, 'overhead_chop', 0.4, 0.5, 0.66], [HOUND, 'lunge_bite', 0, 0.24, 0.4], [HOUND, 'flame_bark', 0.4, 0.52, 0.66], [WRAITH, 'scroll_whip', 0.42, 0.53, 0.7], [WRAITH, 'rune_cast', 0.48, 0.57, 0.68],
    [LANCER, 'thrust_lunge', 0.38, 0.47, 0.64], [LANCER, 'sweeping_halberd', 0.4, 0.48, 0.62], [LANCER, 'jump_slam', 0.46, 0.58, 0.72],
  ].flatMap(([id, clip, ...ks]) => ks.map((k, i) => facing(clip + ': ' + ['warning', 'strike', 'hold'][i] + ' (k ' + k + ')', id, { clip, k })))),
  'hitboxes': () => sheet(4, 700, 640, [
    [SENTINEL, 'overhead_chop', 0, 0.6], [SENTINEL, 'overhead_chop', 0.5, 1.1], [SENTINEL, 'shield_advance', 0.2, 0.8], [SENTINEL, 'shatter_stagger', 0.45, 0.5],
    [HOUND, 'prowl', 0.1, 1.1], [HOUND, 'lunge_bite', 0.24, 1.1], [HOUND, 'flame_bark', 0.6, 1.1], [HOUND, 'stagger', 0.45, 0.5],
    [WRAITH, 'hover_drift', 0.2, 0.5], [WRAITH, 'scroll_whip', 0.54, 1.1], [WRAITH, 'rune_cast', 0.6, 0.8], [WRAITH, 'stagger', 0.5, 0.6],
    [LANCER, 'guard_stance', 0.2, 0.6], [LANCER, 'thrust_lunge', 0.48, 1.1], [LANCER, 'sweeping_halberd', 0.48, 0.7], [LANCER, 'jump_slam', 0.58, 1.1],
  ].map(([id, clip, k, az]) => mobTile(getSpireMob(id).name + ': ' + clip + ' (k ' + k + ')', id, { clip, k }, { az, marks: true }))),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  facts: SPIRE_MOBS.map((d) => label(d.id)),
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
    name: 'spire-mobs-gallery',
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
    const file = path.join(OUT, `spire-mobs-${name}.png`);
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
