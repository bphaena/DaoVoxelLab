/**
 * Renders the sects, courts, underground & wilderness pack with the game's own mesher, materials and lighting.
 *
 *   node scripts/prefab-gallery-sects.mjs                    # everything
 *   node scripts/prefab-gallery-sects.mjs cutaways sutra_library_tower   # only these sheets (sheet names or prefab ids)
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   prefab-gallery-sects-golden-hour.png    all 14 at golden hour (the underground three cut open)
 *   prefab-gallery-sects-night-lantern.png  the same views by lantern light
 *   prefab-gallery-sects-cutaways.png       every interior: roofs lifted off or walls sliced away
 *   prefab-gallery-sects-detail-<id>.png    one building from the front, the back, cut open, inside and at night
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

const PAGE = '<!doctype html><html><body style="margin:0"><script type="module" src="/@id/virtual:prefab-gallery-sects"></script></body></html>';

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { stampBlueprint } from '/src/voxel/prefabs/index.ts';
import { SECT_PREFABS } from '/src/voxel/prefabs/catalog/sects/index.ts';

const getPrefab = (id) => SECT_PREFABS.find((p) => p.id === id);
const SIZE = 128, GROUND = 8, TILE_W = 1280, TILE_H = 960;
const GRASS = 2, DIRT = 3, STONE = 4, CAVE = 33;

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
  palace_corridor_link: [{ lift: 6 }],
  underground_secret_passage: [{ lift: 3 }, { slice: 3 }],
  bell_drum_tower: [{ slice: 4 }, { lift: 18 }],
  bandit_loot_warehouse: [{ lift: 5 }],
  alchemy_furnace_pavilion: [{ lift: 6 }, { slice: 7 }],
  sutra_library_tower: [{ lift: 5 }, { lift: 11 }],
  princess_garden_pavilion: [{ lift: 6 }],
  underground_cellblock: [{ lift: 5 }, { slice: 6 }],
  underground_dark_mage_lab: [{ lift: 6 }, { slice: 7 }],
  ruined_ancient_pagoda: [{ lift: 5 }, { slice: 7 }],
  cultist_ritual_temple: [{ lift: 7 }, { slice: 6 }],
  magistrate_courtroom_yamen: [{ lift: 7 }, { slice: 8 }],
  sword_testing_arena: [{ lift: 6 }],
  noble_banquet_hall: [{ lift: 7 }, { slice: 8 }],
};
/** Eye-level interior views: [from x, y, z, to x, y, z] in local blueprint coordinates. */
const INSIDE = {
  palace_corridor_link: [[0.4, 2.7, 3.5, 10, 3.2, 3.5]],
  underground_secret_passage: [[0.4, 2.7, 3.5, 9, 2.8, 2.6], [5.5, 2.7, 4.6, 5.5, 2.2, 0]],
  bell_drum_tower: [[5.6, 2.7, 6.4, 3.6, 3.2, 2.5], [2.5, 14.7, 6.2, 5, 15.6, 4]],
  bandit_loot_warehouse: [[7.4, 2.7, 4.6, 3.4, 2.2, 1]],
  alchemy_furnace_pavilion: [[7.5, 2.9, 12.4, 7.5, 3.4, 5], [11.4, 2.8, 9.4, 4, 3, 4]],
  sutra_library_tower: [[7.5, 2.7, 11.4, 6.8, 2.8, 4], [8.6, 8.8, 9.6, 5, 9, 4.5]],
  princess_garden_pavilion: [[7.5, 2.7, 13.4, 8.6, 3.6, 5], [7.2, 3.8, 6.6, 11, 3, 3.5]],
  underground_cellblock: [[0.6, 2.7, 6.5, 12, 2.7, 6.2], [9.5, 2.7, 8.8, 9.6, 2.4, 1], [4.6, 2.7, 1.7, 4.4, 2.2, 7]],
  underground_dark_mage_lab: [[7.5, 2.9, 13.6, 7.5, 3.4, 5], [11.5, 3, 11.6, 3, 2.6, 4], [5.5, 2.9, 12, 13, 2.8, 7]],
  ruined_ancient_pagoda: [[7.5, 2.7, 11.6, 6.4, 3.4, 4], [5.4, 2.7, 7.8, 4.8, 2.3, 3]],
  cultist_ritual_temple: [[9.5, 2.7, 9.6, 9.5, 3.6, 2], [14.6, 2.9, 7.4, 6, 3, 3]],
  magistrate_courtroom_yamen: [[13.5, 2.7, 11.8, 13.5, 4, 2], [13.5, 3.7, 4.4, 13.5, 1.8, 11], [22.5, 2.7, 10.8, 22, 2, 3], [5.6, 2.7, 9.6, 3, 2.8, 3]],
  sword_testing_arena: [[11.5, 2.7, 22.4, 11.5, 4, 8], [1.5, 7.6, 11.5, 14, 3, 11.5]],
  noble_banquet_hall: [[13.5, 2.9, 14.4, 13.5, 4.6, 4], [4.4, 2.9, 9.4, 20, 4, 6]],
};

let stamp = null;

/** Fresh meadow (or a rock outcrop for the underground three) with the prefab in the middle. */
function build(id, cut) {
  const bp = getPrefab(id), dug = bp.placement === 'underground';
  world.restore(meadow);
  const ox = Math.floor((SIZE - bp.dims.x) / 2), oz = Math.floor((SIZE - bp.dims.z) / 2), oy = GROUND + 1;
  if (dug) {
    // A rounded hill of rock over the prefab.
    for (let z = oz - 13; z <= oz + bp.dims.z + 12; z++)
      for (let x = ox - 13; x <= ox + bp.dims.x + 12; x++) {
        const out = Math.hypot(Math.max(ox - 2 - x, 0, x - ox - bp.dims.x - 1), Math.max(oz - 2 - z, 0, z - oz - bp.dims.z - 1));
        const h = Math.round(bp.dims.y + 3 + Math.sin(x * 0.42) + Math.cos(z * 0.37 + x * 0.15) - out * 1.35);
        for (let y = 0; y < h; y++) world.setBlock(x, oy + y, z, Math.sin(x * 0.9 + y * 1.7) + Math.cos(z * 1.1 - y) > 0.9 ? CAVE : STONE);
        if (h > 0) world.setBlock(x, oy + h, z, GRASS);
      }
  }
  stamp = stampBlueprint(world, bp, { x: ox, y: oy, z: oz }, 0);
  if (cut) {
    const y0 = cut.lift !== undefined ? oy + cut.lift : oy + 1;
    const z0 = cut.slice !== undefined ? oz + cut.slice : 0;
    for (let y = y0; y < 64; y++) for (let z = z0; z < SIZE; z++) for (let x = ox - 14; x < ox + bp.dims.x + 14; x++) world.setBlock(x, y, z, 0);
  }
  env.lanterns.rescan();
  chunks.flush();
}

function shoot(eye, target, night, cave, fov) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(cave);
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
  return shoot(target.clone().addScaledVector(dir, dist * 1.08), target, night, 0, 36);
}

function inside(view, night) {
  const o = stamp.origin, dug = stamp.blueprint.placement === 'underground';
  const p = (i) => new THREE.Vector3(o.x + view[i], o.y + view[i + 1], o.z + view[i + 2]);
  return shoot(p(0), p(3), night, dug ? 1 : 0, 72);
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
  ids: SECT_PREFABS.map((p) => p.id),
  /** One tile per prefab; the underground three have no outside, so they are shown opened. */
  overview: (night) => sheet(4, 960, SECT_PREFABS.map((p) => {
    const buried = p.placement === 'underground';
    if (buried) return cutTile(p, CUTS[p.id][0], night);
    return { caption: label(p), draw: () => { build(p.id); return orbit(AZ, EL, night); } };
  })),
  cutaways: () => sheet(4, 960, SECT_PREFABS.flatMap((p) => CUTS[p.id].map((c) => cutTile(p, c, false)))),
  detail(id) {
    const p = getPrefab(id), tiles = [];
    const outside = p.placement !== 'underground';
    if (outside) {
      tiles.push({ caption: 'front, golden hour', draw: () => { build(id); return orbit(AZ, 0.3, false); } });
      tiles.push({ caption: 'back, golden hour', draw: () => orbit(AZ + Math.PI, 0.4, false) });
      tiles.push({ caption: 'front, night', draw: () => orbit(-0.45, 0.24, true) });
    }
    for (const c of CUTS[id]) for (const night of outside ? [false] : [false, true]) tiles.push({ ...cutTile(p, c, night), caption: cutName(c) + (night ? ', night' : ', golden hour') });
    INSIDE[id].forEach((v, i) => tiles.push({ caption: 'inside ' + (i + 1) + (outside ? ', night' : ''), draw: () => { build(id); return inside(v, true); } }));
    return sheet(tiles.length > 4 ? 3 : 2, 1000, tiles);
  },
};
`;

// ============================================================================ driver

const VIRTUAL = 'virtual:prefab-gallery-sects';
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
    name: 'prefab-gallery-sects',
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
    const file = path.join(OUT, `prefab-gallery-sects-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  };
  const ids = await page.evaluate(() => window.__gallery.ids);
  const sheets = {
    'golden-hour': '__gallery.overview(false)',
    'night-lantern': '__gallery.overview(true)',
    cutaways: '__gallery.cutaways()',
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
