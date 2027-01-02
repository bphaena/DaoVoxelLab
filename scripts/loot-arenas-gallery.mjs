/**
 * Renders the loot and shop props and the two boss arenas with the game's own mesher, sky, lights and bloom.
 *
 *   node scripts/loot-arenas-gallery.mjs                      # every sheet
 *   node scripts/loot-arenas-gallery.mjs props-scale          # only this one (sheet names or prop ids)
 *
 * Writes tmp/loot-arenas-<sheet>.png (needs Playwright + Chromium):
 *   props-golden-hour, props-night-lantern   every prop in every state
 *   props-back                               the same from behind
 *   props-scale                              each beside the 1.8-voxel cultivator
 *   arenas-golden-hour, arenas-night-lantern both arenas from outside
 *   arenas-cutaway                           sliced through the middle, and straight down
 *   arenas-scale                             at eye level, with the cultivator on the floor
 *   arenas-palettes                          both in other regions' materials
 *   <prop id>                                one prop from six sides (on request only)
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page. The
 * pack's props join the catalog only in that page, by a transform; no file of the game changes.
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

const VIRTUAL = 'virtual:loot-arenas-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer, propBounds, propGeometry } from '/src/voxel/props/index.ts';
import { applyPose, buildEntity, createEntityMaterial } from '/src/voxel/entities/index.ts';
import { LOOT_PROPS, arenaGlow, arenaOriginY, arenaProps, getArena, lootProp, stampArena } from '/src/voxel/lootArenas/index.ts';

const SIZE = 160, GROUND = 12, FLOOR = GROUND + 1, MID = 80;
const B = { GRASS: 2, DIRT: 3, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, LANTERN: 17, TRUNK: 21, NEEDLES: 22 };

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
const props = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 300 });
scene.add(props.group);
const hero = buildEntity('cultivator', { material: createEntityMaterial(materials.uniforms) });
applyPose(hero, 0.4, 'idle');
scene.add(hero.root);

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
  props.update(0.016, eye);
  chunks.flush();
  env.render();
  return renderer.domElement;
}

/** Captioned tiles in rows; each tile draws itself when its turn comes. */
function sheet(columns, w, h, tiles) {
  const cap = 38, rows = Math.ceil(tiles.length / columns), c = document.createElement('canvas');
  c.width = columns * w;
  c.height = rows * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  tiles.forEach((t, i) => {
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(t.draw(w, h), x, y, w, h);
    g.fillStyle = '#ecd9ab';
    g.font = '21px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 14, y + h + cap / 2, w - 28);
  });
  return c.toDataURL('image/png');
}

// ---------------------------------------------------------------------------- props

/** A paved terrace with lantern posts just out of frame. */
function terrace() {
  far = false;
  if (stage === 'terrace') return;
  stage = 'terrace';
  world.restore(meadow);
  world.fill(MID - 7, GROUND, MID - 7, MID + 7, GROUND, MID + 7, B.TILE);
  for (const [x, z] of [[MID - 5, MID + 3], [MID + 5, MID + 2], [MID + 1, MID - 6]]) {
    world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

const STATES = LOOT_PROPS.flatMap((p) => [undefined, ...Object.keys(p.variants ?? {})].map((variant) => ({ def: p, variant })));
const label = ({ def, variant }) => def.name + (variant ? ' (' + variant + ')' : '') + '  ·  ' + def.id;
const dirOf = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

/** One prop alone on the terrace, as large as the frame allows. */
function solo(s, az, el, night) {
  return (w, h) => {
    terrace();
    hero.root.visible = false;
    const { w: fw, d: fd } = s.def.footprintVoxels;
    const p = { propId: s.def.id, variant: s.variant, x: MID - fw / 2, y: FLOOR, z: MID - fd / 2, rot: 0 };
    props.setProps([p]);
    const { min, max } = propBounds(s.def, p), target = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
    const dir = dirOf(az, el), right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az)), up = new THREE.Vector3().crossVectors(dir, right);
    const tv = Math.tan(15 * Math.PI / 180), th = tv * w / h;
    let dist = 0;
    for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
      const v = new THREE.Vector3(x, y, z).sub(target);
      dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
    }
    return shoot(w, h, target.clone().addScaledVector(dir, dist * 1.12), target, night, 30);
  };
}

/** Prop and cultivator side by side, every tile at one scale. */
function beside(s, night) {
  return (w, h) => {
    terrace();
    const { w: fw, d: fd } = s.def.footprintVoxels, total = fw + 1.4;
    props.setProps([{ propId: s.def.id, variant: s.variant, x: MID - total / 2, y: FLOOR, z: MID - fd / 2, rot: 0 }]);
    hero.root.visible = true;
    hero.root.position.set(MID + total / 2 - 0.45, FLOOR, MID);
    hero.root.rotation.y = Math.PI - 0.3;
    const look = new THREE.Vector3(MID, FLOOR + 1.1, MID);
    return shoot(w, h, look.clone().addScaledVector(dirOf(-0.3, 0.24), 9.6), look, night, 30);
  };
}

const propSheet = (az, el, night) => sheet(5, 640, 520, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s), draw: solo(s, az, el, night) })));

// ---------------------------------------------------------------------------- arenas

const hash = (x, z, s) => { const v = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return v - Math.floor(v); };
function pines() {
  for (let i = 0; i < 240; i++) {
    const x = Math.floor(5 + hash(i, 1, 1) * (SIZE - 10)), z = Math.floor(5 + hash(i, 2, 1) * (SIZE - 10)), r = Math.hypot(x - MID, z - MID);
    // None near the plot, none in front of a camera.
    if (r < 42 || (z > MID + 14 && Math.abs(x - MID) < 62) || world.getBlock(x, FLOOR, z) !== 0) continue;
    const h = 8 + Math.floor(hash(i, 3, 1) * 7);
    world.fill(x, FLOOR, z, x, FLOOR + h - 2, z, B.TRUNK);
    for (let y = 3; y <= h; y++) {
      const q = ((h - y) / h) * 3.6 * (y % 2 ? 1 : 0.7) + 0.5;
      for (let dz = -4; dz <= 4; dz++) for (let dx = -4; dx <= 4; dx++) if (Math.hypot(dx, dz) <= q && world.getBlock(x + dx, FLOOR + y - 1, z + dz) === 0) world.setBlock(x + dx, FLOOR + y - 1, z + dz, B.NEEDLES);
    }
  }
}

let O = null, D = null;
function setArena(id, palette, slice) {
  far = true;
  const key = [id, palette, slice].join();
  if (stage === key) return;
  stage = key;
  const a = getArena(id);
  D = a.dims;
  world.restore(meadow);
  O = { x: MID - (D.x >> 1), y: arenaOriginY(a, FLOOR), z: MID - (D.z >> 1) };
  stampArena(world, a, O, 0, palette);
  pines();
  if (slice) for (let z = O.z + slice; z < SIZE; z++) for (let y = 1; y < 64; y++) for (let x = 0; x < SIZE; x++) world.setBlock(x, y, z, 0);
  props.setProps(arenaProps(a, O, 0).filter((p) => !slice || p.z < O.z + slice));
  env.lanterns.rescan();
  chunks.flush();
}

/** eye, look, who: local points of the arena; who stands on a feet cell, turned by degrees. */
const arenaTile = (caption, id, { eye, look, who = null, night = false, fov = 40, palette, slice }) => ({
  caption,
  draw(w, h) {
    setArena(id, palette, slice);
    const at = (p) => new THREE.Vector3(O.x + p[0] + 0.5, O.y + p[1], O.z + p[2] + 0.5);
    hero.root.visible = !!who;
    if (who) { hero.root.position.copy(at(who)); hero.root.rotation.y = who[3] * Math.PI / 180; }
    return shoot(w, h, at(eye), at(look), night, fov);
  },
});
const PEACH = 'spirit_peach_ridge_clearing', ECLIPSE = 'sunken_eclipse_sanctum';
const VIEWS = {
  [PEACH]: [[[6, 40, 96], [29, 5, 27]], [[74, 46, 72], [29, 5, 28]]],
  [ECLIPSE]: [[[5, 40, 92], [28, 5, 26]], [[72, 46, 70], [28, 5, 27]]],
};
const NAME = { [PEACH]: 'Spirit-Peach Ridge Clearing', [ECLIPSE]: 'Sunken Eclipse Sanctum' };
const outside = (night) => sheet(2, 1500, 1050, [PEACH, ECLIPSE].flatMap((id) => VIEWS[id].map(([eye, look], i) => arenaTile(NAME[id] + (i ? ', from the south-east' : ', from the south-west'), id, { eye, look, night }))));

const SHEETS = {
  'props-golden-hour': () => propSheet(-0.5, 0.42, false),
  'props-night-lantern': () => propSheet(-0.5, 0.42, true),
  'props-back': () => propSheet(2.6, 0.42, false),
  'props-scale': () => sheet(5, 640, 520, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s), draw: beside(s, false) }))),
  'arenas-golden-hour': () => outside(false),
  'arenas-night-lantern': () => outside(true),
  'arenas-cutaway': () => sheet(2, 1500, 1050, [PEACH, ECLIPSE].flatMap((id) => [
    arenaTile(NAME[id] + ', sliced through the middle', id, { eye: [14, 26, 82], look: [29, 7, 20], slice: 29 }),
    arenaTile(NAME[id] + ', straight down', id, { eye: [29, 96, 31], look: [29, 0, 28.5], fov: 42 }),
  ])),
  'arenas-scale': () => sheet(2, 1500, 1000, [
    arenaTile('Through the peach gate', PEACH, { eye: [30, 3.4, 61], look: [29, 6, 30], who: [28, 1, 55, 0], fov: 62 }),
    arenaTile('On the meadow, the den and the eldest tree ahead', PEACH, { eye: [33, 3.6, 41], look: [28, 7, 8], who: [30, 1, 34, 0], fov: 66 }),
    arenaTile('The den', PEACH, { eye: [31.5, 3.4, 16], look: [28.6, 3.4, 4], who: [27, 1, 9, 0], fov: 60 }),
    arenaTile('From a pillar', PEACH, { eye: [52.5, 19, 9], look: [30, 3, 31], who: [47, 14, 15, 130], fov: 62 }),
    arenaTile('Through the sanctum gate', ECLIPSE, { eye: [29, 7.4, 61], look: [28, 7, 20], who: [27, 4, 54, 0], fov: 62 }),
    arenaTile('On the court, the black sun ahead', ECLIPSE, { eye: [32, 3.6, 40], look: [27, 9, 4], who: [29, 1, 33, 0], fov: 66 }),
    arenaTile('The altar', ECLIPSE, { eye: [32, 7.4, 15.5], look: [27.6, 7.4, 3], who: [30, 5, 8, 0], fov: 62 }),
    arenaTile('The court by night', ECLIPSE, { eye: [14, 7, 42], look: [32, 6, 12], who: [22, 1, 32, -30], fov: 66, night: true }),
  ]),
  'arenas-palettes': () => sheet(2, 1100, 780, [[PEACH, 'frost_stone'], [PEACH, 'redstone_slate'], [ECLIPSE, 'crimson_sect'], [ECLIPSE, 'ancient_ruin']].map(([id, palette]) => arenaTile(NAME[id] + ', ' + palette, id, { eye: VIEWS[id][0][0], look: VIEWS[id][0][1], palette }))),
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: LOOT_PROPS.map((p) => p.id),
  triangles: STATES.map((s) => [s.def.id + (s.variant ? ':' + s.variant : ''), propGeometry(s.def, s.variant).index.count / 3]),
  glow: [PEACH, ECLIPSE].map((id) => [id, arenaGlow(getArena(id))]),
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 800, 640, STATES.filter((s) => s.def.id === id).flatMap((s) => [
    ['front', 0, 0.16, false], ['three-quarter', -0.5, 0.42, false], ['from the right', 0.75, 0.3, false], ['from above', -0.25, 1.0, false], ['back', 2.6, 0.35, false], ['night', -0.5, 0.3, true],
  ].map(([name, az, el, night]) => ({ caption: label(s) + ', ' + name, draw: solo(s, az, el, night) })))),
};
`;

// ============================================================================ driver

/** Same file whatever the slashes, the drive letter's case or a query string make of its path. */
const sameFile = (id, file) => path.resolve(id.split('?')[0]).replaceAll('\\', '/').toLowerCase() === file.replaceAll('\\', '/').toLowerCase();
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
    name: 'loot-arenas-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    // The renderer looks props up in the town catalog: add this pack's to it, in this page only.
    transform(code, id) {
      if (id.startsWith('\0') || !sameFile(id, CATALOG)) return null;
      const joined = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...TREASURE_PROPS, ...SHOPWARE_PROPS]');
      if (joined === code) throw new Error('the prop catalog changed shape: the pack could not be added to it');
      return `import { TREASURE_PROPS } from '/src/voxel/lootArenas/treasure.ts';\nimport { SHOPWARE_PROPS } from '/src/voxel/lootArenas/shopware.ts';\n${joined}`;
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
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
  page.setDefaultTimeout(900000);
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404/.test(m.text())) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, triangles, glow } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, triangles: __gallery.triangles, glow: __gallery.glow }));
  for (const name of ONLY) if (!sheets.includes(name) && !ids.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${[...sheets, ...ids].join(', ')}`);
  for (const name of ONLY.length ? ONLY : sheets) {
    const t0 = Date.now();
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, sheets.includes(name)]);
    const file = path.join(OUT, `loot-arenas-${name}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log('triangles:', triangles.map(([id, n]) => `${id} ${n}`).join(', '));
  console.log('haloed blocks:', glow.map(([id, n]) => `${id} ${n}`).join(', '));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
