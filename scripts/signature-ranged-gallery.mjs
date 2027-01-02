/**
 * Renders the four signature ranged weapons, and their firing forms on the real player avatar, with the
 * game's own sky, lights and post-processing.
 *
 *   node scripts/signature-ranged-gallery.mjs                     # every sheet, two browsers at a time
 *   node scripts/signature-ranged-gallery.mjs night elements      # only these sheets
 *   node scripts/signature-ranged-gallery.mjs celestial_longbow   # one weapon's firing strips
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   signature-ranged-closeup-day.png    each weapon whole, close up and drawn, in the evening sun
 *   signature-ranged-closeup-night.png  the same by lantern light
 *   signature-ranged-scale.png          all four and their projectiles beside the 1.8-voxel cultivator
 *   signature-ranged-elements.png       the five element swatches of every weapon
 *   signature-ranged-elements-night.png the same by lantern light
 *   signature-ranged-stances.png        the ready stance and the full draw, from two sides
 *   signature-ranged-strip-<id>.png     six frames each of shots 1, 2, the finisher and the charged shot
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

const VIRTUAL = 'virtual:signature-ranged-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { PlayerAvatar } from '/src/player/PlayerAvatar.ts';
import { PlayerState } from '/src/player/PlayerState.ts';
import { TipTrail } from '/src/combat/TipTrail.ts';
import { createTuning } from '/src/tuning.ts';
import { ELEMENTS, OVERCHARGE, SIGNATURE_RANGED, applyRootMotion, buildProjectile, buildSignatureRanged, formOf, getSignatureRanged } from '/src/voxel/signatureRanged/index.ts';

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

const REST = { draw: 0, crank: 0, load: 1, loadL: 1, pull: 0, on: 1 };
/** A weapon floating over the terrace in profile, shooting to the right. Pairs stand side by side. */
function display(id, { element = 'default', state = {}, t = 0.6, x = 0, night = false } = {}) {
  const rig = buildSignatureRanged(id, { element, material, lights: false });
  rig.apply({ ...REST, ...state });
  for (const [item, k] of [[rig.right, 1], [rig.left, -1]]) {
    if (!item) continue;
    const tilt = new THREE.Group();
    tilt.add(item);
    // +Y to the right and +Z up; a pair stands points up, fanned to the camera.
    if (rig.left) { item.rotation.y = -Math.PI / 2; tilt.rotation.z = -k * 0.3; }
    else tilt.rotation.set(-Math.PI / 2, 0, -Math.PI / 2);
    tilt.position.set(MID + x + (rig.left ? k * 0.42 : 0), FLOOR + 1.5, MID);
    cast.add(tilt);
  }
  cast.updateMatrixWorld(true);
  rig.update(t);
  return rig;
}

// The game's own player, posed by the game's own code, holding the weapon as HeldItems mounts it.
const voxel = { fx: { burst() {} } };
function fighter(id, { x = 0, z = 0, yaw = 0, element = 'default' } = {}) {
  const state = new PlayerState();
  state.position.set(MID + x, FLOOR, MID + z);
  state.velocity.set(0, 0, 0);
  state.onGround = true; state.mode = 'ground'; state.yaw = yaw;
  const avatar = new PlayerAvatar({ scene: cast, tuning: createTuning(), voxel }, state);
  cast.add(avatar.root);
  const f = { avatar, state, rig: null, trail: null, time: 1, now: null, shots: [] };
  if (id) {
    f.rig = buildSignatureRanged(id, { element, material });
    f.form = formOf(id);
    for (const [item, grip] of [[f.rig.right, avatar.gripR], [f.rig.left, avatar.gripL]]) if (item) { item.rotation.x = -Math.PI / 2; grip.add(item); }
    avatar.carry(f.form.carry.pose, { left: true, offhand: f.rig.sockets.get('offhand') ?? null });
  }
  f.trail = new TipTrail(cast);
  step(f, 1 / 60, 40);
  return f;
}
const A = new THREE.Vector3(), C = new THREE.Vector3();
/** Advance the game's own update by \`n\` frames of \`dt\`. */
function step(f, dt, n = 1) {
  for (let i = 0; i < n; i++) {
    f.time += dt;
    const p = f.avatar.playing(), m = f.now;
    const t = m ? (p ? p.t : 1) : 0;
    if (f.rig) { f.rig.play(m, t); f.rig.update(f.time); }
    f.avatar.update({ dt, time: f.time, visualYOffset: 0, fade: 1, facingLook: true, steering: false, cameraRoll: 0 });
    if (m) applyRootMotion(f.avatar.root, m.root(f.avatar.playing()?.t ?? 1));
    // What has been loosed flies on; what is loosed this frame leaves the muzzle.
    const now = m ? (f.avatar.playing()?.t ?? 1) : 0;
    if (m) m.shots.forEach((s, k) => { if (now >= s.t && f.last < s.t) loose(f, m, s); });
    for (const s of f.shots) { s.age += dt; s.node.position.copy(s.from).addScaledVector(s.dir, s.age * s.speed); s.node.visible = s.age * s.speed < 3.4; }
    f.last = now;
    f.trail.update(dt, { playing: () => f.avatar.playing(), blade: (hand, base, tip) => {
      // Ribbons are for thrown hands; a bow draws none.
      if (!f.rig || !f.rig.left || !m.shots.some((s) => s.hand === hand && f.avatar.playing() && f.avatar.playing().t <= s.t + 0.1)) return false;
      const pre = hand === 'L' ? 'L:' : '';
      f.rig.sockets.get(pre + 'base').getWorldPosition(base); f.rig.sockets.get(pre + 'tip').getWorldPosition(tip);
      return true;
    } });
  }
  cast.updateMatrixWorld(true);
}
function loose(f, m, s) {
  const pre = s.hand === 'L' ? 'L:' : '', def = f.rig.weapon;
  const from = f.rig.sockets.get(pre + 'base').getWorldPosition(new THREE.Vector3()), q = f.rig.sockets.get(pre + 'base').getWorldQuaternion(new THREE.Quaternion());
  for (let i = 0; i < s.count; i++) {
    const a = s.count > 1 ? (i / (s.count - 1) - 0.5) * s.spread : 0;
    const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q).applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    const node = buildProjectile(def.projectile, { material });
    if (m === f.form.heavy && def.id === 'celestial_longbow') node.scale.setScalar(OVERCHARGE);
    node.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
    node.position.copy(from);
    cast.add(node);
    f.shots.push({ node, from, dir, age: 0, speed: 9 });
  }
}
/** The whole ready stance: the chain held at its first frame (\`carry\` alone is arms only). */
function ready(f) { f.now = f.form.light[0]; f.last = 0; f.avatar.hold(f.now.move, 0); step(f, 1 / 60, 20); }
/** Play move \`which\` of the form from the one before it, and stop at normalised time \`t\`. */
function playTo(f, which, t) {
  ready(f);
  f.avatar.hold(null);
  const chain = which === 3 ? [f.form.heavy] : f.form.light.slice(0, which + 1);
  chain.forEach((m, i) => {
    const end = i === chain.length - 1 ? t : 1, n = Math.max(1, Math.round(end * m.seconds * 60));
    if (i === chain.length - 1) { f.shots.forEach((s) => s.node.removeFromParent()); f.shots = []; }
    f.now = m; f.last = 0;
    f.avatar.play(m.move, m.seconds);
    step(f, (end * m.seconds) / n, n);
  });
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

const trisOf = (d) => buildSignatureRanged(d.id, { material }).triangles;
const all = (tile) => SIGNATURE_RANGED.map(tile);
const FULL = { spirit_horn_bow: { draw: 0.5 }, celestial_longbow: { draw: 0.54 }, zhuge_repeating_crossbow: { draw: 0.2, crank: 1 }, jade_throwing_knives: {} };
/** Where a close-up looks, from the fist: to the right, and up. */
const FOCUS = { spirit_horn_bow: [0.02, 0.12, 1.5], celestial_longbow: [0.02, 0.06, 1.6], zhuge_repeating_crossbow: [0.3, 0.3, 1.9], jade_throwing_knives: [0.42, 0.35, 1.8] };
const tile = (caption, draw) => ({ caption, draw });
const closeups = (night) => sheet(3, 1000, 860, all((d) => [
  tile(d.name + '  ·  ' + trisOf(d) + ' triangles', () => { terrace(night); cast.clear(); display(d.id); return frame(pointsOf(cast), 0.35, 0.12, night, 1.08); }),
  tile(d.name + ', close up', () => {
    terrace(night); cast.clear(); display(d.id);
    const [x, y, dist] = FOCUS[d.id], at = new THREE.Vector3(MID + x, FLOOR + 1.5 + y, MID);
    return shoot(at.clone().addScaledVector(dirOf(0.6, 0.22), dist), at, night, 30);
  }),
  tile(d.bow ? d.name + ', drawn' : d.name + ', other side', () => { terrace(night); cast.clear(); display(d.id, { state: FULL[d.id] }); return frame(pointsOf(cast), d.bow ? -0.55 : Math.PI + 0.4, 0.2, night, 1.08); }),
]).flat());

const elements = (night) => sheet(5, 560, 640, all((d) => ELEMENTS.map((element) => tile(d.name.split(' ').slice(-2).join(' ') + ', ' + element, () => {
  terrace(night); cast.clear(); display(d.id, { element }); return frame(pointsOf(cast), 0.4, 0.14, night, 1.06);
}))).flat());

/** Every figure at the same camera distance; \`az\` 0 looks it in the face, +PI/2 from its left. */
const camera3 = (az, el, dist, up = 1.1, fov = 31, fwd = 0) => {
  // (The fighter faces -Z.)
  const at = new THREE.Vector3(MID, FLOOR + up, MID - fwd);
  return shoot(at.clone().addScaledVector(dirOf(az + Math.PI, el), dist), at, false, fov);
};
const TIMES = {
  spirit_horn_bow: [[0.14, 0.3, 0.45, 0.5, 0.7, 1], [0.14, 0.3, 0.41, 0.48, 0.68, 1], [0.14, 0.34, 0.44, 0.58, 0.66, 0.85], [0.14, 0.27, 0.5, 0.65, 0.78, 1]],
  celestial_longbow: [[0.16, 0.3, 0.5, 0.56, 0.7, 1], [0.14, 0.28, 0.45, 0.5, 0.68, 1], [0.16, 0.34, 0.54, 0.6, 0.74, 1], [0.16, 0.3, 0.55, 0.68, 0.8, 1]],
  zhuge_repeating_crossbow: [[0.14, 0.26, 0.31, 0.5, 0.64, 1], [0.2, 0.3, 0.38, 0.55, 0.68, 1], [0.12, 0.28, 0.42, 0.58, 0.74, 1], [0.12, 0.28, 0.5, 0.64, 0.7, 0.88]],
  jade_throwing_knives: [[0.1, 0.22, 0.34, 0.45, 0.62, 1], [0.08, 0.2, 0.32, 0.43, 0.6, 1], [0.18, 0.34, 0.46, 0.56, 0.68, 0.86], [0.12, 0.3, 0.42, 0.52, 0.6, 0.8]],
};
const NAMES = {
  spirit_horn_bow: ['shot 1, draw and loose', 'shot 2, stepping snap shot', 'finisher, Vaulting Volley', 'charged, Piercing Draw'],
  celestial_longbow: ['shot 1, grand draw', 'shot 2, lofted', 'finisher, Arrow Rain', 'charged, Spirit Lance'],
  zhuge_repeating_crossbow: ['burst 1', 'burst 2, stepping', 'finisher, sweeping burst', 'charged, kneeling bolt'],
  jade_throwing_knives: ['throw 1, right whip', 'throw 2, left cross', 'finisher, Fan of Knives', 'charged, leaping volley'],
};
const VIEW = { spirit_horn_bow: 1.15, celestial_longbow: 1.15, zhuge_repeating_crossbow: 0.9, jade_throwing_knives: 0.6 };
const strips = (id) => sheet(6, 560, 660, [0, 1, 2, 3].flatMap((which) => TIMES[id][which].map((t) => tile(NAMES[id][which] + '  ·  ' + t.toFixed(2), () => {
  terrace(false); cast.clear();
  const f = fighter(id);
  playTo(f, which, t);
  const high = which === 2 && id === 'spirit_horn_bow' || which === 3 && id === 'jade_throwing_knives' ? 1.7 : which === 2 && id === 'celestial_longbow' ? 1.4 : 1.1;
  return camera3(VIEW[id], 0.1, high > 1.5 ? 8.4 : high > 1.2 ? 7.4 : id === 'celestial_longbow' ? 7 : 5.9, high === 1.1 && id === 'celestial_longbow' ? 1.3 : high, 31, 0.25);
}))));

const stances = () => sheet(6, 560, 700, [
  ...all((d) => [0.5, 1.4, 3.6].map((az) => tile(d.name + ', ready', () => { terrace(false); cast.clear(); ready(fighter(d.id)); return camera3(az, 0.1, 5.2, 1.05); }))).flat(),
  ...all((d) => [0.5, 1.4, 3.6].map((az) => tile(d.name + ', held at full charge', () => {
    terrace(false); cast.clear();
    const f = fighter(d.id), m = f.form.heavy;
    f.now = m; f.last = 0; f.avatar.play(m.move, m.seconds);
    const n = Math.round(m.move.marks.anticipate * m.seconds * 60);
    step(f, (m.move.marks.anticipate * m.seconds) / n, n);
    return camera3(az, 0.1, 5.2, d.id === 'jade_throwing_knives' ? 1.9 : 1.05);
  }))).flat(),
]);

const scale = () => sheet(1, 2400, 1100, [tile('The cultivator, 1.8 tall, and each weapon at its own scale with what it shoots', () => {
  terrace(false); cast.clear();
  fighter(null, { x: -3.7, yaw: Math.PI });
  all((d) => d.id).forEach((id, i) => {
    const x = [-2.1, -0.75, 1.35, 2.95][i];
    display(id, { x });
    const p = buildProjectile(getSignatureRanged(id).projectile, { material });
    p.rotation.y = -Math.PI / 2;
    p.position.set(MID + x - 0.35, FLOOR + 0.35, MID);
    cast.add(p);
  });
  return frame(pointsOf(cast), 0.05, 0.06, false, 1.04);
})]);

const SHEETS = {
  'closeup-day': () => closeups(false), 'closeup-night': () => closeups(true),
  scale, elements: () => elements(false), 'elements-night': () => elements(true), stances,
};

window.__gallery = {
  sheets: Object.keys(SHEETS),
  ids: SIGNATURE_RANGED.map((d) => d.id),
  counts: SIGNATURE_RANGED.map((d) => [d.id, trisOf(d), d.budget]),
  draw: (name) => (SHEETS[name] ? SHEETS[name]() : strips(name)),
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
    name: 'signature-ranged-gallery',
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
  page.on('pageerror', (e) => { console.log('[page error]', e.message); process.exit(1); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 30000, polling: 100 });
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
      const file = path.join(OUT, `signature-ranged-${sheets.includes(name) ? name : `strip-${name}`}.png`);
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
