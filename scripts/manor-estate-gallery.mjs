/**
 * Renders the Noble Manor Estate with the game's own sky, lights, mesher, props and post-processing.
 *
 *   node scripts/manor-estate-gallery.mjs                     # every sheet
 *   node scripts/manor-estate-gallery.mjs cutaway props-night # only these (sheet names, view or prop ids)
 *
 * Writes into tmp/ (needs Playwright + Chromium), each as manor-estate-<name>.png:
 *   golden-hour / night-lantern   the compound from four sides
 *   aerial                        from straight above and from the south, day and night
 *   street-approach               walking in from the street to the hall, day and night
 *   cutaway                       roofs lifted, suite lifted, sliced north to south, day and night
 *   interior-day / interior-night eye-level views inside every room
 *   scale                         1.8 cultivators at every doorway, the gate, the bridge and the balcony
 *   palettes                      the estate in every PALETTE_THEMES look
 *   props-golden-hour / props-night / props-back / props-scale   the pack's own furniture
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

const VIRTUAL = 'virtual:manor-estate-gallery';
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
import { MANOR_PROPS, getManor, getManorProp, stampManor } from '/src/voxel/manorEstate/index.ts';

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
const props = new PropRenderer({ uniforms: materials.uniforms, maxDistance: 300 });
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
const bp = getManor(), ORIGIN = { x: Math.floor((SIZE - bp.dims.x) / 2), y: FLOOR, z: Math.floor((SIZE - bp.dims.z) / 2) };

/** The estate. lift: remove everything from that local y up; slice: everything in front of that local z; people: [x, feet y, z, facing] in local space. */
function manor({ lift = 99, slice = 99, palette, people: who = [] } = {}) {
  world.restore(meadow);
  const m = stampManor(world, ORIGIN, 0, palette);
  for (let y = FLOOR; y < 64; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) {
    if (y >= FLOOR + lift || (y >= FLOOR && z >= ORIGIN.z + slice)) world.setBlock(x, y, z, 0);
  }
  const kept = (y, z) => y < FLOOR + lift && z < ORIGIN.z + slice;
  props.setProps(m.props.filter((p) => kept(p.y, p.z + 1)));
  cast(who.map(([x, y, z, facing]) => ({ x: ORIGIN.x + x, y: FLOOR + y, z: ORIGIN.z + z, facing })).filter((p) => kept(p.y, p.z)));
  env.lanterns.rescan();
  chunks.flush();
  return m;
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
const around = (azimuth, elevation, night, top = bp.dims.y, margin = 1.03, depth = bp.dims.z) => frame(ORIGIN2, { x: ORIGIN.x + bp.dims.x, y: FLOOR + top, z: ORIGIN.z + depth }, azimuth, elevation, night, margin);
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

const STATES = MANOR_PROPS.flatMap((p) => [undefined, ...Object.keys(p.variants ?? {})].map((variant) => ({ def: p, variant })));
const label = ({ def, variant }) => def.name + (variant ? ' (' + variant + ')' : '');
const sizeOf = ({ def, variant }) => { const d = variant ? def.variants[variant].dims : def.dims; return d.x + 'x' + d.y + 'x' + d.z; };
function solo(s, x = MID, z = MID) {
  const { w, d } = s.def.footprintVoxels, p = { propId: s.def.id, variant: s.variant, x: x - w / 2, y: FLOOR, z: z - d / 2, rot: 0 };
  props.setProps([p]);
  cast([]);
  return propBounds(s.def, p);
}
const overview = (night, az) => sheet(3, 900, STATES.map((s, i) => ({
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
const W = 'W', N = 'N', S = 'S', EAST = 'E';
/** Who stands about when the whole estate is in view. */
const HOUSEHOLD = [[24, 5, 15, S], [26, 3, 24, S], [13, 4, 30, EAST], [35, 4, 28, W], [24, 15, 16, S], [20, 3, 47, N], [24, 5, 19, S]];
const SIDES4 = [['front, from the south-east', 0.6, 0.34], ['front, straight on', 0, 0.16], ['back, from the north-west', 0.6 + Math.PI, 0.36], ['from the west', -1.35, 0.3]];
const outside = (night) => sheet(2, 1280, SIDES4.map(([name, az, el], i) => ({ caption: 'Noble Manor Estate  ·  49x49  ·  ' + name, draw: building(() => { if (i === 0) manor({ people: HOUSEHOLD }); return around(az, el, night); }) })));
const both = (list) => list.flatMap((v) => [false, true].map((night) => [...v, night]));
const CUTS = [
  ['ground floor: hall, wings and court', { lift: 9 }, 0.0, 1.05, 9], ['master suite, crown roof lifted off', { lift: 20 }, 0.0, 0.85, 20],
  ['sliced through the hall and the suite', { slice: 11 }, 0.15, 0.16, 32], ['sliced through the court and the wings', { slice: 31 }, 0.0, 0.2, 32],
];
/** id: [caption, eye and target in local space, people] */
const ROOMS = {
  'hall-vista': ['Grand hall from the great door', [24.5, 6.7, 18.4, 24.5, 8.2, 6], [[24, 5, 9, S], [21, 5, 12, EAST]]],
  'hall-back': ['Grand hall from the seat of honour', [24.5, 7.4, 5.2, 24.5, 7.6, 17], [[24, 5, 13, N], [29, 5, 10, W]]],
  'hall-annex': ['Service annex and the nave beyond', [8.7, 7, 15.6, 15, 6.6, 7], [[10, 5, 8, EAST]]],
  'hall-stair': ['Stair hall, foot of the stairs', [38.4, 6.9, 16.9, 38.4, 10.2, 5], [[38, 8, 11, N]]],
  'suite-landing': ['Master suite: landing and study', [35.7, 17.2, 4.8, 31.4, 15.5, 12.4], [[31, 15, 8, EAST]]],
  'suite-bed': ['Master suite: bedchamber', [27.8, 17, 12.6, 19.5, 16, 5], [[25, 15, 8, W]]],
  'suite-dressing': ['Master suite: dressing room', [14.2, 17, 12.7, 10, 16, 5], [[12, 15, 8, N]]],
  'suite-balcony': ['The balcony over the court', [13.5, 17.2, 15.6, 30, 14.6, 20], [[21, 15, 16, S], [26, 15, 16, S]]],
  kitchen: ['Kitchen', [9.8, 6.3, 30.1, 4.5, 5, 25], [[7, 4, 27, W]]],
  pantry: ['Pantry', [9.8, 6.3, 32.9, 4.5, 5, 38], [[6, 4, 35, W]]],
  quarters: ['Steward quarters', [39.2, 6.3, 30.1, 44.6, 5, 25], [[42, 4, 27, EAST]]],
  armory: ['Armory', [39.2, 6.3, 32.9, 44.6, 5, 38], [[42, 4, 35, EAST]]],
  veranda: ['West veranda toward the hall', [13.4, 6, 40.6, 13.1, 5.6, 22], [[13, 4, 28, S]]],
  gallery: ['Covered gallery toward the gate', [12.6, 6, 41.4, 24, 5.4, 41.6], [[17, 4, 41, W]]],
  'gate-vista': ['First sight from the gate', [24.5, 6, 46.5, 24.5, 9.5, 18], [[24, 3, 38, N]]],
  'court-hall': ['Across the court to the hall', [32.8, 6.3, 33.6, 20, 6.6, 17], [[21, 3, 25, EAST], [24, 5, 30, N], [24, 5, 19, S]]],
  'hall-terrace': ['Hall terrace back over the court', [24.5, 7.2, 19.6, 24.5, 5, 40], [[24, 3, 25, N]]],
};
const room = (id, night, tag = '') => ({ caption: ROOMS[id][0] + tag, draw: building(() => { manor({ people: ROOMS[id][2] }); return inside(ROOMS[id][1], night, 74); }) });
const INDOORS = ['hall-vista', 'hall-back', 'hall-annex', 'hall-stair', 'suite-landing', 'suite-bed', 'suite-dressing', 'suite-balcony', 'kitchen', 'pantry', 'quarters', 'armory'];
const APPROACH = {
  street: ['From the street', [24.5, 3.4, 62, 24.5, 9, 30], [[20, 3, 46, N], [27, 1, 51, N]]],
  'street-corner': ['Along the street front', [-3, 4, 60, 22, 7, 40], [[24, 4, 45, S]]],
};
Object.assign(ROOMS, APPROACH);
const DOORS = ['hall-vista', 'hall-stair', 'veranda', 'gallery', 'gate-vista', 'court-hall', 'hall-terrace', 'kitchen', 'quarters'];

const SHEETS = {
  'golden-hour': () => outside(false),
  'night-lantern': () => outside(true),
  aerial: () => sheet(2, 1280, both([['from above', 0, 1.45], ['from the south, high', 0.0, 0.8]]).map(([name, az, el, night]) => ({ caption: 'Aerial  ·  ' + name + (night ? ', night' : ''), draw: building(() => { manor({ people: HOUSEHOLD }); return around(az, el, night); }) }))),
  'street-approach': () => sheet(2, 1280, ['street', 'street-corner', 'gate-vista', 'court-hall'].flatMap((id) => [room(id, false), room(id, true, ', night')])),
  cutaway: () => sheet(2, 1280, both(CUTS).map(([name, cut, az, el, top, night]) => ({
    caption: 'Cutaway  ·  ' + name + (night ? ', night' : ''), draw: building(() => { manor({ ...cut, people: HOUSEHOLD }); return around(az, el, night, top, 1.0, cut.slice); }),
  }))),
  'interior-day': () => sheet(3, 1120, INDOORS.map((id) => room(id, false))),
  'interior-night': () => sheet(3, 1120, INDOORS.map((id) => room(id, true, ', night'))),
  scale: () => sheet(3, 1120, DOORS.map((id) => room(id, false, '  ·  with 1.8 cultivators'))),
  palettes: () => sheet(3, 1000, Object.keys(PALETTE_THEMES).map((id) => ({ caption: PALETTE_THEMES[id].name + '  ·  ' + id, draw: building(() => { manor({ palette: id }); return around(0.6, 0.42, false); }) }))),
  'props-golden-hour': () => overview(false, -0.5),
  'props-night': () => overview(true, -0.5),
  'props-back': () => overview(false, 2.5),
  'props-scale': () => sheet(3, 900, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s) + ' beside a 1.8 cultivator', draw: () => beside(s) }))),
};

function budget() {
  const m = stampManor(new VoxelWorld(64, 64, 64), { x: 4, y: 4, z: 4 });
  let lamps = 0, paper = 0;
  for (const id of m.stamp.voxels.values()) { if (EMISSIVE[id] >= 1) lamps++; if (id === 16) paper++; }
  const triangles = (def, variant) => propGeometry(def, variant).index.count / 3;
  const glowCells = (def, variant) => [...buildGrid(def, variant).glow].filter((v) => v > 0).length;
  // Chunk triangles the estate adds to bare meadow.
  const meshed = () => { chunks.flush(); let n = 0; chunks.group.traverse((o) => { if (o.geometry) n += (o.geometry.index?.count ?? 0) / 3; }); return n; };
  world.restore(meadow);
  const bare = meshed();
  manor();
  const buildingTriangles = meshed() - bare;
  stage = '';
  return {
    buildingTriangles, voxels: m.stamp.voxels.size, lamps, glowingProps: m.props.filter((p) => glowCells(getManorProp(p.propId), p.variant) > 0).length, paper, furniture: m.props.length,
    furnitureTriangles: m.props.reduce((n, p) => n + triangles(getManorProp(p.propId), p.variant), 0),
    props: Object.fromEntries(STATES.map((s) => [label(s), { triangles: triangles(s.def, s.variant), glowCells: glowCells(s.def, s.variant) }])),
  };
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: [...MANOR_PROPS.map((p) => p.id), ...Object.keys(ROOMS)],
  budget,
  sheet: (name) => SHEETS[name](),
  detail: (id) => ROOMS[id] ? sheet(2, 1280, [room(id, false), room(id, true, ', night')]) : sheet(3, 900, STATES.filter((s) => s.def.id === id).flatMap((s) => [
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
    name: 'manor-estate-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    transform(code, id) {
      if (normal(id) !== CATALOG) return null;
      const out = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...MANOR_PROPS]');
      if (out === code) throw new Error('the prop catalog no longer ends with ...LOOSE_PROPS: update this transform');
      return `import { MANOR_PROPS } from '/src/voxel/manorEstate/props.ts';\n${out}`;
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
    const file = path.join(OUT, `manor-estate-${isSheet ? name : `detail-${name}`}.png`);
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
