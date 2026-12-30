/**
 * Renders the ten wilderness set-pieces with the game's own mesher, materials, props and lighting,
 * bedded into rolling wooded hills the way chunk streaming will place them.
 *
 *   node scripts/wilderness-gallery.mjs                      # the four sheets plus every detail sheet
 *   node scripts/wilderness-gallery.mjs golden-hour          # one sheet
 *   node scripts/wilderness-gallery.mjs wilderness_beast_den # one piece, close up
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   wilderness-gallery-golden-hour.png          all ten at golden hour
 *   wilderness-gallery-night-lantern.png        the same views by their own light
 *   wilderness-gallery-underground-cutaway.png  the temple crypt and the beast den, sliced open and from inside
 *   wilderness-gallery-scale-comparison.png     every piece at eye level beside the 1.8-voxel cultivator
 *   wilderness-gallery-detail-<id>.png          one piece: front, back, above, eye level, night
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

const VIRTUAL = 'virtual:wilderness-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer } from '/src/voxel/props/index.ts';
import { WILDERNESS_SET_PIECES, getSetPiece, landY, pieceProps, siteGroundY, stampSetPiece } from '/src/voxel/wilderness/index.ts';

const SIZE = 128, TILE_W = 1440, TILE_H = 1080;
const GRASS = 2, DIRT = 3, STONE = 4, TRUNK = 21, NEEDLES = 22;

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

// ---------------------------------------------------------------------------- the cultivator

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

// ---------------------------------------------------------------------------- the wilds

/** Rolling hills: the plot in the middle sees five or six voxels of relief before it is bedded in. */
const hill = (x, z) => {
  const far = Math.max(0, Math.hypot(x - 64, z - 64) - 30);
  return Math.round(15 + 1.9 * Math.sin(x * 0.13 + 0.8) + 1.7 * Math.cos(z * 0.12 - 0.4) + 0.8 * Math.sin((x + z) * 0.27) + far * 0.1 * (1 + Math.sin(x * 0.09) * Math.cos(z * 0.08)) * (z < 64 ? 1 : 0.15));
};
for (let z = 0; z < SIZE; z++)
  for (let x = 0; x < SIZE; x++) {
    const h = hill(x, z);
    world.fill(x, 1, z, x, h - 1, z, h > 24 ? STONE : DIRT);
    world.setBlock(x, h, z, GRASS);
  }
const rand = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };
for (let i = 0; i < 90; i++) {
  const x = 4 + Math.floor(rand(i, 1) * (SIZE - 8)), z = 4 + Math.floor(rand(i, 2) * (SIZE - 8));
  // Open country to the south, so the camera is not looking through a wood.
  if (Math.hypot(x - 64, z - 64) < 23 || (z > 58 && Math.hypot(x - 64, z - 64) < 58)) continue;
  const y = landY(world, x, z) + 1, t = 6 + Math.floor(rand(i, 3) * 5);
  for (let k = 0; k < t; k++) world.setBlock(x, y + k, z, TRUNK);
  for (let p = 0; p < 3; p++) {
    const r = 1.5 + p * 0.8;
    for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) <= r && world.getBlock(x + dx, y + t - p * 2, z + dz) === 0) world.setBlock(x + dx, y + t - p * 2, z + dz, NEEDLES);
  }
}
const wilds = world.snapshot();

let stamp = null, built = '';
/** Bed a piece into the hills. 'cut' = { slice, above } removes everything south of that local z, and everything higher than 'above'. */
function build(id, cut) {
  const key = id + JSON.stringify(cut ?? null);
  if (built === key) return;
  built = key;
  const piece = getSetPiece(id);
  world.restore(wilds);
  const x = 64 - (piece.dims.x >> 1), z = 64 - (piece.dims.z >> 1);
  stamp = stampSetPiece(world, piece, { x, y: siteGroundY(world, piece, x, z), z });
  let furniture = pieceProps(stamp);
  if (cut?.above) for (let y = stamp.origin.y + cut.above; y < 64; y++) for (let wz = z; wz < z + piece.dims.z; wz++) for (let wx = x; wx < x + piece.dims.x; wx++) world.setBlock(wx, y, wz, 0);
  if (cut) {
    const o = stamp.origin, z0 = o.z + cut.slice, y0 = Math.max(1, o.y + (cut.from ?? 0));
    for (let y = y0; y < 64; y++) for (let wz = z0; wz < Math.min(SIZE, z0 + 46); wz++) for (let wx = o.x - 34; wx < o.x + piece.dims.x + 34; wx++) world.setBlock(wx, y, wz, 0);
    furniture = furniture.filter((p) => p.z + 1 <= z0 || p.y < y0);
  }
  props.setProps(furniture);
  cultivator.visible = false;
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, cave = 0, fov = 36) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(cave);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 24; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

/** Closest view from a direction that keeps the local box y0..y1 of the piece in frame. */
function orbit(azimuth, elevation, night, y0, y1, margin = 1.04) {
  const { dims } = stamp.blueprint, o = stamp.origin;
  const target = new THREE.Vector3(o.x + dims.x / 2, o.y + (y0 + y1) / 2, o.z + dims.z / 2), dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((36 / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const cx of [0, dims.x]) for (const cy of [y0, y1]) for (const cz of [0, dims.z]) {
    const v = new THREE.Vector3(o.x + cx, o.y + cy, o.z + cz).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * margin), target, night);
}
const whole = (az, el, night) => orbit(az, el, night, stamp.blueprint.groundY, stamp.blueprint.dims.y);

/** Free view: [from x, y, z, to x, y, z] in local grid coordinates. */
function view(v, night, cave = 0, fov = 66) {
  const o = stamp.origin, p = (i) => new THREE.Vector3(o.x + v[i], o.y + v[i + 1], o.z + v[i + 2]);
  return shoot(p(0), p(3), night, cave, fov);
}
const stand = (x, y, z, turn = 0) => {
  const o = stamp.origin;
  cultivator.visible = true;
  cultivator.position.set(o.x + x + 0.5, o.y + y, o.z + z + 0.5);
  cultivator.rotation.y = turn;
};

/** Three-quarter side each piece looks best from. */
const AZ = {
  bandit_ambush_camp: -0.42, bandit_stockade_fort: -0.5, cultist_ritual_clearing: 0.5, cultist_eclipse_temple: 0.55, roadside_tea_waystation: 0.45,
  ancient_toll_gate_bridge: -0.5, ruined_watchtower: 0.75, wilderness_beast_den: 0.4, spirit_vein_clearing: 0.5, mossy_mountain_shrine: 0.5,
};
const EL = { bandit_stockade_fort: 0.62, bandit_ambush_camp: 0.5, wilderness_beast_den: 0.34, ancient_toll_gate_bridge: 0.34, mossy_mountain_shrine: 0.32, cultist_eclipse_temple: 0.32, roadside_tea_waystation: 0.36 };
const elevation = (id) => EL[id] ?? 0.42;

/** Cultivator [x, y, z, turn] and camera [from, to], both in local coordinates with y above the ground layer. */
const SCALE = {
  bandit_ambush_camp: [[11, 1, 18, 2.8], [8.5, 3.4, 31, 11.5, 4.6, 10]],
  bandit_stockade_fort: [[11, 1, 21, 0.3], [7, 3, 33, 11.6, 5.4, 18]],
  cultist_ritual_clearing: [[11, 1, 17, 2.9], [14.5, 3.2, 28, 11, 4.2, 10]],
  cultist_eclipse_temple: [[10, 1, 21, 2.8], [16.5, 3.2, 38, 11.4, 11.4, 10]],
  roadside_tea_waystation: [[16, 1, 12, 0.3], [19, 3.6, 27, 13.4, 3.8, 6]],
  ancient_toll_gate_bridge: [[13, 1, 14, 0.2], [18, 3, 33, 13, 8.2, 8]],
  ruined_watchtower: [[7, 1, 14, 2.9], [12.5, 3, 28, 7, 8, 7]],
  wilderness_beast_den: [[11, 1, 19, 2.9], [8, 3.2, 31, 11.6, 4.6, 12]],
  spirit_vein_clearing: [[11, 3, 17, 3.1], [16, 4.6, 33, 11, 9.6, 9]],
  mossy_mountain_shrine: [[7, 1, 13, 2.9], [10.4, 3, 26, 7.2, 5.6, 5]],
};
function scaleShot(id, night) {
  build(id);
  const [who, cam] = SCALE[id], g = stamp.blueprint.groundY;
  stand(who[0], who[1] + g, who[2], who[3]);
  return view([cam[0], cam[1] + g, cam[2], cam[3], cam[4] + g, cam[5]], night, 0, 50);
}

// ---------------------------------------------------------------------------- sheets

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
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

const label = (p) => p.name + '  ·  ' + p.dims.x + 'x' + p.dims.z + '  ·  ' + p.biomes.join(', ') + (p.upgradeTo ? '  ·  grows into ' + getSetPiece(p.upgradeTo).name : '');
const overview = (night) => sheet(2, 1200, WILDERNESS_SET_PIECES.map((p) => ({ caption: label(p), draw: () => { build(p.id); return whole(AZ[p.id], elevation(p.id), night); } })));

const T = 'cultist_eclipse_temple', D = 'wilderness_beast_den';
const cutaways = () => sheet(2, 1200, [
  { caption: 'Eclipse Temple, sliced through the altar: hall above, crypt below', draw: () => { build(T, { slice: 12 }); stand(9, 1, 11, 0.4); return orbit(0.3, 0.2, false, 0, 24); } },
  { caption: 'Eclipse Temple, sliced through the hidden stair', draw: () => { build(T, { slice: 4, above: 19 }); stand(5, 1, 3, 1.4); return orbit(-0.25, 0.18, false, 0, 17); } },
  { caption: 'Crypt, by its own light', draw: () => { build(T); stand(9, 1, 12, 0.9); return view([12.6, 3.3, 15.8, 9.6, 2.1, 7], true, 1, 74); } },
  { caption: 'Crypt, looking across the blood ring to the open coffin', draw: () => { build(T); return view([6.3, 3.3, 11.6, 17, 2.1, 11.2], true, 1, 74); } },
  { caption: 'Beast Den, sliced along the nest', draw: () => { build(D, { slice: 9 }); stand(9, 2, 7, 0.4); return orbit(0.3, 0.24, false, 0, 16); } },
  { caption: 'Beast Den, sliced at the throat', draw: () => { build(D, { slice: 13 }); stand(11, 2, 11, 2.6); return orbit(-0.3, 0.3, false, 0, 16); } },
  { caption: 'Den, from the mouth, by crystal light', draw: () => { build(D); stand(9, 2, 8, 0.5); return view([12.2, 5.2, 14.6, 10.4, 3.2, 5], true, 1, 74); } },
  { caption: 'Den, looking out from the nest', draw: () => { build(D); stand(11, 4, 17, 3.1); return view([10.4, 4.2, 5.4, 11.4, 4.2, 18], false, 0.4, 74); } },
]);

const scales = () => sheet(2, 1200, WILDERNESS_SET_PIECES.map((p) => ({ caption: p.name + ', with a 1.8-voxel cultivator', draw: () => scaleShot(p.id, false) })));

function detail(id) {
  const az = AZ[id];
  return sheet(3, 960, [
    { caption: 'front', draw: () => { build(id); cultivator.visible = false; return whole(az, 0.28, false); } },
    { caption: 'other side', draw: () => whole(-az * 1.5, 0.36, false) },
    { caption: 'back', draw: () => whole(az + Math.PI, 0.42, false) },
    { caption: 'above', draw: () => whole(0.001, 1.2, false) },
    { caption: 'eye level', draw: () => scaleShot(id, false) },
    { caption: 'night', draw: () => { build(id); cultivator.visible = false; return whole(az, elevation(id), true); } },
  ]);
}

window.__gallery = { ids: WILDERNESS_SET_PIECES.map((p) => p.id), overview, cutaways, scales, detail };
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
    include: ['three', 'EffectComposer', 'RenderPass', 'UnrealBloomPass', 'OutputPass'].map((n) => (n === 'three' ? n : `three/examples/jsm/postprocessing/${n}.js`)),
  },
  plugins: [{
    name: 'wilderness-gallery',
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
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  page.setDefaultTimeout(900000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const save = async (name, call) => {
    const t0 = Date.now();
    const url = await page.evaluate(call);
    const file = path.join(OUT, `wilderness-gallery-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  };
  const ids = await page.evaluate(() => window.__gallery.ids);
  const sheets = {
    'golden-hour': '__gallery.overview(false)',
    'night-lantern': '__gallery.overview(true)',
    'underground-cutaway': '__gallery.cutaways()',
    'scale-comparison': '__gallery.scales()',
  };
  const known = [...Object.keys(sheets), ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  for (const name of ONLY.length ? ONLY : known) {
    if (sheets[name]) await save(name, sheets[name]);
    else await save(`detail-${name}`, `__gallery.detail('${name}')`);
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
