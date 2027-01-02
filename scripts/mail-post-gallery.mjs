/**
 * Renders the Town Post House, its mail carriers and its props with the game's own sky, lights, mesher and bloom.
 *
 *   node scripts/mail-post-gallery.mjs                    # every sheet
 *   node scripts/mail-post-gallery.mjs pass3 props-night  # only these
 *
 * Writes tmp/mail-post-<sheet>.png (needs Playwright + Chromium):
 *   golden-hour / night-lantern        the house from four sides
 *   pass1 / pass2 / pass3              what each building pass added: outside, roofs lifted, sliced
 *   cutaway                            the finished house opened up, day and night
 *   hall / loft                        eye-level views inside, day and night
 *   street                             walking up from the street, couriers at the rail, day and night
 *   palettes                           the house in every PALETTE_THEMES look
 *   carrier-pigeon / spirit-crane / courier-barding   every clip beside the 1.8 cultivator, day and night
 *   carriers-scale / carriers-hitboxes
 *   props / props-night / props-back / props-scale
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

const VIRTUAL = 'virtual:mail-post-gallery';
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
import { MAIL_PROPS, getPostProp, stampPostHouse, townPostHouse } from '/src/voxel/mailPost/index.ts';
import { applyPose, buildEntity, createEntityMaterial, trianglesOf } from '/src/voxel/entities/index.ts';
import { MAIL_CARRIERS, getCarrier, glowFlux } from '/src/voxel/mailPost/index.ts';
import { buildCarrier, fitBarding } from '/src/voxel/mailPost/rig.ts';
import { buildDoor } from '/src/voxel/gear/rig.ts';

const SIZE = 80, GROUND = 8, FLOOR = GROUND + 1, MID = 40, TILE_W = 1280, TILE_H = 960;
const B = { GRASS: 2, DIRT: 3, COBBLE: 5, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, LANTERN: 17 };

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
const bp = townPostHouse, ORIGIN = { x: Math.floor((SIZE - bp.dims.x) / 2), y: FLOOR, z: Math.floor((SIZE - bp.dims.z) / 2) };

const material = createEntityMaterial(materials.uniforms);
const actors = new THREE.Group();
scene.add(actors);
const door = buildDoor('lacquer_pavilion_door', '3x4', { material });
door.angle = 1.6;
scene.add(door.root);

/** The house. pass: how far it is built; lift: remove everything from that local y up; slice / west: everything in front of that local z / left of that local x. */
function house({ lift = 99, slice = 99, west = 0, palette, pass = 3, people: who = [], act } = {}) {
  world.restore(meadow);
  const m = stampPostHouse(world, ORIGIN, { palette, pass });
  // A street of beaten earth and cobble in front.
  for (let x = 0; x < SIZE; x++) for (let z = ORIGIN.z + 19; z < ORIGIN.z + 26; z++) world.setBlock(x, GROUND, z, (x * 7 + z * 13 + ((x * z) % 5)) % 6 ? B.COBBLE : B.DIRT);
  const kept = (x, y, z) => y < FLOOR + lift && z < ORIGIN.z + slice && x >= ORIGIN.x + west;
  if (lift < 99 || slice < 99 || west > 0) for (let y = FLOOR; y < 64; y++) for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) if (!kept(x, y, z)) world.setBlock(x, y, z, 0);
  props.setProps(m.props.filter((p) => kept(p.x, p.y, p.z)));
  actors.clear();
  cast(who.map(([x, y, z, facing]) => ({ x: ORIGIN.x + x, y: FLOOR + y, z: ORIGIN.z + z, facing })).filter((p) => kept(p.x, p.y, p.z)));
  door.place(m.door.at);
  door.root.visible = pass > 1 && kept(m.door.at.x, m.door.at.y, m.door.at.z);
  act?.();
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
  actors.clear();
  door.root.visible = false;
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

const STATES = MAIL_PROPS.flatMap((p) => (p.variants ? Object.keys(p.variants) : [undefined]).map((variant) => ({ def: p, variant })));
const label = ({ def, variant }) => def.name + (variant ? ' (' + variant + ')' : '');
const sizeOf = ({ def, variant }) => { const d = variant ? def.variants[variant].dims : def.dims; return d.x + 'x' + d.y + 'x' + d.z; };
function solo(s, x = MID, z = MID) {
  const { w, d } = s.def.footprintVoxels, p = { propId: s.def.id, variant: s.variant, x: x - w / 2, y: FLOOR, z: z - d / 2, rot: 0 };
  props.setProps([p]);
  cast([]);
  return propBounds(s.def, p);
}
const overview = (night, az) => (stage = '', sheet)(3, 900, STATES.map((s, i) => ({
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
const N = 'N', S = 'S', W = 'W', EAST = 'E';
const SIDES4 = [['front, from the south-east', 0.6, 0.3], ['front, straight on', 0, 0.14], ['back, from the north-west', 0.6 + Math.PI, 0.34], ['from the west', -1.2, 0.26]];
const outside = (night, opt = {}) => SIDES4.map(([name, az, el]) => ({ caption: 'Town Post House  ·  23x19  ·  ' + name + (night ? ', night' : ''), draw: building(() => { house({ people: HOUSEHOLD, act: couriers, ...opt }); return around(az, el, night); }) }));
/** Who stands about when the whole house is in view. */
const HOUSEHOLD = [[11, 1, 17, N], [8, 2, 7, S], [13, 2, 13, S]];
let couriers = () => {};
/** caption, cut, azimuth, elevation, top of the frame */
const CUTS = [
  ['ground floor, loft lifted off', { lift: 8 }, 0.25, 0.95, 8], ['pigeon loft, crown roof lifted off', { lift: 15 }, 0.25, 0.8, 15],
  ['sliced through the hall and the loft', { slice: 7 }, 0.12, 0.12, 24], ['sliced lengthways, from the west', { west: 9 }, -1.35, 0.14, 24],
];
const cut = ([name, c, az, el, top], night, opt = {}, tag = 'Cutaway') => ({
  caption: tag + '  ·  ' + name + (night ? ', night' : ''), draw: building(() => { house({ ...c, people: HOUSEHOLD, ...opt }); return around(az, el, night, top, 1.0, Math.min(c.slice ?? 19, 19)); }),
});
/** id: [caption, eye and target in local space, people] */
const ROOMS = {
  'hall-door': ['Sorting hall from the street door', [12.6, 4.5, 11.8, 7.6, 3.6, 3], [[8, 2, 7, S], [10, 2, 5, N]]],
  'hall-lobby': ['Lobby and counter from the west window', [3.4, 4.6, 11.6, 12, 3.4, 5], [[11, 2, 10, W], [8, 2, 7, S]]],
  'hall-staff': ['Behind the counter, toward the stairs', [3.5, 4.8, 4.3, 14, 3.4, 9.5], [[8, 2, 7, S], [10, 2, 10, N]]],
  'hall-nook': ['Courier nook behind the stairs', [19.3, 4.5, 11.5, 18.4, 3.2, 3], [[18, 2, 6, S]]],
  'loft-stairs': ['Pigeon loft toward the stairs', [5.4, 11.7, 7.6, 16, 10, 7.2], [[10, 9, 7, EAST]]],
  'loft-hatch': ['Pigeon loft toward the coops', [13.6, 11.7, 8.4, 6, 10, 5], [[9, 9, 7, W]]],
  street: ['From the street', [13, 3.2, 31, 11, 7, 10], [[11, 1, 18, N], [14, 2, 13, S]]],
  rail: ['At the hitching rail', [-3.5, 3.4, 24, 8, 4, 12], [[9, 1, 17, W]]],
};
const room = (id, night, opt = {}) => ({ caption: ROOMS[id][0] + (night ? ', night' : ''), draw: building(() => { house({ people: ROOMS[id][2], act: couriers, ...opt }); return inside(ROOMS[id][1], night, 76); }) });
const bothLights = (fn) => [false, true].map(fn);
const passSheet = (pass) => sheet(3, 1100, [...outside(false, { pass, act: undefined }).filter((_, i) => i !== 1), ...CUTS.slice(0, 3).map((c) => cut(c, false, { pass }, 'Pass ' + pass)),
  ...(pass > 1 ? ['hall-door', 'hall-staff', 'loft-hatch'] : ['hall-door', 'hall-nook', 'loft-stairs']).map((id) => room(id, false, { pass, act: undefined }))]);

// ---------------------------------------------------------------------------- carriers

const [PIGEON, CRANE, COURIER] = MAIL_CARRIERS.map((m) => m.id);
function summon(id, state, [x, y, z], yaw = Math.PI, t = 1.1) {
  const rig = buildCarrier(id, { material });
  rig.root.position.set(x, y, z);
  rig.root.rotation.y = yaw;
  rig.act(t, state);
  actors.add(rig.root);
  return rig;
}
function hero(x, y, z, yaw = Math.PI) {
  const rig = buildEntity('cultivator', { material });
  rig.root.position.set(x, y, z);
  rig.root.rotation.y = yaw;
  applyPose(rig, 0.4, 'idle');
  actors.add(rig.root);
  return rig;
}
/** The terrace with its lanterns moved to the back, out of every line of sight. */
let cleared = false;
function bare() {
  if (!cleared || stage !== 'terrace') {
    stage = '';
    terrace(false);
    for (const [x, z] of [[MID - 5, MID + 3], [MID + 5, MID + 2], [MID + 1, MID - 6]]) world.fill(x, FLOOR, z, x, FLOOR + 2, z, 0);
    for (const x of [MID - 8, MID + 8]) { world.fill(x, FLOOR, MID - 6, x, FLOOR + 1, MID - 6, B.TIMBER); world.setBlock(x, FLOOR + 2, MID - 6, B.LANTERN); }
    env.lanterns.rescan();
    chunks.flush();
    cleared = true;
  }
  actors.clear();
  props.setProps([]);
  cast([]);
}
/** Tight frame round everything in actors. */
function portrait(az, el, night, margin = 1.08) {
  actors.updateMatrixWorld(true);
  const b = new THREE.Box3();
  actors.traverseVisible((m) => { if (m.isMesh && m.geometry.boundingBox) b.union(m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld)); });
  return frame(b.min, b.max, az, el, night, margin, 26);
}
const AIR = [MID, FLOOR + 1.6, MID], GROUNDED = [MID, FLOOR, MID];
const clipTile = (id, name, state, az, el, night = false) => ({
  caption: name + (night ? ', night' : ''),
  draw: () => { bare(); summon(id, state, id === COURIER || state.clip === 'perch' ? GROUNDED : AIR); return portrait(az, el, night); },
});
const besideHero = (id, name, state, at, night, target = [0, 1.2, 0], dist = 6) => ({
  caption: name + ' and the 1.8 cultivator' + (night ? ', night' : ''),
  draw: () => {
    bare();
    hero(MID - 0.9, FLOOR, MID, Math.PI - 0.5);
    summon(id, state, [MID + at[0], FLOOR + at[1], MID + at[2]], at[3] ?? Math.PI);
    const look = new THREE.Vector3(MID + target[0], FLOOR + target[1], MID + target[2]);
    return shoot(look.clone().add(new THREE.Vector3(0.1 * dist, 0.1 * dist, dist)), look, night, 30);
  },
});
function outline(rig) {
  for (const h of rig.body) {
    const o = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(h.half[0] * 2, h.half[1] * 2, h.half[2] * 2)), new THREE.LineBasicMaterial({ color: h.load ? 0xff3a30 : 0x2f8fff, depthTest: false }));
    rig.anchor(h, o.matrix);
    o.matrixAutoUpdate = false;
    o.renderOrder = 9;
    actors.add(o);
  }
}
const volumes = (id, state, az, el) => ({ caption: getCarrier(id).name + '  ·  ' + state.clip + '  ·  body blue, message red', draw: () => { bare(); outline(summon(id, state, id === COURIER || state.clip === 'perch' ? GROUNDED : AIR)); return portrait(az, el, false, 1.15); } });
const dims = (id) => { const d = getCarrier(id); return d.name + '  ·  ' + trianglesOf(d.bones) + ' triangles  ·  glow ' + glowFlux(d.bones).flux.toFixed(2); };

couriers = () => {
  const at = (x, y, z) => [ORIGIN.x + x, FLOOR + y, ORIGIN.z + z];
  summon(COURIER, { clip: 'stand' }, at(5, 1, 18.2), 0);
  summon(PIGEON, { clip: 'perch' }, at(6.2, 11, 12.5), Math.PI, 0.4);
  summon(PIGEON, { clip: 'perch', seed: 0.3 }, at(7.4, 13, 9.5), Math.PI - 0.5, 1.4);
  summon(PIGEON, { clip: 'perch', seed: 0.7 }, at(11.3, 13, 9.5), Math.PI + 0.3, 2.4);
  summon(PIGEON, { clip: 'wing_beat', k: 0.05 }, at(16.5, 12.6, 15.5), Math.PI + 0.4);
  summon(PIGEON, { clip: 'glide' }, at(3.5, 14.5, 17.5), 2.4);
  summon(CRANE, { clip: 'glide' }, at(13.5, 10.5, 20), 1.9);
};

const SHEETS = {
  'golden-hour': () => sheet(2, 1280, outside(false)),
  'night-lantern': () => sheet(2, 1280, outside(true)),
  pass1: () => passSheet(1),
  pass2: () => passSheet(2),
  pass3: () => passSheet(3),
  cutaway: () => sheet(2, 1280, CUTS.flatMap((c) => bothLights((n) => cut(c, n)))),
  hall: () => sheet(2, 1280, ['hall-door', 'hall-lobby', 'hall-staff', 'hall-nook'].flatMap((id) => bothLights((n) => room(id, n)))),
  loft: () => sheet(2, 1280, ['loft-stairs', 'loft-hatch'].flatMap((id) => bothLights((n) => room(id, n)))),
  street: () => sheet(2, 1280, ['street', 'rail'].flatMap((id) => bothLights((n) => room(id, n)))),
  palettes: () => sheet(3, 1000, Object.keys(PALETTE_THEMES).map((id) => ({ caption: PALETTE_THEMES[id].name + '  ·  ' + id, draw: building(() => { house({ palette: id }); return around(0.6, 0.3, false); }) }))),
  'carrier-pigeon': () => sheet(3, 900, [
    clipTile(PIGEON, dims(PIGEON), { clip: 'perch' }, 0.6, 0.15), clipTile(PIGEON, 'perch, from behind', { clip: 'perch' }, 2.5, 0.35), besideHero(PIGEON, 'perch', { clip: 'perch' }, [0.3, 0, 0.5, 2.6], false, [-0.4, 0.95, 0], 5.2),
    clipTile(PIGEON, 'wing_beat, top of the stroke', { clip: 'wing_beat', k: 0 }, 0.6, 0.12), clipTile(PIGEON, 'wing_beat, halfway down', { clip: 'wing_beat', k: 0.25 }, 0.6, 0.12), clipTile(PIGEON, 'wing_beat, bottom of the stroke', { clip: 'wing_beat', k: 0.5 }, 0.6, 0.12),
    clipTile(PIGEON, 'glide, from above', { clip: 'glide' }, 0.35, 0.9), clipTile(PIGEON, 'glide, from below: the message tube', { clip: 'glide' }, 0.8, -0.35), besideHero(PIGEON, 'glide', { clip: 'glide' }, [0.5, 1.5, 0.3, 2.3], false, [-0.3, 1.1, 0], 5.2),
    clipTile(PIGEON, 'startled_flutter', { clip: 'startled_flutter', k: 0.02 }, 0.6, 0.1), clipTile(PIGEON, 'startled_flutter, down stroke', { clip: 'startled_flutter', k: 0.3 }, 0.9, 0.1), besideHero(PIGEON, 'startled_flutter', { clip: 'startled_flutter', k: 0.1 }, [0.5, 1.5, 0.3, 2.3], true, [-0.3, 1.1, 0], 5.2),
  ]),
  'spirit-crane': () => sheet(3, 900, [
    clipTile(CRANE, dims(CRANE), { clip: 'glide' }, 0.6, 0.25), clipTile(CRANE, 'glide, from above', { clip: 'glide' }, 0.3, 1.0), besideHero(CRANE, 'glide', { clip: 'glide' }, [0.9, 0.9, 0.2, 2.5], false, [0.15, 1.3, 0], 6.4),
    clipTile(CRANE, 'bank, to its left', { clip: 'bank' }, 0.5, 0.12), clipTile(CRANE, 'bank, to its right', { clip: 'bank', side: -1 }, 0.5, 0.12), besideHero(CRANE, 'bank', { clip: 'bank' }, [0.9, 1, 0.2, 2.8], true, [0.15, 1.3, 0], 6.4),
    clipTile(CRANE, 'dive_deliver: gathers (k 0.14)', { clip: 'dive_deliver', k: 0.14 }, 1.1, 0.1), clipTile(CRANE, 'dive_deliver: falls (k 0.42)', { clip: 'dive_deliver', k: 0.42 }, 1.1, 0.1), clipTile(CRANE, 'dive_deliver: holds out the slip (k 0.66)', { clip: 'dive_deliver', k: 0.66 }, 1.1, 0.1),
    clipTile(CRANE, 'dive_deliver: slip gone, climbs away (k 0.8)', { clip: 'dive_deliver', k: 0.8 }, 1.1, 0.1), clipTile(CRANE, 'ward_shimmer', { clip: 'ward_shimmer', k: 0.2 }, 0.45, 0.1), besideHero(CRANE, 'ward_shimmer', { clip: 'ward_shimmer', k: 0.2 }, [0.9, 0.7, 0.2, 2.8], true, [0.15, 1.3, 0], 6.4),
  ]),
  'courier-barding': () => sheet(3, 900, [
    clipTile(COURIER, dims(COURIER), { clip: 'stand' }, 0.7, 0.15), clipTile(COURIER, 'stand, from its left rear', { clip: 'stand' }, 2.3, 0.3), besideHero(COURIER, 'stand', { clip: 'stand' }, [0.9, 0, -0.4, 2.3], false, [0.3, 1.9, 0], 10),
    clipTile(COURIER, 'side', { clip: 'stand' }, Math.PI / 2, 0.04), clipTile(COURIER, 'march', { clip: 'march', k: 0.3 }, 1.0, 0.1), clipTile(COURIER, 'gallop, gathered', { clip: 'gallop', k: 0.1 }, Math.PI / 2, 0.06),
    clipTile(COURIER, 'gallop, hinds driving', { clip: 'gallop', k: 0.4 }, Math.PI / 2, 0.06), clipTile(COURIER, 'gallop, reaching', { clip: 'gallop', k: 0.75 }, Math.PI / 2, 0.06), besideHero(COURIER, 'gallop', { clip: 'gallop', k: 0.75 }, [0.9, 0, -0.4, 2.3], true, [0.3, 1.9, 0], 10),
    { caption: "The same barding fitted to the game's own courier horse", draw: () => { bare(); const h = buildEntity('courier_horse', { material }); h.root.position.set(...GROUNDED); h.root.rotation.y = Math.PI; const w = fitBarding(h); w.pose(applyPose(h, 1, 'walk')); actors.add(h.root); return portrait(0.7, 0.15, false); } },
    { caption: 'For scale: the plain courier horse, and the imperial dispatch', draw: () => { bare(); const h = buildEntity('courier_horse', { material }); h.root.position.set(MID - 1.5, FLOOR, MID); h.root.rotation.y = 2.4; applyPose(h, 1, 'idle'); actors.add(h.root); summon(COURIER, { clip: 'stand' }, [MID + 1.2, FLOOR, MID], 2.4); return portrait(0, 0.12, false); } },
    clipTile(COURIER, 'the decree, seal and ribbons', { clip: 'stand' }, 2.9, 0.55),
  ]),
  'carriers-scale': () => sheet(2, 1280, bothLights((night) => ({
    caption: 'Pigeon, spirit-crane and imperial courier with the 1.8 cultivator' + (night ? ', night' : ''),
    draw: () => {
      bare();
      hero(MID - 0.3, FLOOR, MID + 0.6);
      summon(PIGEON, { clip: 'glide' }, [MID - 1.5, FLOOR + 1.5, MID + 0.6], 2.5);
      summon(PIGEON, { clip: 'perch' }, [MID - 1.3, FLOOR, MID + 1], 2.6);
      summon(CRANE, { clip: 'glide' }, [MID - 2.5, FLOOR + 2.3, MID - 0.4], 2.6);
      summon(COURIER, { clip: 'stand' }, [MID + 1.9, FLOOR, MID - 0.2], 2.4);
      return shoot(new THREE.Vector3(MID + 0.6, FLOOR + 2.6, MID + 12), new THREE.Vector3(MID + 0.1, FLOOR + 1.95, MID), night, 28);
    },
  }))),
  'carriers-hitboxes': () => sheet(3, 900, [volumes(PIGEON, { clip: 'perch' }, 0.7, 0.2), volumes(PIGEON, { clip: 'glide' }, 0.6, 0.4), volumes(CRANE, { clip: 'glide' }, 0.6, 0.4), volumes(CRANE, { clip: 'dive_deliver', k: 0.66 }, 1.0, 0.1), volumes(COURIER, { clip: 'stand' }, 0.8, 0.2), volumes(COURIER, { clip: 'gallop', k: 0.75 }, 1.3, 0.1)]),
  props: () => overview(false, -0.5),
  'props-night': () => overview(true, -0.5),
  'props-back': () => overview(false, 2.5),
  'props-scale': () => (stage = '', sheet)(3, 900, STATES.map((s, i) => ({ caption: (i + 1) + '. ' + label(s) + ' beside a 1.8 cultivator', draw: () => beside(s) }))),
};

function budget() {
  const m = stampPostHouse(new VoxelWorld(64, 64, 64), { x: 4, y: 4, z: 4 });
  let lamps = 0, paper = 0;
  for (const id of m.stamp.voxels.values()) { if (EMISSIVE[id] >= 1) lamps++; if (id === 16) paper++; }
  const triangles = (def, variant) => propGeometry(def, variant).index.count / 3;
  const glowCells = (def, variant) => [...buildGrid(def, variant).glow].filter((v) => v > 0).length;
  const meshed = () => { chunks.flush(); let n = 0; chunks.group.traverse((o) => { if (o.geometry) n += (o.geometry.index?.count ?? 0) / 3; }); return n; };
  world.restore(meadow);
  const bare = meshed();
  stampPostHouse(world, ORIGIN);
  const buildingTriangles = meshed() - bare;
  return {
    carriers: Object.fromEntries(MAIL_CARRIERS.map((m) => [m.id, { triangles: trianglesOf(m.bones), ...glowFlux(m.bones) }])),
    buildingTriangles, voxels: m.stamp.voxels.size, lamps, paper, glowingProps: m.props.filter((p) => glowCells(getPostProp(p.propId), p.variant) > 0).length, furniture: m.props.length,
    furnitureTriangles: m.props.reduce((n, p) => n + triangles(getPostProp(p.propId), p.variant), 0),
    props: Object.fromEntries(STATES.map((s) => [label(s), { triangles: triangles(s.def, s.variant), glowCells: glowCells(s.def, s.variant) }])),
  };
}

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: Object.keys(ROOMS),
  budget,
  sheet: (name) => SHEETS[name](),
  detail: (id) => sheet(2, 1280, bothLights((n) => room(id, n))),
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
    name: 'mail-post-gallery',
    enforce: 'pre',
    resolveId: (id) => (id === VIRTUAL ? `\0${VIRTUAL}` : null),
    load: (id) => (id === `\0${VIRTUAL}` ? PAGE_SCRIPT : null),
    transform(code, id) {
      if (normal(id) !== CATALOG) return null;
      const out = code.replace('...LOOSE_PROPS]', '...LOOSE_PROPS, ...MAIL_PROPS]');
      if (out === code) throw new Error('the prop catalog no longer ends with ...LOOSE_PROPS: update this transform');
      return `import { MAIL_PROPS } from '/src/voxel/mailPost/props.ts';\n${out}`;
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
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 20000 });
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, budget } = await page.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, budget: __gallery.budget() }));
  const known = [...sheets, ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const wanted = ONLY.length ? ONLY : sheets;
  for (const name of wanted) {
    const t0 = Date.now(), isSheet = sheets.includes(name);
    const url = await page.evaluate(([n, whole]) => (whole ? __gallery.sheet(n) : __gallery.detail(n)), [name, isSheet]);
    const file = path.join(OUT, `mail-post-${isSheet ? name : `detail-${name}`}.png`);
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
