/**
 * Renders the micro-voxel props with the game's own sky, lights, chunk mesher and post-processing.
 *
 *   node scripts/prop-gallery.mjs                       # every sheet
 *   node scripts/prop-gallery.mjs scale-comparison      # only this one (sheet names or prop ids)
 *   node scripts/prop-gallery.mjs details               # one four-view sheet per prop
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   prop-gallery-golden-hour.png       all props in the evening sun
 *   prop-gallery-night-lantern.png     the same views at night
 *   prop-gallery-scale-comparison.png  every prop beside a 1.8-voxel cultivator, all at one scale
 *   prop-gallery-scale-room.png        a furnished hall by day and by night
 *   prop-gallery-shatter.png           a rocket going off in that hall, frame by frame
 *   prop-gallery-detail-<id>.png       one prop: front, three-quarter, back, night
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

const VIRTUAL = 'virtual:prop-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PROPS, getProp, PropRenderer, MicroDebrisPool, hangingY, propBounds, propGeometry } from '/src/voxel/props/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1200, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, STONE: 4, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, PAPER: 16, LANTERN: 17 };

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
const props = new PropRenderer({ uniforms: materials.uniforms });
const debris = new MicroDebrisPool((x, y, z) => world.isSolidAt(x, y, z));
scene.add(props.group, debris.mesh);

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

// ---------------------------------------------------------------------------- stages

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = '';

/** A paved garden terrace in the open. */
function terrace() {
  if (stage === 'terrace') return;
  stage = 'terrace';
  world.restore(meadow);
  world.fill(MID - 7, GROUND, MID - 7, MID + 7, GROUND, MID + 7, B.TILE);
  // Lantern posts just out of frame, as on any street in the town.
  for (const [x, z] of [[MID - 5, MID + 3], [MID + 5, MID + 2], [MID + 1, MID - 6]]) {
    world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

const HALL = { x0: MID - 11, z0: MID - 7, x1: MID + 11, z1: MID + 7, h: 6 };
/** A plaster hall with a plank floor, open to the south and to the sky. */
function hall() {
  if (stage === 'hall') return;
  stage = 'hall';
  world.restore(meadow);
  const { x0, z0, x1, z1, h } = HALL;
  world.fill(x0, GROUND, z0, x1, GROUND, z1, B.PLANK);
  world.fill(x0, FLOOR, z0, x1, FLOOR + h, z0, B.PLASTER);
  world.fill(x0, FLOOR, z0, x0, FLOOR + h, z1 - 5, B.PLASTER);
  world.fill(x1, FLOOR, z0, x1, FLOOR + h, z1 - 5, B.PLASTER);
  for (let x = x0; x <= x1; x += 11) world.fill(x, FLOOR, z0, x, FLOOR + h, z0, B.LACQUER);
  world.fill(x0, FLOOR + h, z0, x1, FLOOR + h, z0, B.TIMBER);
  // A beam to hang the lanterns from.
  world.fill(x0, FLOOR + h, z0 + 4, x1, FLOOR + h, z0 + 4, B.TIMBER);
  // Lantern posts at the open front corners.
  for (const x of [x0, x1]) {
    world.fill(x, FLOOR, z1, x, FLOOR + 1, z1, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z1, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, fov = 30, settle = true) {
  camera.fov = fov;
  camera.updateProjectionMatrix();
  env.setNight(night, true);
  env.setCave(0);
  env.setDebugCamera(eye, target);
  env.finishTransition();
  if (settle) for (let i = 0; i < 6; i++) env.update(0.05);
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

/** Closest view from a direction that keeps the whole box in frame. */
function frame(min, max, azimuth, elevation, night, margin = 1.12, fov = 30) {
  const target = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const dir = dirOf(azimuth, elevation);
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const v = new THREE.Vector3(x, y, z).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.addScaledVector(dir, dist * margin), new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2), night, fov);
}

/** Put one prop in the middle of the stage; hanging ones float at lantern height. */
function solo(id, variant) {
  const def = getProp(id), { w, d } = def.footprintVoxels;
  const at = (dx, v) => ({ propId: id, variant: v, x: MID - w / 2 + dx, y: def.mount === 'ceiling' ? FLOOR + 0.5 : FLOOR, z: MID - d / 2, rot: 0 });
  const p = at(0, variant), run = [p];
  // One panel of bars is not a cell: show it as a wall of three, the way it is built.
  if (id === 'iron_jail_bars_panel') run.push(at(-w, 'plain'), at(w, 'plain'));
  props.setProps(run);
  cultivator.visible = false;
  const b = propBounds(def, p);
  return { min: { ...b.min, x: b.min.x - w * (run.length - 1) / 2 }, max: { ...b.max, x: b.max.x + w * (run.length - 1) / 2 } };
}

/** The states worth a tile: every prop, plus its variants. */
const STATES = PROPS.flatMap((p) => [undefined, ...Object.keys(p.variants ?? {})].map((variant) => ({ def: p, variant })));
const label = ({ def, variant }) => def.name + (variant ? ' (' + variant + ')' : '');
const sizeOf = ({ def }) => def.dims.x + 'x' + def.dims.y + 'x' + def.dims.z;

/** Lay out captioned tiles; each tile draws itself when its turn comes. */
function sheet(columns, tileW, tiles) {
  const tileH = Math.round(tileW * TILE_H / TILE_W), cap = 34, rows = Math.ceil(tiles.length / columns);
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

const AZ = -0.5, EL = 0.42;
const overview = (night) => sheet(5, 600, STATES.map((s, i) => ({
  caption: (i + 1) + '. ' + label(s) + '  ·  ' + sizeOf(s),
  draw: () => { terrace(); const b = solo(s.def.id, s.variant); return frame(b.min, b.max, AZ, EL, night); },
})));

/** Prop and swordsman side by side on the hall floor, camera at a fixed distance. */
function beside(s) {
  hall();
  const b = solo(s.def.id, s.variant), w = b.max.x - b.min.x;
  const gap = 0.55, total = w + gap + 0.8, shift = MID - total / 2 - b.min.x;
  props.setProps(props.props.map((p) => ({ ...p, x: p.x + shift, z: HALL.z0 + 4, y: s.def.mount === 'ceiling' ? FLOOR + 1.2 : p.y })));
  cultivator.visible = true;
  cultivator.position.set(MID + total / 2 - 0.4, FLOOR, HALL.z0 + 4 + s.def.footprintVoxels.d / 2);
  const target = new THREE.Vector3(MID, FLOOR + 1.45, HALL.z0 + 5);
  return shoot(target.clone().addScaledVector(dirOf(-0.3, 0.26), 9.4), target, false);
}

/** A furnished hall: living quarters on the left, court in the middle, workshop on the right. */
function furnish() {
  hall();
  const at = (propId, x, z, rot = 0, extra = {}) => ({ propId, x: HALL.x0 + x, y: FLOOR, z: HALL.z0 + z, rot, ...extra });
  const lantern = (x) => ({ propId: 'hanging_paper_lantern', x: HALL.x0 + x, y: hangingY(getProp('hanging_paper_lantern'), FLOOR + HALL.h), z: HALL.z0 + 3.5, rot: 0 });
  const list = [
    // Bedroom, screened off from the court.
    at('wooden_wardrobe', 1, 1), at('carved_bed', 4.3, 1.1), at('bonsai_stand', 6.3, 1), at('privacy_screen', 8.3, 1, 1),
    at('tea_table_set', 4.4, 5.6), at('meditation_mat', 4.4, 9),
    // Along the west wall: wine and bread.
    at('wine_jar_rack', 1, 4.6, 3), at('bakery_bread_rack', 1, 9.4, 3),
    // Court.
    at('imperial_throne', 9.6, 1), at('magistrate_desk', 9.6, 5.6), at('treasury_chest', 14, 1.2, 0, { variant: 'open' }), at('tavern_banquet_table', 9, 10),
    // Library and workshop.
    at('scroll_bookshelf', 16.4, 1), at('weapon_rack', 21, 1.2, 1), at('alchemy_cauldron', 17, 3.4), at('spirit_crystal_cluster', 14.6, 4.6),
    at('blacksmith_anvil', 18.6, 6.6), at('training_dummy', 15.2, 7.8), at('steaming_hearth_pot', 18.6, 10.4), at('crate_and_barrel_stack', 14.4, 11),
    lantern(3.4), lantern(8.6), lantern(13.8), lantern(18.8),
  ];
  // Furniture must not grow into other furniture.
  const boxes = list.map((p) => [p.propId, propBounds(getProp(p.propId), p)]);
  boxes.forEach(([a, m], i) => boxes.slice(i + 1).forEach(([b, n]) => {
    if (['x', 'y', 'z'].every((k) => m.min[k] < n.max[k] && n.min[k] < m.max[k])) throw new Error(a + ' overlaps ' + b);
  }));
  props.setProps(list);
  cultivator.visible = true;
  cultivator.position.set(HALL.x0 + 8.3, FLOOR, HALL.z0 + 7.6);
}

function hallView(night, settle) {
  const target = new THREE.Vector3(MID, FLOOR + 0.6, MID - 0.4);
  return shoot(target.clone().addScaledVector(dirOf(-0.2, 0.68), 30), target, night, 36, settle);
}

const SHEETS = {
  'golden-hour': () => overview(false),
  'night-lantern': () => overview(true),
  'scale-comparison': () => sheet(5, 600, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s) + '  ·  ' + sizeOf(s), draw: () => beside(s) }))),
  'scale-room': () => sheet(1, 1800, [false, true].map((night) => ({ caption: night ? 'The hall by lantern light' : 'The hall at golden hour', draw: () => { furnish(); return hallView(night); } }))),
  shatter: () => {
    const shots = [0, 0.12, 0.45, 2.1];
    let t = 0;
    return sheet(2, 1000, shots.map((until, i) => ({
      caption: i === 0 ? 'Before the rocket' : until.toFixed(2) + ' s after the blast',
      draw: () => {
        if (i === 0) furnish();
        if (i === 1) debris.spawn(props.shatter({ x: HALL.x0 + 11.6, y: FLOOR + 1, z: HALL.z0 + 7.8 }, 3).debris);
        for (; t < until; t += 1 / 60) debris.update(1 / 60);
        return hallView(false, i === 0);
      },
    })));
  },
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: PROPS.map((p) => p.id),
  triangles: PROPS.map((p) => propGeometry(p).index.count / 3),
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 800, STATES.filter((s) => s.def.id === id).flatMap((s) => [
    ['front', 0, 0.16, false], ['three-quarter', AZ, EL, false], ['from the right', 0.75, 0.3, false], ['from above', -0.25, 1.0, false], ['back', AZ + Math.PI, 0.35, false], ['night', AZ, 0.3, true],
  ].map(([name, az, el, night]) => ({ caption: label(s) + ', ' + name, draw: () => { terrace(); const b = solo(id, s.variant); return frame(b.min, b.max, az, el, night); } })))),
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
    name: 'prop-gallery',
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
  page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 30000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, triangles } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, triangles: __gallery.triangles }));
  const known = [...sheets, 'details', ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY.flatMap((name) => (name === 'details' ? ids : [name])) : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `prop-gallery-${isSheet ? name : `detail-${name}`}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log(`${ids.length} props, ${Math.min(...triangles)}-${Math.max(...triangles)} triangles each, ${triangles.reduce((a, b) => a + b, 0)} in all`);
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
