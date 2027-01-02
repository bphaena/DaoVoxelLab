/**
 * Renders the six legendary boss weapons with the game's own sky, lights and post-processing.
 *
 *   node scripts/legendary-weapons-gallery.mjs                    # every sheet, two browsers at a time
 *   node scripts/legendary-weapons-gallery.mjs night held         # only these sheets
 *   node scripts/legendary-weapons-gallery.mjs mountain_cleaver   # one weapon from all sides
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   legendary-weapons-golden-hour.png   all six in the evening sun
 *   legendary-weapons-night.png         the same by lantern light
 *   legendary-weapons-held.png          in the hands of the 1.8-voxel cultivator, all at one scale
 *   legendary-weapons-poses.png         walking, raised to strike, and heldGroup() on the player's anchor
 *   legendary-weapons-motion.png        secondary motion at three moments
 *   legendary-weapons-scale.png         all six stood in a row beside the cultivator and the iron tier
 *   legendary-weapons-detail-<id>.png   one weapon from all sides and close up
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

const VIRTUAL = 'virtual:legendary-weapons-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { EntityRig, applyPose, createEntityMaterial, getEntity } from '/src/voxel/entities/index.ts';
import { GearRig, getGear, heldGroup, wieldGear } from '/src/voxel/gear/index.ts';
import { LEGENDARY_WEAPONS, getLegendaryWeapon } from '/src/voxel/legendaryGear/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48;
const B = { GRASS: 2, DIRT: 3, TILE: 7, TIMBER: 10, LANTERN: 17 };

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

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = null;
function terrace(night) {
  if (stage === night) return;
  stage = night;
  world.restore(meadow);
  world.fill(MID - 12, GROUND, MID - 12, MID + 12, GROUND, MID + 12, B.TILE);
  if (night) for (const [x, z] of [[MID - 4, MID + 4], [MID + 5, MID + 2], [MID - 9, MID - 7], [MID + 8, MID - 6]]) {
    world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER);
    world.setBlock(x, FLOOR + 2, z, B.LANTERN);
  }
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- cast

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

/** A weapon floating over the terrace, flat side to the camera, tipped to the right. Pairs cross. */
function display(def, night, { lean = -0.6, t = 0.6 } = {}) {
  terrace(night);
  cast.clear();
  const rig = new GearRig(def, { material, lights: night });
  for (const [item, k] of [[rig.right, 1], [rig.left, -1]]) {
    if (!item) continue;
    const tilt = new THREE.Group();
    tilt.add(item);
    item.rotation.y = k < 0 ? Math.PI / 2 : -Math.PI / 2;
    tilt.rotation.z = rig.left ? -k * 0.35 : lean;
    tilt.position.set(MID + (rig.left ? k * 0.45 : 0), FLOOR + 1.9, MID + k * 0.12);
    cast.add(tilt);
  }
  cast.updateMatrixWorld(true);
  rig.update(t);
  return rig;
}

/** The cultivator with something in hand. \`raise\` lifts the forearms, \`aim\` overrides the weapon's pitch. */
function wielder(def, { x = 0, yaw = Math.PI - 0.5, t = 1.3, pose = 'idle', raise = 0.78, aim } = {}) {
  const body = getEntity('cultivator'), pair = def && def.parts.length > 1;
  const bones = body.bones.map((b) => (b.id === 'armR' ? { ...b, rest: [raise, 0, 0.07] } : b.id === 'armL' && pair ? { ...b, rest: [raise, 0, -0.07] } : b));
  const rig = new EntityRig({ ...body, bones }, { material, gear: [] });
  if (def) wieldGear(rig, def);
  if (aim !== undefined) { rig.mods.aimR = aim; if (pair) rig.mods.aimL = aim; }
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

const trisOf = (def) => new GearRig(def, { material }).triangles;
const all = (tile) => LEGENDARY_WEAPONS.map(tile);
const showcase = (night) => sheet(3, 1000, 860, all((def) => ({
  caption: def.name + '  ·  ' + def.weaponClass + '  ·  ' + trisOf(def) + ' triangles',
  draw: () => { display(def, night); return frame(pointsOf(cast), 0.22, 0.12, night, 1.06); },
})));

/** Every figure at the same camera distance. */
const figure = (draw, night = false, up = 1.5, azimuth = 0.12) => () => {
  terrace(night); cast.clear(); draw();
  const at = new THREE.Vector3(MID - 0.3, FLOOR + up, MID);
  return shoot(at.clone().addScaledVector(dirOf(azimuth, 0.1), 7.6), at, night, 31);
};
const anchored = (def) => {
  const rig = wielder(null), gear = new GearRig(def, { material }), group = heldGroup(gear);
  group.position.set(0.38, 1.05, -0.35);
  rig.root.add(group);
  cast.updateMatrixWorld(true);
  gear.update(1);
};
const SHEETS = {
  'golden-hour': () => showcase(false),
  night: () => showcase(true),
  held: () => sheet(4, 800, 800, [
    ...all((def) => ({ caption: def.name + ', 1.8 cultivator', draw: figure(() => wielder(def, { yaw: Math.PI - 0.75 })) })),
    ...['blood_moon_jian', 'mountain_cleaver'].map((id) => ({ caption: getLegendaryWeapon(id).name + ' by lantern light', draw: figure(() => wielder(getLegendaryWeapon(id), { yaw: Math.PI - 0.75 }), true) })),
  ]),
  poses: () => sheet(6, 560, 700, [
    ...all((def) => ({ caption: def.weaponClass + ', walking', draw: figure(() => wielder(def, { pose: 'walk', t: 0.35, yaw: Math.PI - 1.2 })) })),
    ...all((def) => ({ caption: def.weaponClass + ', raised to strike', draw: figure(() => wielder(def, { raise: 2.3, aim: 2.2, yaw: Math.PI - 1.2 }), false, 1.8) })),
    ...all((def) => ({ caption: def.weaponClass + ', heldGroup() on the player anchor', draw: figure(() => anchored(def)) })),
  ]),
  motion: () => sheet(6, 560, 700, [0, 0.8, 2.1].flatMap((t) => all((def) => ({
    caption: def.weaponClass + ' at ' + t.toFixed(1) + ' s', draw: () => { display(def, false, { t, lean: -0.3 }); return frame(pointsOf(cast), 0.5, 0.12, false, 1.08); },
  })))),
  scale: () => sheet(1, 2400, 1100, [{
    caption: 'Left to right: the forged iron weapon of each class, then its legendary; cultivator 1.8 tall',
    draw: () => {
      terrace(false); cast.clear();
      wielder(null, { x: -5.4, yaw: Math.PI });
      LEGENDARY_WEAPONS.forEach((def, i) => [getGear(def.weaponClass, 'iron'), def].forEach((d, k) => {
        const rig = new GearRig(d, { material }), low = new THREE.Box3().setFromObject(rig.right).min.y;
        rig.right.rotation.y = -Math.PI / 2;
        rig.right.position.set(MID - 4.3 + i * 1.75 + k * 0.72, FLOOR + 0.05 - low, MID);
        cast.add(rig.right);
        cast.updateMatrixWorld(true);
        rig.update(0.3);
      }));
      return frame(pointsOf(cast), 0.05, 0.08, false, 1.03);
    },
  }]),
};

const VIEWS = [['flat', 0, 0.05, false], ['three-quarter', 0.8, 0.25, false], ['edge on', Math.PI / 2, 0.06, false], ['other side', Math.PI - 0.4, 0.2, false], ['close up', 0.35, 0.15, false, 1], ['close up at night', 0.35, 0.15, true, 1]];
/** Height above the fist that the close-up looks at. */
const FOCUS = { cloud_splitter_staff: 1.25, blood_moon_jian: 0.4, sky_piercing_halberd: 1.75, nine_tails_daggers: 0.25, mountain_cleaver: 0.45, phoenix_ring_dao: 0.45 };
const detail = (id) => sheet(3, 1000, 820, VIEWS.map(([name, az, el, night, close]) => ({
  caption: getLegendaryWeapon(id).name + ', ' + name,
  draw: () => {
    const rig = display(getLegendaryWeapon(id), night, { lean: close ? -0.25 : -0.6 });
    if (!close) return frame(pointsOf(cast), az, el, night);
    const at = rig.right.localToWorld(new THREE.Vector3(0, FOCUS[id], 0));
    return shoot(at.clone().addScaledVector(dirOf(az, el), 2.5), at, night, 30);
  },
})));

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: LEGENDARY_WEAPONS.map((d) => d.id),
  counts: LEGENDARY_WEAPONS.map((d) => [d.id, trisOf(d), d.budget]),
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
    name: 'legendary-weapons-gallery',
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
async function open() {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1000, height: 820 } });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
  return page;
}
try {
  const first = await open();
  await mkdir(OUT, { recursive: true });
  const { sheets, ids, counts } = await first.evaluate(() => ({ sheets: __gallery.sheets, ids: __gallery.ids, counts: __gallery.counts }));
  const known = [...sheets, ...ids];
  for (const name of ONLY) if (!known.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${known.join(', ')}`);
  const queue = ONLY.length ? [...ONLY] : known;
  const work = async (page) => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const t0 = Date.now(), url = await page.evaluate((n) => __gallery.draw(n), name);
      const file = path.join(OUT, `legendary-weapons-${sheets.includes(name) ? name : `detail-${name}`}.png`);
      await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
      console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    }
  };
  await Promise.all([work(first), ...(queue.length > 1 ? [open().then(work)] : [])]);
  for (const [id, n, budget] of counts) {
    console.log(`${id}: ${n} / ${budget} triangles`);
    if (n > budget) failed = true;
  }
} catch (err) {
  failed = true;
  console.error(err);
} finally {
  await Promise.all(browsers.map((b) => b.close()));
  http.close();
  await vite.close();
}
process.exit(failed ? 1 : 0);
