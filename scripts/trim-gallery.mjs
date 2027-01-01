/**
 * Renders the wall-trim pack (windows, signs, eaves brackets, banners, railings, festival decor) with
 * the game's own sky, lights and post-processing.
 *
 *   node scripts/trim-gallery.mjs                  # every sheet, two browsers at a time
 *   node scripts/trim-gallery.mjs facade tints     # only these sheets (or piece ids)
 *   node scripts/trim-gallery.mjs details          # one six-view sheet per piece
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   trim-gallery-pieces-day.png     all 14 pieces close up, and the windows' wide size, in daylight
 *   trim-gallery-pieces-night.png   the same by lantern light
 *   trim-gallery-facade.png         a teahouse front before and after dressing, day and night
 *   trim-gallery-facade-close.png   the dressed front from the street
 *   trim-gallery-scale.png          every piece beside the 1.8-voxel cultivator, at one scale
 *   trim-gallery-tints.png          the dressed front, and key pieces, in the four regional tints
 *   trim-gallery-detail-<id>.png    one piece from all sides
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

const VIRTUAL = 'virtual:trim-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { EntityRig, applyPose, createEntityMaterial, getEntity } from '/src/voxel/entities/index.ts';
import { DoorRig, getDoor } from '/src/voxel/gear/index.ts';
import { TRIMS, TRIM_TINTS, TINTS, TrimRig, allTrim, getTrim } from '/src/voxel/trim/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, WALL_Z = MID;
const B = { DIRT: 3, GRASS: 2, STONE: 4, COBBLE: 5, TILE: 7, PLASTER: 8, WARM: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, SLATE: 13, RIDGE: 14, GOLD: 15, PAPER: 16, LANTERN: 17, IRON: 37, ROCK: 41, ROCK_DARK: 42 };

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(1);
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 900);
const world = new VoxelWorld(SIZE, 64, SIZE);
const materials = createChunkMaterials();
const chunks = new ChunkRenderer(world, materials);
scene.add(chunks.group);
const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
const material = createEntityMaterial(materials.uniforms);
const cast = new THREE.Group();
scene.add(cast);

// ---------------------------------------------------------------------------- stage

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';
function onStage(name, build) {
  if (stage === name) return;
  stage = name;
  world.restore(meadow);
  build();
  env.lanterns.rescan();
  chunks.flush();
}
const lamp = (x, z, h = 2) => { world.fill(x, FLOOR, z, x, FLOOR + h - 1, z, B.TIMBER); world.setBlock(x, FLOOR + h, z, B.LANTERN); };

/** A plain wall to hang things on, in the material each piece belongs on, with lamps out of shot. */
const WALLS = { window_timber_shutter: B.WARM, window_iron_barred: B.COBBLE, sign_forge_anvil: B.COBBLE, sign_hall_plaque: B.LACQUER, eaves_dougong_bracket: B.PLASTER };
function wall(id, night, front = WALL_Z) {
  const block = WALLS[id] ?? B.PLASTER;
  onStage('wall-' + block + (night ? '-night' : ''), () => {
    world.fill(MID - 14, GROUND, MID - 6, MID + 14, GROUND, MID + 12, B.TILE);
    world.fill(MID - 7, FLOOR, WALL_Z, MID + 7, FLOOR + 6, WALL_Z, block);
    world.fill(MID - 8, FLOOR + 7, WALL_Z - 1, MID + 8, FLOOR + 7, WALL_Z, B.SLATE);
    for (const x of [MID - 7, MID + 7]) world.fill(x, FLOOR, WALL_Z, x, FLOOR + 6, WALL_Z, B.TIMBER);
    if (night) for (const x of [MID - 6, MID + 6]) lamp(x, WALL_Z + 4);
  });
}
/** What a piece needs around it: a roof edge over the bracket, a floor under the rail. */
const HANG_Y = { stone_balustrade_rail: 0, eaves_dougong_bracket: 6 };

// ---------------------------------------------------------------------------- cast

const clear = () => cast.clear();
function hang(piece, x, y, z, facing = 'S', time = 1.1) {
  const rig = new TrimRig(piece, { material }).attach({ x, y, z }, facing);
  rig.update(time);
  cast.add(rig.root);
  return rig;
}
function figure(x, z, yaw, t = 1.3) {
  const rig = new EntityRig(getEntity('cultivator'), { material });
  rig.root.position.set(x, FLOOR, z);
  rig.root.rotation.y = yaw;
  applyPose(rig, t, 'idle');
  cast.add(rig.root);
  return rig;
}
function doorAt(x, y, z, size = '3x4', rot = 0) {
  const rig = new DoorRig(getDoor('lacquer_pavilion_door', size), { material }).place({ x, y, z, rot });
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

// ---------------------------------------------------------------------------- camera

const view = { w: 0, h: 0 };
function resize(w, h) {
  if (view.w === w && view.h === h) return;
  view.w = w; view.h = h;
  renderer.setSize(w, h);
  env.resize(w, h);
  camera.aspect = w / h;
}
function shoot(eye, target, night, fov = 30) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  for (let i = 0; i < 4; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

/** Closest view from a direction that keeps every point in frame. */
function frame(points, azimuth, elevation, night, margin = 1.1, fov = 30) {
  const dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (view.w / view.h);
  const target = new THREE.Box3().setFromPoints(points).getCenter(new THREE.Vector3()), v = new THREE.Vector3();
  let dist = 0;
  // Centre on what the lens sees, then back off until it fits; two rounds settle the perspective.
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

/** Lay out captioned tiles; each draws itself in turn at the size it is shown at. */
function sheet(columns, tileW, tileH, tiles) {
  const cap = 34, c = document.createElement('canvas');
  c.width = columns * tileW;
  c.height = Math.ceil(tiles.length / columns) * (tileH + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  resize(tileW, tileH);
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

// ---------------------------------------------------------------------------- the teahouse

/**
 * A two-storey teahouse front, 17 wide. \`plain\` is what blocks alone can do: flat screens, a flat
 * lintel, a bare parapet. Dressed, the walls are the same and every ornament is a piece of trim.
 */
const X0 = MID - 8, X1 = MID + 8, UP = FLOOR + 7, TOP = UP + 6;
const WALL_SETS = {
  festival_crimson: { wall: B.PLASTER, post: B.LACQUER, foot: B.STONE, roof: B.SLATE, tip: B.GOLD },
  imperial_gold: { wall: B.WARM, post: B.TIMBER, foot: B.TILE, roof: B.RIDGE, tip: B.GOLD },
  emerald_jade: { wall: B.PLASTER, post: B.TIMBER, foot: B.STONE, roof: B.SLATE, tip: B.GOLD },
  redstone_slate: { wall: B.ROCK, post: B.ROCK_DARK, foot: B.COBBLE, roof: B.SLATE, tip: B.IRON },
};
function teahouse(dressed, night, tint = 'festival_crimson') {
  const m = WALL_SETS[tint], z = WALL_Z;
  onStage('teahouse-' + dressed + night + tint, () => {
    world.fill(MID - 16, GROUND, z + 1, MID + 16, GROUND, z + 16, B.TILE);
    world.fill(X0, GROUND, z - 8, X1, GROUND, z, B.PLANK);
    for (const [a, c] of [[X0, X0], [X1, X1]]) world.fill(a, FLOOR, z - 8, c, TOP - 1, z, m.wall);
    world.fill(X0, FLOOR, z, X1, TOP - 1, z, m.wall);
    world.fill(X0, FLOOR, z - 8, X1, TOP - 1, z - 8, m.wall);
    world.fill(X0, FLOOR, z, X1, FLOOR, z, m.foot);
    for (const x of [X0, MID - 3, MID + 3, X1]) world.fill(x, FLOOR, z, x, TOP - 1, z, m.post);
    for (const y of [UP - 1, TOP - 1]) world.fill(X0, y, z, X1, y, z, m.post);
    // Balcony slab, or a pent roof's worth of it, over the ground floor.
    world.fill(X0, UP - 1, z + 1, X1, UP - 1, z + 2, B.PLANK);
    // Roof: three shrinking courses with a deep eave.
    for (let i = 0; i < 4; i++) world.fill(X0 - 2 + i, TOP + i, z - 10 + i, X1 + 2 - i, TOP + i, z + 3 - i, m.roof);
    world.fill(X0 - 1, TOP + 4, z - 4, X1 + 1, TOP + 4, z - 3, B.RIDGE);
    for (const x of [X0 - 2, X1 + 2]) { world.setBlock(x, TOP + 1, z + 3, m.roof); world.setBlock(x, TOP + 2, z + 3, m.tip); }
    world.fill(MID - 1, FLOOR, z, MID + 1, FLOOR + 3, z, 0);
    // A lamp-lit room behind the door.
    world.setBlock(MID, FLOOR + 3, z - 4, B.LANTERN);
    if (!dressed) {
      for (const x of [MID - 7, MID + 5]) world.fill(x, FLOOR + 1, z, x + 2, FLOOR + 2, z, B.PAPER);
      for (const x of [MID - 7, MID + 5]) world.fill(x, UP + 1, z, x + 2, UP + 2, z, B.PAPER);
      world.fill(MID - 1, UP + 1, z, MID + 1, UP + 2, z, B.PAPER);
      world.fill(X0, UP, z + 2, X1, UP, z + 2, B.PLANK);
    }
    for (const x of [MID - 11, MID + 11]) lamp(x, z + 6);
  });
  clear();
  doorAt(MID - 1, FLOOR, z);
  if (!dressed) return;
  const t = { tint }, put = (id, x, y, size, dz = 0, accent) => hang(getTrim(id, { ...t, size, accent }), x, y, z + dz, 'S', 0.9 + x * 0.13);
  // Ground floor.
  for (const x of [MID - 7, MID + 4.5]) put('window_lacquer_lattice', x + 0.25, FLOOR + 1.5, '3x2');
  for (const x of [MID - 6.5, MID + 5]) { put('festival_flower_box', x + 0.25, FLOOR + 0.5); }
  put('sign_inn_gourd', MID - 3, FLOOR + 2.6);
  put('sign_hall_plaque', MID - 1, FLOOR + 4.2);
  put('wall_scroll_banner', MID + 3, FLOOR + 1.2);
  // Balcony edge and the floor above it.
  for (let x = X0; x < X1 - 1; x += 2) put('stone_balustrade_rail', x + 0.5, UP, undefined, 1.5);
  put('window_circular_moon', MID - 1, UP + 1.6, '3x2');
  for (const x of [MID - 6.5, MID + 4.5]) put('window_lacquer_lattice', x + 0.5, UP + 1.6, '2x2');
  put('festival_arch_pennants', MID - 1.5, UP + 3.3);
  // Brackets under the eaves and under the balcony's lip.
  for (const x of [X0, MID - 5, MID - 3, MID, MID + 3, MID + 5, X1]) put('eaves_dougong_bracket', x, TOP - 1);
  // Festival: garlands along the balcony edge, pennants over the door.
  for (const x of [MID - 8, MID - 4, MID, MID + 4]) put('festival_lantern_garland', x + 0.5, UP - 2, undefined, 2);
}
const FRONT = { eye: [MID + 1.5, FLOOR + 5.6, WALL_Z + 32], at: [MID, FLOOR + 7.3, WALL_Z] };
const facade = (dressed, night, tint, view = FRONT, fov = 37) => () => {
  teahouse(dressed, night, tint);
  figure(MID + 5.2, WALL_Z + 5.5, 0.5);
  return shoot(new THREE.Vector3(...view.eye), new THREE.Vector3(...view.at), night, fov);
};

// ---------------------------------------------------------------------------- sheets

const ALL = allTrim();
const trisOf = (piece) => new TrimRig(piece, { material }).triangles;
/** Hang one piece alone on its wall. */
function alone(piece, night, lift = piece.span.h > 2 ? 1.5 : 2) {
  wall(piece.id, night);
  clear();
  const x = MID - Math.floor(piece.span.w / 2), y = FLOOR + (HANG_Y[piece.id] ?? lift);
  hang(piece, x, y, WALL_Z);
  return pointsOf(cast);
}
const ANGLE = { sign_inn_gourd: 0.75, sign_forge_anvil: 0.95, sign_apothecary_leaf: 0.45, eaves_dougong_bracket: 0.6, window_timber_shutter: 0.3 };
const LIFT = { eaves_dougong_bracket: -0.3, stone_balustrade_rail: 0.25, festival_flower_box: 0.3 };
const caption = (p) => p.name + ' ' + p.key.split(':')[1] + '  ·  ' + trisOf(p) + ' triangles';
const pieces = (night) => sheet(6, 640, 560, ALL.map((p) => ({
  caption: caption(p),
  draw: () => frame(alone(p, night), (night ? -1 : 1) * (ANGLE[p.id] ?? 0.38), LIFT[p.id] ?? 0.08, night, 1.12),
})));

/** Every piece at the same camera distance, a cultivator in front of the wall beside it. */
const scaled = (p) => () => {
  alone(p, false, p.span.h > 2 ? 0.9 : 1.6);
  if (p.id === 'eaves_dougong_bracket') { clear(); hang(p, MID, FLOOR + 2.5, WALL_Z); }
  const wide = p.span.w > 2;
  figure(MID + (wide ? 2.5 : 1.9), WALL_Z + 1.9, Math.PI - 0.15);
  const at = new THREE.Vector3(MID + (wide ? 0.5 : 0.7), FLOOR + 1.95, WALL_Z + 1);
  return shoot(at.clone().addScaledVector(dirOf(p.category === 'sign' && !wide ? 0.75 : 0.25, 0.06), 9.6), at, false, 30);
};

const STREET = { eye: [MID - 8.5, FLOOR + 1.9, WALL_Z + 11.5], at: [MID - 1, FLOOR + 4.1, WALL_Z] };
const SHOPS = { eye: [MID - 0.4, FLOOR + 2.4, WALL_Z + 9], at: [MID - 2.6, FLOOR + 2.9, WALL_Z] };
const BALCONY = { eye: [MID + 6.5, UP + 2.2, WALL_Z + 11], at: [MID + 1.2, UP + 2, WALL_Z] };
const TINTED = ['window_lacquer_lattice', 'window_circular_moon', 'sign_inn_gourd', 'wall_scroll_banner', 'stone_balustrade_rail', 'festival_lantern_garland'];

const SHEETS = {
  'pieces-day': () => pieces(false),
  'pieces-night': () => pieces(true),
  facade: () => sheet(2, 1500, 1040, [
    { caption: 'BEFORE  ·  blocks alone, with the Lacquer Pavilion Door', draw: facade(false, false) },
    { caption: 'AFTER  ·  the same building, dressed with the trim pack', draw: facade(true, false) },
    { caption: 'BEFORE, by night', draw: facade(false, true) },
    { caption: 'AFTER, by night', draw: facade(true, true) },
  ]),
  'facade-close': () => sheet(2, 1500, 1040, [
    { caption: 'From the street', draw: facade(true, false, undefined, STREET, 42) },
    { caption: 'Lattice window, flower box, gourd sign, garlands and the Lacquer Pavilion Door', draw: facade(true, false, undefined, SHOPS, 44) },
    { caption: 'Balcony, moon window and eaves brackets', draw: facade(true, false, undefined, BALCONY, 40) },
    { caption: 'From the street, by night', draw: facade(true, true, undefined, STREET, 42) },
  ]),
  scale: () => sheet(5, 640, 600, TRIMS.map((t) => { const p = getTrim(t.id); return { caption: p.name + ' beside the 1.8 cultivator', draw: scaled(p) }; })),
  tints: () => sheet(4, 800, 620, [
    ...TRIM_TINTS.map((tint) => ({ caption: TINTS[tint].name, draw: facade(true, false, tint) })),
    ...TINTED.flatMap((id) => TRIM_TINTS.map((tint) => ({ caption: getTrim(id).name + ', ' + TINTS[tint].name, draw: () => frame(alone(getTrim(id, { tint }), false), 0.32, 0.06, false, 1.12) }))),
  ]),
};

const VIEWS = [['front', 0, 0.02, false], ['three-quarter', 0.65, 0.22, false], ['side', 1.35, 0.04, false], ['from below', -0.5, -0.45, false], ['from above', -0.35, 0.8, false], ['night', -0.45, 0.1, true]];
const detail = (id) => sheet(3, 1000, 820, VIEWS.map(([name, az, el, night]) => ({ caption: id + ', ' + name, draw: () => frame(alone(getTrim(id), night), az, el, night) })));

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: ALL.map((p) => p.key),
  details: ALL.map((p) => p.key),
  counts: ALL.map((p) => [p.key, trisOf(p), p.budget]),
  draw: (name) => (SHEETS[name] ? SHEETS[name]() : detail(name)),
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
    name: 'trim-gallery',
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

let failed = false;
const browsers = [];
/** A page of its own browser: software rendering in one does not wait for the other. */
async function open() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1000, height: 820 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 30000 });
  return page;
}
try {
  const first = await open();
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, details, counts } = await first.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, details: __gallery.details, counts: __gallery.counts }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const queue = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? details : [name])) : [...sheets];
  const work = async (page) => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const t0 = Date.now(), url = await page.evaluate((n) => __gallery.draw(n), name);
      const file = path.join(OUT, `trim-gallery-${sheets.includes(name) ? name : `detail-${name.replace(':', '-')}`}.png`);
      await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
  };
  await Promise.all([work(first), ...(queue.length > 1 ? [open().then(work)] : [])]);
  for (const [id, n, budget] of counts) if (n > budget) console.log(`over budget: ${id} ${n} / ${budget}`);
  console.log(`${counts.length} models, ${Math.min(...counts.map((c) => c[1]))}-${Math.max(...counts.map((c) => c[1]))} triangles each`);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
