/**
 * Renders the boss relics, the reward props and the six player clips of `src/voxel/martialExtras`,
 * and builds a motion player that shows the clips at real speed.
 *
 *   node scripts/martial-extras-gallery.mjs                       # every sheet and the player
 *   node scripts/martial-extras-gallery.mjs relics-day motion     # only these
 *
 * Writes into tmp/ (needs Playwright + Chromium):
 *   martial-extras-relics-day.png / -night.png   all six on their plinths: front, three quarter, back
 *   martial-extras-relics-scale.png              each beside a 1.8 cultivator
 *   martial-extras-relics-hover.png              six moments of each: hover, turn, flap
 *   martial-extras-props.png                     fountain (awake, spent) and plinth beside the cultivator, day and night
 *   martial-extras-peaks.png                     the telling moment of every clip from four sides
 *   martial-extras-strip-<clip>.png              twelve moments of a clip
 *   martial-extras-motion.html                   the player: one file, no network, real-time playback
 *
 * No dev server needed: it starts its own Vite in middleware mode and serves virtual pages.
 */
import { createRequire } from 'node:module';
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

const SHARED = /* js */ `
import * as THREE from 'three';
import { createEntityMaterial } from '/src/voxel/entities/index.ts';
import { GearRig, getGear } from '/src/voxel/gear/index.ts';
import { PlayerAvatar } from '/src/player/PlayerAvatar.ts';
import { PlayerState } from '/src/player/PlayerState.ts';
import { createTuning } from '/src/tuning.ts';
import { weaponPoint, samplePose, restPose } from '/src/combat/anim/index.ts';
import { qRot } from '/src/combat/anim/math.ts';
import { CLIPS, CLIP_IDS, MartialFigure, RELICS, RELIC_IDS, buildRelic, clipClock, clipLength, groundAt, groundFrame, loopSeconds, standGround } from '/src/voxel/martialExtras/index.ts';

/** How high a clip that is flown is shown, over the floor. */
export const ALOFT = 1.1;
const TIP = 1.05, BASE = 0.2, N = 34;

/** The game's avatar playing this pack's clips, with the sweep its blade leaves. */
export class Performer {
  constructor(parent, material) {
    this.spot = new THREE.Group();
    parent.add(this.spot);
    const state = new PlayerState();
    state.onGround = true;
    state.mode = 'ground';
    this.avatar = new PlayerAvatar({ scene: this.spot, tuning: createTuning(), voxel: { fx: { burst() {} } } }, state);
    this.spot.add(this.avatar.root);
    this.figure = new MartialFigure(this.avatar, { material, scabbard: true });
    this.gear = new GearRig(getGear('jian', 'spirit_steel'), { material });
    this.gear.right.rotation.x = -Math.PI / 2;
    for (const n of this.gear.nodes) n.castShadow = true;
    this.avatar.gripR.add(this.gear.right);
    this.time = 0;
    const g = new THREE.BufferGeometry(), at = new Float32Array((N + 1) * 4), index = [];
    for (let i = 0; i <= N; i++) { at.set([i / N, 0, i / N, 1], i * 4); if (i < N) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * 6), 3));
    g.setAttribute('aAt', new THREE.BufferAttribute(at, 2));
    g.setIndex(index);
    this.arc = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uFade: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec2 aAt; varying vec2 vAt; void main() { vAt = aAt; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform float uFade; varying vec2 vAt; void main() { float a = clamp(vAt.x, 0.0, 1.0), b = clamp(vAt.y, 0.0, 1.0), rim = smoothstep(0.8, 0.97, b); gl_FragColor = vec4(mix(vec3(0.16, 0.8, 0.9), vec3(1.0), rim * 0.7), min(0.92, uFade * smoothstep(0.0, 0.3, a) * (b * 0.75 + rim))); }',
    }));
    this.arc.frustumCulled = false;
    this.arc.renderOrder = 7;
    this.spot.add(this.arc);
    this.sweep = true;
  }
  take(id) {
    this.clip = CLIPS[id];
    this.figure.stop();
    this.figure.playing = this.clip;
    if (this.clip.armed) this.avatar.gripR.add(this.gear.right); else this.gear.right.removeFromParent();
    this.spot.position.y = this.clip.airborne ? ALOFT : 0;
    for (const n of this.figure.scabbard.nodes) n.parent.visible = !!this.clip.armed;
    this.pose(0);
    this.run(0.6);
  }
  pose(t, shiver = 0) {
    this.t = t;
    this.figure.stand(this.clip, t, shiver);
    const g = groundAt(this.clip, t), f = groundFrame(g);
    this.body = new THREE.Vector3(...f.at).add(new THREE.Vector3(...qRot(f.q, [0, 1, 0])));
    this.trail();
  }
  trail() {
    const c = this.clip, span = [c.contact - 0.05, c.contact + 0.004], echo = 0.1, from = Math.max(span[0], this.t - 0.07), to = Math.min(span[1], this.t);
    this.arc.visible = this.sweep && !!c.armed && to > from && this.t < span[1] + echo;
    if (!this.arc.visible) return;
    const p = this.arc.geometry.attributes.position, pose = restPose(), g = standGround();
    for (let i = 0; i <= N; i++) {
      const t = Math.max(span[0], to - 0.05) + (to - Math.max(span[0], to - 0.05)) * (i / N), f = groundFrame(groundAt(c, t, g));
      samplePose(c.move, t, pose);
      [BASE, TIP].forEach((a, k) => { const v = qRot(f.q, weaponPoint(pose, 1, a)); p.setXYZ(i * 2 + k, v[0] + f.at[0], v[1] + f.at[1], v[2] + f.at[2]); });
    }
    p.needsUpdate = true;
    this.arc.material.uniforms.uFade.value = 1 - Math.max(0, (this.t - span[1]) / echo);
  }
  /** Let \`dt\` seconds go by in the pose it is in. */
  run(dt) {
    for (let n = Math.max(1, Math.ceil(dt * 60)), i = 0; i < n; i++) {
      this.time += dt / n;
      this.avatar.update({ dt: dt / n, time: this.time, visualYOffset: 0, fade: 1, facingLook: false, steering: false, cameraRoll: 0 });
      this.figure.settle(this.time);
    }
    this.gear.update(this.time);
  }
  /** Run up to the moment \`t\` in real steps. */
  reach(t) {
    const from = Math.max(0, t - 0.3), steps = Math.max(8, Math.round(((t - from) * this.clip.seconds) * 120));
    for (let q = 0; q <= steps; q++) { this.pose(from + ((t - from) * q) / steps); this.run(((t - from) * this.clip.seconds) / steps + 1e-4); }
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
export { THREE, CLIPS, CLIP_IDS, RELICS, RELIC_IDS, buildRelic, clipClock, clipLength, createEntityMaterial, groundAt, groundFrame, loopSeconds };
`;

// ============================================================================ the sheets

const SHEETS = /* js */ `
import { VoxelWorld } from '/src/voxel/VoxelWorld.ts';
import { createChunkMaterials } from '/src/voxel/ChunkMaterial.ts';
import { ChunkRenderer } from '/src/voxel/ChunkRenderer.ts';
import { Environment } from '/src/voxel/Environment.ts';
import { PropRenderer, propGeometry } from '/src/voxel/props/index.ts';
import { LOOT_SPOUT, RELIC_REST, bossTrophyPlinth, lootFountainBasin } from '/src/voxel/martialExtras/index.ts';
import { ALOFT, CLIPS, CLIP_IDS, Performer, RELICS, RELIC_IDS, THREE, buildRelic, createEntityMaterial, groundAt, studio } from 'virtual:martial-extras-shared';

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
  for (const [x, z] of [[MID - 9, MID + 3], [MID + 9, MID + 3], [MID - 9, MID - 6], [MID + 9, MID - 6]]) lamp(x, z);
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
  const props = new PropRenderer({ uniforms: materials.uniforms });
  return (game = { cast, material, size, shoot, propMaterial: props.material });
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


// ---------------------------------------------------------------------------- relics and props

/** A prop standing on the cast's floor, its middle over (x, z), its front (+Z in the prop's own space) to the relic's front. */
function prop(s, def, x, z, variant) {
  const m = new THREE.Mesh(propGeometry(def, variant), s.propMaterial), holder = new THREE.Group();
  const box = m.geometry.boundingBox ?? (m.geometry.computeBoundingBox(), m.geometry.boundingBox), c = box.getCenter(new THREE.Vector3());
  m.position.set(-c.x, -box.min.y, -c.z);
  m.castShadow = m.receiveShadow = true;
  holder.add(m);
  holder.rotation.y = Math.PI;
  holder.position.set(x, 0, z);
  s.cast.add(holder);
  return holder;
}
/** A relic shown from a chosen side: its own slow turn is undone first. */
function relic(s, id, x, y, z) {
  const r = buildRelic(id, { material: s.material }), turn = RELICS[id].bones[0].motion.spin[1];
  r.root.position.set(x, y, z);
  s.cast.add(r.root);
  r.at = (t, hold = true) => { r.update(t); r.root.rotation.y = hold ? -((turn * t) % (Math.PI * 2)) : 0; };
  r.at(0.5);
  return r;
}
const person = (s, x, z, yaw = 0) => { const p = new Performer(s.cast, s.material); p.take('martial_salute_fist_palm'); p.spot.position.set(x, 0, z); p.spot.rotation.y = yaw; return p; };
const PLINTH_TOP = RELIC_REST.y * 0.25;

function relics(night) {
  const s = theGame();
  s.cast.clear();
  const tiles = RELIC_IDS.flatMap((id) => [[Math.PI, 'front'], [Math.PI - 0.75, 'three quarter'], [Math.PI / 2, 'side'], [0.35, 'back']].map(([az, side]) => ({
    caption: RELICS[id].name + '  ·  ' + side,
    draw: () => { s.cast.clear(); prop(s, bossTrophyPlinth, 0, 0); const r = relic(s, id, 0, PLINTH_TOP, 0); tiles.note = r.triangles; return s.shoot(az, 0.08, 6.1, PLINTH_TOP + 1.04, night, 28); },
  })));
  return sheet(4, 560, 560, tiles, s.size, { font: 18 });
}
const relicsScale = () => {
  const s = theGame();
  s.cast.clear();
  person(s, -0.62, 0);
  return sheet(3, 760, 640, RELIC_IDS.map((id) => ({
    caption: RELICS[id].name + '  ·  ' + buildRelic(id).triangles + ' triangles',
    draw: () => { s.cast.children.slice(1).forEach((c) => c.removeFromParent()); relic(s, id, 0.72, 0.3, 0); return s.shoot(Math.PI - 0.15, 0.08, 6, 1.05, false); },
  })), s.size);
};
const relicsHover = () => {
  const s = theGame();
  return sheet(6, 420, 440, RELIC_IDS.flatMap((id) => Array.from({ length: 6 }, (_, i) => ({
    caption: (i === 0 ? RELICS[id].name + '  ' : '') + (i * 0.7).toFixed(1) + ' s',
    draw: () => { s.cast.clear(); relic(s, id, 0, 0.5, 0).at(i * 0.7, false); return s.shoot(Math.PI - 0.3, 0.1, 6.2, 1.6, false, 26); },
  }))), s.size, { font: 17 });
};
const props = () => {
  const s = theGame(), tile = (caption, set, az, el, dist, up, night) => ({ caption, draw: () => { s.cast.clear(); set(); return s.shoot(az, el, dist, up, night); } });
  const fountain = (v) => () => { prop(s, lootFountainBasin, 0, 0, v); person(s, 2.9, -0.6, 0.3); };
  const plinth = () => { prop(s, bossTrophyPlinth, 0, 0); relic(s, 'white_ape_sutra', 0, PLINTH_TOP, 0); person(s, 1.7, 0, 0.2); };
  const hall = () => { RELIC_IDS.forEach((id, i) => { prop(s, bossTrophyPlinth, i * 2.3 - 5.75, 0); relic(s, id, i * 2.3 - 5.75, PLINTH_TOP, 0); }); };
  const F = 'Loot Fountain', P = 'Boss Trophy Plinth';
  return sheet(3, 900, 680, [
    tile(F + '  ·  front', fountain(), Math.PI, 0.16, 13, 1.7, false), tile(F + '  ·  three quarter', fountain(), Math.PI - 0.7, 0.3, 12, 1.6, false), tile(F + '  ·  night', fountain(), Math.PI - 0.4, 0.34, 12, 1.6, true),
    tile(F + '  ·  from above', fountain(), Math.PI - 0.3, 0.95, 12, 1.4, false), tile(F + ', spent  ·  after the eruption', fountain('spent'), Math.PI - 0.7, 0.4, 12, 1.5, false), tile(F + '  ·  back', fountain(), 0.5, 0.2, 12, 1.6, false),
    tile(P + '  ·  beside a 1.8 cultivator', plinth, Math.PI - 0.2, 0.12, 8, 1.55, false), tile(P + '  ·  night', plinth, Math.PI - 0.5, 0.15, 8, 1.55, true), tile('All six, as a trophy hall', hall, Math.PI, 0.1, 19, 1.7, true),
  ], s.size, { font: 21 });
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
  return (room = { ...r, cast, material, size, shoot, who: new Performer(cast, material) });
}
const TONE = { before: '#8fb7e8', at: '#ff8d5c', after: '#a8d08d' };
/** Twelve moments: [times], the side each is best seen from, how far back, and what to look at. */
const VIEW = {
  meditate_lotus: { times: [0, 0.07, 0.12, 0.2, 0.3, 0.4, 0.5, 0.62, 0.7, 0.8, 0.89, 1], az: Math.PI - 0.45, dist: 7.6, at: [0, 1.05, 0] },
  breakthrough_surge: { times: [0, 0.12, 0.24, 0.33, 0.42, 0.465, 0.48, 0.55, 0.68, 0.8, 0.9, 1], az: Math.PI - 0.5, dist: 11.5, at: [0, 1.85, 0] },
  grapple_slingshot: { times: [0, 0.08, 0.14, 0.215, 0.235, 0.25, 0.36, 0.48, 0.6, 0.76, 0.84, 1], az: Math.PI / 2 + 0.25, dist: 7.6, at: [0, 2, -0.1] },
  kinetic_slash_peak: { times: [0, 0.14, 0.27, 0.38, 0.43, 0.445, 0.46, 0.49, 0.6, 0.78, 0.9, 1], az: Math.PI / 2 + 0.55, dist: 10.2, at: [0, 0.95, -0.95] },
  martial_salute_fist_palm: { times: [0, 0.07, 0.13, 0.2, 0.27, 0.315, 0.33, 0.43, 0.5, 0.64, 0.86, 1], az: Math.PI - 0.65, dist: 6.6, at: [0, 0.95, -0.05] },
  victory_flourish: { times: [0, 0.1, 0.15, 0.21, 0.26, 0.33, 0.36, 0.46, 0.58, 0.62, 0.69, 0.8], az: Math.PI - 0.5, dist: 9.2, at: [0, 1.35, 0] },
};
function strip(id) {
  const s = theRoom(), v = VIEW[id], c = CLIPS[id];
  s.who.take(id);
  return sheet(6, 480, 440, v.times.map((t, n) => ({
    title: n === 0 ? c.name : '', tone: t < c.contact - 1e-6 ? TONE.before : t < c.contact + 1e-6 ? TONE.at : TONE.after,
    caption: Math.round(t * c.seconds * 1000) + ' ms' + (Math.abs(t - c.contact) < 1e-6 ? (c.stop ? '  PEAK, +' + Math.round(c.stop * 1000) + ' ms stop' : '  PEAK') : c.loop && t >= c.loop[0] && t <= c.loop[1] ? '  loop' : ''),
    draw: () => { s.who.reach(t); return s.shoot(new THREE.Vector3(...v.at), v.az, 0.09, v.dist); },
  })), s.size, { cap: 30, font: 18 });
}
const PEAK = { meditate_lotus: 0.8, breakthrough_surge: 0.6, grapple_slingshot: 0.36, kinetic_slash_peak: 0.6, martial_salute_fist_palm: 0.43, victory_flourish: 0.46 };
function peaks() {
  const s = theRoom();
  return sheet(8, 380, 400, CLIP_IDS.flatMap((id) => [[Math.PI, 'front'], [Math.PI - 0.8, 'quarter'], [Math.PI / 2, 'side'], [0.4, 'behind']].map(([az, side]) => ({
    title: side === 'front' ? CLIPS[id].name : '', caption: side, tone: TONE.at,
    draw: () => {
      if (s.who.clip !== CLIPS[id]) s.who.take(id);
      s.who.reach(PEAK[id]);
      const b = s.who.body;
      return s.shoot(new THREE.Vector3(b.x, b.y + (id === 'grapple_slingshot' ? ALOFT : 0) - (id === 'meditate_lotus' ? 0.15 : 0) + (id === 'victory_flourish' ? 0.35 : 0), b.z), az, 0.1, 7.6);
    },
  }))), s.size, { cap: 30, font: 18 });
}

const ALL = {
  'relics-day': () => relics(false), 'relics-night': () => relics(true), 'relics-scale': relicsScale, 'relics-hover': relicsHover, props, peaks,
  ...Object.fromEntries(CLIP_IDS.map((c) => ['strip-' + c, () => strip(c)])),
};
window.__gallery = { sheets: Object.keys(ALL), draw: (n) => ALL[n]() };
`;

// ============================================================================ the motion player

const PLAYER_HTML = (script) => /* html */ `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Martial Extras Motion Player</title>
<style>
:root { color-scheme: dark; --ink: #14161c; --panel: #1d212a; --line: #353c4a; --text: #ece6d8; --dim: #a3abb9; --coil: #8fb7e8; --snap: #ff8d5c; --stop: #fff1c9; --hold: #a8d08d; --loop: #c3a6e6; --on: #e8c46a; }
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
<header><h1>Martial and cultivation clips</h1><div class="row" id="clips" role="group" aria-label="Clip"></div>
<div class="row push" id="views" role="group" aria-label="Camera"></div></header>
<div id="stage"><div class="tag" id="tag"></div></div>
<footer><div id="time"></div>
<div class="row"><button id="play" aria-label="Play or pause">Pause</button><button id="prev" aria-label="Back one frame">-1 frame</button><button id="next" aria-label="Forward one frame">+1 frame</button>
<label>Speed <input id="speed" type="range" min="0.1" max="1" step="0.05" value="1"><span id="speedText">1.00x</span></label><span id="read"></span>
<div class="row push" id="toggles"></div></div>
<div class="row" style="margin-top:8px;gap:16px"><span class="key" style="--c:var(--coil)">wind-up</span><span class="key" style="--c:var(--stop)">hit-stop</span><span class="key" style="--c:var(--hold)">hold and settle</span><span class="key" style="--c:var(--loop)">repeats while it lasts</span>
<span class="key help" style="--c:transparent">Space plays, arrow keys step a frame, 1 to 6 pick a clip, drag turns the camera, wheel zooms</span></div></footer>
<script type="module">${script.replaceAll('</script', '<\\/script')}</script></body></html>`;

const PLAYER = /* js */ `
import { ALOFT, CLIPS, CLIP_IDS, Performer, RELIC_IDS, THREE, buildRelic, clipClock, clipLength, createEntityMaterial, loopSeconds, studio } from 'virtual:martial-extras-shared';
const $ = (id) => document.getElementById(id), stage = $('stage');
const r = studio(800, 500), camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100), material = createEntityMaterial();
stage.prepend(r.renderer.domElement);
r.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
const who = new Performer(r.scene, material), FRAME = 1 / 60, PAUSE = 0.6;
// The six relics float in an arc on the far side of the figure from the camera, three to each hand.
const relics = RELIC_IDS.map((id) => { const k = buildRelic(id, { material }); r.scene.add(k.root); return k; });
const arrange = () => relics.forEach((k, i) => { const side = i < 3 ? -1 : 1, a = s.az + Math.PI + side * (0.3 + (i < 3 ? 2 - i : i - 3) * 0.25); k.root.position.set(Math.sin(a) * 6.4, 0.7, Math.cos(a) * 6.4); k.root.rotation.y = s.az - Math.PI; });
const VIEWS = { Front: [Math.PI - 0.45, 0.1], Side: [Math.PI / 2 + 0.3, 0.1], 'Behind, as in game': [0.35, 0.3] };
const FAR = { meditate_lotus: 7, breakthrough_surge: 10, grapple_slingshot: 7.5, kinetic_slash_peak: 8.6, martial_salute_fist_palm: 6.6, victory_flourish: 8.4 };
const UP = { meditate_lotus: 1.15, breakthrough_surge: 1.35, grapple_slingshot: 1, kinetic_slash_peak: 1.05, martial_salute_fist_palm: 1, victory_flourish: 1.3 };
const s = { id: 'breakthrough_surge', at: 0, clock: 0, speed: 1, playing: true, hitStop: true, sweep: true, motes: true, relics: true, az: VIEWS.Front[0], el: VIEWS.Front[1], zoom: 1, view: 'Front' };

// ---- motes of qi: a plain function of the clip's own time, so they scrub
const MOTES = 60, mote = new THREE.InstancedMesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: 0x7df3e0 }), MOTES);
mote.frustumCulled = false;
r.scene.add(mote);
const way = Array.from({ length: MOTES }, (_, i) => { const a = i * 2.399963, y = 1 - (2 * (i + 0.5)) / MOTES, q = Math.sqrt(1 - y * y); return new THREE.Vector3(Math.cos(a) * q, y, Math.sin(a) * q); });
const M = new THREE.Matrix4(), V = new THREE.Vector3(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
function motes(t) {
  const c = who.clip, draw = s.id === 'breakthrough_surge', breath = s.id === 'meditate_lotus';
  mote.visible = s.motes && (draw || breath);
  if (!mote.visible) return;
  way.forEach((w, n) => {
    let d = 0, size = 0, up = 0;
    if (draw) {
      // In from all round while the body closes; out and up when it opens.
      const k = Math.min(1, Math.max(0, (t - 0.12 - (n % 7) * 0.012) / 0.28)), o = (t - c.contact) * c.seconds;
      if (o < 0) { d = 2.3 * (1 - k * k) + 0.25; size = k > 0 && k < 1 ? 0.3 + k * 0.8 : 0; } else { d = 0.3 + (1 - Math.exp(-o * 5)) * (1.6 + (n % 5) * 0.35); up = o * 1.4; size = Math.max(0, 1.3 - o * 1.7); }
      V.set(w.x * d, 1.05 + w.y * d * 0.8 + up, w.z * d);
    } else {
      const k = Math.sin(((t - 0.2) / 0.6) * Math.PI), a = n * 2.399963 + s.clock * 0.5;
      size = n % 3 || t < 0.2 || t > 0.8 ? 0 : 0.7; d = 1.15 - 0.35 * k;
      V.set(Math.cos(a) * d, who.body.y - 0.3 + ((n * 0.37 + s.clock * 0.12) % 1) * 0.9, Math.sin(a) * d);
    }
    V.y = Math.max(0.04, V.y);
    mote.setMatrixAt(n, M.compose(V, Q, S.setScalar(Math.max(1e-4, size))));
  });
  mote.instanceMatrix.needsUpdate = true;
}

// ---- time
const rounds = () => (who.clip.loop ? (s.id === 'grapple_slingshot' ? 3 : 2) : 1);
const clock = (at) => { const c = s.hitStop ? who.clip : { ...who.clip, stop: 0 }; return { ...clipClock(c, at, rounds()), length: clipLength(c, rounds()) }; };
const cycle = () => clock(0).length + PAUSE;
function put(at) { const w = clock(at); who.sweep = s.sweep; who.pose(w.t, w.frozen ? 0.011 * Math.sin(at * 190) : 0); return w; }
function run(dt) { s.clock += dt; s.at += dt; if (s.at >= cycle()) s.at = 0; put(s.at); who.run(dt); }
function seek(to) { to = Math.max(0, Math.min(to, cycle() - 1e-4)); const from = Math.max(0, to - 0.4), n = Math.max(1, Math.ceil((to - from) / FRAME)); for (let i = 0; i <= n; i++) { s.at = from + ((to - from) * i) / n; put(s.at); who.run((to - from) / n + 1e-4); } s.at = to; }

// ---- picture
const look = new THREE.Vector3(0, 1, 0);
let width = 0, height = 0;
function size() { const b = stage.getBoundingClientRect(); if (b.width === width && b.height === height) return; width = b.width; height = b.height; r.renderer.setSize(width, height); camera.aspect = width / height; camera.updateProjectionMatrix(); }
function draw() {
  size();
  const w = clock(s.at), c = who.clip, age = s.at - c.contact * c.seconds, kick = s.hitStop && c.stop && !c.loop && age >= 0 && age < 0.16 ? 0.045 * Math.sin(age * 130) * (1 - age / 0.16) : 0;
  motes(w.t);
  arrange();
  relics.forEach((k) => { k.root.visible = s.relics; k.update(s.clock); });
  const b = who.body;
  look.set(b.x * 0.9, UP[s.id] + (c.airborne ? ALOFT : 0) + (b.y - 1) * 0.55, b.z * 0.9 - 0.1);
  const dist = FAR[s.id] * s.zoom * Math.max(1, 1.5 / (width / height));
  camera.position.set(Math.sin(s.az) * Math.cos(s.el), Math.sin(s.el), Math.cos(s.az) * Math.cos(s.el)).multiplyScalar(dist).add(look);
  camera.position.y = Math.max(0.15, camera.position.y);
  camera.lookAt(look);
  camera.position.y += kick; camera.position.x += kick * 0.6;
  r.follow(look.x, look.z);
  r.renderer.render(r.scene, camera);
  const beat = s.at >= w.length ? 'rest' : w.frozen ? 'hit-stop' : c.loop && w.t > c.loop[0] && w.t < c.loop[1] ? 'loop' : w.t < c.contact ? 'wind-up' : 'hold';
  $('read').textContent = Math.round(Math.min(s.at, w.length) * 1000) + ' of ' + Math.round(w.length * 1000) + ' ms, ' + beat;
  $('head').style.left = Math.min(1, s.at / w.length) * 100 + '%';
}

// ---- controls
const el = (tag, set, parent) => { const e = Object.assign(document.createElement(tag), set); parent?.append(e); return e; };
function timeline() {
  const bar = $('time'), c = who.clip, seg = [];
  bar.textContent = '';
  const e = el('div', { className: 'strike now', title: c.name }, bar);
  e.style.cssText = 'flex:1;padding:0';
  el('b', { textContent: c.name }, e);
  const peak = c.contact * c.seconds, stop = s.hitStop ? c.stop : 0;
  if (c.loop) { const a = c.loop[0] * c.seconds; seg.push(...(peak < a ? [['coil', peak], ['hold', a - peak]] : [['coil', a]]), ...Array.from({ length: rounds() }, () => ['loop', loopSeconds(c)]), ['hold', c.seconds * (1 - c.loop[1])]); }
  else seg.push(['coil', peak], ['stop', stop], ['hold', c.seconds - peak]);
  for (const [name, sec] of seg) { const i = el('i', {}, e); i.style.cssText = 'flex:' + sec * 100 + ' 1 0;background:var(--' + name + ');border-right:2px solid var(--panel)'; }
  el('div', { id: 'head' }, bar);
}
function labels() {
  for (const b of $('clips').children) b.setAttribute('aria-pressed', String(b.dataset.id === s.id));
  for (const b of $('views').children) b.setAttribute('aria-pressed', String(b.dataset.id === s.view));
  for (const b of $('toggles').children) b.setAttribute('aria-pressed', String(s[b.dataset.id]));
  $('play').textContent = s.playing ? 'Pause' : 'Play';
  $('speedText').textContent = s.speed.toFixed(2) + 'x';
  $('tag').textContent = who.clip.name;
  el('small', { textContent: s.id + ', ' + who.clip.seconds.toFixed(2) + ' s' + (who.clip.loop ? ', loops' : '') }, $('tag'));
}
function take(id) { s.id = id; who.take(id); timeline(); seek(0); labels(); }
function step(n) { s.playing = false; const c = cycle(); seek((((Math.round(s.at / FRAME) + n) * FRAME) % c + c) % c); labels(); }
CLIP_IDS.forEach((c) => { const b = el('button', { textContent: CLIPS[c].name, onclick: () => take(c) }, $('clips')); b.dataset.id = c; });
for (const v of Object.keys(VIEWS)) { const b = el('button', { textContent: v, onclick: () => { [s.az, s.el] = VIEWS[v]; s.view = v; s.zoom = 1; labels(); } }, $('views')); b.dataset.id = v; }
for (const [id, text] of [['hitStop', 'Hit-stop'], ['sweep', 'Blade sweep'], ['motes', 'Qi motes'], ['relics', 'Relics']]) { const b = el('button', { textContent: text, onclick: () => { const t = clock(s.at).t; s[id] = !s[id]; if (id === 'hitStop') { timeline(); if (!who.clip.loop) s.at = t * who.clip.seconds; } seek(s.at); labels(); } }, $('toggles')); b.dataset.id = id; }
const playPause = () => { s.playing = !s.playing; labels(); };
$('play').onclick = playPause; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
$('speed').oninput = (e) => { s.speed = +e.target.value; labels(); };
addEventListener('keydown', (e) => {
  if (e.key === ' ') { e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); playPause(); }
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowRight') step(1);
  else if (e.target.tagName !== 'INPUT' && e.key === 'ArrowLeft') step(-1);
  else if (CLIP_IDS[+e.key - 1]) take(CLIP_IDS[+e.key - 1]);
});
addEventListener('keyup', (e) => { if (e.key === ' ') e.preventDefault(); });
const scrub = (e) => { const b = $('time').getBoundingClientRect(); s.playing = false; seek(Math.max(0, Math.min(0.9999, (e.clientX - b.left) / b.width)) * clock(0).length); labels(); };
$('time').onpointerdown = (e) => { $('time').setPointerCapture(e.pointerId); scrub(e); };
$('time').onpointermove = (e) => { if (e.buttons) scrub(e); };
stage.onpointerdown = (e) => stage.setPointerCapture(e.pointerId);
stage.onpointermove = (e) => { if (!e.buttons) return; s.az -= e.movementX * 0.008; s.el = Math.max(-0.05, Math.min(1.4, s.el + e.movementY * 0.006)); s.view = ''; labels(); };
stage.addEventListener('wheel', (e) => { e.preventDefault(); s.zoom = Math.max(0.35, Math.min(2.2, s.zoom * Math.exp(e.deltaY * 0.001))); }, { passive: false });

take(s.id);
let last = performance.now(), live = true;
function frame(now) {
  // (A slow machine drops frames, never speed: the clip's clock is the wall's.)
  const dt = Math.min(0.25, (now - last) / 1000) * s.speed;
  last = now;
  if (live) {
    if (s.playing) for (let n = Math.max(1, Math.ceil(dt / 0.02)), i = 0; i < n; i++) run(dt / n);
    else s.clock += dt;
    draw();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__gallery = { state: s, take, cycle, see: (id, at, view) => { live = false; if (view) [s.az, s.el] = VIEWS[view]; take(id); seek(at); draw(); } };
`;

// ============================================================================ driver

const VIRTUAL = { 'virtual:martial-extras-shared': SHARED, 'virtual:martial-extras-sheets': SHEETS, 'virtual:martial-extras-player': PLAYER };
const plugin = {
  name: 'martial-extras-gallery',
  resolveId: (id) => (id in VIRTUAL ? `\0${id}` : null),
  load: (id) => (id.startsWith('\0virtual:martial-extras') ? VIRTUAL[id.slice(1)] : null),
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
const PAGE = '<!doctype html><html><body style="margin:0"><script type="module" src="/@id/virtual:martial-extras-sheets"></script></body></html>';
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
try {
  await mkdir(OUT, { recursive: true });
  const queue = ONLY.filter((n) => n !== 'motion');
  if (ONLY.length === 0 || queue.length > 0) {
    const url = `http://127.0.0.1:${http.address().port}/`, first = await open(url), sheets = await first.evaluate(() => __gallery.sheets);
    for (const name of queue) if (!sheets.includes(name)) throw new Error(`unknown sheet '${name}'. Known: ${sheets.join(', ')}, motion`);
    if (ONLY.length === 0) queue.push(...sheets);
    const work = async (page) => {
      for (let name = queue.shift(); name !== undefined; name = queue.shift()) {
        const t0 = Date.now(), data = await page.evaluate((n) => __gallery.draw(n), name);
        await save(`martial-extras-${name}.png`, Buffer.from(data.slice(data.indexOf(',') + 1), 'base64'), t0);
      }
    };
    await Promise.all([work(first), ...(queue.length > 1 ? [open(url).then(work)] : [])]);
  }
  if (ONLY.length === 0 || ONLY.includes('motion')) {
    const t0 = Date.now(), file = path.join(OUT, 'martial-extras-motion.html');
    const out = await build({
      root: ROOT, configFile: false, logLevel: 'warn', plugins: [plugin],
      build: { write: false, target: 'es2022', chunkSizeWarningLimit: 4000, rollupOptions: { input: 'virtual:martial-extras-player', output: { format: 'es', codeSplitting: false } } },
    });
    await save('martial-extras-motion.html', PLAYER_HTML([out].flat()[0].output.find((o) => o.type === 'chunk').code), t0);
    // Opened as its reader will: from the disk, with the network off. It must come up and play.
    const page = await open(pathToFileURL(file).href, { viewport: { width: 1100, height: 720 }, offline: true });
    const from = await page.evaluate(() => __gallery.state.clock);
    await page.waitForFunction((t) => __gallery.state.clock > t + 0.3, from);
    console.log('the player runs from disk, offline');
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
