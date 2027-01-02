/**
 * Renders the Jade Warlord's proving ground with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/warlord-arena-gallery.mjs                     # every sheet
 *   node scripts/warlord-arena-gallery.mjs aerial-day cutaway  # only these
 *   node scripts/warlord-arena-gallery.mjs --draft cutaway     # small and quick
 *
 * Writes tmp/warlord-arena-<sheet>.png (needs Playwright + Chromium):
 *   aerial-day, aerial-night     the whole plot from the south-west and the north-east
 *   cutaway                      sliced along the axis and across the middle
 *   top-down                     plan view: bare floor, then clear octagon, walkable ring and anchors
 *   eye-level-day, -night        what a 1.8-voxel cultivator sees, with the 4.3-voxel Warlord
 *   details                      statues, dais, gate and banners close up
 *   palettes                     in every region's materials
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page.
 * The Warlord's rig lives on another branch (fast-boss-pack). When this clone has that branch the
 * script reads the rig straight out of git for the pictures; otherwise a plain 4.3-tall figure
 * stands in for him. Nothing is written to src/.
 */
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tmp');
const ONLY = process.argv.slice(2).filter((a) => a !== '--draft');
/** --draft renders at 45% size, for a quick look. */
const SCALE = process.argv.includes('--draft') ? 0.45 : 1;

// ============================================================================ the Warlord, out of git

const git = (...args) => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const RIG_DIR = '/src/voxel/moreBosses/';
const RIG_REF = ['origin/fast-boss-pack', 'fast-boss-pack'].find((ref) => { try { git('cat-file', '-e', `${ref}:src/voxel/moreBosses/index.ts`); return true; } catch { return false; } });
const rigSource = (file) => { try { return git('show', `${RIG_REF}:${file.slice(1)}`); } catch { return null; } };
/** Serves the rig's modules under their own paths, as if they were on disk. */
const rigFromGit = {
  name: 'warlord-rig-from-git',
  enforce: 'pre',
  resolveId(id, importer) {
    if (!RIG_REF) return null;
    const from = importer?.startsWith(RIG_DIR) ? path.posix.dirname(importer) : null;
    const full = id.startsWith('.') ? from && path.posix.join(from, id) : id;
    if (!full) return null;
    if (full.startsWith(RIG_DIR)) return [full, `${full}.ts`, `${full}/index.ts`].find((f) => f.endsWith('.ts') && rigSource(f) !== null) ?? null;
    return from && full !== id ? this.resolve(path.join(ROOT, full)) : null;
  },
  load: (id) => (RIG_REF && id.startsWith(RIG_DIR) ? rigSource(id) : null),
};

// ============================================================================ the page

const VIRTUAL = 'virtual:warlord-arena-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { meshChunk } from '/src/voxel/ChunkMesher.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { FLOOR_EDGE, MARGIN_EDGE, WARLORD_ARENA, octagon, stampWarlordArena, warlordArenaGlow, warlordArenaOriginY } from '/src/voxel/warlordArena/index.ts';
${RIG_REF ? "import { applyPose as poseBoss, buildBoss } from '/src/voxel/moreBosses/index.ts';" : 'const buildBoss = null, poseBoss = null;'}

const SIZE = 160, GROUND = 12, FLOOR = GROUND + 1, MID = 80, CAPTION = 38;
const B = { GRASS: 2, DIRT: 3, TRUNK: 21, NEEDLES: 22 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
env.setViewRadius(18);
const figures = createEntityMaterial(materials.uniforms);
const hero = buildEntity('cultivator', { material: figures, gear: ['jade_sect_robes', 'sword_scabbard'] });
applyPose(hero, 0.4, 'idle');
scene.add(hero.root);
function standIn() {
  const root = new THREE.Group(), m = new THREE.Mesh(new THREE.BoxGeometry(1.8, 4.3, 1.1), new THREE.MeshLambertMaterial({ color: 0x2f9478 }));
  m.position.y = 2.15;
  m.castShadow = true;
  root.add(m);
  return { root };
}
const warlord = buildBoss ? buildBoss('jade_armored_warlord', { material: figures }) : standIn();
scene.add(warlord.root);
/** Marks laid over the plan view. */
const marks = new THREE.Group();
scene.add(marks);

// The game keeps its shadow map ahead of a player; from far off it has to sit on the subject.
const aimShadow = env.updateShadowFrustum.bind(env);
let far = false;
env.updateShadowFrustum = () => {
  if (!far) return aimShadow();
  const eye = camera.position.clone(), f = camera.getWorldDirection(new THREE.Vector3()).setY(0).normalize();
  camera.position.set(MID, eye.y, MID).addScaledVector(f, -30);
  aimShadow();
  camera.position.copy(eye);
};

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';

function shoot(w, h, eye, look, night, fov) {
  renderer.setSize(w, h);
  camera.aspect = w / h;
  env.resize(w, h);
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, look);
  env.finishTransition();
  for (let i = 0; i < 12; i++) env.update(0.05);
  chunks.flush();
  // The plan is taken from so high up that the haze would wash it out.
  if (eye.y > 100) scene.fog.density = 0;
  env.render();
  return renderer.domElement;
}

/** Captioned tiles in rows; each tile draws itself when its turn comes. */
function sheet(columns, w, h, tiles) {
  const cap = CAPTION, rows = Math.ceil(tiles.length / columns), c = document.createElement('canvas');
  c.width = columns * w;
  c.height = rows * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  tiles.forEach((t, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(t.draw(Math.round(w * ${SCALE}), Math.round(h * ${SCALE})), x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '21px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + h + cap / 2, w - 28);
  });
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- the arena

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function pines() {
  for (let i = 0; i < 240; i++) {
    const x = Math.floor(5 + hash(i, 1, 1) * (SIZE - 10)), z = Math.floor(5 + hash(i, 2, 1) * (SIZE - 10)), r = Math.hypot(x - MID, z - MID);
    // None near the plot, none in front of a camera.
    if (r < 46 || (z > MID + 14 && Math.abs(x - MID) < 62) || (z < MID - 14 && x > MID + 8) || world.getBlock(x, FLOOR, z) !== 0) continue;
    const h = 8 + Math.floor(hash(i, 3, 1) * 7);
    world.fill(x, FLOOR, z, x, FLOOR + h - 2, z, B.TRUNK);
    for (let y = 3; y <= h; y++) {
      const q = ((h - y) / h) * 3.6 * (y % 2 ? 1 : 0.7) + 0.5;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) <= q && world.getBlock(x + dx, FLOOR + y - 1, z + dz) === 0) world.setBlock(x + dx, FLOOR + y - 1, z + dz, B.NEEDLES);
    }
  }
}


const W = WARLORD_ARENA.dims.x, MIDDLE = W >> 1, A = WARLORD_ARENA.anchors;
const O = { x: MID - MIDDLE, y: warlordArenaOriginY(FLOOR), z: MID - MIDDLE };
/** Stand the arena on the meadow. cut keeps only the part north of z or west of x. */
function setArena(palette, cut) {
  const key = JSON.stringify([palette, cut]);
  if (stage === key) return;
  stage = key;
  world.restore(meadow);
  stampWarlordArena(world, O, 0, palette);
  pines();
  const kept = (x, z) => !cut || !((cut.z && z >= O.z + cut.z) || (cut.x && x >= O.x + cut.x));
  if (cut) for (let z = 0; z < SIZE; z++) for (let y = 1; y < 64; y++) for (let x = 0; x < SIZE; x++) if (!kept(x, z)) world.setBlock(x, y, z, 0);
  env.lanterns.rescan();
  chunks.flush();
}

const place = (fig, p) => {
  fig.root.visible = !!p;
  if (!p) return;
  fig.root.position.set(O.x + p[0] + 0.5, O.y + p[1], O.z + p[2] + 0.5);
  fig.root.rotation.y = (p[3] ?? 0) * Math.PI / 180;
};
/** eye, look: local points, feet cells at y = 1. who and boss stand on a feet cell, turned by degrees (0 = north). */
const tile = (caption, { eye, look, who = null, boss = null, pose = 'idle', t = 1, night = false, fov = 40, palette, cut, marked = false }) => ({
  caption,
  draw(w, h) {
    setArena(palette, cut);
    const at = (p) => new THREE.Vector3(O.x + p[0] + 0.5, O.y + p[1], O.z + p[2] + 0.5);
    far = at(eye).distanceTo(at([MIDDLE, 3, MIDDLE])) > 34;
    place(hero, who);
    place(warlord, boss);
    if (boss && poseBoss) poseBoss(warlord, t, pose);
    marks.visible = marked;
    return shoot(w, h, at(eye), at(look), night, fov);
  },
});

function label(text, x, z, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 96;
  const g = c.getContext('2d');
  g.font = 'bold 52px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 12;
  g.strokeStyle = '#000';
  g.strokeText(text, 256, 48);
  g.fillStyle = color;
  g.fillText(text, 256, 48);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, fog: false }));
  m.rotation.x = -Math.PI / 2;
  m.position.set(x, O.y + 1.1, z);
  m.renderOrder = 10;
  marks.add(m);
}
function ring(points, color) {
  const g = new THREE.BufferGeometry().setFromPoints(points.map(([x, z]) => new THREE.Vector3(MID + 0.5 + x, O.y + 1.1, MID + 0.5 + z)));
  const line = new THREE.LineLoop(g, new THREE.LineBasicMaterial({ color, depthTest: false, fog: false }));
  line.renderOrder = 9;
  marks.add(line);
}
function drawMarks() {
  // Each clear cell is tested against the blueprint here, not assumed: green is clear to the top, red is not.
  const g = WARLORD_ARENA.grid, ok = [], bad = [];
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
    if (octagon(x - MIDDLE, z - MIDDLE) > MARGIN_EDGE) continue;
    let clear = g.isBlock(x, 0, z);
    for (let y = 1; y < g.h; y++) clear &&= !g.isBlock(x, y, z);
    (clear ? ok : bad).push([x, z]);
  }
  for (const [cells, color] of [[ok, 0x38ff9a], [bad, 0xff2020]]) {
    if (!cells.length) continue;
    const m = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.86), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.26, depthTest: false, fog: false }), cells.length);
    const q = new THREE.Matrix4();
    cells.forEach(([x, z], i) => m.setMatrixAt(i, q.makeRotationX(-Math.PI / 2).setPosition(O.x + x + 0.5, O.y + 1.06, O.z + z + 0.5)));
    m.frustumCulled = false;
    marks.add(m);
  }
  const k = FLOOR_EDGE * Math.tan(Math.PI / 8);
  for (const e of [0, 0.08, 0.16]) ring([[-k, -1], [k, -1], [1, -k], [1, k], [k, 1], [-k, 1], [-1, k], [-1, -k]].map(([x, z]) => [Math.abs(x) === 1 ? x * (FLOOR_EDGE + e) : x, Math.abs(z) === 1 ? z * (FLOOR_EDGE + e) : z]), 0xffe27a);
  const spot = (c, text, color, dz = 1.9) => {
    const m = new THREE.Mesh(new THREE.CircleGeometry(0.62, 20), new THREE.MeshBasicMaterial({ color, depthTest: false, fog: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(O.x + c.x + 0.5, O.y + 1.1, O.z + c.z + 0.5);
    m.renderOrder = 11;
    marks.add(m);
    if (text) label(text, O.x + c.x + 0.5, O.z + c.z + 0.5 + dz, color);
  };
  spot(A.bossSpot, 'bossSpot', '#ff7a5c');
  spot(A.playerStart, 'playerStart', '#8fd8ff', -1.9);
  spot(A.entrance, 'entrance', '#ffffff', -1.9);
  spot(A.lootSpot, 'lootSpot', '#ffe27a');
  spot(A.commandSpot, 'commandSpot', '#ffb07a', -1.9);
  for (const s of A.bannerSpots) spot(s, '', '#ff5c8a');
}
drawMarks();

const C = MIDDLE, DUEL = { who: [C, 1, C + 13, 0], boss: [C, 1, C, 180] };
const aerial = (night) => sheet(1, 1900, 1250, [
  tile("Jade Warlord\'s Proving Ground, from the south-west" + (night ? ', by night' : ''), { eye: [-16, 44, 82], look: [C - 1, 3, C + 1], night, ...DUEL }),
  tile('From the north-east' + (night ? ', by night' : ''), { eye: [72, 42, -27], look: [C + 1, 3, C - 1], night, ...DUEL }),
]);
const level = (night) => { const n = night ? ', by night' : ''; return sheet(2, 1400, 900, [
  tile('The War-Gate from the road' + n, { eye: [C + 5, 3.4, 78], look: [C, 9, 50], who: [C - 1, 1, 64, 0], fov: 58, night }),
  tile('Through the passage' + n, { eye: [C + 1.6, 3, 56.5], look: [C - 0.6, 4, C], who: [C - 1, 1, 50, 0], boss: [C, 1, C, 180], fov: 62, night }),
  tile('The challenger comes to playerStart' + n, { eye: [C + 3.2, 3.2, C + 17.4], look: [C - 1, 5, C - 8], ...DUEL, fov: 62, night }),
  tile('Toe to toe at the compass: 1.8 and 4.3' + n, { eye: [C + 7.5, 2.4, C + 6], look: [C - 0.6, 3.2, C - 1], who: [C, 1, C + 3, 0], boss: [C, 1, C - 2, 180], fov: 50, night }),
  tile('He waits at the throne' + n, { eye: [C + 3.4, 3.6, C - 4], look: [C - 0.4, 8, 0], who: [C - 1, 1, C - 12, 0], boss: [C, 5, 4, 180], fov: 58, night }),
  tile('Down from the dais to the gate' + n, { eye: [C + 5.4, 8.6, 2.6], look: [C - 1, 3.4, C + 4], who: [C + 2, 5, 6, 180], boss: [C, 1, C, 0], fov: 64, night }),
  tile('From the top tier' + n, { eye: [C - 23.4, 9, C + 7], look: [C + 4, 1, C - 4], who: [C - 18, 2, C + 1, -100], boss: [C, 1, C, 90], pose: 'halberd_sweep', t: 1.1, fov: 62, night }),
  tile('The wall-walk, looking north' + n, { eye: [C + 23.6, 7.4, C + 8], look: [C + 22, 7.5, 0], who: [C + 24, 5, C + 2, 0], fov: 66, night }),
]); };
const SHEETS = {
  'aerial-day': () => aerial(false),
  'aerial-night': () => aerial(true),
  cutaway: () => sheet(1, 1900, 1000, [
    tile('Sliced along the axis, gate to throne', { eye: [88, 21, 29], look: [C, 11.5, 27], cut: { x: C + 1 }, fov: 32, who: [C - 1, 1, C + 13, 0], boss: [C - 1, 1, C, 180] }),
    tile('Sliced across the middle: walls, tiers and floor', { eye: [C, 21, 88], look: [C, 12, 20], cut: { z: C + 1 }, fov: 36, who: [C + 6, 1, C - 1, 60], boss: [C, 1, C - 2, 180] }),
  ]),
  'top-down': () => sheet(2, 1400, 1400, [
    tile('Plan of the proving ground, north up', { eye: [C, 190, C + 0.01], look: [C, 0, C], fov: 18, boss: [C, 1, C, 180], pose: 'halberd_sweep', t: 1.1 }),
    tile('Clearance: green cells are flat floor with open sky above, yellow is the 31 × 31 octagon, pink are banner spots', { eye: [C, 190, C + 0.01], look: [C, 0, C], fov: 18, marked: true }),
  ]),
  'eye-level-day': () => level(false),
  'eye-level-night': () => level(true),
  details: () => sheet(3, 1000, 860, [
    tile('North-west warrior, whole', { eye: [C - 10, 12, C - 1], look: [C - 21, 16.5, C - 21], fov: 54 }),
    tile('North-east warrior, his head beside him', { eye: [C + 11, 14, C + 1], look: [C + 21.5, 14, C - 20], fov: 52, who: [C + 19, 6, C - 17, 30] }),
    tile('Command dais and war throne', { eye: [C, 10, C - 8], look: [C, 10.4, 0], fov: 60, boss: [C, 5, 4, 180] }),
    tile('South-west warrior, sheared through the chest', { eye: [C - 10, 12, C + 1], look: [C - 21, 15, C + 21], fov: 54 }),
    tile('South-east warrior, broken off at the belt', { eye: [C + 11, 15, C], look: [C + 21.5, 10, C + 20], fov: 50, who: [C + 19, 6, C + 17, 150] }),
    tile('Inner face of the War-Gate', { eye: [C + 7, 6, C + 3], look: [C, 9.5, C + 22], fov: 58, who: [C + 1, 1, C + 15, 180] }),
    tile('East wall and its banners', { eye: [C + 4, 5, C], look: [C + 26, 9.6, C - 2], fov: 62, who: [C + 18, 2, C + 3, -90] }),
    tile('War-Gate from outside', { eye: [C - 16, 9, 74], look: [C - 1, 9.5, 50], fov: 46, who: [C - 1, 1, 56, 0] }),
    tile('The dragon and the pearl', { eye: [C - 4, 17, C + 7], look: [C - 3, 0, C - 6], fov: 56, who: [C - 2, 1, C - 7, 0] }),
  ]),
  palettes: () => sheet(3, 1000, 720, ['emerald_jade', 'imperial_gold', 'redstone_slate', 'crimson_sect', 'frost_stone', 'ancient_ruin'].map((palette) => tile(palette, { eye: [-16, 44, 82], look: [C - 1, 3, C + 1], palette }))),
};

/** Triangles the arena adds to the world mesh. */
function triangles() {
  const count = () => { let q = 0; for (let y = 0; y < 4; y++) for (let z = 0; z < 10; z++) for (let x = 0; x < 10; x++) { const m = meshChunk(world, x, y, z); q += m.opaque.quadCount + m.water.quadCount; } return q * 2; };
  world.restore(meadow);
  const before = count();
  stampWarlordArena(world, O);
  stage = '';
  return count() - before;
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  stats: () => [triangles(), warlordArenaGlow()],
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
  plugins: [rigFromGit, {
    name: 'warlord-arena-gallery',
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
  await Promise.race([page.waitForFunction(() => !!window.__gallery, null, { timeout: 40000 }), new Promise((_, no) => page.once('pageerror', no))]);
  await mkdir(OUT, { recursive: true });
  const sheets = await page.evaluate(() => __gallery.sheets);
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => __gallery.sheet(n), name);
    const file = path.join(OUT, `warlord-arena-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  const [tris, glow] = await page.evaluate(() => __gallery.stats());
  console.log(`${tris} triangles, ${glow} blocks with a halo, Warlord ${RIG_REF ? `rig from ${RIG_REF}` : 'stand-in'}`);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
