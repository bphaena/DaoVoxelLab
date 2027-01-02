/**
 * Renders the library pack with the game's own sky, lights, mesher, props and post-processing.
 *
 *   node scripts/library-archive-gallery.mjs                    # every sheet
 *   node scripts/library-archive-gallery.mjs cutaway props-night # only these (sheet names or prop ids)
 *
 * Writes into tmp/ (needs Playwright + Chromium), each as library-archive-<name>.png:
 *   golden-hour     the archive from four sides in the evening sun
 *   night-lantern   the same by lantern light
 *   cutaway         roof lifted, mezzanine lifted, walls sliced away: furnished, with 1.8 cultivators
 *   interior        eye-level views: hall, vault, wings, mezzanine
 *   palettes        the archive in every PALETTE_THEMES look
 *   props-golden-hour / props-night / props-back   the ten props (and the empty pedestal)
 *   props-scale     every prop beside a 1.8 cultivator, all at one scale
 *   detail-<id>     one prop from six sides (only when asked for by id)
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves one virtual page. The
 * pack's props are added to the shared catalog by a Vite transform, so no catalog file is edited.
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

const VIRTUAL = 'virtual:library-archive-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { EMISSIVE } from '/src/voxel/blocks.ts';
import { PALETTE_THEMES } from '/src/voxel/prefabs/index.ts';
import { PropRenderer, propBounds, propGeometry, buildGrid } from '/src/voxel/props/index.ts';
import { LIBRARY_PROPS, getLibrary, getLibraryProp, stampLibrary } from '/src/voxel/libraryPack/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48, TILE_W = 1280, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, LANTERN: 17 };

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

// ---------------------------------------------------------------------------- cultivators

/** Blocky figure, exactly 1.8 units tall, feet at y = 0, facing +z. */
function makeCultivator(ROBE) {
  const g = new THREE.Group();
  const box = (color, w, h, d, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshLambertMaterial({ color }));
    m.position.set(x, y + h / 2, z);
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  };
  const TRIM = 0xf0e6cf, SKIN = 0xf0cfa8, HAIR = 0x1c1a22, GOLD = 0xe9b949;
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

const people = [0x3f66b8, 0x7a3fa0, 0x2f8f6a, 0xb8683a, 0x3f66b8, 0x8a8f98, 0x2f8f6a, 0x7a3fa0].map(makeCultivator);
people.forEach((p) => scene.add(p));
/** Stand figures on feet cells; the rest wait out of sight. */
function cast(list) {
  people.forEach((p, i) => {
    p.visible = i < list.length;
    if (!p.visible) return;
    const a = list[i];
    p.position.set(a.x + 0.5, a.y, a.z + 0.5);
    p.rotation.y = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 }[a.facing];
  });
}

// ---------------------------------------------------------------------------- stages

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
const bp = getLibrary(), ORIGIN = { x: Math.floor((SIZE - bp.dims.x) / 2), y: FLOOR, z: Math.floor((SIZE - bp.dims.z) / 2) };

/** The furnished archive. lift: remove everything from that local y up; slice: everything in front of that local z. */
function archive({ lift = 99, slice = 99, palette, staff = true } = {}) {
  world.restore(meadow);
  const lib = stampLibrary(world, ORIGIN, 0, palette);
  for (let y = FLOOR; y < 64; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    if (y >= FLOOR + lift || (y > FLOOR && z >= ORIGIN.z + slice)) world.setBlock(x, y, z, 0);
  }
  const kept = (y, z) => y < FLOOR + lift && z < ORIGIN.z + slice;
  props.setProps(lib.props.filter((p) => kept(p.y, p.z + 1)));
  const a = lib.anchors;
  cast(staff ? [a.librarianDesk, a.historianDesk, a.copyingCorner, a.readingSpots[0], a.readingSpots[3], a.entrance, a.observatory, a.royalVaultDoor].filter((p) => kept(p.y, p.z)) : []);
  env.lanterns.rescan();
  chunks.flush();
  return lib;
}

/** A paved terrace in the open, or a plaster hall with a plank floor. */
let stage = '';
function terrace(indoors) {
  const want = indoors ? 'hall' : 'terrace';
  if (stage === want) return;
  stage = want;
  world.restore(meadow);
  world.fill(MID - 9, GROUND, MID - 7, MID + 9, GROUND, MID + 7, indoors ? B.PLANK : B.TILE);
  if (indoors) {
    world.fill(MID - 9, FLOOR, MID - 4, MID + 9, FLOOR + 5, MID - 4, B.PLASTER);
    for (const x of [MID - 9, MID, MID + 9]) world.fill(x, FLOOR, MID - 4, x, FLOOR + 5, MID - 4, B.LACQUER);
    world.fill(MID - 9, FLOOR + 5, MID - 4, MID + 9, FLOOR + 5, MID - 4, B.TIMBER);
  } else for (const [x, z] of [[MID - 5, MID + 3], [MID + 5, MID + 2], [MID + 1, MID - 6]]) {
    world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- camera

function shoot(eye, target, night, fov) {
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

/** Closest view from a direction that keeps the whole box in frame. azimuth 0 = from the south, positive = from the east. */
function frame(min, max, azimuth, elevation, night, margin = 1.1, fov = 32) {
  const target = new THREE.Vector3((min.x + max.x) / 2, (min.y + max.y) / 2, (min.z + max.z) / 2);
  const dir = new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
  const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth)), up = new THREE.Vector3().crossVectors(dir, right);
  const tv = Math.tan((fov / 2) * Math.PI / 180), th = tv * (TILE_W / TILE_H);
  let dist = 0;
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) {
    const v = new THREE.Vector3(x, y, z).sub(target);
    dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv);
  }
  return shoot(target.clone().addScaledVector(dir, dist * margin), target, night, fov);
}
const around = (azimuth, elevation, night, top = bp.dims.y, margin = 1.03) => frame(ORIGIN2, { x: ORIGIN.x + bp.dims.x, y: FLOOR + top, z: ORIGIN.z + bp.dims.z }, azimuth, elevation, night, margin);
const ORIGIN2 = { x: ORIGIN.x, y: FLOOR, z: ORIGIN.z };
/** Eye-level view between two local points. */
const inside = (v, night, fov = 70) => shoot(new THREE.Vector3(ORIGIN.x + v[0], FLOOR + v[1], ORIGIN.z + v[2]), new THREE.Vector3(ORIGIN.x + v[3], FLOOR + v[4], ORIGIN.z + v[5]), night, fov);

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


// ---------------------------------------------------------------------------- props

const STATES = LIBRARY_PROPS.flatMap((p) => [undefined, ...Object.keys(p.variants ?? {})].map((variant) => ({ def: p, variant })));
const label = ({ def, variant }) => def.name + (variant ? ' (' + variant + ')' : '');
const sizeOf = ({ def, variant }) => { const d = variant ? def.variants[variant].dims : def.dims; return d.x + 'x' + d.y + 'x' + d.z; };
function solo(s, x = MID, z = MID) {
  const { w, d } = s.def.footprintVoxels, p = { propId: s.def.id, variant: s.variant, x: x - w / 2, y: FLOOR, z: z - d / 2, rot: 0 };
  props.setProps([p]);
  cast([]);
  return propBounds(s.def, p);
}
const overview = (night, az) => sheet(4, 720, STATES.map((s, i) => ({
  caption: (i + 1) + '. ' + label(s) + '  ·  ' + sizeOf(s),
  draw: () => { terrace(false); const b = solo(s); return frame(b.min, b.max, az, 0.42, night, 1.12); },
})));
/** Prop and cultivator side by side, camera at a fixed distance. */
function beside(s) {
  terrace(true);
  const w = s.def.dims.x / 4, total = w + 1.3;
  solo(s, MID - total / 2 + w / 2, MID);
  cast([{ x: MID + total / 2 - 0.9, y: FLOOR, z: MID - 0.5, facing: 'S' }]);
  const target = new THREE.Vector3(MID, FLOOR + 1.75, MID);
  return shoot(target.clone().add(new THREE.Vector3(-3, 3, 9.6)), target, false, 32);
}

// ---------------------------------------------------------------------------- sheets

const building = (fn) => () => { stage = ''; return fn(); };
const SIDES4 = [['front, from the south-east', 0.6, 0.3], ['front, straight on', 0, 0.14], ['back, from the north-west', 0.6 + Math.PI, 0.34], ['from above', -0.5, 0.85]];
const outside = (night) => sheet(2, 1280, SIDES4.map(([name, az, el], i) => ({ caption: 'Grand Imperial Archive  ·  35x23  ·  ' + name, draw: building(() => { if (i === 0) archive(); return around(az, el, night); }) })));
const CUTS = [
  ['ground floor, mezzanine lifted off', { lift: 7 }, 0.0, 1.0, 7], ['mezzanine, roof lifted off', { lift: 15 }, 0.0, 0.95, 15],
  ['sliced through the hall', { slice: 13 }, 0.18, 0.2, 33], ['sliced inside the vault', { slice: 8 }, 0.0, 0.16, 33],
];
const VIEWS = [
  ['the hall from the great door', [17.5, 2.7, 19.6, 17.5, 4.6, 8]], ['the foyer, stairs and counters', [17.5, 8.4, 18.6, 17.5, 1.6, 9]],
  ['the vault from its gate', [17.5, 2.7, 7.9, 17.5, 2.1, 1]], ['across the vault', [22.8, 3, 7.7, 14, 1.9, 1.4]], ['west wing: copying corner and alcoves', [9.4, 3, 14.4, 4.4, 2, 5]],
  ["east wing: the historian's desk", [25.4, 2.8, 12.6, 29, 2, 4.5]], ['stairs to the mezzanine', [17.5, 2.7, 14, 6.5, 5.4, 18]], ['the quarter landing', [5.5, 8.7, 18.4, 7.5, 9, 9]],
  ['the loge and the armillary', [9.6, 11.4, 13.4, 19, 10.6, 4.6]], ['the hall from the loge', [13.8, 11.6, 9.4, 21, 7, 20]],
  ['caisson and wheel lamp', [20.4, 2.6, 17.4, 16.6, 14.6, 10.4]], ['back to the great door from the gate', [17.5, 2.7, 9.3, 17.5, 3.6, 19]],
];
const inner = () => sheet(3, 1120, VIEWS.map(([name, v], i) => ({ caption: 'Inside  ·  ' + name, draw: building(() => { archive({ staff: [4, 5].includes(i) }); return inside(v, false); }) })));

const SHEETS = {
  'golden-hour': () => outside(false),
  'night-lantern': () => outside(true),
  cutaway: () => sheet(2, 1280, CUTS.flatMap(([name, cut, az, el, top]) => [false, true].map((night) => ({
    caption: 'Cutaway  ·  ' + name + (night ? ', night' : ''), draw: building(() => { archive(cut); return around(az, el, night, top); }),
  })))),
  interior: inner,
  palettes: () => sheet(3, 1000, Object.keys(PALETTE_THEMES).map((id) => ({ caption: PALETTE_THEMES[id].name + '  ·  ' + id, draw: building(() => { archive({ palette: id, staff: false }); return around(0.6, 0.3, false); }) }))),
  'props-golden-hour': () => overview(false, -0.5),
  'props-night': () => overview(true, -0.5),
  'props-back': () => overview(false, 2.5),
  'props-scale': () => sheet(4, 720, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s) + ' beside a 1.8 cultivator', draw: () => beside(s) }))),
};

function budget() {
  const lib = stampLibrary(new VoxelWorld(64, 64, 64), { x: 4, y: 4, z: 4 });
  let lamps = 0, paper = 0;
  for (const id of lib.stamp.voxels.values()) { if (EMISSIVE[id] >= 1) lamps++; if (id === 16) paper++; }
  const tris = Object.fromEntries(STATES.map((s) => [s.def.id + (s.variant ? ':' + s.variant : ''), { triangles: propGeometry(s.def, s.variant).index.count / 3, glowCells: [...buildGrid(s.def, s.variant).glow].filter((v) => v > 0).length }]));
  // Chunk triangles the building adds to bare meadow.
  const meshed = () => { chunks.flush(); let n = 0; chunks.group.traverse((o) => { if (o.geometry) n += (o.geometry.index?.count ?? 0) / 3; }); return n; };
  world.restore(meadow);
  const bare = meshed();
  archive({ staff: false });
  const buildingTriangles = meshed() - bare;
  stage = '';
  return { buildingTriangles, voxels: lib.stamp.voxels.size, lamps, paper, furniture: lib.props.length, furnitureTriangles: lib.props.reduce((n, p) => n + tris[p.propId].triangles, 0), props: tris };
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: LIBRARY_PROPS.map((p) => p.id),
  budget,
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(3, 900, STATES.filter((s) => s.def.id === id).flatMap((s) => [
    ['front', 0, 0.16, false], ['three-quarter', -0.5, 0.42, false], ['from the right', 0.75, 0.3, false], ['from above', -0.25, 1.0, false], ['back', 2.64, 0.35, false], ['night', -0.5, 0.3, true],
  ].map(([name, az, el, night]) => ({ caption: label(s) + ', ' + name, draw: () => { terrace(false); const b = solo(s); return frame(b.min, b.max, az, el, night, 1.12); } })))),
};
`;

// ============================================================================ driver

/** Windows hands module paths over with either slash and any drive-letter case. */
const normal = (id) => id.split('?')[0].replaceAll('\\', '/').toLowerCase();
const CATALOG = normal(path.join(ROOT, 'src/voxel/props/catalog/index.ts'));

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
    name: 'library-archive-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    transform(code, id) {
      if (normal(id) !== CATALOG) return null;
      const out = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...LIBRARY_PROPS]');
      if (out === code) throw new Error('the prop catalog no longer ends with ...LOOSE_PROPS: update this transform');
      return `import { LIBRARY_PROPS } from '/src/voxel/libraryPack/props.ts';\n${out}`;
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
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error') { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 120000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, budget } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, budget: __gallery.budget() }));
  const known = [...sheets, ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `library-archive-${isSheet ? name : `detail-${name}`}.png`);
    await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
    console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }
  console.log(JSON.stringify(budget, null, 1));
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await browser.close();
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
