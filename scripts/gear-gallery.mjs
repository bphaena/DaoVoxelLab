/**
 * Renders the held weapons, Qi launchers and swinging doors with the game's own sky, lights and
 * post-processing.
 *
 *   node scripts/gear-gallery.mjs                 # every sheet, two browsers at a time
 *   node scripts/gear-gallery.mjs doors materials # only these sheets (or gear / door ids)
 *   node scripts/gear-gallery.mjs details         # one six-view sheet per launcher, boss drop and door
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   gear-gallery-showcase-day.png    every weapon class, launcher and boss drop in the evening sun
 *   gear-gallery-showcase-night.png  the same at night
 *   gear-gallery-materials.png       6 melee classes x 4 material tiers
 *   gear-gallery-held-scale.png      everything in the hands of the 1.8-voxel cultivator, at one scale
 *   gear-gallery-doors.png           each door shut, half open, kicked wide (both sides) and blown to splinters
 *   gear-gallery-doors-night.png     the doors by lantern light from both sides, and their backs by day
 *   gear-gallery-detail-<id>.png     one model from all sides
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

const VIRTUAL = 'virtual:gear-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { MicroDebrisPool } from '/src/voxel/props/renderer.ts';
import { EntityRig, applyPose, createEntityMaterial, getEntity } from '/src/voxel/entities/index.ts';
import {
  DOORS, GEAR, LAUNCHERS, LEGENDARIES, MATERIALS, MATERIAL_TIERS, MAX_SWING, OPEN_SWING, WEAPON_CLASSES,
  DoorRig, GearRig, getDoor, getGear, heldGroup, shatterDoor, wieldGear,
} from '/src/voxel/gear/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48;
const B = { GRASS: 2, DIRT: 3, STONE: 4, COBBLE: 5, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, SLATE: 13, GOLD: 15, LANTERN: 17, CRYSTAL_LAMP: 18, BRICK: 35 };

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
let debris = null;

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

const terrace = (night = false) => onStage(night ? 'terrace-night' : 'terrace', () => {
  world.fill(MID - 12, GROUND, MID - 12, MID + 12, GROUND, MID + 12, B.TILE);
  if (night) for (const [x, z] of [[MID - 4, MID + 4], [MID + 5, MID + 2], [MID - 9, MID - 7], [MID + 8, MID - 6]]) lamp(x, z);
});

/** A street front one voxel thick with a doorway in it, a lit plank-floored room behind and the sky above. */
const DOOR_Z = MID;
const WALLS = { village_timber_door: [B.PLASTER, B.TIMBER, B.COBBLE], lacquer_pavilion_door: [B.PLASTER, B.LACQUER, B.STONE], fortress_iron_gate: [B.COBBLE, B.STONE, B.STONE] };
function house(def) {
  const [wall, post, foot] = WALLS[def.style], x0 = MID - Math.floor(def.width / 2), x1 = x0 + def.width - 1, side = 4, depth = 10, h = def.height + 2;
  onStage('house-' + def.id, () => {
    world.fill(MID - 14, GROUND, DOOR_Z + 1, MID + 14, GROUND, DOOR_Z + 12, B.TILE);
    const X0 = x0 - side, X1 = x1 + side, Z0 = DOOR_Z - depth;
    world.fill(X0, GROUND, Z0, X1, GROUND, DOOR_Z, B.PLANK);
    for (const [a, b, c, d] of [[X0, DOOR_Z, X1, DOOR_Z], [X0, Z0, X1, Z0], [X0, Z0, X0, DOOR_Z], [X1, Z0, X1, DOOR_Z]]) {
      world.fill(a, FLOOR, b, c, FLOOR + h - 1, d, wall);
      world.fill(a, FLOOR, b, c, FLOOR, d, foot);
      world.fill(a, FLOOR + h - 1, b, c, FLOOR + h - 1, d, post);
    }
    for (const x of [X0, X1]) for (const z of [Z0, DOOR_Z]) world.fill(x, FLOOR, z, x, FLOOR + h - 1, z, post);
    world.fill(x0 - 1, FLOOR, DOOR_Z, x1 + 1, FLOOR + def.height, DOOR_Z, post);
    world.fill(x0, FLOOR, DOOR_Z, x1, FLOOR + def.height - 1, DOOR_Z, 0);
    for (const x of [x0 - 3, x1 + 3]) lamp(x, DOOR_Z + 2);
    for (const x of [X0 + 1, X1 - 1]) world.setBlock(x, FLOOR + 2, DOOR_Z - 4, B.LANTERN);
  });
  return { x: x0, y: FLOOR, z: DOOR_Z };
}

// ---------------------------------------------------------------------------- cast

function clear() {
  cast.clear();
  if (debris) { debris.dispose(); debris = null; }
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

/** A weapon floating over the terrace, flat side to the camera, tipped \`lean\` to the right. Pairs cross. */
function display(def, night, lean = -0.6) {
  terrace(night);
  clear();
  const rig = new GearRig(def, { material, lights: night });
  const launcher = def.kind === 'launcher';
  for (const [item, k] of [[rig.right, 1], [rig.left, -1]]) {
    if (!item) continue;
    const tilt = new THREE.Group();
    tilt.add(item);
    // Flat to the camera with the edge to the right; laid over, a launcher has its sights up.
    item.rotation.y = -Math.PI / 2;
    tilt.rotation.z = launcher ? -Math.PI / 2 + 0.3 : rig.left ? -k * (def.kind === 'legendary' ? 0.3 : 0.5) : lean;
    const s = def.kind === 'legendary' ? 0.62 : 0.2;
    tilt.position.set(MID + (rig.left ? k * s : 0), FLOOR + 1.9, MID + k * 0.12);
    if (rig.left && k < 0) item.rotation.y = Math.PI / 2;
    cast.add(tilt);
  }
  cast.updateMatrixWorld(true);
  rig.update(0.6);
  return rig;
}

/** The cultivator with something in hand. */
function wielder(def, night, { x = 0, yaw = Math.PI - 0.5, t = 1.3, pose = 'idle' } = {}) {
  // Forearms up, as PlayerAvatar carries its tools.
  const body = getEntity('cultivator'), pair = def && def.parts.length > 1;
  const bones = body.bones.map((b) => (b.id === 'armR' ? { ...b, rest: [0.78, 0, 0.07] } : b.id === 'armL' && pair ? { ...b, rest: [0.78, 0, -0.07] } : b));
  const rig = new EntityRig({ ...body, bones }, { material, gear: [] });
  if (def) wieldGear(rig, def);
  rig.root.position.set(MID + x, FLOOR, MID);
  rig.root.rotation.y = yaw;
  applyPose(rig, t, pose);
  cast.add(rig.root);
  return rig;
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

// ---------------------------------------------------------------------------- sheets

/** The tier each class is shown in when it gets one picture. */
const SIGNATURE = { jian: 'spirit_steel', twin_daggers: 'jade_gold', dao: 'iron', greatsword: 'iron', spear: 'wood_bronze', staff: 'jade_gold' };
const STARS = [...WEAPON_CLASSES.map((c) => getGear(c, SIGNATURE[c])), ...LAUNCHERS, ...LEGENDARIES];
const trisOf = (def) => new GearRig(def, { material }).triangles;

const showcase = (night) => sheet(4, 800, 700, [
  ...STARS.map((def) => ({ caption: def.name + '  ·  ' + trisOf(def) + ' triangles', draw: () => { display(def, night); return frame(pointsOf(cast), 0.22, 0.12, night, 1.1); } })),
  { caption: 'Dragon-Maw, down the throat', draw: () => { const def = getGear('qi_launcher_t3'); display(def, night); return frame(pointsOf(cast), 1.05, 0.1, night, 1.05); } },
]);

const materialsSheet = () => sheet(6, 480, 640, MATERIAL_TIERS.flatMap((m) => WEAPON_CLASSES.map((c) => ({
  caption: getGear(c, m).name,
  draw: () => { display(getGear(c, m), false, -0.42); return frame(pointsOf(cast), 0.3, 0.1, false, 1.1); },
}))));

/** Every figure at the same camera distance. */
const held = (draw, night = false) => () => { terrace(night); clear(); draw(); const at = new THREE.Vector3(MID - 0.3, FLOOR + 1.5, MID); return shoot(at.clone().addScaledVector(dirOf(0.12, 0.1), 7.6), at, night, 31); };
/** heldGroup() at the anchor HeldItems uses on the player, beside an empty-handed cultivator. */
const anchored = (id, tier) => {
  const rig = wielder(null, false), gear = new GearRig(getGear(id, tier), { material }), group = heldGroup(gear);
  group.position.set(0.38, 1.05, -0.35);
  rig.root.add(group);
  cast.updateMatrixWorld(true);
  gear.update(1);
};
const heldScale = () => sheet(4, 800, 700, [
  ...STARS.map((def) => ({ caption: def.name + ' in the hand of the 1.8 cultivator', draw: held(() => wielder(def, false, { yaw: Math.PI - 0.75 })) })),
  { caption: 'heldGroup() on the HeldItems anchor: jian', draw: held(() => anchored('jian', 'jade_gold')) },
  { caption: 'heldGroup() on the HeldItems anchor: twin daggers', draw: held(() => anchored('twin_daggers', 'iron')) },
  { caption: 'heldGroup() on the HeldItems anchor: bamboo fire-tube', draw: held(() => anchored('qi_launcher_t1')) },
  { caption: 'Walking with the Zhanmadao', draw: held(() => wielder(getGear('greatsword', 'jade_gold'), false, { pose: 'walk', t: 0.35, yaw: Math.PI - 1.1 })) },
  { caption: 'Dragonfang at night', draw: held(() => wielder(getGear('dragonfang_blade'), true), true) },
]);

function door(def, angle, { night = false, inside = false, blast = false, figure = true } = {}) {
  const at = house(def);
  clear();
  const rig = new DoorRig(def, { material }).place(at);
  rig.angle = angle;
  if (!blast) cast.add(rig.root);
  else {
    debris = new MicroDebrisPool((x, y, z) => world.isSolidAt(x, y, z));
    scene.add(debris.mesh);
    debris.spawn(shatterDoor(def, at, angle));
    for (let i = 0; i < 7; i++) debris.update(1 / 60);
  }
  if (figure) { const f = wielder(getGear('dao', 'iron'), night, { yaw: 0.25 }); f.root.position.set(MID + def.width / 2 + (inside ? -1 : 0.6), FLOOR, DOOR_Z + (inside ? 3 : 3.4)); }
  const s = def.height / 4, target = new THREE.Vector3(MID + 0.5 * (def.width % 2), FLOOR + def.height * 0.5, DOOR_Z + 0.5);
  if (inside) return shoot(new THREE.Vector3(target.x + 1.2, FLOOR + 3.6 * s, DOOR_Z - 8.6), target, night, 42 * s);
  return shoot(target.clone().addScaledVector(dirOf(-0.16, 0.16), 12.5 * s), target, night, 28);
}
const HALF = MAX_SWING / 2, deg = (a) => Math.round((a * 180) / Math.PI) + '°';
const doorName = (def) => def.name + ' ' + def.size;

const SHEETS = {
  'showcase-day': () => showcase(false),
  'showcase-night': () => showcase(true),
  materials: materialsSheet,
  'held-scale': heldScale,
  doors: () => sheet(5, 800, 760, DOORS.flatMap((def) => [
    { caption: doorName(def) + '  ·  shut  ·  ' + new DoorRig(def, { material }).triangles + ' triangles', draw: () => door(def, 0) },
    { caption: 'half open, ' + deg(HALF), draw: () => door(def, HALF) },
    { caption: 'kicked wide, ' + deg(MAX_SWING), draw: () => door(def, MAX_SWING) },
    { caption: 'kicked wide, from inside', draw: () => door(def, MAX_SWING, { inside: true }) },
    { caption: 'blown to splinters', draw: () => door(def, 0, { blast: true }) },
  ])),
  'doors-night': () => sheet(4, 800, 760, [
    ...DOORS.map((def) => ({ caption: doorName(def) + ' by lantern light', draw: () => door(def, 0, { night: true }) })),
    ...DOORS.map((def) => ({ caption: doorName(def) + ', shut, from inside', draw: () => door(def, 0, { inside: true, figure: false }) })),
    ...DOORS.map((def) => ({ caption: doorName(def) + ', opened by hand, ' + deg(OPEN_SWING), draw: () => door(def, OPEN_SWING, { inside: true, night: true }) })),
  ]),
};

const VIEWS = [['front', 0, 0.06, false], ['three-quarter', 0.6, 0.25, false], ['side', Math.PI / 2, 0.06, false], ['back', Math.PI - 0.4, 0.2, false], ['from above', -0.3, 0.95, false], ['night', -0.5, 0.15, true]];
function detail(id) {
  const isDoor = id.includes('door') || id.includes('gate');
  return sheet(3, 1000, 820, VIEWS.map(([name, az, el, night]) => ({
    caption: id + ', ' + name,
    draw: () => {
      if (!isDoor) { display(getGear(id), night); return frame(pointsOf(cast), az, el, night); }
      terrace(night); clear();
      const rig = new DoorRig(getDoor(id), { material });
      rig.root.position.set(MID, FLOOR, MID); rig.angle = name === 'from above' ? MAX_SWING : 0;
      cast.add(rig.root);
      return frame(pointsOf(cast), az, el, night);
    },
  })));
}

const counts = [...GEAR.map((g) => [g.id, trisOf(g), g.budget]), ...DOORS.map((d) => [d.id, new DoorRig(d, { material }).triangles, d.budget])];
window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: [...GEAR, ...DOORS].map((d) => d.id),
  details: [...LAUNCHERS, ...LEGENDARIES, ...DOORS].map((d) => d.id),
  counts,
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
    name: 'gear-gallery',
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
      const file = path.join(OUT, `gear-gallery-${sheets.includes(name) ? name : `detail-${name.replace(':', '-')}`}.png`);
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
