/**
 * Renders the Spacious Town & City pack with the game's own mesher, materials, props and lighting.
 *
 *   node scripts/spacious-gallery.mjs                             # the four contact sheets
 *   node scripts/spacious-gallery.mjs cutaway palettes            # only these
 *   node scripts/spacious-gallery.mjs details                     # one detail sheet per building
 *   node scripts/spacious-gallery.mjs spacious_dojo_hall          # one building's detail sheet
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   spacious-gallery-golden-hour.png    all 12 at golden hour
 *   spacious-gallery-night-lantern.png  the same views by lantern light
 *   spacious-gallery-cutaway.png        every interior opened up, with the game's 1.8-voxel cultivator inside
 *   spacious-gallery-interior.png       every main room from the third-person camera, roof and all
 *   spacious-gallery-palettes.png       five buildings in the home colours and the five city palettes
 *   spacious-gallery-detail-<id>.png    one building from all sides, cut open, inside and at night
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

const VIRTUAL = 'virtual:spacious-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { stampBlueprint, localToWorld } from '/src/voxel/prefabs/index.ts';
import { getProp } from '/src/voxel/props/catalog/index.ts';
import { propBounds } from '/src/voxel/props/placement.ts';
import { PropRenderer } from '/src/voxel/props/renderer.ts';
import { PlayerAvatar } from '/src/player/PlayerAvatar.ts';
import { PlayerState, PLAYER_HEIGHT } from '/src/player/PlayerState.ts';
import { createTuning } from '/src/tuning.ts';
import { CITY_THEMES, SPACIOUS_PREFABS, getSpacious, propSeeds, withCityPalette } from '/src/voxel/spacious/index.ts';

const SIZE = 128, GROUND = 8, TILE_W = 1280, TILE_H = 960;
const GRASS = 2, DIRT = 3;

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
const furniture = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 400 });
scene.add(furniture.group);

/** The game's own player, exactly PLAYER_HEIGHT tall, standing still. */
const hero = new PlayerState();
const avatar = new PlayerAvatar({ scene, world, tuning: createTuning() }, hero);
if (!avatar.root.parent) scene.add(avatar.root);

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, GRASS);
const meadow = world.snapshot();

/**
 * How each building is opened up and where the cultivator stands in it, in local coordinates.
 * 'lift' removes everything from that y up; 'slice' everything in front of that z. 'eye' looks
 * from a third-person camera at the cultivator: [camera x, y, z, look-at x, y, z].
 */
const VIEWS = {
  spacious_courtyard_inn: { cuts: [{ slice: 11, at: [10, 1, 10.4] }, { lift: 7, at: [16.6, 1, 9] }, { lift: 13, at: [9, 8, 8] }], eye: [21.5, 4.6, 11.4, 11, 2.4, 5], stand: [16.5, 1, 9.6] },
  adventurers_guild_hall: { cuts: [{ slice: 16, at: [12.5, 1, 14] }, { lift: 7, at: [13, 1, 13] }, { lift: 14, at: [8, 8, 6.6] }], eye: [13.5, 4.4, 18.2, 7.5, 3.4, 5], stand: [10.6, 1, 13.4] },
  spacious_dojo_hall: { cuts: [{ slice: 14, at: [11.5, 1, 12.5] }, { lift: 8, at: [11.5, 1, 14] }], eye: [18.6, 4.8, 19.6, 8, 2.8, 6], stand: [14.4, 1, 14.4] },
  master_smithy_hall: { cuts: [{ slice: 8, at: [9.5, 1, 6.5] }, { lift: 6, at: [9.5, 1, 6.5] }], eye: [9.6, 4.4, 12.6, 9, 3, 2], stand: [9.5, 1, 7.4] },
  grand_bakery_mill: { cuts: [{ slice: 9, at: [10, 1, 7.6] }, { lift: 6, at: [8.5, 1, 7.4] }], eye: [15.4, 4.4, 8.6, 4, 2.8, 5], stand: [9.4, 1, 7.4] },
  spacious_teahouse_parlor: { cuts: [{ slice: 9, at: [5.6, 1, 7.6] }, { lift: 6, at: [5.6, 1, 7] }], eye: [11.6, 4.3, 10.8, 4, 2.4, 4], stand: [7.6, 1, 7.4] },
  town_guardhouse_prison: { cuts: [{ lift: 7, at: [13.5, 1, 10] }, { slice: 11, at: [13.5, 1, 9.6] }], eye: [15.4, 4.8, 11, 4.5, 2.4, 7.4], stand: [10.6, 1, 9.6] },
  noble_courtyard_residence: { cuts: [{ lift: 6, at: [11.5, 1, 7] }, { slice: 9, at: [11.5, 1, 7] }], eye: [15, 4.6, 9.2, 8, 2.8, 2.5], stand: [11.8, 1, 6.6] },
  grand_apothecary_hall: { cuts: [{ slice: 8, at: [8, 1, 6.8] }, { lift: 6, at: [6, 1, 7] }], eye: [10.6, 4.3, 9.4, 4, 2.8, 2.5], stand: [7.4, 1, 7] },
  city_granary_storehouse: { cuts: [{ slice: 8, at: [9.5, 2, 6.6] }, { lift: 8, at: [9.5, 2, 6] }], eye: [13.6, 5.8, 9.4, 5, 4, 4], stand: [9.6, 2, 6.8] },
  clan_ancestral_hall: { cuts: [{ slice: 12, at: [11.5, 1, 10.4] }, { lift: 8, at: [11.5, 1, 12.6] }], eye: [13.4, 4.8, 14.4, 10.8, 4, 3], stand: [11.5, 1, 10.2] },
  covered_market_arcade: { cuts: [{ slice: 8, at: [13.5, 1, 7] }, { lift: 7, at: [13.5, 1, 8.5] }], eye: [21, 4.2, 9.4, 8, 3, 7], stand: [16.6, 1, 8.4] },
};

let stamp = null;

function place(x, y, z, yaw) {
  avatar.root.visible = x !== null;
  if (x === null) return;
  hero.position.set(x, y, z);
  hero.velocity.set(0, 0, 0);
  hero.yaw = yaw;
  hero.mode = 'ground';
  hero.onGround = true;
  for (let i = 0; i < 30; i++) avatar.update({ dt: 1 / 30, time: i / 30, visualYOffset: 0, fade: 1, facingLook: true, steering: false, cameraRoll: 0 });
}

/** Fresh meadow with the building in the middle and its furniture in. */
function build(bp, cut) {
  world.restore(meadow);
  const ox = Math.floor((SIZE - bp.dims.x) / 2), oz = Math.floor((SIZE - bp.dims.z) / 2), oy = GROUND + 1;
  stamp = stampBlueprint(world, bp, { x: ox, y: oy, z: oz }, 0);
  let seeds = propSeeds(stamp, bp.propPlacements);
  if (cut) {
    const y0 = cut.lift !== undefined ? oy + cut.lift : oy + 1;
    const z0 = cut.slice !== undefined ? oz + cut.slice : 0;
    for (let y = y0; y < 64; y++) for (let z = z0; z < SIZE; z++) for (let x = ox - 14; x < ox + bp.dims.x + 14; x++) world.setBlock(x, y, z, 0);
    seeds = seeds.filter((s) => { const b = propBounds(getProp(s.propId), s); return b.max.y <= y0 + 0.01 || b.max.z <= z0 + 0.01; });
  }
  furniture.setProps(seeds);
  if (cut && cut.at) place(ox + cut.at[0], oy + cut.at[1], oz + cut.at[2], Math.PI + 0.5);
  else place(null);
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
  for (let i = 0; i < 30; i++) { env.update(0.05); furniture.update(0.05, camera.position); }
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Three-quarter view framing the whole building. azimuth 0 = from the south, positive = from the east. */
function orbit(azimuth, elevation, night, cut) {
  const { dims } = stamp.blueprint, o = stamp.origin;
  const top = cut && cut.lift !== undefined ? cut.lift : dims.y;
  const target = new THREE.Vector3(o.x + dims.x / 2, o.y + top * 0.44, o.z + (cut && cut.slice ? cut.slice : dims.z) / 2);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((36 / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const cx of [0, dims.x]) for (const cy of [0, top]) for (const cz of [0, cut && cut.slice ? cut.slice : dims.z]) {
    const v = new THREE.Vector3(o.x + cx, o.y + cy, o.z + cz).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * 1.05), target, night, 36);
}

/** The building whole, seen by a player's camera inside it. */
function inside(bp, night) {
  const v = VIEWS[bp.id], o = { x: Math.floor((SIZE - bp.dims.x) / 2), y: GROUND + 1, z: Math.floor((SIZE - bp.dims.z) / 2) };
  build(bp);
  const eye = new THREE.Vector3(o.x + v.eye[0], o.y + v.eye[1], o.z + v.eye[2]), to = new THREE.Vector3(o.x + v.eye[3], o.y + v.eye[4], o.z + v.eye[5]);
  place(o.x + v.stand[0], o.y + v.stand[1], o.z + v.stand[2], Math.atan2(eye.x - to.x, eye.z - to.z));
  return shoot(eye, to, night, 70);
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
    g.font = Math.round(cap * 0.52) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + cap * 0.5, y + tileH + cap * 0.5, tileW - cap);
  });
  return c.toDataURL('image/png');
}

const AZ = 0.62, EL = 0.36;
const ALL = SPACIOUS_PREFABS;
const label = (p) => p.name + '  ·  ' + p.footprint + ' ' + p.dims.x + 'x' + p.dims.z + '  ·  ' + p.dims.y + ' tall';
const cutName = (c) => (c.lift !== undefined ? 'lifted at y=' + c.lift : 'sliced at z=' + c.slice);
const cutTile = (p, cut, night) => ({
  caption: p.name + '  ·  ' + cutName(cut) + '  ·  cultivator ' + PLAYER_HEIGHT + ' tall',
  draw: () => { build(p, cut); return orbit(cut.slice !== undefined ? 0.22 : 0.45, cut.slice !== undefined ? 0.2 : 0.8, night, cut); },
});
const SHOWCASE = ['spacious_courtyard_inn', 'clan_ancestral_hall', 'spacious_teahouse_parlor', 'noble_courtyard_residence', 'covered_market_arcade'];
const themeName = (t) => t.split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');

window.__gallery = {
  ids: ALL.map((p) => p.id),
  overview: (night) => sheet(4, 960, ALL.map((p) => ({ caption: label(p), draw: () => { build(p); return orbit(AZ, EL, night); } }))),
  cutaway: () => sheet(4, 960, ALL.flatMap((p) => VIEWS[p.id].cuts.slice(0, 2).map((c) => cutTile(p, c, false)))),
  interior: () => sheet(4, 960, ALL.map((p) => ({ caption: p.name + '  ·  third-person camera, ' + PLAYER_HEIGHT + '-voxel cultivator', draw: () => inside(p, false) }))),
  palettes: () => sheet(6, 720, SHOWCASE.flatMap((id) => [null, ...CITY_THEMES].map((theme) => {
    const p = getSpacious(id);
    return { caption: p.name + '  ·  ' + (theme ? themeName(theme) : 'home colours'), draw: () => { build(theme ? withCityPalette(p, theme) : p); return orbit(AZ, 0.32, false); } };
  }))),
  detail(id) {
    const p = getSpacious(id), tiles = [
      { caption: 'front, golden hour', draw: () => { build(p); return orbit(AZ, 0.3, false); } },
      { caption: 'front, from the west', draw: () => orbit(-AZ, 0.3, false) },
      { caption: 'back, golden hour', draw: () => orbit(AZ + Math.PI, 0.4, false) },
      { caption: 'front, night', draw: () => orbit(-0.45, 0.24, true) },
    ];
    for (const c of VIEWS[id].cuts) tiles.push({ ...cutTile(p, c, false), caption: cutName(c) });
    tiles.push({ caption: 'inside, golden hour', draw: () => inside(p, false) }, { caption: 'inside, night', draw: () => inside(p, true) });
    return sheet(3, 1000, tiles);
  },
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
    name: 'spacious-gallery',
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
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
  await mkdir(OUT, { recursive: true });
  const ids = await page.evaluate(() => window.__gallery.ids);
  const sheets = {
    'golden-hour': '__gallery.overview(false)',
    'night-lantern': '__gallery.overview(true)',
    cutaway: '__gallery.cutaway()',
    interior: '__gallery.interior()',
    palettes: '__gallery.palettes()',
  };
  const known = [...Object.keys(sheets), 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  for (const name of ONLY.length ? ONLY.flatMap((n) => (n === 'details' ? ids : [n])) : Object.keys(sheets)) {
    const t0 = Date.now();
    const url = await page.evaluate(sheets[name] ?? `__gallery.detail('${name}')`);
    const file = path.join(OUT, `spacious-gallery-${sheets[name] ? '' : 'detail-'}${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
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
