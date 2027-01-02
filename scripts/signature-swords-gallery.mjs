/**
 * Renders the four signature swords with the game's own sky, lights and post-processing, and throws
 * their forms with the real `PlayerAvatar` and `TipTrail`.
 *
 *   node scripts/signature-swords-gallery.mjs                  # every sheet
 *   node scripts/signature-swords-gallery.mjs form-thunder     # only these sheets
 *   node scripts/signature-swords-gallery.mjs list             # what there is
 *
 * Writes into tmp/ (needs Playwright + Chromium), signature-swords-<sheet>.png:
 *   day, night                close-ups of each sword and its hilt, by evening sun and by lantern
 *   scale                     each sword carried by the 1.8-voxel player, at one scale
 *   elements, elements-night  four swords x five element looks
 *   grips                     the hands on the hilts, close
 *   form-<sword>              three combo hits and the Heavy, six frames each, with trails
 *   side-<sword>              the same from the left side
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

const VIRTUAL = 'virtual:signature-swords-gallery';
const PAGE = `<!doctype html><html><body style="margin:0"><script type="module" src="/@id/${VIRTUAL}"></script></body></html>`;

const PAGE_SCRIPT = /* js */ `
import * as THREE from 'three';
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { heldGroup } from '/src/voxel/gear/index.ts';
import { PlayerAvatar } from '/src/player/PlayerAvatar.ts';
import { PlayerState } from '/src/player/PlayerState.ts';
import { TipTrail } from '/src/combat/TipTrail.ts';
import { ELEMENTS, SIGNATURE_SWORD_IDS, SWORD_CARRIES, buildSignatureSword, movesOf, spinFigure, swatchOf } from '/src/voxel/signatureSwords/index.ts';

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48;
const B = { GRASS: 2, DIRT: 3, STONE: 4, TILE: 7, TIMBER: 10, SLATE: 13, LANTERN: 17 };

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
let stage = null;
/** A paved court; by night four lanterns stand round it. */
function court(night) {
  if (stage === night) return;
  stage = night;
  world.restore(meadow);
  world.fill(MID - 12, GROUND, MID - 12, MID + 12, GROUND, MID + 12, B.TILE);
  if (night) for (const [x, z] of [[MID - 9, MID + 2], [MID + 2, MID + 9], [MID - 6, MID - 6], [MID + 6, MID - 6]]) { world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER); world.setBlock(x, FLOOR + 2, z, B.LANTERN); }
  env.lanterns.rescan();
  chunks.flush();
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
  for (let i = 0; i < 3; i++) env.update(0.05);
  chunks.flush();
  env.render();
  return renderer.domElement;
}
const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
const around = (x, y, z, azimuth, elevation, dist, night, fov) => { const at = new THREE.Vector3(MID + x, FLOOR + y, MID + z); return shoot(at.clone().addScaledVector(dirOf(azimuth, elevation), dist), at, night, fov); };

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
    for (const p of points) { v.copy(p).sub(target); dist = Math.max(dist, v.dot(dir) + Math.abs(v.dot(right)) / th, v.dot(dir) + Math.abs(v.dot(up)) / tv); }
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

// ---------------------------------------------------------------------------- swords on show

/** A sword floating over the court, its flat to the camera, tipped over; a pair crosses. */
function display(id, element, night, lean) {
  court(night);
  cast.clear();
  const rig = buildSignatureSword(id, { material, element });
  for (const [item, k] of [[rig.right, 1], [rig.left, -1]]) {
    if (!item) continue;
    const tilt = new THREE.Group();
    tilt.add(item);
    item.rotation.y = k > 0 ? -Math.PI / 2 : Math.PI / 2;
    tilt.rotation.z = rig.left ? -k * 0.42 : lean;
    tilt.position.set(MID + (rig.left ? k * 0.3 : 0), FLOOR + 1.9, MID + k * 0.1);
    cast.add(tilt);
  }
  cast.updateMatrixWorld(true);
  rig.update(0.6);
  return rig;
}
const nameOf = (id) => buildSignatureSword(id, { material }).def.name;
const closeUps = (night) => sheet(4, 800, 900, [
  ...SIGNATURE_SWORD_IDS.map((id) => ({
    caption: nameOf(id) + '  ·  ' + buildSignatureSword(id, { material }).triangles + ' triangles',
    draw: () => { display(id, 'default', night, -0.5); return frame(pointsOf(cast), 0.25, 0.1, night, 1.08); },
  })),
  ...SIGNATURE_SWORD_IDS.map((id) => ({
    caption: 'the hilt',
    draw: () => { const rig = display(id, 'default', night, -0.5); const at = new THREE.Vector3(0, 0.12, 0).applyMatrix4(rig.right.matrixWorld); return shoot(at.clone().addScaledVector(dirOf(0.6, 0.3), 2.6), at, night, 30); },
  })),
]);
const elementSheet = (night) => sheet(5, 520, 620, SIGNATURE_SWORD_IDS.flatMap((id) => ELEMENTS.map((element) => ({
  caption: nameOf(id) + ', ' + element,
  draw: () => { display(id, element, night, -0.42); return frame(pointsOf(cast), 0.3, 0.1, night, 1.08); },
}))));

// ---------------------------------------------------------------------------- the player

/** The game's own avatar and ribbon, on a stand-in for the game around them. */
class Fighter {
  constructor(id, element = 'default') {
    this.id = id;
    this.root = new THREE.Group();
    cast.add(this.root);
    this.state = new PlayerState();
    this.state.mode = 'ground';
    this.state.onGround = true;
    this.state.position.set(MID, FLOOR, MID);
    this.avatar = new PlayerAvatar({ scene: this.root, tuning: { runSpeed: 9, flySpeed: 20 }, voxel: { fx: { burst() {} } } }, this.state);
    this.root.add(this.avatar.root);
    this.gear = buildSignatureSword(id, { material, element });
    const group = heldGroup(this.gear);
    group.rotation.x = 0;
    this.avatar.gripR.add(group);
    if (this.gear.left) { const l = new THREE.Group(); this.gear.left.position.set(0, 0, 0); l.add(this.gear.left); this.avatar.gripL.add(l); }
    const carry = SWORD_CARRIES[id];
    this.avatar.carry(carry.pose, { left: carry.left, offhand: this.gear.sockets.get('offhand') ?? null });
    this.trail = new TipTrail(this.root, swatchOf(id, element).glow.color);
    this.source = {
      playing: () => this.avatar.playing(),
      blade: (hand, base, tip) => {
        const p = hand === 'R' ? '' : 'L:', b = this.gear.sockets.get(p + 'base'), t = this.gear.sockets.get(p + 'tip');
        if (!b || !t) return false;
        b.getWorldPosition(base); t.getWorldPosition(tip);
        return true;
      },
    };
    this.time = 1;
    this.held = null;
    for (let i = 0; i < 60; i++) this.step(1 / 60);
  }
  step(dt) {
    this.time += dt;
    // (The frame draws where the move will be once \`update\` has advanced it.)
    const p = this.avatar.playing();
    spinFigure(this.avatar, p ? p.move : null, p ? (this.held ?? Math.min(1, p.t + dt / this.seconds)) : 0);
    this.avatar.update({ dt, time: this.time, visualYOffset: 0, fade: 1, facingLook: true, steering: false, cameraRoll: 0 });
    this.gear.update(this.time);
    this.avatar.root.updateMatrixWorld(true);
    this.trail.update(dt, this.source);
  }
  /** Throw \`move\` from the normalised time \`from\`, carrying on from whatever pose the body is in. */
  play(move, from = 0) { this.held = null; this.seconds = move.cue.seconds; this.avatar.play(move, move.cue.seconds, from); }
  hold(move, t) { this.held = t; this.seconds = 1; this.avatar.hold(move, t); for (let i = 0; i < 30; i++) this.step(1 / 60); this.held = null; this.avatar.hold(null); }
  until(t) {
    for (let i = 0; i < 4000; i++) { const p = this.avatar.playing(); if (!p || p.t >= t - 1e-4) return; this.step(Math.min(1 / 120, Math.max(1e-4, (t - p.t) * this.seconds))); }
  }
}
function fighter(id, night, element) {
  court(night);
  cast.clear();
  return new Fighter(id, element);
}

/** The six moments of each move worth a picture. */
const MOMENTS = {
  swallow_1: [0.14, 0.26, 0.36, 0.46, 0.58, 0.72], swallow_2: [0.2, 0.34, 0.48, 0.58, 0.66, 0.78], swallow_3: [0.2, 0.32, 0.4, 0.54, 0.7, 0.88], swallow_heavy: [0.16, 0.28, 0.39, 0.5, 0.61, 0.76],
  thunder_1: [0.1, 0.16, 0.28, 0.38, 0.46, 0.56], thunder_2: [0.12, 0.24, 0.4, 0.48, 0.56, 0.66], thunder_3: [0.1, 0.24, 0.34, 0.43, 0.6, 0.84], thunder_heavy: [0.16, 0.3, 0.385, 0.465, 0.55, 0.65],
  lotus_1: [0.1, 0.18, 0.3, 0.4, 0.5, 0.62], lotus_2: [0.1, 0.2, 0.34, 0.46, 0.6, 0.74], lotus_3: [0.2, 0.34, 0.5, 0.58, 0.65, 0.88], lotus_heavy: [0.16, 0.28, 0.382, 0.56, 0.7, 0.88],
  obsidian_1: [0.12, 0.24, 0.36, 0.45, 0.54, 0.64], obsidian_2: [0.1, 0.2, 0.32, 0.42, 0.54, 0.66], obsidian_3: [0.16, 0.3, 0.42, 0.55, 0.62, 0.68], obsidian_heavy: [0.16, 0.22, 0.28, 0.335, 0.38, 0.6],
};
const TITLES = {
  swallow_1: 'hit 1, alternating slashes', swallow_2: 'hit 2, spinning scissor cross', swallow_3: 'finisher, Rising Swallow Uppercut', swallow_heavy: 'Heavy, Twin Cyclone Dash',
  thunder_1: 'hit 1, diagonal cut', thunder_2: 'hit 2, wrist parry-slash', thunder_3: 'finisher, Sky-Piercing Lunge', thunder_heavy: 'Heavy, Three-Point Thrust Flurry',
  lotus_1: 'hit 1, wide sweep', lotus_2: 'hit 2, reverse spin-cut', lotus_3: 'finisher, 360 Spinning Overhead Cleave', lotus_heavy: 'Heavy, Lotus Rising Cleave',
  obsidian_1: 'hit 1, diagonal cleave', obsidian_2: 'hit 2, low return', obsidian_3: 'finisher, 360 Whirlwind Slam', obsidian_heavy: 'Heavy, Earth-Splitter Vault Slam',
};
const DISTANCE = { cloud_swallow_sabers: 8.6, thunder_jade_jian: 8.2, crimson_lotus_dao: 9.8, obsidian_greatsword: 10.4 };

/** Four rows of six: the combo thrown straight through, then the Heavy from ready. */
function form(id, azimuth) {
  const moves = movesOf(id);
  let f = null;
  return sheet(6, 520, 600, moves.flatMap((move, row) => MOMENTS[move.id].map((t, i) => ({
    caption: (i === 0 ? TITLES[move.id] : move.id) + '  ·  t = ' + t.toFixed(2),
    draw: () => {
      if (row === 0 && i === 0) f = fighter(id, false);
      if (i === 0) {
        if (row > 0) f.until(1);
        if (row === 3) { for (let k = 0; k < 40; k++) f.step(1 / 60); f.hold(move, move.marks.anticipate); f.play(move, move.marks.anticipate); } else f.play(move);
      }
      f.until(t);
      return around(0, 1.55, id === 'thunder_jade_jian' ? -0.8 : -0.4, azimuth, 0.14, DISTANCE[id] * 1.08, false, 28);
    },
  }))));
}

const SHORT = { swallow: 'cloud_swallow_sabers', thunder: 'thunder_jade_jian', lotus: 'crimson_lotus_dao', obsidian: 'obsidian_greatsword' };
const SHEETS = {
  day: () => closeUps(false),
  night: () => closeUps(true),
  elements: () => elementSheet(false),
  'elements-night': () => elementSheet(true),
  scale: () => sheet(4, 760, 860, [false, true].flatMap((night) => SIGNATURE_SWORD_IDS.map((id) => ({
    caption: nameOf(id) + ', carried by the 1.8 cultivator' + (night ? ', night' : ''),
    draw: () => { fighter(id, night); return around(-0.1, 1.55, -0.2, Math.PI - 0.7, 0.1, 8.4, night, 28); },
  })))),
  grips: () => sheet(4, 700, 620, [Math.PI - 0.6, Math.PI + 0.9].flatMap((az) => SIGNATURE_SWORD_IDS.map((id) => ({
    caption: nameOf(id) + ', in the hands' + (az > Math.PI ? ', from the left' : ''),
    draw: () => { fighter(id, false); return around(0, 1.2, -0.3, az, 0.18, 3.4, false, 28); },
  })))),
  ...Object.fromEntries(Object.entries(SHORT).flatMap(([k, id]) => [['form-' + k, () => form(id, Math.PI - 0.8)], ['side-' + k, () => form(id, Math.PI + 1.35)]])),
};
window.__gallery = { sheets: Object.keys(SHEETS), draw: (name) => SHEETS[name]() };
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
    name: 'signature-swords-gallery',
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
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
  page.setDefaultTimeout(900000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(`http://127.0.0.1:${http.address().port}/`);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
  return page;
}
try {
  const first = await open();
  await mkdir(OUT, { recursive: true });
  const sheets = await first.evaluate(() => __gallery.sheets);
  if (ONLY.includes('list')) console.log(sheets.join('\n'));
  else {
    for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
    const queue = ONLY.length ? [...ONLY] : [...sheets];
    const work = async (page) => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
        const t0 = Date.now(), url = await page.evaluate((n) => __gallery.draw(n), name);
        const file = path.join(OUT, `signature-swords-${name}.png`);
        await writeFile(file, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
        console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    };
    await Promise.all([work(first), ...(queue.length > 1 ? [open().then(work)] : [])]);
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
