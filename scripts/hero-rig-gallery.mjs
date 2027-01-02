/**
 * Renders the hero cultivator and its five combat forms (`src/voxel/heroRig`), and builds a motion
 * player that shows them at real speed.
 *
 *   node scripts/hero-rig-gallery.mjs                     # every sheet and the player, two browsers at a time
 *   node scripts/hero-rig-gallery.mjs strip-spear motion  # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   hero-rig-turnaround-day.png / -night.png   the new figure beside the one in the game, all round
 *   hero-rig-closeup.png                       face, back, fists and boots
 *   hero-rig-stances.png                       guard, coil and hit of every strike, from the front
 *   hero-rig-wardrobe.png                      the wardrobe's looks on the new figure, arms bent
 *   hero-rig-strip-<class>.png                 twelve moments of every strike: coil, snap, hold
 *   hero-rig-strip-before-<class>.png          the same for the combo the game has today
 *   hero-rig-motion.html                       the player: one file, no network, real-time playback
 *   hero-rig-motion.webm                       the five combos as a short film, for a quick look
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

/** Two figures that can throw a combo: the hero, and the game's own avatar with the moves it has today. */
const FIGHTERS = /* js */ `
import * as THREE from 'three';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { GearRig, getGear } from '/src/voxel/gear/index.ts';
import { PlayerAvatar } from '/src/player/PlayerAvatar.ts';
import { PlayerState } from '/src/player/PlayerState.ts';
import { createTuning } from '/src/tuning.ts';
import { carryOf, heavyMove, lightMove, strikeOpen } from '/src/combat/anim/index.ts';
import { CLASS_STATS } from '/src/combat/weapons/classes.ts';
import { lightTiming } from '/src/combat/strikeTiming.ts';
import { BEAT, HERO_CLASSES, HERO_COMBOS, HeroRig, StrikeArc, bladeAt, groundAt, startPose, standGround, strikeClock } from '/src/voxel/heroRig/index.ts';

export const TIER = { spear: 'iron', staff: 'jade_gold', jian: 'spirit_steel', dao: 'iron', greatsword: 'iron' };
export const COLOR = { spear: 0xff7a2e, staff: 0xffc21c, jian: 0x4ff0ff, dao: 0xf0443a, greatsword: 0x9a6bff };
export const TITLE = { spear: 'Spear', staff: 'Bo Staff', jian: 'Jian', dao: 'Dao', greatsword: 'Greatsword' };

/** The hero in \`parent\`, throwing a class's combo. \`clock\` runs over the whole combo in real seconds. */
export class NewFighter {
  constructor(parent, material) {
    this.rig = new HeroRig({ material });
    this.spot = new THREE.Group();
    this.spot.add(this.rig.root);
    parent.add(this.spot);
    this.arc = new StrikeArc();
    this.spot.add(this.arc.mesh);
    this.time = 0;
  }
  take(cls) {
    this.cls = cls;
    this.combo = HERO_COMBOS[cls];
    this.rig.wield(getGear(cls, TIER[cls]));
    this.arc.mesh.material.uniforms.uColor.value.set(COLOR[cls]);
    this.starts = [];
    let z = 0, x = 0, turn = 0, at = 0;
    for (const s of this.combo) {
      this.starts.push({ x, z, turn, at });
      const g = groundAt(s, 1);
      x += g.go[0]; z += g.go[1]; at += s.seconds + s.stop;
    }
    this.length = at;
    this.far = z;
  }
  get seconds() { return this.length; }
  /** Strike \`i\` at its normalised time \`t\`. */
  pose(i, t, shiver = 0, arc = true) {
    const s = this.combo[i], from = this.starts[i];
    this.rig.root.position.set(from.x, 0, from.z);
    this.arc.mesh.position.copy(this.rig.root.position);
    this.rig.poseStrike(s, t, shiver);
    this.arc.update(arc ? s : null, t);
    this.now = { i, t, s };
    const g = groundAt(s, t);
    this.body = new THREE.Vector3(from.x + g.go[0], g.rise, from.z + g.go[1]);
  }
  /** The combo at \`sec\` of real time, hit-stop included. */
  at(sec, hitStop = true) {
    let i = 0, left = sec;
    while (i < this.combo.length - 1 && left >= this.combo[i].seconds + (hitStop ? this.combo[i].stop : 0)) left -= this.combo[i].seconds + (hitStop ? this.combo[i++].stop : (i++, 0));
    return { i, ...strikeClock(this.combo[i], left, hitStop ? this.combo[i].stop : 0), left };
  }
  settle(dt) { this.time += dt; this.rig.settle(dt, this.time); }
}

/** The avatar the game has today, throwing today's combo at today's pace. */
export class OldFighter {
  constructor(parent, material) {
    this.spot = new THREE.Group();
    parent.add(this.spot);
    const state = new PlayerState();
    state.onGround = true;
    state.mode = 'ground';
    this.avatar = new PlayerAvatar({ scene: this.spot, tuning: createTuning(), voxel: { fx: { burst() {} } } }, state);
    this.spot.add(this.avatar.root);
    this.material = material;
    this.time = 0;
  }
  take(cls) {
    this.cls = cls;
    this.gear?.right.removeFromParent();
    this.avatar.carry(null);
    if (!cls) { this.gear = null; this.rest(); return; }
    this.gear = new GearRig(getGear(cls, TIER[cls]), { material: this.material });
    this.gear.right.rotation.x = -Math.PI / 2;
    for (const n of this.gear.nodes) n.castShadow = true;
    this.avatar.gripR.add(this.gear.right);
    const c = carryOf(cls);
    this.avatar.carry(c.pose, { left: c.left, offhand: this.gear.sockets.get('offhand') ?? null });
    this.hits = CLASS_STATS[cls].hits;
    this.cadence = CLASS_STATS[cls].cadence;
    this.rest();
  }
  rest() { for (let i = 0; i < 50; i++) this.step(1 / 60); }
  move(i) { return lightMove(this.cls, i); }
  throw(i) { this.avatar.play(this.move(i), lightTiming(this.cadence).duration); }
  step(dt) {
    this.time += dt;
    this.avatar.update({ dt, time: this.time, visualYOffset: 0, fade: 1, facingLook: false, steering: false, cameraRoll: 0 });
    this.spot.updateMatrixWorld(true);
    this.gear?.update(this.time);
  }
}

/** A pale room with one strong lamp: every silhouette reads against it. */
export function studio(width, height) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(width, height);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x8a9bb0);
  scene.fog = new THREE.Fog(0x8a9bb0, 16, 40);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a88c, 1.9));
  const sun = new THREE.DirectionalLight(0xfff2dc, 2.7), fill = new THREE.DirectionalLight(0xa8c4ff, 0.7);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 30 });
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target, fill);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d');
  g.fillStyle = '#7d8da3'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#64748b'; g.lineWidth = 4; g.strokeRect(0, 0, 256, 256);
  g.strokeStyle = '#71819a'; g.lineWidth = 2; g.beginPath(); g.moveTo(128, 0); g.lineTo(128, 256); g.moveTo(0, 128); g.lineTo(256, 128); g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(120, 120);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshLambertMaterial({ map: tex }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const follow = (x, z) => { sun.position.set(x + 4.5, 9, z - 3.5); sun.target.position.set(x, 0, z); fill.position.set(x - 5, 3, z + 5); fill.target.position.set(x, 1, z); };
  follow(0, 0);
  return { renderer, scene, follow };
}
export { THREE, BEAT, HERO_CLASSES, HERO_COMBOS, HeroRig, StrikeArc, CLASS_STATS, createEntityMaterial, bladeAt, groundAt, strikeClock, strikeOpen, lightTiming, getGear };
`;

// ============================================================================ the sheets

const SHEETS = /* js */ `
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { BEAT, CLASS_STATS, COLOR, HERO_CLASSES, HERO_COMBOS, NewFighter, OldFighter, THREE, TITLE, bladeAt, createEntityMaterial, groundAt, lightTiming, strikeOpen, studio } from 'virtual:hero-rig-fighters';

const dirOf = (azimuth, elevation) => new THREE.Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));

// ---------------------------------------------------------------------------- the game's own street and sky

let game = null;
function theGame() {
  if (game) return game;
  const SIZE = 96, GROUND = 8, MID = 48, FLOOR = GROUND + 1, B = { GRASS: 2, DIRT: 3, TILE: 7, TIMBER: 10, LANTERN: 17 };
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(30, 1, 0.1, 900);
  const world = new VoxelWorld(SIZE, 64, SIZE), materials = createChunkMaterials(), chunks = new ChunkRenderer(world, materials);
  scene.add(chunks.group);
  const env = new Environment({ scene, camera, renderer, world, game: { time: 12 } }, materials);
  const material = createEntityMaterial(materials.uniforms), cast = new THREE.Group();
  cast.position.set(MID, FLOOR, MID);
  cast.rotation.y = Math.PI;
  scene.add(cast);
  world.fill(0, 1, 0, SIZE - 1, GROUND - 1, SIZE - 1, B.DIRT);
  world.fill(0, GROUND, 0, SIZE - 1, GROUND, SIZE - 1, B.GRASS);
  world.fill(MID - 14, GROUND, MID - 14, MID + 14, GROUND, MID + 14, B.TILE);
  const lamp = (x, z) => { world.fill(x, FLOOR, z, x, FLOOR + 1, z, B.TIMBER); world.setBlock(x, FLOOR + 2, z, B.LANTERN); };
  for (const [x, z] of [[MID - 6, MID + 4], [MID + 6, MID + 4], [MID - 6, MID - 5], [MID + 6, MID - 5]]) lamp(x, z);
  env.lanterns.rescan();
  chunks.flush();
  const size = (w, h) => { renderer.setSize(w, h); env.resize(w, h); camera.aspect = w / h; };
  const shoot = (az, el, dist, up, night, fov = 30) => {
    camera.fov = fov;
    camera.updateProjectionMatrix();
    // (The evening sun stands behind a figure that faces -Z: turn the whole stage, so its front is lit.)
    az -= Math.PI;
    env.setNight(night, true);
    env.setCave(0);
    const at = cast.position.clone().add(new THREE.Vector3(0, up, 0));
    env.setDebugCamera(at.clone().addScaledVector(dirOf(az, el), dist), at);
    env.finishTransition();
    for (let i = 0; i < 4; i++) env.update(0.05);
    chunks.flush();
    env.render();
    return renderer.domElement;
  };
  return (game = { cast, material, size, shoot });
}

/** Captioned tiles; each draws itself in turn. \`tone(i)\` colours the bar under a tile. */
function sheet(columns, w, h, tiles, resize, { cap = 34, font = 19 } = {}) {
  const c = document.createElement('canvas');
  c.width = columns * w;
  c.height = Math.ceil(tiles.length / columns) * (h + cap);
  const g = c.getContext('2d');
  g.fillStyle = '#17130f';
  g.fillRect(0, 0, c.width, c.height);
  resize(w, h);
  tiles.forEach((t, i) => {
    if (!t) return;
    const x = (i % columns) * w, y = Math.floor(i / columns) * (h + cap);
    g.drawImage(t.draw(), x, y, w, h);
    if (t.tone) { g.fillStyle = t.tone; g.fillRect(x, y + h, w - 2, cap); g.fillStyle = '#17130f'; } else g.fillStyle = '#ecd9ab';
    g.font = (t.tone ? 'bold ' : '') + font + 'px Georgia, serif';
    g.textBaseline = 'middle';
    g.fillText(t.caption, x + 10, y + h + cap * 0.53, w - 20);
    if (t.title) { g.fillStyle = '#17130f'; g.font = 'bold ' + (font + 3) + 'px Georgia, serif'; g.fillText(t.title, x + 10, y + 20, w - 20); }
  });
  return c.toDataURL('image/png');
}

function figures() {
  const s = theGame();
  s.cast.clear();
  const hero = new NewFighter(s.cast, s.material), old = new OldFighter(s.cast, s.material);
  old.rest();
  const only = (who) => { hero.spot.visible = who === 'new'; old.spot.visible = who === 'old'; };
  return { s, hero, old, only };
}
const ANGLES = [[Math.PI, 'front'], [Math.PI - 0.7, 'three quarter'], [Math.PI / 2, 'side'], [0.6, 'back quarter'], [0, 'back']];
function turnaround(night) {
  const { s, hero, old, only } = figures(), rig = hero.rig;
  rig.applyPose(0.4, 'idle');
  for (let i = 0; i < 90; i++) rig.settle(1 / 60);
  return sheet(5, 520, 620, ['old', 'new'].flatMap((who) => ANGLES.map(([az, what]) => ({
    caption: (who === 'old' ? 'in the game today' : 'hero rig, ' + rig.triangles + ' triangles') + '  ·  ' + what,
    draw: () => { only(who); return s.shoot(az, 0.12, 4.6, 0.98, night); },
  }))), s.size);
}
const closeup = () => {
  const { s, hero, only } = figures(), rig = hero.rig;
  only('new');
  const stand = () => { rig.wield(null); rig.applyPose(0.4, 'idle'); for (let i = 0; i < 90; i++) rig.settle(1 / 60); };
  const guard = (cls) => { hero.take(cls); hero.pose(0, 0); for (let i = 0; i < 60; i++) hero.settle(1 / 60); };
  const at = (pre, az, el, dist, up, caption) => ({ caption, draw: () => { pre(); return s.shoot(az, el, dist, up, false); } });
  return sheet(4, 640, 560, [
    at(stand, Math.PI - 0.35, 0.05, 1.5, 1.66, 'face'), at(stand, 0.5, 0.2, 2.1, 1.55, 'bun, ribbons, sect ring'),
    at(stand, Math.PI - 0.5, 0.1, 2.3, 0.95, 'belt, sash and split coat'), at(stand, Math.PI - 0.9, 0.15, 1.9, 0.3, 'boots'),
    at(() => guard('spear'), Math.PI - 0.6, 0.15, 2.6, 1.0, 'both fists on the spear'), at(() => guard('jian'), Math.PI - 0.5, 0.1, 2.5, 1.1, 'jian, sword fingers'),
    at(() => guard('greatsword'), Math.PI + 0.5, 0.15, 2.8, 1.1, 'greatsword grip'), at(() => guard('staff'), 1.1, 0.15, 3.2, 0.9, 'staff guard, knees bent'),
  ], s.size);
};
const LOOKS = [['jade_sect_robes', 'scholar_cap'], ['magistrate_coat', 'iron_guard_helm'], ['royal_brocade', 'princess_crown'], ['peasant_linen', 'bamboo_douli'], ['blacksmith_apron', null], [null, 'bamboo_douli']];
const wardrobe = () => {
  const { s, hero, only } = figures(), rig = hero.rig;
  only('new');
  return sheet(6, 460, 560, [0, 1].flatMap((row) => LOOKS.map(([outfit, hat], i) => ({
    caption: [outfit, hat].filter(Boolean).join(' + '),
    draw: () => {
      for (const slot of ['outfit', 'head', 'back']) rig.takeOff(slot);
      if (outfit) rig.wear(outfit);
      if (hat) rig.wear(hat);
      if (i === 5) rig.wear('sword_scabbard');
      hero.take(['jian', 'dao', 'spear'][i % 3]);
      hero.pose(0, row ? BEAT.coil : 0);
      for (let k = 0; k < 60; k++) hero.settle(1 / 60);
      return s.shoot(row ? 0.9 : Math.PI - 0.5, 0.14, 5.4, 1.1, false);
    },
  }))), s.size);
};

// ---------------------------------------------------------------------------- strips

let room = null;
function theRoom() {
  if (room) return room;
  const r = studio(360, 330), camera = new THREE.PerspectiveCamera(22, 1, 0.1, 100), cast = new THREE.Group(), material = createEntityMaterial();
  r.scene.add(cast);
  const size = (w, h) => { r.renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const shoot = (at, az, el, dist) => {
    camera.position.copy(at).addScaledVector(dirOf(az, el), dist);
    camera.lookAt(at);
    r.follow(at.x, at.z);
    r.renderer.render(r.scene, camera);
    return r.renderer.domElement;
  };
  return (room = { ...r, cast, material, size, shoot });
}
/** From the sword side, a little ahead: the hero faces right. */
const SIDE = Math.PI / 2 + 0.3;
const REACH = { spear: 11.6, staff: 10.4, jian: 9, dao: 9, greatsword: 10 }, AHEAD = { spear: 0.95, staff: 0.5, jian: 0.55, dao: 0.45, greatsword: 0.55 };
const W = 560, H = 370;
/** One camera for a whole strike, far enough back for everything it reaches: the travel is there to see. */
function framing(f, i) {
  const k = f.combo[i], from = f.starts[i], box = new THREE.Box3();
  for (let t = 0.1; t <= 1.001; t += 0.02) {
    const g = groundAt(k, t);
    box.expandByPoint(new THREE.Vector3(0, 0, g.go[1] + 0.55)).expandByPoint(new THREE.Vector3(0, g.rise + 1.95, g.go[1] - 0.55));
    for (const a of [k.tip, k.base]) box.expandByPoint(new THREE.Vector3(...bladeAt(k, t, a)).setX(0));
  }
  const at = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  at.x = from.x; at.z += from.z;
  return { at, dist: Math.max(size.z / (W / H), size.y * 1.04) * 3.05 };
}
const TONE = { coil: '#8fb7e8', snap: '#ff8d5c', hold: '#a8d08d' };
const BEATS = (s) => {
  const f = 1 / 60 / s.seconds;
  return [0, 0.12, 0.24, BEAT.coil, BEAT.hit - 2.4 * f, BEAT.hit - 1.2 * f, BEAT.hit, BEAT.hit + 2 * f, 0.62, 0.74, BEAT.settle, 1];
};
function strip(cls, which = null, az = SIDE) {
  const s = theRoom();
  s.cast.clear();
  const f = new NewFighter(s.cast, s.material);
  f.take(cls);
  const frames = f.combo.map((_, i) => framing(f, i));
  return sheet(6, W, H, f.combo.flatMap((k, i) => (which !== null && i !== which ? [] : BEATS(k).map((t, n) => ({
    title: n === 0 ? k.name : '',
    tone: t <= BEAT.coil ? TONE.coil : t <= BEAT.hit + 1e-6 ? TONE.snap : TONE.hold,
    caption: Math.round(t * k.seconds * 1000) + ' ms  ' + (n === 3 ? 'COIL' : t === BEAT.hit ? 'HIT +' + Math.round(k.stop * 1000) + ' ms stop' : t > BEAT.coil && t < BEAT.hit ? 'snap' : t > BEAT.hit && t < 1 ? 'hold' : ''),
    draw: () => {
      // (Run up to the moment in real steps, so the cloth is where the motion has put it.)
      f.rig.cloth.reset();
      const from = Math.max(0, t - 0.5), steps = Math.max(1, Math.round(((t - from) * k.seconds) / (1 / 120)));
      f.pose(i, from); f.settle(0);
      for (let q = 1; q <= steps; q++) { f.pose(i, from + ((t - from) * q) / steps); f.settle(((t - from) * k.seconds) / steps); }
      return s.shoot(frames[i].at, az, 0.09, frames[i].dist);
    },
  })))), s.size, { cap: 30, font: 18 });
}
function before(cls) {
  const s = theRoom();
  s.cast.clear();
  const f = new OldFighter(s.cast, s.material);
  f.take(cls);
  const d = lightTiming(f.cadence).duration;
  return sheet(6, W, H, Array.from({ length: f.hits }, (_, i) => Array.from({ length: 12 }, (_x, n) => ({
    title: n === 0 ? 'today: ' + f.move(i).id : '',
    caption: Math.round((n / 11) * d * 1000) + ' ms' + (strikeOpen(f.move(i), n / 11) ? '  live' : ''),
    draw: () => {
      f.rest();
      for (let k = 0; k <= i; k++) { f.throw(k); const end = k === i ? n / 11 : 1, steps = Math.max(1, Math.round(end * d * 120)); for (let q = 0; q < steps; q++) f.step((end * d) / steps); }
      return s.shoot(new THREE.Vector3(0, 1.12, -AHEAD[cls]), SIDE, 0.1, REACH[cls]);
    },
  }))).flat(), s.size, { cap: 30, font: 18 });
}
/** Every strike's coil and hit from the front and from behind, where the player sees them. */
function stances() {
  const s = theRoom();
  s.cast.clear();
  const f = new NewFighter(s.cast, s.material), tiles = [];
  for (const cls of HERO_CLASSES) HERO_COMBOS[cls].forEach((k, i) => {
    for (const [t, what] of [[BEAT.coil, 'coil'], [0.62, 'hold']]) for (const [az, side] of [[Math.PI - 0.5, 'front'], [0.35, 'behind']]) tiles.push({
      title: what === 'coil' && side === 'front' ? TITLE[cls] + ': ' + k.name : '', caption: what + ', ' + side, tone: what === 'coil' ? TONE.coil : TONE.hold,
      draw: () => {
        f.take(cls); f.rig.cloth.reset();
        for (let q = 0; q <= 40; q++) { f.pose(i, t); f.settle(1 / 60); }
        return s.shoot(new THREE.Vector3(f.body.x, 1.1 + f.body.y * 0.6, f.body.z - 0.2), az, 0.16, REACH[cls] * 1.05);
      },
    });
  });
  return sheet(8, 380, 360, tiles, s.size, { cap: 30, font: 18 });
}

const ALL = {
  'turnaround-day': () => turnaround(false), 'turnaround-night': () => turnaround(true), closeup, wardrobe, stances,
  ...Object.fromEntries(HERO_CLASSES.flatMap((c) => [['strip-' + c, () => strip(c)], ['strip-before-' + c, () => before(c)]])),
};
window.__gallery = { sheets: Object.keys(ALL), draw: (n) => ALL[n](), strip: (c, i, az) => strip(c, i, az) };
`;
// ============================================================================ the motion player

const PLAYER_HTML = (script) => /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Hero Rig Motion Player</title>
<style>
:root { color-scheme: dark; --ink: #14161c; --panel: #1d212a; --line: #353c4a; --text: #ece6d8; --dim: #a3abb9; --coil: #8fb7e8; --snap: #ff8d5c; --stop: #fff1c9; --hold: #a8d08d; --on: #e8c46a; }
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; background: var(--ink); color: var(--text); font: 15px/1.4 system-ui, sans-serif; overflow: hidden; }
body { display: flex; flex-direction: column; }
header, footer { background: var(--panel); padding: 10px 16px; }
header { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; border-bottom: 1px solid var(--line); }
h1 { font: 600 17px Georgia, serif; margin: 0; }
.row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
button { font: inherit; color: var(--text); background: #2a303c; border: 1px solid var(--line); border-radius: 6px; padding: 5px 12px; cursor: pointer; }
button:hover { background: #353d4c; }
button[aria-pressed="true"] { background: var(--on); color: #1b1710; border-color: var(--on); font-weight: 600; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--on); outline-offset: 2px; }
#stage { position: relative; flex: 1; min-height: 0; touch-action: none; cursor: grab; }
#stage canvas { display: block; position: absolute; inset: 0; }
.tag { position: absolute; top: 12px; left: 16px; font: 600 16px Georgia, serif; color: #14161c; pointer-events: none; max-width: 46%; }
.tag small { display: block; font: 13px system-ui, sans-serif; }
#oldTag { left: calc(50% + 16px); }
#split { position: absolute; left: 50%; top: 0; bottom: 0; width: 2px; background: var(--ink); pointer-events: none; }
#time { position: relative; height: 44px; display: flex; margin: 4px 0 10px; cursor: pointer; touch-action: none; user-select: none; }
.strike { position: relative; display: flex; height: 100%; padding-right: 3px; }
.strike i { display: block; height: 20px; margin-top: 22px; }
.strike b { position: absolute; top: 0; left: 2px; right: 4px; font: 13px system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--dim); }
.strike.now b { color: var(--text); font-weight: 600; }
#head { position: absolute; top: 18px; width: 2px; height: 28px; background: #fff; pointer-events: none; }
.key { display: inline-flex; align-items: center; gap: 6px; color: var(--dim); font-size: 13px; }
.key::before { content: ''; width: 12px; height: 12px; background: var(--c); }
#read { font-variant-numeric: tabular-nums; min-width: 15em; color: var(--dim); }
label { display: inline-flex; align-items: center; gap: 8px; }
.push { margin-left: auto; }
@media (max-width: 700px) { h1, .key, .help { display: none; } header, footer { padding: 8px 10px; } button { padding: 5px 9px; } .push { margin-left: 0; } }
</style></head><body>
<header><h1>Hero rig motion</h1><div class="row" id="weapons" role="group" aria-label="Weapon"></div>
<div class="row push" id="views" role="group" aria-label="Camera"></div></header>
<div id="stage"><div class="tag" id="newTag"></div><div id="split"></div><div class="tag" id="oldTag"></div></div>
<footer><div id="time"></div>
<div class="row"><button id="play" aria-label="Play or pause">Pause</button><button id="prev" aria-label="Back one frame">-1 frame</button><button id="next" aria-label="Forward one frame">+1 frame</button>
<label>Speed <input id="speed" type="range" min="0.1" max="1" step="0.05" value="1"><span id="speedText">1.00x</span></label><span id="read"></span>
<div class="row push" id="toggles"></div></div>
<div class="row" style="margin-top:8px;gap:16px"><span class="key" style="--c:var(--coil)">coil 35%</span><span class="key" style="--c:var(--snap)">snap 15%</span><span class="key" style="--c:var(--stop)">hit-stop</span><span class="key" style="--c:var(--hold)">hold and settle 50%</span>
<span class="key help" style="--c:transparent">Space plays, arrow keys step a frame, 1 to 5 pick a weapon, drag turns the camera, wheel zooms</span></div></footer>
<script type="module">${script.replaceAll('</script', '<\\/script')}</script></body></html>`;

const PLAYER = /* js */ `
import { BEAT, COLOR, HERO_CLASSES, NewFighter, OldFighter, THREE, TIER, TITLE, bladeAt, createEntityMaterial, groundAt, studio } from 'virtual:hero-rig-fighters';
const $ = (id) => document.getElementById(id), stage = $('stage');
const r = studio(800, 500), camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100), material = createEntityMaterial();
stage.prepend(r.renderer.domElement);
r.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const hero = new NewFighter(r.scene, material), old = new OldFighter(r.scene, material);
const PAUSE = 0.7, FRAME = 1 / 60;
const VIEWS = { Side: [Math.PI / 2 + 0.3, 0.1], Front: [Math.PI - 0.45, 0.12], 'Behind, as in game': [0.35, 0.3] };
const FAR = { spear: 10.5, staff: 9.5, jian: 8.4, dao: 8.6, greatsword: 9.6 };
const s = { cls: 'spear', at: 0, speed: 1, playing: true, hitStop: true, arcs: true, impact: true, compare: false, az: VIEWS.Side[0], el: VIEWS.Side[1], zoom: 1, view: 'Side', thrown: -1 };

// ---- sparks: where they are is a plain function of the time since the blow, so they scrub too
const SPARKS = 22, spark = new THREE.InstancedMesh(new THREE.BoxGeometry(0.075, 0.075, 0.075), new THREE.MeshBasicMaterial({ color: 0xffffff }), SPARKS);
spark.frustumCulled = false;
r.scene.add(spark);
const flight = Array.from({ length: SPARKS }, (_, i) => { const a = i * 2.399963, y = 1 - (2 * (i + 0.5)) / SPARKS, q = Math.sqrt(1 - y * y); return new THREE.Vector3(Math.cos(a) * q, y * 0.8 + 0.35, Math.sin(a) * q).multiplyScalar(2.2 + ((i * 7) % 5) * 0.55); });
const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
function sparks(i, age) {
  const k = hero.combo[i], from = hero.starts[i], life = 0.3;
  spark.visible = s.impact && age >= 0 && age < life;
  if (!spark.visible) return;
  const tip = bladeAt(k, k.contact, k.tip);
  flight.forEach((f, n) => {
    const d = (1 - Math.exp(-age * 9)) / 5;
    V.set(tip[0] + from.x + f.x * d, Math.max(0.04, tip[1] + f.y * d - 3 * age * age), tip[2] + from.z + f.z * d);
    spark.setMatrixAt(n, M.compose(V, Q, S.setScalar(1 - age / life)));
  });
  spark.instanceMatrix.needsUpdate = true;
}

// ---- time
const span = (k) => k.seconds + (s.hitStop ? k.stop : 0);
const total = () => hero.combo.reduce((a, k) => a + span(k), 0);
const cycle = () => Math.max(total(), s.compare ? old.hits * old.cadence : 0) + PAUSE;
function poseNew(at) {
  const w = hero.at(at, s.hitStop);
  hero.pose(w.i, w.t, w.frozen ? 0.011 * Math.sin(w.left * 190) : 0, s.arcs);
  return w;
}
function throwOld(at) {
  const n = Math.floor(at / old.cadence + 1e-6);
  if (n !== s.thrown && n < old.hits) { s.thrown = n; old.throw(n); }
}
/** Go on by \`dt\` of the fight's own time. */
function run(dt) {
  let at = s.at + dt;
  if (at >= cycle()) { at = 0; hero.rig.cloth.reset(); s.thrown = -1; old.rest(); }
  s.at = at;
  const w = poseNew(at);
  hero.settle(w.frozen ? 0 : dt);
  if (s.compare) { throwOld(at); old.step(dt); }
}
/** Jump there: run up to it in small steps, so cloth and the old figure are where the motion puts them. */
function seek(to) {
  to = Math.max(0, Math.min(to, cycle() - 1e-4));
  hero.rig.cloth.reset();
  s.at = Math.max(0, to - 0.5);
  poseNew(s.at); hero.settle(0);
  const compare = s.compare;
  s.compare = false;
  for (let n = Math.ceil((to - s.at) / FRAME), d = n ? (to - s.at) / n : 0; n > 0; n--) { s.at += d; const w = poseNew(s.at); hero.settle(w.frozen ? 0 : d); }
  s.at = to;
  s.compare = compare;
  if (compare) { s.thrown = -1; old.rest(); for (let t = 0; t <= to; t += FRAME) { throwOld(t); old.step(FRAME); } }
}

// ---- picture
const eye = new THREE.Vector3(), look = new THREE.Vector3();
let width = 0, height = 0;
function size() { const b = stage.getBoundingClientRect(); if (b.width === width && b.height === height) return; width = b.width; height = b.height; r.renderer.setSize(width, height); }
function view(x, w, shake) {
  const wide = w / height, dist = FAR[s.cls] * s.zoom * Math.max(1, 1.5 / wide);
  camera.aspect = wide; camera.updateProjectionMatrix();
  eye.set(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), Math.cos(s.az) * Math.cos(s.el)).multiplyScalar(dist).add(look);
  camera.position.copy(eye); camera.lookAt(look);
  camera.position.y += shake; camera.position.x += shake * 0.6;
  r.follow(look.x, look.z);
  r.renderer.setViewport(x, 0, w, height); r.renderer.setScissor(x, 0, w, height); r.renderer.setScissorTest(true);
  r.renderer.render(r.scene, camera);
}
function draw() {
  size();
  const w = hero.at(s.at, s.hitStop), k = hero.combo[w.i], age = w.left - k.contact * k.seconds, half = s.compare ? width / 2 : width;
  sparks(w.i, age);
  const shake = s.impact && age >= 0 && age < 0.16 ? 0.05 * (k.stop / 0.1) * Math.sin(age * 130) * (1 - age / 0.16) : 0;
  const lit = spark.visible, arc = hero.arc.mesh.visible;
  old.spot.visible = false; hero.spot.visible = true;
  look.set(hero.body.x, 1.2 + hero.body.y * 0.45, hero.body.z - 0.45);
  view(0, half, shake);
  if (s.compare) {
    old.spot.visible = true; hero.spot.visible = spark.visible = false;
    look.set(0, 1.2, -0.45);
    view(half, half, 0);
    spark.visible = lit; hero.arc.mesh.visible = arc;
  }
  const t = w.t, beat = s.at >= total() ? 'rest' : w.frozen ? 'hit-stop' : t < BEAT.coil ? 'coil' : t < BEAT.hit ? 'snap' : 'hold';
  $('read').textContent = Math.round(w.left * 1000) + ' of ' + Math.round(span(k) * 1000) + ' ms, ' + beat;
  let from = 0;
  strikes.forEach((e, i) => { e.classList.toggle('now', i === w.i); });
  const bar = strikes[w.i], share = Math.min(1, w.left / span(k));
  from = bar.offsetLeft + share * (bar.offsetWidth - 3);
  $('head').style.left = from + 'px';
}

// ---- controls
let strikes = [];
const el = (tag, set, parent) => { const e = Object.assign(document.createElement(tag), set); parent?.append(e); return e; };
function timeline() {
  const bar = $('time');
  bar.textContent = '';
  strikes = hero.combo.map((k) => {
    const e = el('div', { className: 'strike', title: k.name }, bar);
    e.style.flex = span(k) * 100 + ' 1 0';
    el('b', { textContent: k.name }, e);
    for (const [name, sec] of [['coil', k.seconds * BEAT.coil], ['snap', k.seconds * (BEAT.hit - BEAT.coil)], ['stop', s.hitStop ? k.stop : 0], ['hold', k.seconds * (1 - BEAT.hit)]]) { const i = el('i', {}, e); i.style.cssText = 'flex:' + sec * 100 + ' 1 0;background:var(--' + name + ')'; }
    return e;
  });
  el('div', { id: 'head' }, bar);
}
function labels() {
  for (const b of $('weapons').children) b.setAttribute('aria-pressed', String(b.dataset.id === s.cls));
  for (const b of $('views').children) b.setAttribute('aria-pressed', String(b.dataset.id === s.view));
  for (const b of $('toggles').children) b.setAttribute('aria-pressed', String(s[b.dataset.id]));
  $('play').textContent = s.playing ? 'Pause' : 'Play';
  $('speedText').textContent = s.speed.toFixed(2) + 'x';
  $('split').hidden = $('oldTag').hidden = !s.compare;
  $('newTag').textContent = 'New hero, ' + TITLE[s.cls];
  el('small', { textContent: hero.combo.length + ' strikes in ' + total().toFixed(2) + ' s' }, $('newTag'));
  $('oldTag').textContent = 'In the game today, ' + TITLE[s.cls];
  if (s.compare) el('small', { textContent: old.hits + ' strikes in ' + (old.hits * old.cadence).toFixed(2) + ' s' }, $('oldTag'));
}
function take(cls) { s.cls = cls; hero.take(cls); old.take(cls); s.thrown = -1; timeline(); seek(0); labels(); }
function toggle(id) { const w = hero.at(s.at, s.hitStop); s[id] = !s[id]; if (id === 'hitStop') { timeline(); let at = w.t * hero.combo[w.i].seconds; for (let i = 0; i < w.i; i++) at += span(hero.combo[i]); s.at = at; } seek(s.at); labels(); }
function step(n) { s.playing = false; const c = cycle(); seek((((Math.round(s.at / FRAME) + n) * FRAME) % c + c) % c); labels(); }
HERO_CLASSES.forEach((c) => { const b = el('button', { textContent: TITLE[c], onclick: () => take(c) }, $('weapons')); b.dataset.id = c; });
for (const v of Object.keys(VIEWS)) { const b = el('button', { textContent: v, onclick: () => { [s.az, s.el] = VIEWS[v]; s.view = v; s.zoom = 1; labels(); } }, $('views')); b.dataset.id = v; }
for (const [id, text] of [['hitStop', 'Hit-stop'], ['arcs', 'Arcs'], ['impact', 'Sparks and shake'], ['compare', "Beside today's game"]]) { const b = el('button', { textContent: text, onclick: () => toggle(id) }, $('toggles')); b.dataset.id = id; }
const playPause = () => { s.playing = !s.playing; labels(); };
$('play').onclick = playPause; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('speed').oninput = (e) => { s.speed = +e.target.value; labels(); };
addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); playPause(); }
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowRight') step(1);
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowLeft') step(-1);
  else if (HERO_CLASSES[+e.key - 1]) take(HERO_CLASSES[+e.key - 1]);
});
addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });
const scrub = (e) => {
  const x = e.clientX - $('time').getBoundingClientRect().left;
  let at = 0;
  for (let i = 0; i < strikes.length; i++) {
    const b = strikes[i], w = b.offsetWidth - 3;
    if (x < b.offsetLeft + b.offsetWidth || i === strikes.length - 1) { at += Math.max(0, Math.min(0.9999, (x - b.offsetLeft) / w)) * span(hero.combo[i]); break; }
    at += span(hero.combo[i]);
  }
  s.playing = false; seek(at); labels();
};
$('time').onpointerdown = (e) => { $('time').setPointerCapture(e.pointerId); scrub(e); };
$('time').onpointermove = (e) => { if (e.buttons) scrub(e); };
stage.onpointerdown = (e) => stage.setPointerCapture(e.pointerId);
stage.onpointermove = (e) => { if (!e.buttons) return; s.az -= e.movementX * 0.008; s.el = Math.max(-0.05, Math.min(1.4, s.el + e.movementY * 0.006)); s.view = ''; labels(); };
stage.addEventListener('wheel', (e) => { e.preventDefault(); s.zoom = Math.max(0.35, Math.min(2.2, s.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });

take('spear');
let last = performance.now(), live = true;
function frame(now) {
  // (A slow machine drops frames, never speed: the fight's clock is the wall's.)
  const dt = Math.min(0.25, (now - last) / 1000) * s.speed;
  last = now;
  if (live) {
    if (s.playing) for (let n = Math.max(1, Math.ceil(dt / 0.02)), i = 0; i < n; i++) run(dt / n);
    draw();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__gallery = { state: s, take, toggle, step, cycle, frame: (dt) => { live = false; run(dt); draw(); return r.renderer.domElement.toDataURL('image/jpeg', 0.92); } };
`;

// ============================================================================ driver

const VIRTUAL = { 'virtual:hero-rig-fighters': FIGHTERS, 'virtual:hero-rig-sheets': SHEETS, 'virtual:hero-rig-player': PLAYER };
const plugin = {
  name: 'hero-rig-gallery',
  resolveId: (id) => (id in VIRTUAL ? `\0${id}` : null),
  load: (id) => (id.startsWith('\0virtual:hero-rig') ? VIRTUAL[id.slice(1)] : null),
};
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
  plugins: [plugin],
});
const PAGE = '<!doctype html><html><body style="margin:0"><script type="module" src="/@id/virtual:hero-rig-sheets"></script></body></html>';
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
/** The five combos at real speed, drawn frame by frame (so a slow machine makes the same film) and packed by Playwright's own ffmpeg. */
async function film(page) {
  const home = process.env.PLAYWRIGHT_BROWSERS_PATH ?? '', dir = home && existsSync(home) ? readdirSync(home).find((d) => d.startsWith('ffmpeg')) : null;
  if (!dir) { console.log('no Playwright ffmpeg here: the film is skipped'); return; }
  const t0 = Date.now(), to = path.join(OUT, 'hero-rig-motion.webm');
  const ff = spawn(path.join(home, dir, 'ffmpeg-linux'), ['-loglevel', 'error', '-f', 'image2pipe', '-c:v', 'mjpeg', '-r', '60', '-i', 'pipe:0', '-c:v', 'vp8', '-b:v', '3M', '-crf', '8', '-deadline', 'realtime', '-cpu-used', '4', '-threads', '4', '-y', to], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((ok, no) => { ff.on('error', no); ff.on('exit', (c) => (c === 0 ? ok() : no(new Error(`ffmpeg: ${c}`)))); });
  for (const cls of ['spear', 'staff', 'jian', 'dao', 'greatsword']) {
    const n = await page.evaluate((c) => { __gallery.take(c); return Math.floor(__gallery.cycle() * 60) - 1; }, cls);
    for (let i = 0; i < n; i++) ff.stdin.write(Buffer.from((await page.evaluate(() => __gallery.frame(1 / 60))).slice(23), 'base64'));
  }
  ff.stdin.end();
  await done;
  console.log(`saved tmp/hero-rig-motion.webm (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
try {
  await mkdir(OUT, { recursive: true });
  const queue = ONLY.filter((n) => n !== 'motion');
  if (ONLY.length === 0 || queue.length > 0) {
    const url = `http://127.0.0.1:${http.address().port}/`, first = await open(url);
    const sheets = await first.evaluate(() => __gallery.sheets);
    for (const name of queue) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}, motion`);
    if (ONLY.length === 0) queue.push(...sheets);
    const work = async (page) => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
        const t0 = Date.now(), data = await page.evaluate((n) => __gallery.draw(n), name);
        await save(`hero-rig-${name}.png`, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'), t0);
      }
    };
    await Promise.all([work(first), ...(queue.length > 1 ? [open(url).then(work)] : [])]);
  }
  if (ONLY.length === 0 || ONLY.includes('motion')) {
    const t0 = Date.now(), file = path.join(OUT, 'hero-rig-motion.html');
    const out = await build({
      root: ROOT, configFile: false, logLevel: 'warn', plugins: [plugin],
      build: { write: false, target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: 'virtual:hero-rig-player', output: { format: 'es', codeSplitting: false } } },
    });
    const code = [out].flat()[0].output.find((o) => o.type === 'chunk').code;
    await save('hero-rig-motion.html', PLAYER_HTML(code), t0);
    // Opened as its reader will: from the disk, with the network off.
    const page = await open(pathToFileURL(file).href, { viewport: { width: 960, height: 640 }, offline: true });
    await film(page);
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
