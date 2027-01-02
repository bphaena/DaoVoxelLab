/**
 * Renders the living-world clips (`src/voxel/lifeAnims`) and builds a motion player for them.
 *
 *   node scripts/life-anims-gallery.mjs                       # every sheet, the player and the film
 *   node scripts/life-anims-gallery.mjs strip-tavern motion   # only these
 *   node scripts/life-anims-gallery.mjs audit:steward_sweep_broom:front   # 24 moments of one clip
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   life-anims-strip-<group>.png      six moments of each of the group's four clips
 *   life-anims-vignette-steward.png   a guest room at dusk: one steward lights, one sweeps
 *   life-anims-vignette-tavern.png    the tavern at night: drinking, eating, pouring, cheering
 *   life-anims-cast.png               the eight townsfolk, front and back
 *   life-anims-accessories.png        what they hold, close up
 *   life-anims-motion.html            the player: one file, no network, real time
 *   life-anims-motion.webm            all twelve, once each, as a short film
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves virtual pages.
 */
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build, createServer } from 'vite';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'tmp');
const ONLY = process.argv.slice(2);

// ============================================================================ what both pages share

const STUDIO = /* js */ `
import * as THREE from 'three';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { ACCESSORIES, ACCESSORY_ENTITIES, CLIP_IDS, FOLK, LifeRig, clipTime, lifeClip } from '/src/voxel/lifeAnims/index.ts';

/** Where each clip reads best from: [azimuth, elevation, distance, height looked at, and how far ahead]. */
export const SHOT = {
  tavern_drink_cup: [Math.PI + 0.75, 0.16, 5.3, 0.95, 0.3], tavern_eat_bowl: [Math.PI - 0.7, 0.2, 5.1, 0.95, 0.3],
  tavern_pour_tea: [Math.PI - 1.15, 0.14, 6.1, 1.0, 0.4], tavern_cheer_laugh: [Math.PI + 0.55, 0.14, 6.3, 1.1, 0.25],
  steward_light_candle: [Math.PI - 1.2, 0.1, 5.5, 1.02, 0.35], steward_sweep_broom: [Math.PI - 0.35, 0.22, 6.2, 0.9, 0.35],
  steward_serve_tray: [Math.PI - 0.95, 0.16, 6.1, 0.95, 0.35], steward_tidy_lift: [-0.15 - Math.PI / 2, 0.14, 6.4, 0.9, 0.45],
  craft_smith_hammer: [Math.PI - 1.0, 0.12, 6.6, 1.13, 0.3], craft_carpenter_plane: [Math.PI - 0.3, 0.16, 6.1, 0.9, 0.2],
  scholar_write_brush: [Math.PI - 0.75, 0.24, 5.1, 0.95, 0.35], guard_salute_watch: [Math.PI - 0.5, 0.08, 8.2, 1.42, 0.1],
};
export const GROUPS = { tavern: 'Tavern nightlife', steward: 'Room stewards', craft: 'Craftsmen, scholar, guard' };
export const dirOf = (az, el) => new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));

/** A pale room with one strong lamp: every silhouette reads against it. */
export function studio(width, height) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa9b3ae);
  scene.fog = new THREE.Fog(0xa9b3ae, 14, 34);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc4ab88, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.6), fill = new THREE.DirectionalLight(0xa8c4ff, 0.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  Object.assign(sun.shadow.camera, { left: -2.6, right: 2.6, top: 2.8, bottom: -2.6, near: 1, far: 20 });
  sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.015;
  sun.position.set(3.4, 7, -3.6); fill.position.set(-5, 3, 4);
  scene.add(sun, sun.target, fill);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#b39a78'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) { g.fillStyle = ['#b79e7b', '#ad9371', '#b49a76', '#a98f6d'][i]; g.fillRect(0, i * 64, 256, 62); g.fillStyle = '#8f7757'; g.fillRect(0, i * 64 + 62, 256, 2); g.fillRect((i * 97) % 256, i * 64, 2, 62); }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(40, 40); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  scene.add(floor);
  return { renderer, scene };
}
export function aimCamera(camera, id, w, h, over = {}) {
  const [az, el, dist, up, ahead] = SHOT[id], at = new THREE.Vector3(0, up, -ahead);
  camera.aspect = w / h; camera.updateProjectionMatrix();
  camera.position.copy(at).addScaledVector(dirOf(over.az ?? az, over.el ?? el), dist * (over.zoom ?? 1) * Math.max(1, 1.05 / (w / h)));
  camera.lookAt(at);
}
export { ACCESSORIES, ACCESSORY_ENTITIES, CLIP_IDS, FOLK, LifeRig, THREE, clipTime, createEntityMaterial, lifeClip };
`;

// ============================================================================ the sheets

const SHEETS = /* js */ `
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer } from '/src/voxel/props/index.ts';
import { EntityRig } from '/src/voxel/entities/index.ts';
import { ACCESSORIES, ACCESSORY_ENTITIES, CLIP_IDS, FOLK, GROUPS, LifeRig, SHOT, THREE, aimCamera, createEntityMaterial, dirOf, lifeClip, studio } from 'virtual:life-anims-studio';

/** Captioned tiles; each draws itself in turn. */
function sheet(columns, w, h, tiles, { cap = 36, font = 21 } = {}) {
  const c = document.createElement('canvas');
  c.width = columns * w; c.height = Math.ceil(tiles.length / columns) * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f'; g.fillRect(0, 0, c.width, c.height);
  tiles.forEach((t, i) => {
    if (!t) return;
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(t.draw(w, h), x, y, w - 3, h);
    g.textBaseline = 'middle'; g.font = font + 'px Georgia, serif'; g.fillStyle = '#ecd9ab';
    g.fillText(t.caption, x + 12, y + h + cap * 0.53, w - 24);
    if (t.title) { g.font = 'bold ' + (font + 5) + 'px Georgia, serif'; const m = g.measureText(t.title).width; g.fillStyle = 'rgba(23,19,15,0.82)'; g.fillRect(x, y, m + 28, 42); g.fillStyle = '#f5e3b5'; g.fillText(t.title, x + 14, y + 22); }
  });
  return c.toDataURL('image/png');
}

let room = null;
function theRoom() {
  if (room) return room;
  const r = studio(400, 400), camera = new THREE.PerspectiveCamera(22, 1, 0.1, 60), material = createEntityMaterial(), cast = new THREE.Group();
  r.scene.add(cast);
  const shade = (o) => o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
  const put = (o) => { cast.clear(); cast.add(o); shade(o); };
  const shoot = (w, h) => { r.renderer.setSize(w, h); r.renderer.render(r.scene, camera); return r.renderer.domElement; };
  return (room = { ...r, camera, material, put, shoot });
}
function moments(id, times, over = {}) {
  const s = theRoom(), rig = new LifeRig(id, { material: s.material });
  return times.map(([t, caption, title]) => ({ caption, title, draw: (w, h) => { s.put(rig.root); rig.pose(t); aimCamera(s.camera, id, w, h, over); return s.shoot(w, h); } }));
}
const strip = (group) => sheet(6, 560, 560, CLIP_IDS.map(lifeClip).filter((c) => c.group === group).flatMap((c) => moments(c.id, c.story.map(([t, what], i) => [t, t.toFixed(2) + ' s   ' + what, i === 0 ? c.name + '  (' + c.id + ')' : '']))));
const AUDIT = { front: Math.PI, left: Math.PI + 1.3, right: Math.PI - 1.3, back: 0.5, shot: undefined };
function audit(id, view, n = 24) {
  const c = lifeClip(id);
  return sheet(8, 330, 330, moments(id, Array.from({ length: n }, (_, i) => { const t = (i / n) * c.seconds; return [t, t.toFixed(2), '']; }), { az: AUDIT[view], el: 0.14, zoom: 0.86 }), { cap: 22, font: 15 });
}
function castSheet() {
  const s = theRoom();
  const WHO = { room_steward: ['steward_serve_tray', 0], inn_host: ['tavern_pour_tea', 0], villager_russet: ['steward_tidy_lift', 4.2], villager_plum: ['steward_tidy_lift', 0], blacksmith: ['craft_smith_hammer', 0], carpenter: ['steward_tidy_lift', 4.2], scholar: ['steward_tidy_lift', 0], town_guard: ['guard_salute_watch', 0] };
  return sheet(8, 400, 620, [Math.PI - 0.5, 0.6].flatMap((az) => FOLK.map((f) => ({
    caption: f.name + (az > 1 ? '' : ', from behind'),
    draw: (w, h) => {
      const [id, t] = WHO[f.id], rig = new LifeRig(id, { material: s.material, look: f.id, bare: true });
      rig.pose(t);
      const shift = rig.sample.life.go[1];
      s.put(rig.root);
      for (const p of rig.props) if (id === 'steward_tidy_lift' || p.def.id === 'tea_cup') p.root.visible = false;
      s.camera.aspect = w / h; s.camera.updateProjectionMatrix();
      const at = new THREE.Vector3(0, 1.0, shift);
      s.camera.position.copy(at).addScaledVector(dirOf(az, 0.1), 6.2); s.camera.lookAt(at);
      return s.shoot(w, h);
    },
  }))));
}
function accessorySheet() {
  const s = theRoom();
  return sheet(5, 460, 420, ACCESSORIES.map((a) => ({
    caption: a.name,
    draw: (w, h) => {
      const rig = new EntityRig(ACCESSORY_ENTITIES.get(a.id), { material: s.material }), long = ['broom', 'guard_halberd', 'candle_taper', 'smith_hammer', 'smith_tongs', 'chopsticks', 'ink_brush'].includes(a.id);
      if (a.id === 'broom') rig.root.rotation.z = Math.PI - 0.25; else if (long) rig.root.rotation.z = -0.5;
      s.put(rig.root);
      let box = new THREE.Box3().setFromObject(rig.root);
      rig.root.position.y -= box.min.y - 0.01;
      box = new THREE.Box3().setFromObject(rig.root);
      const at = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()).length();
      s.camera.aspect = w / h; s.camera.updateProjectionMatrix();
      s.camera.position.copy(at).addScaledVector(dirOf(Math.PI - 0.6, 0.45), size * 3.1); s.camera.lookAt(at);
      return s.shoot(w, h);
    },
  })));
}

// ---------------------------------------------------------------------------- the two scenes

const SIZE = 96, GROUND = 8, FLOOR = GROUND + 1, MID = 48;
const B = { GRASS: 2, DIRT: 3, TILE: 7, PLASTER: 9, TIMBER: 10, PLANK: 11, LACQUER: 12, PAPER: 16, LANTERN: 17 };
let game = null;
function theGame() {
  if (game) return game;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(2);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.05, 900);
  const world = new VoxelWorld(SIZE, 64, SIZE), materials = createChunkMaterials(), chunks = new ChunkRenderer(world, materials);
  scene.add(chunks.group);
  const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
  const props = new PropRenderer({ uniforms: materials.uniforms }), material = createEntityMaterial(materials.uniforms), cast = new THREE.Group();
  scene.add(props.group, cast);
  world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
  world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
  const meadow = world.snapshot();
  const reset = (make) => { world.restore(meadow); cast.clear(); props.setProps([]); make(); env.lanterns.rescan(); chunks.flush(); };
  const shoot = (w, h, eye, look, fov) => {
    renderer.setSize(w, h); camera.aspect = w / h; camera.fov = fov; camera.updateProjectionMatrix(); env.resize(w, h);
    env.setNight(true, true); env.setCave(0);
    const E = new THREE.Vector3(MID + eye[0], FLOOR + eye[1], MID + eye[2]), L = new THREE.Vector3(MID + look[0], FLOOR + look[1], MID + look[2]);
    env.setDebugCamera(E, L); env.finishTransition();
    for (let i = 0; i < 8; i++) env.update(0.05);
    props.update(0.016, E); chunks.flush(); env.render();
    return renderer.domElement.toDataURL('image/png');
  };
  return (game = { world, props, material, cast, reset, shoot });
}
/** Walls on three sides, open to the south for the camera. */
function house(world, x0, z0, x1, z1, h, windows, pane = B.PAPER) {
  const f = (a, b, c, d, e, g, m) => world.fill(MID + a, FLOOR + b, MID + c, MID + d, FLOOR + e, MID + g, m);
  f(x0 - 1, -1, z0 - 1, x1 + 1, -1, z1 + 1, B.PLANK);
  f(x0 - 1, 0, z0 - 1, x1 + 1, h, z0 - 1, B.PLASTER); f(x0 - 1, 0, z0 - 1, x0 - 1, h, z1 + 1, B.PLASTER); f(x1 + 1, 0, z0 - 1, x1 + 1, h, z1 + 1, B.PLASTER);
  f(x0 - 1, 0, z0 - 1, x1 + 1, 0, z0 - 1, B.TIMBER); f(x0 - 1, 0, z0 - 1, x0 - 1, 0, z1 + 1, B.TIMBER); f(x1 + 1, 0, z0 - 1, x1 + 1, 0, z1 + 1, B.TIMBER);
  f(x0 - 1, h, z0 - 1, x1 + 1, h, z0 - 1, B.TIMBER);
  for (const x of [x0 - 1, x1 + 1]) { f(x, 0, z0 - 1, x, h, z0 - 1, B.LACQUER); f(x, 0, z1 + 1, x, h, z1 + 1, B.LACQUER); }
  for (const x of windows) { f(x, 2, z0 - 1, x + 2, 4, z0 - 1, pane); f(x + 1, 2, z0 - 1, x + 1, 4, z0 - 1, B.TIMBER); }
}
function actor(g, id, t, x, z, yaw, options = {}) {
  const rig = new LifeRig(id, { material: g.material, lights: true, ...options });
  rig.pose(t);
  rig.root.position.set(MID + x, FLOOR, MID + z);
  rig.root.rotation.y = yaw;
  rig.root.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
  g.cast.add(rig.root);
  return rig;
}
const prop = (propId, x, z, rot = 0, y = 0) => ({ propId, x: MID + x, y: FLOOR + y, z: MID + z, rot });
function stewardVignette() {
  const g = theGame();
  g.reset(() => {
    house(g.world, -5, -4, 4, 5, 4, [-2], 0);
    for (const [x, z] of [[-3, 1], [2, 2]]) g.world.setBlock(MID + x, FLOOR + 4, MID + z, B.LANTERN);
    g.props.setProps([prop('carved_bed', -4.7, -3.7), prop('wooden_wardrobe', 2.0, -3.9), prop('bonsai_stand', -1.9, -3.8)]);
    actor(g, 'steward_light_candle', 1.6, 0.15, -1.5, -Math.PI / 2 - 0.3);
    actor(g, 'steward_sweep_broom', 0.5, -1.25, -0.1, Math.PI - 0.75, { look: 'inn_host' });
  });
  return g.shoot(1400, 860, [0.5, 1.9, 5.7], [-0.15, 0.95, -1.0], 31);
}
function tavernVignette() {
  const g = theGame();
  g.reset(() => {
    house(g.world, -5, -4, 5, 5, 4, [-1], 0);
    for (const [x, z] of [[-3, 2], [0, 3], [3, 2]]) g.world.setBlock(MID + x, FLOOR + 4, MID + z, B.LANTERN);
    g.props.setProps([prop('wine_jar_rack', -4.0, -3.9), prop('bakery_bread_rack', 1.9, -3.9), prop('hanging_paper_lantern', -2.1, -2.6, 0, 2.3), prop('hanging_paper_lantern', 1.1, -2.6, 0, 2.3)]);
    // A drinker and an eater side by side, a toast at the end, the host pouring.
    actor(g, 'tavern_cheer_laugh', 1.0, -2.45, -0.3, Math.PI + 0.75);
    actor(g, 'tavern_drink_cup', 2.1, -1.0, -1.7, Math.PI, { look: 'carpenter' });
    actor(g, 'tavern_eat_bowl', 0.66, 0.28, -1.7, Math.PI);
    actor(g, 'tavern_pour_tea', 1.5, 2.0, -0.1, Math.PI / 2 + 0.3);
  });
  return g.shoot(1500, 860, [0.1, 1.95, 6.0], [-0.1, 0.98, -1.0], 33);
}

const ALL = { 'strip-tavern': () => strip('tavern'), 'strip-steward': () => strip('steward'), 'strip-craft': () => strip('craft'), 'vignette-steward': stewardVignette, 'vignette-tavern': tavernVignette, cast: castSheet, accessories: accessorySheet };
window.__gallery = { sheets: Object.keys(ALL), draw: (n) => (n.startsWith('audit:') ? audit(...n.split(':').slice(1)) : ALL[n]()) };
`;
// ============================================================================ the motion player

const PLAYER_HTML = (script) => /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Living World Motion Player</title>
<style>
:root { color-scheme: dark; --ink: #17140f; --panel: #231e17; --line: #433a2c; --text: #f0e6d0; --dim: #b5a88c; --on: #e8b04a; --mark: #e07a4a; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--ink); color: var(--text); font: 15px/1.35 system-ui, sans-serif; overflow: hidden; }
body { display: flex; flex-direction: column; }
header, footer { background: var(--panel); padding: 10px 16px; }
header { border-bottom: 1px solid var(--line); display: flex; flex-wrap: wrap; gap: 8px 22px; align-items: center; }
h1 { font: 600 17px Georgia, serif; margin: 0; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.row > span.name { color: var(--dim); font-size: 13px; margin-right: 2px; }
button { font: inherit; color: var(--text); background: #332b20; border: 1px solid var(--line); border-radius: 6px; padding: 4px 11px; cursor: pointer; }
button:hover { background: #43382a; }
button[aria-pressed="true"] { background: var(--on); color: #1b1710; border-color: var(--on); font-weight: 600; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--on); outline-offset: 2px; }
#stage { position: relative; flex: 1; min-height: 0; touch-action: none; cursor: grab; overflow: hidden; }
#stage canvas { display: block; position: absolute; inset: 0; }
.tag { position: absolute; font: 600 15px Georgia, serif; color: #17140f; pointer-events: none; }
#now { left: 16px; top: 12px; font-size: 19px; } #now small { display: block; font: 15px system-ui, sans-serif; min-height: 1.4em; }
#time { position: relative; height: 40px; margin: 0 0 8px; cursor: pointer; touch-action: none; user-select: none; }
#bar { position: absolute; left: 0; right: 0; top: 22px; height: 12px; border-radius: 6px; background: #3b3225; overflow: hidden; }
#fill { height: 100%; width: 0; background: var(--on); }
#time b { position: absolute; top: 0; font: 13px system-ui, sans-serif; color: var(--dim); white-space: nowrap; }
#time i { position: absolute; top: 20px; width: 2px; height: 16px; background: var(--mark); }
#read { font-variant-numeric: tabular-nums; min-width: 9em; color: var(--dim); }
label { display: inline-flex; align-items: center; gap: 8px; }
.push { margin-left: auto; } .help { color: var(--dim); font-size: 13px; }
@media (max-width: 760px) { h1, .help, .row > span.name, #time b { display: none; } header, footer { padding: 7px 9px; } header { gap: 6px; max-height: 38vh; overflow: auto; } button { padding: 4px 8px; font-size: 13px; } .push { margin-left: 0; } }
</style></head><body>
<header><h1>Living world</h1><div class="row" id="all"></div><div class="row" id="tavern"></div><div class="row" id="steward"></div><div class="row" id="craft"></div></header>
<div id="stage"><div class="tag" id="now"></div></div>
<footer><div id="time"><div id="bar"><div id="fill"></div></div></div>
<div class="row"><button id="play">Pause</button><button id="prev">-1 frame</button><button id="next">+1 frame</button>
<label>Speed <input id="speed" type="range" min="0.1" max="1" step="0.05" value="1"><span id="speedText">1.00x</span></label><span id="read"></span>
<div class="row push" id="views"></div></div>
<div class="help" style="margin-top:7px">Space plays, arrow keys step a frame, drag turns the camera, wheel zooms. Click a figure in the twelve to open it.</div></footer>
<script type="module">${script.replaceAll('</script', '<\\/script')}</script></body></html>`;

const PLAYER = /* js */ `
import { CLIP_IDS, GROUPS, LifeRig, SHOT, THREE, aimCamera, clipTime, createEntityMaterial, studio } from 'virtual:life-anims-studio';
const $ = (id) => document.getElementById(id), stage = $('stage'), el = (tag, set, parent) => { const e = Object.assign(document.createElement(tag), set); parent?.append(e); return e; };
const r = studio(800, 500), camera = new THREE.PerspectiveCamera(22, 1, 0.1, 60), material = createEntityMaterial();
stage.prepend(r.renderer.domElement);
r.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const rigs = new Map(CLIP_IDS.map((id) => { const g = new LifeRig(id, { material }); g.root.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); g.root.visible = false; r.scene.add(g.root); return [id, g]; }));
const clip = (id) => rigs.get(id).clip, FRAME = 1 / 60, REST = 0.8;
const s = { id: 'all', at: 0, speed: 1, playing: true, az: 0, el: 0, zoom: 1, view: 'Best' };
/** A clip that does not loop rests on its last pose for a moment, then goes again. */
const cycle = (id) => (id === 'all' ? 240 : clip(id).seconds + (clip(id).loop ? 0 : REST));
const local = (id, at) => clipTime(clip(id), at % cycle(id));
const VIEWS = { Best: null, Front: [Math.PI, 0.14], Right: [Math.PI / 2, 0.12], Left: [-Math.PI / 2, 0.12], Behind: [0.3, 0.25] };

let width = 0, height = 0;
const tags = CLIP_IDS.map((id) => el('div', { className: 'tag', textContent: clip(id).name }, stage));
function size() { const b = stage.getBoundingClientRect(); if (b.width === width && b.height === height) return; width = b.width; height = b.height; r.renderer.setSize(width, height); }
const grid = () => { const n = width / height > 1.5 ? 6 : width / height > 0.9 ? 4 : 3; return { n, m: Math.ceil(12 / n) }; };
function view(id, x, y, w, h, over) {
  for (const [k, g] of rigs) g.root.visible = k === id;
  aimCamera(camera, id, w, h, over);
  r.renderer.setViewport(x, y, w, h); r.renderer.setScissor(x, y, w, h); r.renderer.setScissorTest(true);
  r.renderer.render(r.scene, camera);
}
function draw() {
  size();
  const all = s.id === 'all', { n, m } = grid();
  CLIP_IDS.forEach((id, i) => {
    tags[i].hidden = !all;
    if (!all) return;
    const w = width / n, h = height / m, x = (i % n) * w, y = Math.floor(i / n) * h;
    rigs.get(id).pose(local(id, s.at));
    view(id, x, height - y - h, w, h);
    tags[i].style.left = x + 10 + 'px'; tags[i].style.top = y + 7 + 'px';
  });
  if (all) { $('now').textContent = ''; $('read').textContent = s.at.toFixed(2) + ' s'; return; }
  const c = clip(s.id), t = local(s.id, s.at), said = c.story.filter(([at]) => at <= t + 0.05).at(-1);
  rigs.get(s.id).pose(t);
  view(s.id, 0, 0, width, height, { az: SHOT[s.id][0] + s.az, el: SHOT[s.id][1] + s.el, zoom: s.zoom });
  $('now').textContent = c.name; el('small', { textContent: said ? said[1] : '' }, $('now'));
  $('read').textContent = t.toFixed(2) + ' of ' + c.seconds.toFixed(2) + ' s';
  $('fill').style.width = (100 * t) / c.seconds + '%';
}
function timeline() {
  const bar = $('time');
  bar.querySelectorAll('b, i').forEach((e) => e.remove());
  bar.style.visibility = s.id === 'all' ? 'hidden' : 'visible';
  if (s.id === 'all') return;
  const c = clip(s.id);
  for (const [t, what] of c.story) { el('i', {}, bar).style.left = (100 * t) / c.seconds + '%'; const b = el('b', { textContent: what }, bar); b.style.left = (100 * t) / c.seconds + '%'; if (t / c.seconds > 0.85) b.style.transform = 'translateX(-85%)'; }
}
function labels() {
  for (const b of document.querySelectorAll('[data-id]')) b.setAttribute('aria-pressed', String(b.dataset.id === s.id));
  for (const b of $('views').children) b.setAttribute('aria-pressed', String(b.dataset.v === s.view));
  $('views').style.visibility = s.id === 'all' ? 'hidden' : 'visible';
  $('play').textContent = s.playing ? 'Pause' : 'Play'; $('speedText').textContent = s.speed.toFixed(2) + 'x';
}
function take(id) { s.id = id; s.at = 0; s.az = s.el = 0; s.zoom = 1; s.view = 'Best'; timeline(); labels(); }
function step(n) { s.playing = false; const c = cycle(s.id); s.at = (((Math.round(s.at / FRAME) + n) * FRAME) % c + c) % c; labels(); }
const pick = (id, text, to) => { el('button', { textContent: text, onclick: () => take(id) }, to).dataset.id = id; };
pick('all', 'All twelve', $('all'));
for (const g of Object.keys(GROUPS)) { el('span', { className: 'name', textContent: GROUPS[g] }, $(g)); for (const id of CLIP_IDS) if (clip(id).group === g) pick(id, clip(id).name, $(g)); }
for (const v of Object.keys(VIEWS)) el('button', { textContent: v, onclick: () => { s.view = v; s.az = VIEWS[v] ? VIEWS[v][0] - SHOT[s.id][0] : 0; s.el = VIEWS[v] ? VIEWS[v][1] - SHOT[s.id][1] : 0; s.zoom = 1; labels(); } }, $('views')).dataset.v = v;
const playPause = () => { s.playing = !s.playing; labels(); };
$('play').onclick = playPause; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('speed').oninput = (e) => { s.speed = +e.target.value; labels(); };
addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); playPause(); }
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowRight') step(1);
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowLeft') step(-1);
});
addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });
const scrub = (e) => { if (s.id === 'all') return; const b = $('bar').getBoundingClientRect(); s.playing = false; s.at = Math.max(0, Math.min(0.9999, (e.clientX - b.left) / b.width)) * clip(s.id).seconds; labels(); };
$('time').onpointerdown = (e) => { $('time').setPointerCapture(e.pointerId); scrub(e); };
$('time').onpointermove = (e) => { if (e.buttons) scrub(e); };
let moved = 0;
stage.onpointerdown = (e) => { moved = 0; stage.setPointerCapture(e.pointerId); };
stage.onpointermove = (e) => { if (!e.buttons) return; moved += Math.abs(e.movementX) + Math.abs(e.movementY); if (s.id === 'all') return; s.az -= e.movementX * 0.008; s.el = Math.max(-0.1, Math.min(1.3, s.el + e.movementY * 0.006)); s.view = ''; labels(); };
stage.onpointerup = (e) => { if (s.id !== 'all' || moved > 6) return; const b = stage.getBoundingClientRect(), { n, m } = grid(), id = CLIP_IDS[Math.floor((e.clientX - b.left) / (width / n)) + n * Math.floor((e.clientY - b.top) / (height / m))]; if (id) take(id); };
stage.addEventListener('wheel', (e) => { e.preventDefault(); s.zoom = Math.max(0.4, Math.min(2, s.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });

take('all');
let last = performance.now(), live = true;
function frame(now) {
  // (A slow machine drops frames, never speed.)
  const dt = Math.min(0.25, (now - last) / 1000) * s.speed;
  last = now;
  if (live) { if (s.playing) s.at = (s.at + dt) % cycle(s.id); draw(); }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__gallery = { state: s, take, step, cycle: () => cycle(s.id), ids: CLIP_IDS, frame: (at) => { live = false; s.at = at; draw(); return r.renderer.domElement.toDataURL('image/jpeg', 0.92); } };
`;

// ============================================================================ driver

const VIRTUAL = { 'virtual:life-anims-studio': STUDIO, 'virtual:life-anims-sheets': SHEETS, 'virtual:life-anims-player': PLAYER };
const plugin = {
  name: 'life-anims-gallery',
  resolveId: (id) => (id in VIRTUAL ? `\0${id}` : null),
  load: (id) => (id.startsWith('\0virtual:life-anims') ? VIRTUAL[id.slice(1)] : null),
};
const vite = await createServer({
  root: ROOT, configFile: false, appType: 'custom', logLevel: 'warn',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { entries: [], include: ['three', ...['postprocessing/EffectComposer', 'postprocessing/RenderPass', 'postprocessing/UnrealBloomPass', 'postprocessing/OutputPass', 'utils/BufferGeometryUtils'].map((n) => `three/examples/jsm/${n}.js`)] },
  plugins: [plugin],
});
const PAGE = '<!doctype html><html><body style="margin:0"><script type="module" src="/@id/virtual:life-anims-sheets"></script></body></html>';
const http = createHttpServer((req, res) => {
  if (req.url === '/') { res.setHeader('content-type', 'text/html'); res.end(PAGE); } else vite.middlewares(req, res, () => { res.statusCode = 404; res.end(); });
});
await new Promise((ok) => http.listen(0, '127.0.0.1', ok));

let failed = false;
const browsers = [];
async function open(url, options = {}) {
  const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width: 1000, height: 820 }, ...options });
  page.setDefaultTimeout(600000);
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) { failed = true; console.log('[page]', m.text()); } });
  page.on('pageerror', (e) => { failed = true; console.log('[page error]', e.message); });
  await page.goto(url);
  await page.waitForFunction(() => !!window.__gallery, null, { timeout: 60000 });
  return page;
}
const save = async (name, data, t0) => {
  const file = path.join(OUT, name);
  await writeFile(file, data);
  console.log(`saved ${path.relative(ROOT, file)} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
};
/** Drawn frame by frame, so a slow machine makes the same film, and packed by Playwright's own ffmpeg. */
async function film(page) {
  const home = process.env.PLAYWRIGHT_BROWSERS_PATH ?? '', dir = home && existsSync(home) ? readdirSync(home).find((d) => d.startsWith('ffmpeg')) : null;
  if (!dir) { console.log('no Playwright ffmpeg here: the film is skipped'); return; }
  const t0 = Date.now(), FPS = 30;
  const ff = spawn(path.join(home, dir, 'ffmpeg-linux'), ['-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', String(FPS), '-i', 'pipe:0', '-c:v', 'vp8', '-b:v', '3M', '-crf', '8', '-deadline', 'realtime', '-cpu-used', '4', '-threads', '4', '-y', path.join(OUT, 'life-anims-motion.webm')], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, no) => { ff.on('error', no); ff.on('exit', (c) => (c === 0 ? ok() : no(new Error(`ffmpeg: ${c}`)))); });
  for (const id of await page.evaluate(() => __gallery.ids)) {
    const n = await page.evaluate((c) => { __gallery.take(c); return Math.round(__gallery.cycle() * 30); }, id);
    for (let i = 0; i < n; i++) ff.stdin.write(Buffer.from((await page.evaluate((f) => __gallery.frame(f), i / FPS)).slice(23), 'base64'));
  }
  ff.stdin.end();
  await done;
  console.log(`saved tmp/life-anims-motion.webm (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
try {
  await mkdir(OUT, { recursive: true });
  const queue = ONLY.filter((n) => n !== 'motion' && n !== 'film');
  if (ONLY.length === 0 || queue.length > 0) {
    const url = `http://127.0.0.1:${http.address().port}/`, first = await open(url), sheets = await first.evaluate(() => __gallery.sheets);
    for (const name of queue) if (!sheets.includes(name) && !name.startsWith('audit:')) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}, motion, film`);
    if (ONLY.length === 0) queue.push(...sheets);
    for (const name of queue) {
      const t0 = Date.now(), data = await first.evaluate((n) => __gallery.draw(n), name);
      await save(`life-anims-${name.replaceAll(':', '-')}.png`, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'), t0);
    }
  }
  if (ONLY.length === 0 || ONLY.includes('motion') || ONLY.includes('film')) {
    const t0 = Date.now(), file = path.join(OUT, 'life-anims-motion.html');
    const out = await build({
      root: ROOT, configFile: false, logLevel: 'warn', plugins: [plugin],
      build: { write: false, target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: 'virtual:life-anims-player', output: { format: 'es', codeSplitting: false } } },
    });
    await save('life-anims-motion.html', PLAYER_HTML([out].flat()[0].output.find((o) => o.type === 'chunk').code), t0);
    // Opened as its reader will: from the disk, with the network off.
    const page = await open(pathToFileURL(file).href, { viewport: { width: 960, height: 680 }, offline: true });
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, 'life-anims-player-check.png') });
    if (ONLY.length === 0 || ONLY.includes('film')) await film(page);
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
