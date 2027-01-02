/**
 * Renders the four special weapons (`src/voxel/signatureSpecial`) with the game's own sky, lights and
 * post-processing; the moves are thrown by the real `PlayerAvatar` and leave the real `TipTrail`.
 *
 *   node scripts/signature-special-gallery.mjs                    # every sheet, two browsers at a time
 *   node scripts/signature-special-gallery.mjs elements combo-iron_war_fan   # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   signature-special-closeup-day.png / -night.png   each weapon from two sides
 *   signature-special-elements.png / -night.png      the five element variants side by side
 *   signature-special-scale.png                      carried by the 1.8-voxel cultivator, one scale
 *   signature-special-grips.png                      the hands on the grips, close up
 *   signature-special-contact.png                    the holds nearest the body, close up
 *   signature-special-combo-<id>.png                 three hits and the Heavy, six frames each
 *   signature-special-combo-night.png                the finishers after dark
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

const VIRTUAL = 'virtual:signature-special-gallery';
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
import { createTuning } from '/src/tuning.ts';
import { TipTrail } from '/src/combat/TipTrail.ts';
import { heavyTiming, lightTiming } from '/src/combat/strikeTiming.ts';
import { ELEMENTS, SPECIAL_FORMS, SPECIAL_IDS, buildSpecial, getSpecial, swatchOf, turnAt } from '/src/voxel/signatureSpecial/index.ts';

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

// ---------------------------------------------------------------------------- stage

world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
const meadow = world.snapshot();
let stage = null;
const lamp = (x, z, h = 2) => { world.fill(x, FLOOR, z, x, FLOOR + h - 1, z, B.TIMBER); world.setBlock(x, FLOOR + h, z, B.LANTERN); };
function terrace(night = false) {
  if (stage === night) return;
  stage = night;
  world.restore(meadow);
  world.fill(MID - 14, GROUND, MID - 14, MID + 14, GROUND, MID + 14, B.TILE);
  if (night) for (const [x, z] of [[MID - 7, MID + 1], [MID + 6, MID - 4], [MID, MID + 9]]) lamp(x, z);
  env.lanterns.rescan();
  chunks.flush();
}

// ---------------------------------------------------------------------------- cast

let player = null;
function clear() {
  if (player) { player.avatar.dispose(); player = null; }
  cast.clear();
}
/** Every visible vertex, for framing that hugs the model rather than its box. */
function pointsOf(o) {
  cast.updateMatrixWorld(true);
  const out = [];
  o.traverseVisible((m) => {
    if (!m.isMesh || m.name.startsWith('tipTrail')) return;
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i += 2) out.push(new THREE.Vector3().fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld));
  });
  return out;
}

/** A weapon floating over the terrace, flat side to the camera, tipped \`lean\`. Pairs stand side by side. */
function display(id, element, night, lean = -0.5) {
  terrace(night);
  clear();
  const rig = buildSpecial(id, { element, material });
  for (const [item, k] of [[rig.right, 1], [rig.left, -1]]) {
    if (!item) continue;
    const tilt = new THREE.Group();
    tilt.add(item);
    item.rotation.y = (-k * Math.PI) / 2;
    tilt.rotation.z = rig.left ? -k * 0.25 : lean;
    tilt.position.set(MID + (rig.left ? k * 0.32 : 0), FLOOR + 1.9, MID + k * 0.12);
    cast.add(tilt);
  }
  cast.updateMatrixWorld(true);
  rig.update(0.6);
  return rig;
}

/** The player's own figure with a special weapon in its grips, stepped by hand. It faces -Z, turned by \`yaw\`. */
function wielder(id, element, { yaw = 0, trail = true } = {}) {
  const state = new PlayerState();
  state.onGround = true;
  state.mode = 'ground';
  const spot = new THREE.Group(), pivot = new THREE.Group();
  spot.position.set(MID, FLOOR, MID);
  spot.rotation.y = yaw;
  spot.add(pivot);
  cast.add(spot);
  const ctx = { scene: pivot, tuning: createTuning(), voxel: { fx: { burst() {} } } };
  const avatar = new PlayerAvatar(ctx, state);
  pivot.add(avatar.root);
  const rig = buildSpecial(id, { element, material }), form = SPECIAL_FORMS[id];
  for (const [item, grip] of [[rig.right, avatar.gripR], [rig.left, avatar.gripL]]) {
    if (!item) continue;
    // (Laid forward, as the grips and \`heldGroup\` have it.)
    item.rotation.x = -Math.PI / 2;
    grip.add(item);
  }
  for (const n of rig.nodes) if (n.isMesh) n.castShadow = true;
  avatar.carry(form.carry.pose, { left: form.carry.left, offhand: rig.sockets.get('offhand') ?? null });
  const g = swatchOf(id, element).glow, ribbon = trail ? new TipTrail(cast, g.color) : null;
  // TipTrail's shader raises the uv across the ribbon to the fourth power; on a ribbon seen exactly edge-on,
  // multisampling extrapolates that uv far past 1 and the pixel blows out. Clamped here, for these pictures only.
  if (ribbon) cast.traverse((o) => { if (o.name.startsWith('tipTrail')) o.material.fragmentShader = o.material.fragmentShader.replace('float edge = vAcross * vAcross;', 'float across = clamp(vAcross, 0.0, 1.0); float edge = across * across;'); });
  const source = {
    playing: () => avatar.playing(),
    blade(hand, base, tip) {
      const p = hand === 'L' ? 'L:' : '', b = rig.sockets.get(p + 'base'), t = rig.sockets.get(p + 'tip');
      if (!b || !t) return false;
      b.getWorldPosition(base); t.getWorldPosition(tip);
      return true;
    },
  };
  let time = 1;
  const step = (dt) => {
    time += dt;
    avatar.update({ dt, time, visualYOffset: 0, fade: 1, facingLook: false, steering: false, cameraRoll: 0 });
    const now = avatar.playing();
    pivot.rotation.y = now ? turnAt(now.move, now.t) : 0;
    cast.updateMatrixWorld(true);
    rig.update(time);
    cast.updateMatrixWorld(true);
    ribbon?.update(dt, source);
  };
  for (let i = 0; i < 60; i++) step(1 / 60);
  player = { avatar, rig, form, step, root: spot };
  return player;
}

/** Throw \`move\` and stop at the normalised time \`t\`, in fine steps so the ribbon is whole. */
function throwTo(p, move, from, duration, t) {
  p.avatar.play(move, duration, from);
  const span = (t - from) * duration, n = Math.max(1, Math.round(span * 120));
  for (let i = 0; i < n; i++) p.step(span / n);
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

const nameOf = (id) => getSpecial(id).name;
const trisOf = (id, element) => buildSpecial(id, { element, material }).triangles;

const closeup = (night) => sheet(4, 800, 760, SPECIAL_IDS.flatMap((id) => [
  { caption: nameOf(id) + '  ·  ' + trisOf(id) + ' triangles', draw: () => { display(id, 'default', night); return frame(pointsOf(cast), 0.22, 0.1, night, 1.08); } },
  { caption: 'the other side', draw: () => { display(id, 'default', night); return frame(pointsOf(cast), Math.PI - 0.55, 0.2, night, 1.08); } },
]));
const elements = (night) => sheet(5, 560, 620, SPECIAL_IDS.flatMap((id) => ELEMENTS.map((element) => ({
  caption: element + '  ·  ' + nameOf(id),
  draw: () => { display(id, element, night, -0.42); return frame(pointsOf(cast), 0.25, 0.1, night, 1.08); },
}))));

/** Every figure at the same camera distance. */
const standing = (az, el, dist, up, night = false) => {
  const at = new THREE.Vector3(MID, FLOOR + up, MID);
  return shoot(at.clone().addScaledVector(dirOf(az, el), dist), at, night, 30);
};
const scale = () => sheet(4, 720, 760, [
  ...SPECIAL_IDS.map((id) => ({ caption: nameOf(id) + ', carried, 1.8 cultivator', draw: () => { terrace(); clear(); wielder(id, 'default', { yaw: Math.PI - 0.35 }); return standing(0, 0.1, 7.2, 1.35); } })),
  ...SPECIAL_IDS.map((id) => ({ caption: 'from behind, as the player sees it', draw: () => { terrace(); clear(); wielder(id, 'default', { yaw: 0.25 }); return standing(0, 0.24, 7.2, 1.35); } })),
]);
const grips = () => sheet(4, 720, 620, SPECIAL_IDS.flatMap((id) => [[0.7, 'the grip'], [-0.8, 'from the other side']].map(([az, what]) => ({
  caption: nameOf(id) + ', ' + what,
  draw: () => {
    terrace(); clear();
    wielder(id, 'default', { yaw: Math.PI });
    return standing(az, 0.12, 3.1, 1.2);
  },
}))));

const DISTANCE = { iron_war_fan: 7.4, twin_hook_swords: 8, dragon_kwan_dao: 9.4, wind_fire_wheels: 6.3 };
/** Six moments of each move: into the coil, through the strike, and on the way back. */
const LIGHT_AT = [0.1, 0.24, 0.38, 0.52, 0.68, 0.9], HEAVY_AT = [0.16, 0.26, 0.34, 0.46, 0.62, 0.84];
function moveRow(id, element, which, night, az = 0.75) {
  const form = SPECIAL_FORMS[id], heavy = which === 3, move = heavy ? form.heavy : form.light[which];
  return (heavy ? HEAVY_AT : LIGHT_AT).map((t) => ({
    caption: move.id + '  t ' + t.toFixed(2) + (t >= move.marks.strikeOpen && t <= move.marks.strikeClose ? '  · live' : ''),
    draw: () => {
      terrace(night); clear();
      const p = wielder(id, element, { yaw: Math.PI });
      const light = lightTiming(form.cadence);
      if (heavy) {
        const k = heavyTiming(move.marks.anticipate, form.heavyHits);
        p.avatar.hold(move, move.marks.anticipate);
        for (let i = 0; i < 30; i++) p.step(1 / 60);
        p.avatar.hold(null);
        throwTo(p, move, k.from, k.duration, t);
      } else {
        // (The hits before it are thrown in full, as a string of clicks would.)
        for (let i = 0; i < which; i++) throwTo(p, form.light[i], 0, light.duration, 1);
        throwTo(p, move, 0, light.duration, t);
      }
      return standing(az, 0.14, DISTANCE[id], id === 'iron_war_fan' || id === 'wind_fire_wheels' ? 1.3 : 1.55, night);
    },
  }));
}
const combo = (id) => sheet(6, 480, 480, [0, 1, 2, 3].flatMap((k) => moveRow(id, 'default', k, false)));
/** The holds most likely to graze the body, close up from both sides: which move, and when. */
const CONTACT = [['iron_war_fan', 0, 0.58], ['twin_hook_swords', 0, 0.66], ['twin_hook_swords', 3, 0.5], ['dragon_kwan_dao', 0, 0.62], ['dragon_kwan_dao', 1, 0.5], ['dragon_kwan_dao', 2, 0.52], ['dragon_kwan_dao', 3, 0.5], ['wind_fire_wheels', 2, 0.55]];
const contact = () => sheet(4, 640, 560, CONTACT.flatMap(([id, which, t]) => [0.6, -0.9].map((az) => ({
  caption: nameOf(id) + ', ' + (which === 3 ? 'Heavy' : 'hit ' + (which + 1)) + ', t ' + t,
  draw: () => { terrace(); clear(); const p = wielder(id, 'default', { yaw: Math.PI, trail: false }), f = p.form; p.avatar.hold(which === 3 ? f.heavy : f.light[which], t); for (let i = 0; i < 30; i++) p.step(1 / 60); return standing(az, 0.2, 4.4, 1.25); },
}))));
const NIGHT = { iron_war_fan: 'jade', twin_hook_swords: 'flame', dragon_kwan_dao: 'lightning', wind_fire_wheels: 'frost' };

const SHEETS = {
  'closeup-day': () => closeup(false),
  'closeup-night': () => closeup(true),
  elements: () => elements(false),
  'elements-night': () => elements(true),
  scale,
  grips,
  contact,
  ...Object.fromEntries(SPECIAL_IDS.map((id) => ['combo-' + id, () => combo(id)])),
  'combo-night': () => sheet(6, 480, 480, SPECIAL_IDS.flatMap((id) => moveRow(id, NIGHT[id], 2, true))),
};

const counts = SPECIAL_IDS.flatMap((id) => ELEMENTS.map((element) => [id + ':' + element, trisOf(id, element), getSpecial(id).budget]));
window.__gallery = { sheets: Object.keys(SHEETS), counts, draw: (name) => SHEETS[name]() };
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
    name: 'signature-special-gallery',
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
  const { sheets, counts } = await first.evaluate(() => ({ sheets: __gallery.sheets, counts: __gallery.counts }));
  for (const name of ONLY) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}`);
  const queue = ONLY.length ? [...ONLY] : [...sheets];
  const work = async (page) => {
    for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
      const t0 = Date.now(), url = await page.evaluate((n) => __gallery.draw(n), name);
      const file = path.join(OUT, `signature-special-${name}.png`);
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
