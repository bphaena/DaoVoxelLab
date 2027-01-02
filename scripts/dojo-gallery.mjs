/**
 * Renders the Cloud-Crane Mountain Dojo and its two props with the game's own sky, lights, chunk
 * mesher, doors, furniture and post-processing.
 *
 *   node scripts/dojo-gallery.mjs                     # every sheet
 *   node scripts/dojo-gallery.mjs golden-hour scale   # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   dojo-gallery-golden-hour.png    the whole compound on its wooded slope, evening sun
 *   dojo-gallery-night-lantern.png  the same view by lantern light
 *   dojo-gallery-views.png          gate, yard, hall front, terrace and the back, golden hour and night
 *   dojo-gallery-hall-cutaway.png   the Technique Hall opened up, and seen from the floor
 *   dojo-gallery-workbench.png      Technique Rune Workbench, close up, golden hour and night
 *   dojo-gallery-stele.png          Technique Stele, close up, golden hour and night
 *   dojo-gallery-scale.png          third-person views over the shoulder of the 1.8 cultivator
 *   dojo-gallery-palettes.png       the compound in every PALETTE_THEMES look
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page. The
 * two new props are spread into the prop catalog by that server only, the way the game would do it.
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

const VIRTUAL = 'virtual:dojo-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer } from '/src/voxel/props/index.ts';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { buildDoor } from '/src/voxel/gear/index.ts';
import { HALL, PALETTE_THEMES, PALETTE_THEME_IDS, TIER, getDojo, stampDojo } from '/src/voxel/dojo/index.ts';

const SIZE = 144, GROUND = 8, TILE_W = 1600, TILE_H = 1000;
const B = { GRASS: 2, DIRT: 3, STONE: 4, COBBLE: 5, TILE: 7, PINE: 21, NEEDLES: 22, BLOSSOM: 23 };
const dojo = getDojo(), { x: W, z: D } = dojo.dims;
/** World corner of the plot; the gate plaza is level with the meadow. */
const O = { x: 50, y: GROUND, z: 54 };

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
const props = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 200 });
const doorMaterial = createEntityMaterial(materials.uniforms);
const doors = new THREE.Group();
scene.add(props.group, doors);

/** Blocky swordsman, exactly 1.8 units tall, feet at y = 0, facing +z (the prop gallery's own). */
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
const cultivator = makeCultivator(), partner = makeCultivator();
scene.add(cultivator, partner);

// ---------------------------------------------------------------------------- the mountainside

const rnd = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
const smooth = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };

/** Height of the slope above the meadow at a local column: up to the north and west, open to the south. */
function slope(x, z) {
  const ridge = 7 * smooth((34 - z) / 12), west = 9 * smooth((20 - x) / 8) * smooth((46 - z) / 9);
  const back = Math.max(0, -z) * 0.75, side = Math.max(0, -x) * 0.7 * smooth((56 - z) / 24), east = Math.max(0, x - W) * 0.12 * smooth((30 - z) / 20);
  const bumps = Math.sin(x * 0.21 + z * 0.13) * 1.2 + Math.cos(z * 0.27 - x * 0.11) * 1.1;
  const h = Math.max(ridge, west) + Math.max(back, side) + east;
  return Math.max(0, Math.min(34, Math.round(h + bumps * smooth(h / 7))));
}

function tree(x, y, z, seed) {
  const put = (px, py, pz, id) => { if (world.inBounds(px, py, pz) && !world.isSolid(px, py, pz)) world.setBlock(px, py, pz, id); };
  const blossom = rnd(x, z, 3) < 0.2, h = blossom ? 5 : 8 + Math.floor(rnd(x, z, seed) * 5);
  for (let k = 0; k < h; k++) put(x, y + k, z, B.PINE);
  if (blossom) {
    for (let dy = -2; dy <= 2; dy++) for (let dz = -3; dz <= 3; dz++) for (let dx = -3; dx <= 3; dx++) if (Math.hypot(dx, dy * 1.5, dz) < 3.3 - rnd(x + dx, z + dz, dy)) put(x + dx, y + h + dy, z + dz, B.BLOSSOM);
    return;
  }
  for (let p = 0; p < 5; p++) {
    const r = 1.2 + p * 0.6, ri = Math.ceil(r);
    for (let dz = -ri; dz <= ri; dz++) for (let dx = -ri; dx <= ri; dx++) if (Math.hypot(dx, dz) < r + 0.3 * (rnd(x + dx, z + dz, p) - 0.5)) put(x + dx, y + h - p * 2 + 1, z + dz, B.NEEDLES);
    for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) put(x + dx, y + h - p * 2 + 2, z + dz, B.NEEDLES);
  }
}

for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
  const h = slope(x - O.x, z - O.z), top = GROUND + h;
  const steep = h - Math.min(slope(x - O.x + 1, z - O.z), slope(x - O.x - 1, z - O.z), slope(x - O.x, z - O.z + 1), slope(x - O.x, z - O.z - 1)) > 1;
  world.fill(x, 1, z, x, top, z, steep ? B.STONE : B.DIRT);
  const path = z >= O.z + D && Math.abs(x - O.x - 30.5 - 3 * Math.sin((z - O.z - D) * 0.13)) < 2.6;
  world.setBlock(x, top, z, path ? (rnd(x, z, 9) < 0.5 ? B.DIRT : B.COBBLE) : steep ? B.STONE : B.GRASS);
}
for (let gz = 4; gz < SIZE - 4; gz += 6) for (let gx = 4; gx < SIZE - 4; gx += 6) {
  const x = gx + Math.floor(rnd(gx, gz, 1) * 5), z = gz + Math.floor(rnd(gx, gz, 2) * 5), lx = x - O.x, lz = z - O.z;
  // Woods all round, thin in front so the camera and the path can see in.
  if (lx > -4 && lx < W + 3 && lz > -4 && lz < D + 4) continue;
  if (lz > D - 8 && lx > 4 && rnd(x, z, 5) > 0.1) continue;
  if (lx > W && lz > -2 && rnd(x, z, 6) > 0.35) continue;
  if (rnd(x, z, 7) > 0.86) continue;
  tree(x, GROUND + slope(lx, lz) + 1, z, 4);
}
const hillside = world.snapshot();

let stage = '', at = null;
/**
 * The compound on its slope. \`cut\` opens it: 'lift' takes off every voxel of the hall from that
 * local y up, 'slice' everything of it in front of that local x.
 */
function build(theme = 'emerald_jade', cut = null) {
  const key = theme + JSON.stringify(cut);
  if (stage === key) return;
  stage = key;
  world.restore(hillside);
  at = stampDojo(world, O, 0, theme);
  if (cut) {
    const y0 = cut.lift !== undefined ? cut.lift : TIER.hall, x0 = cut.slice !== undefined ? cut.slice : 0;
    for (let y = y0; y < 40; y++) for (let z = 0; z <= 24; z++) for (let x = x0; x <= 19; x++) world.setBlock(O.x + x, O.y + y, O.z + z, 0);
    if (cut.slice !== undefined) for (let y = TIER.hall + 4; y < 40; y++) for (let z = -4; z <= 28; z++) for (let x = 20; x <= 24; x++) world.setBlock(O.x + x, O.y + y, O.z + z, 0);
  }
  props.setProps(at.props.filter((p) => !(cut && cut.slice !== undefined && p.x - O.x >= cut.slice && p.x - O.x < 18 && p.z - O.z < 24)));
  doors.clear();
  for (const d of at.doors) {
    if (cut) continue;
    const rig = buildDoor(d.style, d.size, { material: doorMaterial }).place(d);
    rig.angle = d.id === 'hall_front_centre' || d.id === 'hall_terrace' ? 1.66 : 0;
    doors.add(rig.root);
  }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- camera

const L = (x, y, z) => new THREE.Vector3(O.x + x, O.y + y, O.z + z);
function shoot(eye, target, night, fov = 36) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 12; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
/** Looking at a local point from \`dist\` away. azimuth 0 = from the south, positive = from the east. */
const orbit = (x, y, z, azimuth, elevation, dist, night, fov = 36) => shoot(L(x, y, z).addScaledVector(dirOf(azimuth, elevation), dist), L(x, y, z), night, fov);

const YAW = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };
function stand(who, a, yaw = YAW[a.facing]) {
  who.visible = true;
  who.position.set(a.x + 0.5, a.y, a.z + 0.5);
  who.rotation.y = yaw;
}
/** Over-the-shoulder view of somebody standing on an anchor, the game's own third-person distance. */
function over(a, night, { back = 6.5, up = 3.1, side = 1.3, ahead = 5, look = 1.3, yaw = YAW[a.facing] } = {}) {
  stand(cultivator, a, yaw);
  const f = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw)), r = new THREE.Vector3(-f.z, 0, f.x), feet = new THREE.Vector3(a.x + 0.5, a.y, a.z + 0.5);
  const eye = feet.clone().addScaledVector(f, -back).addScaledVector(r, side).setY(a.y + up), target = feet.clone().addScaledVector(f, ahead).setY(a.y + look);
  return shoot(eye, target, night, 58);
}
const alone = () => { cultivator.visible = partner.visible = false; };

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = Math.max(30, Math.round(tileW * 0.036)), rows = Math.ceil(tiles.length / columns);
  const c = document.createElement('canvas');
  c.width = columns * tileW;
  c.height = rows * (tileH + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  g.imageSmoothingQuality = 'high';
  tiles.forEach(([caption, draw], i) => {
    const x = (i % columns) * tileW, y = Math.floor(i / columns) * (tileH + cap);
    alone();
    g.drawImage(draw(), x, y, tileW, tileH);
    g.fillStyle = '#ecd9ab';
    g.font = Math.round(cap * 0.55) + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(caption, x + 14, y + tileH + cap * 0.5, tileW - 28);
  });
  return c.toDataURL('image/png');
}
const both = (caption, draw) => [[caption + ', golden hour', () => draw(false)], [caption + ', night', () => draw(true)]];

const overview = (night) => { build(); return orbit(22.5, 9, 18, 0.42, 0.6, 92, night); };

const SHEETS = {
  'golden-hour': () => sheet(1, 1600, [['Cloud-Crane Mountain Dojo, golden hour', () => overview(false)]]),
  'night-lantern': () => sheet(1, 1600, [['Cloud-Crane Mountain Dojo, by lantern light', () => overview(true)]]),
  views: () => sheet(2, 1100, [
    ...both('Mountain entry arch and lantern steps', (n) => { build(); return orbit(30, 7.5, 34, 0.12, 0.13, 27, n, 50); }),
    ...both('Sparring courtyard and hall front', (n) => { build(); return orbit(26, 9, 13, 0.42, 0.46, 32, n, 50); }),
    ...both('Waterfall meditation terrace', (n) => { build(); return orbit(10, 11.5, 29.5, 1.5, 0.3, 20, n, 50); }),
    ...both('From straight above the yard', (n) => { build(); return orbit(27, 7, 17, 0.0, 1.25, 62, n); }),
  ]),
  'hall-cutaway': () => sheet(2, 1100, [
    ['The hall, roofs lifted off', () => { build('emerald_jade', { lift: 15 }); return orbit(9.5, 9, 12, 0.7, 0.95, 36, false); }],
    ['The same, night', () => orbit(9.5, 9, 12, 0.7, 0.95, 36, true)],
    ['Opened from the front: dais, nave and crown', () => { build('emerald_jade', { slice: 14 }); return orbit(7, 16.5, 12.5, Math.PI / 2, 0.1, 37, false); }],
    ['Opened from the front, night', () => orbit(7, 16.5, 12.5, Math.PI / 2, 0.1, 37, true)],
    ['From the front door', () => { build(); return shoot(L(16.4, 12.2, 12.5), L(3, 12.6, 12.5), true, 70); }],
    ['From the dais, out through the doors', () => { build(); return shoot(L(3.6, 12.8, 12.5), L(17, 11.5, 12.5), false, 70); }],
  ]),
  workbench: () => sheet(2, 1100, both('Technique Rune Workbench', (n) => { build(); return orbit(9, 10.5, 6.2, 0.35, 0.45, 6.4, n, 42); }).concat(
    both('From the scribe\\'s side', (n) => { build(); return orbit(9, 10.2, 6.1, 0, 1.0, 6, n, 42); }),
    both('From behind, over the tablets', (n) => { build(); return orbit(9.1, 10.3, 6.2, 2.75, 0.75, 4.6, n, 46); }),
  )),
  stele: () => sheet(2, 1100, both('Technique Stele', (n) => { build(); return orbit(15.5, 11, 26, -0.5, 0.18, 7.4, n, 42); }).concat(
    both('The inscription', (n) => { build(); return orbit(15.5, 11, 26, 0, 0.12, 7, n, 40); }),
  )),
  scale: () => sheet(2, 1100, [
    ['At the gate', () => { build(); return over(at.anchors.gateEntry, false, { back: 7, up: 2.6, ahead: 9, look: 5 }); }],
    ['A spar in the ring', () => { build(); const c = at.anchors.sparringCenter; stand(partner, { ...c, x: c.x - 3 }, YAW.E); return over({ ...c, x: c.x + 3 }, false, { yaw: YAW.W, back: 7, side: 2, look: 2.5, ahead: 8 }); }],
    ['On the wooden dummy', () => { build(); return over(at.anchors.dummySpots[1], false, { back: 5.5 }); }],
    ['Before Master Shen\\'s dais', () => { build(); stand(partner, at.anchors.masterSpot); return over({ ...at.anchors.masterSpot, x: at.anchors.masterSpot.x + 5, y: at.anchors.masterSpot.y - 1 }, false, { yaw: YAW.W, back: 6, look: 2.6, ahead: 4 }); }],
    ['At the Technique Rune Workbench', () => { build(); return over(at.anchors.workbenchSpot, false, { back: 4.6, up: 3, side: 1.8, ahead: 2, look: 0.9 }); }],
    ['The same, night', () => over(at.anchors.workbenchSpot, true, { back: 4.6, up: 3, side: 1.8, ahead: 2, look: 0.9 })],
    ['Reading the Technique Stele', () => { build(); return over(at.anchors.steleSpot, true, { back: 4.6, up: 2.4, side: 2, ahead: 2, look: 1.7 }); }],
    ['Meditating before the falls', () => { build(); return over(at.anchors.meditationSpot, false, { back: 5, up: 3, side: 1.2, ahead: 6, look: 2.6 }); }],
  ]),
  palettes: () => sheet(3, 900, PALETTE_THEME_IDS.map((id) => [PALETTE_THEMES[id].name, () => { build(id); return orbit(22.5, 9, 18, 0.42, 0.6, 92, false); }])),
};

window.__gallery = { sheets: Object.keys(SHEETS), sheet: (name) => SHEETS[name]() };
`;

// ============================================================================ driver

const CATALOG = path.join(ROOT, 'src/voxel/props/catalog/index.ts');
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
    name: 'dojo-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    transform(code, id) {
      if (path.normalize(id.split('?')[0]).toLowerCase() !== CATALOG.toLowerCase() || code.includes('technique_workbench') || code.includes('DOJO_PROPS')) return null;
      const out = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...DOJO_PROPS]');
      if (out === code) throw new Error('the prop catalog has changed shape: teach the gallery where to add DOJO_PROPS');
      return `import { DOJO_PROPS } from '/src/voxel/dojo/props.ts';\n${out}`;
    },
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
  const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const sheets = await page.evaluate(() => window.__gallery.sheets);
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate((n) => window.__gallery.sheet(n), name);
    const file = path.join(OUT, `dojo-gallery-${name}.png`);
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
