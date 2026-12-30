/**
 * Renders the village & town life pack with the game's own mesher, materials and lighting.
 *
 *   node scripts/prefab-gallery-town.mjs                          # the three contact sheets
 *   node scripts/prefab-gallery-town.mjs cutaways lantern_shop    # only these (sheet names or prefab ids)
 *   node scripts/prefab-gallery-town.mjs details                  # one detail sheet per building
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   prefab-gallery-town-golden-hour.png    all 14 at golden hour
 *   prefab-gallery-town-night-lantern.png  the same views by lantern light
 *   prefab-gallery-town-cutaways.png       every interior: roofs lifted off or walls sliced away
 *   prefab-gallery-town-detail-<id>.png    one building from the front, the back, cut open, inside and at night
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

const PAGE = '<!doctype html><html><body style="margin:0"><script type="module" src="/@id/virtual:prefab-gallery-town"></script></body></html>';

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { stampBlueprint } from '/src/voxel/prefabs/index.ts';
import { TOWN_PREFABS } from '/src/voxel/prefabs/catalog/town/index.ts';

const SIZE = 128, GROUND = 8, TILE_W = 1280, TILE_H = 960;
const GRASS = 2, DIRT = 3;
const getPrefab = (id) => TOWN_PREFABS.find((p) => p.id === id);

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

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, GRASS);
const meadow = world.snapshot();

/**
 * Where each building is opened up. 'lift' removes everything from that local y up;
 * 'slice' removes everything in front of that local z.
 */
const CUTS = {
  village_shrine: [{ lift: 7 }],
  lantern_shop: [{ lift: 5 }],
  fisherman_boathouse: [{ lift: 5 }],
  peasant_cottage_rect: [{ lift: 5 }],
  apothecary_herb_shop: [{ lift: 5 }, { slice: 5 }],
  silk_tailor_shop: [{ lift: 5 }],
  pawnshop_bank: [{ lift: 5 }],
  village_granary_v2: [{ lift: 8 }, { slice: 6 }],
  bakery_oven_house: [{ lift: 5 }],
  carpenter_lumber_mill: [{ lift: 6 }],
  stable_cart_shed: [{ lift: 6 }],
  village_gatehouse: [{ lift: 6 }, { lift: 11 }],
  hot_spring_bathhouse: [{ lift: 7 }, { slice: 8 }],
  grand_two_story_inn: [{ lift: 5 }, { lift: 11 }],
};
/** Eye-level interior views: [from x, y, z, to x, y, z] in local blueprint coordinates. */
const INSIDE = {
  village_shrine: [[4.5, 4.6, 7.6, 4.5, 4.6, 1]],
  lantern_shop: [[3, 2.7, 5.6, 5.4, 2.6, 2]],
  fisherman_boathouse: [[2.6, 2.7, 4.6, 9, 1.6, 2.6]],
  peasant_cottage_rect: [[5.6, 2.8, 4.7, 3.2, 1.8, 2]],
  apothecary_herb_shop: [[7.5, 2.7, 8.6, 6.8, 3.6, 2]],
  silk_tailor_shop: [[3.6, 2.8, 7.4, 10, 2.6, 2.4]],
  pawnshop_bank: [[4.5, 2.7, 9, 10, 2.8, 4], [4, 2.7, 6.4, 10, 2.2, 4.6]],
  village_granary_v2: [[7.5, 5.8, 9.2, 6.5, 5.4, 2]],
  bakery_oven_house: [[14.5, 2.8, 7.6, 7, 2.4, 5]],
  carpenter_lumber_mill: [[10.4, 2.8, 8.4, 4, 2, 3]],
  stable_cart_shed: [[9.5, 3, 9.6, 4, 2, 2], [9.5, 3, 11.8, 13.6, 2.6, 6.5]],
  village_gatehouse: [[9.5, 2.7, 0.5, 9.5, 4, 12], [3, 9.7, 9, 13, 9, 5]],
  hot_spring_bathhouse: [[11.5, 3.7, 13.4, 11.5, 4, 3], [5.6, 3.7, 12.6, 14, 6, 6]],
  grand_two_story_inn: [[14.5, 2.7, 10.4, 10, 2.6, 3], [21, 2.7, 3, 12, 2.4, 8], [14.4, 8.7, 6.4, 10.6, 7.6, 2.4], [20, 8.7, 12.8, 5, 8.6, 12.4]],
};

let stamp = null;

/** Fresh meadow with the prefab in the middle. */
function build(id, cut) {
  const bp = getPrefab(id);
  world.restore(meadow);
  const ox = Math.floor((SIZE - bp.dims.x) / 2), oz = Math.floor((SIZE - bp.dims.z) / 2), oy = GROUND + 1;
  stamp = stampBlueprint(world, bp, { x: ox, y: oy, z: oz }, 0);
  if (cut) {
    const y0 = cut.lift !== undefined ? oy + cut.lift : oy + 1;
    const z0 = cut.slice !== undefined ? oz + cut.slice : 0;
    for (let y = y0; y < 64; y++) for (let z = z0; z < SIZE; z++) for (let x = ox - 14; x < ox + bp.dims.x + 14; x++) world.setBlock(x, y, z, 0);
  }
  env.lanterns.rescan();
  chunks.flush();
}

function shoot(eye, target, night, fov) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 30; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Three-quarter view framing the whole building. azimuth 0 = from the south, positive = from the east. */
function orbit(azimuth, elevation, night, cut) {
  const { dims } = stamp.blueprint, o = stamp.origin;
  const top = cut && cut.lift !== undefined ? cut.lift : dims.y;
  const target = new THREE.Vector3(o.x + dims.x / 2, o.y + top * 0.44, o.z + dims.z / 2);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  // Closest distance at which all eight corners stay inside the frame.
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((36 / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const cx of [0, dims.x]) for (const cy of [0, top]) for (const cz of [0, dims.z]) {
    const v = new THREE.Vector3(o.x + cx, o.y + cy, o.z + cz).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * 1.08), target, night, 36);
}

function inside(view, night) {
  const o = stamp.origin;
  const p = (i) => new THREE.Vector3(o.x + view[i], o.y + view[i + 1], o.z + view[i + 2]);
  return shoot(p(0), p(3), night, 72);
}

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = Math.round(tileW * 0.05), rows = Math.ceil(tiles.length / columns);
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
    g.font = Math.round(cap * 0.56) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + cap * 0.5, y + tileH + cap * 0.5);
  });
  return c.toDataURL('image/png');
}

const AZ = 0.62, EL = 0.36;
const cutName = (c) => (c.lift !== undefined ? 'lifted at y=' + c.lift : 'sliced at z=' + c.slice);
const label = (p) => p.name + '  ·  ' + p.id + '  ·  ' + p.footprint + ' ' + p.dims.x + 'x' + p.dims.z;
const cutTile = (p, cut, night) => ({
  caption: label(p) + '  ·  ' + cutName(cut),
  draw: () => { build(p.id, cut); return orbit(cut.slice !== undefined ? 0.35 : AZ, cut.slice !== undefined ? 0.3 : 0.85, night, cut); },
});

window.__gallery = {
  ids: TOWN_PREFABS.map((p) => p.id),
  overview: (night) => sheet(4, 960, TOWN_PREFABS.map((p) => ({ caption: label(p), draw: () => { build(p.id); return orbit(AZ, EL, night); } }))),
  cutaways: () => sheet(4, 960, TOWN_PREFABS.flatMap((p) => CUTS[p.id].map((c) => cutTile(p, c, false)))),
  detail(id) {
    const p = getPrefab(id), tiles = [
      { caption: 'front, golden hour', draw: () => { build(id); return orbit(AZ, 0.3, false); } },
      { caption: 'front, from the west', draw: () => orbit(-AZ, 0.3, false) },
      { caption: 'back, golden hour', draw: () => orbit(AZ + Math.PI, 0.4, false) },
      { caption: 'front, night', draw: () => orbit(-0.45, 0.24, true) },
    ];
    for (const c of CUTS[id]) tiles.push({ ...cutTile(p, c, false), caption: cutName(c) + ', golden hour' });
    INSIDE[id].forEach((v, i) => tiles.push({ caption: 'inside ' + (i + 1) + ', night', draw: () => { build(id); return inside(v, true); } }));
    return sheet(3, 1000, tiles);
  },
};
`;

// ============================================================================ driver

const VIRTUAL = 'virtual:prefab-gallery-town';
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
    name: 'prefab-gallery-town',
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
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const save = async (name, call) => {
    const t0 = Date.now();
    const url = await page.evaluate(call);
    const file = path.join(OUT, `prefab-gallery-town-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  };
  const ids = await page.evaluate(() => window.__gallery.ids);
  const sheets = {
    'golden-hour': '__gallery.overview(false)',
    'night-lantern': '__gallery.overview(true)',
    cutaways: '__gallery.cutaways()',
  };
  const known = [...Object.keys(sheets), 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : Object.keys(sheets);
  for (const name of wanted) {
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
