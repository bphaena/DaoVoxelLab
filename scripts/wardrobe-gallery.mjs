/**
 * Renders the villagers of every town in their wardrobe (src/npc/wardrobe.ts), side by side, on the
 * game's real VillagerAvatar with the game's own sky, lights and post-processing.
 *
 *   node scripts/wardrobe-gallery.mjs            # every sheet
 *   node scripts/wardrobe-gallery.mjs roles      # only this one
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   wardrobe-gallery-roles.png    role by role: Emerald Hollow on the left, Redstone Gorge on the right
 *   wardrobe-gallery-backs.png    the same pairs from behind
 *   wardrobe-gallery-lineup.png   each town's whole cast in a row, by day and by lantern light
 *   wardrobe-gallery-lantern.png  the same rows lit by the entity material bound to the chunk uniforms
 *   wardrobe-gallery-poses.png    dressed villagers walking, carrying, working, eating, asleep, fighting
 *   wardrobe-gallery-plain.png    the bare role costumes, for comparison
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

const VIRTUAL = 'virtual:wardrobe-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { VillagerAvatar } from '/src/npc/VillagerAvatar.ts';
import { setVillagerMaterial } from '/src/npc/avatarParts.ts';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { PLAIN, wardrobeFor } from '/src/npc/wardrobe.ts';
import { EMERALD_HOLLOW_CAST } from '/src/sim/casts/emeraldHollow.ts';
import { REDSTONE_GORGE_CAST } from '/src/sim/casts/redstoneGorge.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1200, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, TILE: 7, TIMBER: 10, LANTERN: 17 };
const TOWNS = [
  { name: 'Emerald Hollow', cast: EMERALD_HOLLOW_CAST },
  { name: 'Redstone Gorge', cast: REDSTONE_GORGE_CAST },
];
const ROLES = ['chief', 'scribe', 'baker', 'blacksmith', 'innkeeper', 'farmer', 'woodcutter', 'miner', 'builder', 'guard'];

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
const cast = new THREE.Group();
scene.add(cast);
/** The entity pack's material on the chunk uniforms: villagers under it follow the lantern light volume. */
const lightField = createEntityMaterial(materials.uniforms);

// ---------------------------------------------------------------------------- stage

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';
/** Paved terrace; at night with lantern posts behind the line. */
function terrace(night = false) {
  const name = night ? 'night' : 'day';
  if (stage === name) return;
  stage = name;
  world.restore(meadow);
  world.fill(MID - 20, GROUND, MID - 12, MID + 20, GROUND, MID + 12, B.TILE);
  if (night) for (let x = MID - 15; x <= MID + 15; x += 6) { world.fill(x, FLOOR, MID - 3, x, FLOOR + 1, MID - 3, B.TIMBER); world.setBlock(x, FLOOR + 2, MID - 3, B.LANTERN); }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- cast

const clear = () => cast.clear();
/** The cast member of a town, with the id the sim would give them (their place in the cast). */
const person = (town, name) => { const id = town.cast.findIndex((c) => c.name === name); return { id, name, role: town.cast[id].role, town: town.name }; };
const firstOf = (town, role, n = 1) => town.cast.filter((c) => c.role === role).slice(0, n).map((c) => person(town, c.name));

/**
 * Stand a villager on the terrace, facing the camera side (+z), and let a clip settle.
 * 'walk' strides; 'thrust' is the guards' wind-up; anything else is a sim action.
 */
function stand(look, x, z = 0, { clip = 'idle', carry = null, yaw = Math.PI, seconds = 2.2, plain = false } = {}) {
  const v = new VillagerAvatar(plain ? { id: look.id, name: look.name, role: look.role, outfit: PLAIN } : look);
  const walking = clip === 'walk' || clip === 'carry';
  v.setAction(clip === 'thrust' ? 'idle' : clip);
  if (carry) v.setCarry(carry);
  if (clip === 'thrust') v.setCombat('thrust', 0.9);
  const pose = { x: MID + x, y: FLOOR, z: MID + z, yaw, walkSpeed: walking ? 2.4 : 0, onGround: true };
  for (let t = 0; t < seconds; t += 1 / 30) v.update(1 / 30, pose, camera, 5);
  v.root.traverse((o) => { if (o.isSprite) o.visible = false; });
  cast.add(v.root);
  return v;
}

/** Every visible vertex, for framing that hugs the figures. */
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

const view = { w: TILE_W, h: TILE_H };
/** Closest view from a direction that keeps every point in frame. */
function frame(points, azimuth, elevation, night, margin = 1.1, fov = 30) {
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (view.w / view.h);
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

/** Lay out captioned tiles; each draws itself in turn. */
function sheet(columns, tileW, tiles, aspect = TILE_W / TILE_H) {
  const tileH = Math.round(tileW / aspect), cap = 34, rows = Math.ceil(tiles.length / columns);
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
    g.font = '19px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + tileH + cap * 0.5, tileW - 28);
  });
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- views

/** How many of a role to show per town: both smiths, two miners, the captain and a guard. */
const SHOWN = { blacksmith: 2, miner: 2, guard: 2 };
const GAP = 1.15, TOWN_GAP = 0.9;

/** One role: Emerald Hollow's on the left, a gap, Redstone Gorge's on the right. */
function pair(role, azimuth, plain = false) {
  terrace();
  clear();
  let x = 0;
  for (const town of TOWNS) {
    for (const look of firstOf(town, role, SHOWN[role] ?? 1)) { stand(look, x, 0, { plain }); x += GAP; }
    x += TOWN_GAP;
  }
  for (const o of cast.children) o.position.x -= (x - GAP - TOWN_GAP) / 2;
  return frame(pointsOf(cast), azimuth, 0.16, false, 1.08);
}
const pairCaption = (role) => role + ': ' + TOWNS.map((t) => t.name + ' (' + firstOf(t, role, SHOWN[role] ?? 1).map((p) => p.name).join(', ') + ')').join('  |  ');

/** A town's whole cast shoulder to shoulder, lit by the default villager material or by the one given. */
function lineup(town, night, material = null) {
  terrace(night);
  clear();
  setVillagerMaterial(material);
  town.cast.forEach((c, i) => stand(person(town, c.name), (i - (town.cast.length - 1) / 2) * 1.2, 1.5));
  setVillagerMaterial(null);
  return frame(pointsOf(cast), 0, 0.12, night, 1.04, 20);
}

/** Who is shown in which clip. 'thrust' is the guards' fighting wind-up. */
const POSES = [
  ['chief', 'walk'], ['chief', 'eat'], ['chief', 'sleep'], ['chief', 'write'],
  ['blacksmith', 'forge'], ['blacksmith', 'carry', 'iron'], ['blacksmith', 'sleep'], ['farmer', 'tend'],
  ['farmer', 'walk'], ['farmer', 'carry', 'grain'], ['farmer', 'sleep'], ['woodcutter', 'chop'],
  ['miner', 'mine'], ['miner', 'carry', 'ore'], ['builder', 'repair'], ['builder', 'eat'],
  ['guard', 'patrol'], ['guard', 'walk'], ['guard', 'thrust'], ['guard', 'sleep'],
];
function posed(role, clip, carry) {
  terrace();
  clear();
  const lying = clip === 'sleep';
  TOWNS.forEach((town, i) => stand(firstOf(town, role)[0], (i - 0.5) * (lying ? 2.6 : 2), 0, { clip, carry, yaw: lying ? Math.PI : Math.PI + 0.9 }));
  return frame(pointsOf(cast), lying ? 0.5 : 0.1, lying ? 0.75 : 0.14, false, 1.1);
}

const SHEETS = {
  roles: () => sheet(2, 1200, ROLES.map((role) => ({ caption: pairCaption(role), draw: () => pair(role, 0.42) }))),
  backs: () => sheet(2, 1200, ROLES.map((role) => ({ caption: pairCaption(role) + ', from behind', draw: () => pair(role, Math.PI - 0.5) }))),
  lineup: () => sheet(1, 2600, [false, true].flatMap((night) => TOWNS.map((town) => ({
    caption: town.name + (night ? ' by lantern light' : ' at noon') + ': ' + town.cast.map((c) => c.name).join(', '),
    draw: () => wide(2600, 520, () => lineup(town, night)),
  }))), 2600 / 520),
  lantern: () => sheet(1, 2600, [false, true].flatMap((night) => TOWNS.map((town) => ({
    caption: town.name + (night ? ' by lantern light' : ' at noon') + ', lit by the entity material on the chunk uniforms (setVillagerMaterial)',
    draw: () => wide(2600, 520, () => lineup(town, night, lightField)),
  }))), 2600 / 520),
  poses: () => sheet(4, 800, POSES.map(([role, clip, carry]) => ({ caption: role + ', ' + clip + (carry ? ' (' + carry + ')' : '') + ': ' + TOWNS.map((t) => t.name).join(' | '), draw: () => posed(role, clip, carry) }))),
  plain: () => sheet(2, 1200, ROLES.map((role) => ({ caption: role + ', bare role costume (no wardrobe)', draw: () => pair(role, 0.42, true) }))),
};

/** Triangles of one dressed villager, and of the same villager in the bare role costume. */
function triangles(look) {
  const count = (v) => { let n = 0; v.root.traverse((o) => { if (o.isMesh) n += o.geometry.index.count / 3; }); return n; };
  return { name: look.name, role: look.role, dressed: count(new VillagerAvatar(look)), plain: count(new VillagerAvatar({ ...look, outfit: PLAIN })), wears: wardrobeFor(look.town, look.role, look.name).wear.map((g) => g.id) };
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  sheet: (name) => SHEETS[name](),
  triangles: () => TOWNS.map((town) => ({ town: town.name, people: town.cast.map((c) => triangles(person(town, c.name))) })),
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
    name: 'wardrobe-gallery',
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
  const sheets = await page.evaluate(() => __gallery.sheets);
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => __gallery.sheet(n), name);
    const file = path.join(OUT, `wardrobe-gallery-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  for (const { town, people } of await page.evaluate(() => __gallery.triangles())) {
    const sum = (k) => people.reduce((n, p) => n + p[k], 0);
    console.log(`${town}: ${people.length} villagers, ${sum('dressed')} triangles dressed (${sum('plain')} in the bare role costumes)`);
    for (const p of people) console.log(`  ${p.name} (${p.role}): ${p.dressed} (${p.plain} bare)  ${p.wears.join(' + ') || 'role costume'}`);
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
