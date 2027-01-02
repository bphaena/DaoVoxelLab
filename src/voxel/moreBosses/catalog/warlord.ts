/**
 * The Jade-Armoured Warlord: a terracotta general of some forgotten tomb, woken by the cyan fire in
 * his breast. Lamellar of jade over clay, a horned helm, a crimson cape, a halberd longer than he
 * is tall, and a spirit shield that unfolds from his left forearm.
 */
import { CELL, hash, type Paint, type Sculpt, type Tone } from '../../entities/schema';
import { add, bump, clamp01, ease, lerp, loop, mix3, qAim, qEuler, timeline, type Key } from '../maths';
import * as P from '../palette';
import { footTo, handTo, stride, type Frame, type PoseBuffer } from '../pose';
import { defineBoss, type BossBone, type PoseMoment } from '../schema';
import { blob, mod, pairs, stroke, tower } from '../shapes';

const FRAME: Frame = { arm: 0.64, fore: 0.58, grip: 0.15, thigh: 0.72, shin: 0.68, ankle: 3 * CELL, elbow: [0.8, -0.55, 0.2] };
const BODY_Y = 1.56;

// ============================================================================ armour

/** Lamellar: staggered rows of jade plates laced to one another, a dark line under every row. Behind `back` the cape hides the lacing. */
const lamellar = (row = 4, width = 4, back = 99): Paint => (x, y, z) => {
  const r = Math.floor(y / row), v = mod(y, row), along = Math.abs(x) > Math.abs(z) * 1.25 ? z : x, c = Math.floor((along + (r & 1) * (width / 2)) / width);
  if (v === 0) return P.PLATE_DEEP;
  if (z > back) return v === row - 1 ? P.PLATE_LIGHT : P.PLATE;
  if (v === row - 1 && mod(along + (r & 1) * (width / 2), width) === 1) return P.BRONZE;
  const shade = hash(c, r, 3, 2);
  return v === row - 1 ? P.PLATE_LIGHT : shade < 0.28 ? P.PLATE_DARK : P.PLATE;
};
/** Fired clay with hairline cracks the fire shows through. */
const clay: Paint = (x, y, z) => {
  const crack = Math.abs(Math.sin(x * 0.9 + z * 0.7) * 2.4 + Math.sin(y * 0.55) * 1.4 - mod(y, 11) + 4);
  return crack < 0.34 ? P.SEAM : crack < 1 ? P.CLAY_DARK : hash(x >> 1, y >> 1, z >> 1, 4) > 0.82 ? P.CLAY_LIGHT : P.CLAY;
};
const rim = (body: Paint, edge: (x: number, y: number, z: number) => boolean, tone: Tone = P.GOLD): Paint => (x, y, z) => (edge(x, y, z) ? tone : (body as (x: number, y: number, z: number) => Tone)(x, y, z));

const hips = (s: Sculpt): void => {
  tower(s, -5, 4, (y) => ({ w: 6.6 + (y < 0 ? 0.4 : 0), d: 5, n: 3 }), P.LACQUER);
  // War belt with a beast's face for a buckle.
  tower(s, 1, 4, () => ({ w: 7.7, d: 5.9, n: 3 }), (x, y) => (y === 1 || y === 4 ? P.GOLD : mod(x, 4) === 0 ? P.BRONZE : P.BRONZE_DARK));
  s.rc(6, 0, 5, -8, -6, 1, P.GOLD).pair(1, 1, 3, 3, -9, -8, P.QI).pair(2, 3, 5, 6, -7, -6, P.GOLD_LIGHT).c(4, 1, 1, -9, -8, P.BRONZE_DARK).c(2, 2, 3, -9, -9, P.GOLD_LIGHT).pair(1, 1, 0, 0, -9, -8, P.IVORY);
};

const chest = (s: Sculpt): void => {
  const w = [7.2, 7.1, 7.1, 7.3, 7.7, 8.3, 9, 9.7, 10.2, 10.5, 10.6, 10.5, 10.2, 9.6, 8.6, 7, 5], d = [5.4, 5.4, 5.5, 5.7, 6, 6.3, 6.6, 6.8, 7, 7.1, 7.1, 7, 6.7, 6.2, 5.5, 4.6, 3.8];
  tower(s, 0, 16, (y) => ({ w: w[y], d: d[y], n: 2.9 }), lamellar(5, 6, 0));
  // Gold yoke and a spine ridge.
  tower(s, 13, 16, (y) => ({ w: w[y] + 0.5, d: d[y] + 0.5, n: 2.9 }), (x, y) => (y === 13 ? P.GOLD_LIGHT : mod(x, 5) === 0 ? P.BRONZE_DARK : P.BRONZE));
  s.c(2, 0, 13, 6, 7, P.GOLD).pair(3, 7, 13, 13, -8, -7, P.GOLD);
  // Breast straps running into the heart guard.
  for (let i = 0; i < 6; i++) s.pair(3 + i, 4 + i, 9 + i, 10 + i, -8, -6, P.GOLD).pair(3 + (i >> 1), 4 + (i >> 1), 4 - i, 5 - i, -7, -5, P.GOLD);
};
/** The heart guard: a toothed bronze ring around the fire. */
const coreRing = (s: Sculpt): void => {
  s.disc('z', -2, 1, 11.4, P.GOLD).disc('z', -3, -3, 11.4, P.GOLD_LIGHT, 8).erase(-4, 3, -4, 3, -3, -2);
  for (const [x, y] of [[-1, 5], [-1, -7], [5, -1], [-7, -1]]) s.box(x, x + 1, y, y + 1, -4, -1, P.GOLD_LIGHT);
  for (const [x, y] of [[4, 4], [4, -5], [-5, 4], [-5, -5]]) s.box(x, x, y, y, -4, -1, P.PLATE_LIGHT);
};
const core = (s: Sculpt): void => { blob(s, 0, 0, 0, 3.7, 3.7, 2.4, (x, y) => { const r = Math.hypot(x + 0.5, y + 0.5); return r < 1.6 ? P.QI_CORE : r < 2.9 || mod(x + y, 2) === 0 ? P.QI : P.QI_DEEP; }, 2); };

/** A hanging flap of lamellar, gold at the hem. */
const flap = (w: number, long: number) => (s: Sculpt): void => {
  const plates = lamellar(4, 4);
  s.c(w, -long + 1, 0, -1, 0, rim((x, y, z) => (plates as (x: number, y: number, z: number) => Tone)(x, y + 1, z), (x, y) => y <= -long + 2 || x === -w / 2 || x === w / 2 - 1));
  s.erase(-w / 2, -w / 2, -long + 1, -long + 1, -1, 0).erase(w / 2 - 1, w / 2 - 1, -long + 1, -long + 1, -1, 0);
};

const pauldron = (s: Sculpt): void => {
  // Three lames overlapping like a beetle's back, under a beast's head.
  for (const [y0, y1, w, d, cx] of [[-7, -3, 5.6, 6.4, 2.2], [-4, 0, 6.2, 7, 1.8], [-1, 5, 6.2, 7.2, 0.9]] as const) {
    tower(s, y0, y1, (y) => ({ w: w - Math.max(0, y - 2) * 1.1, d: d - Math.max(0, y - 2) * 1.2, x: cx, n: 2.5 }), (x, y, z) => (y === y0 ? P.GOLD : y === y0 + 1 ? P.PLATE_DARK : mod(z, 5) === 0 && x > 3 && y < y1 ? P.PLATE_DARK : y === y1 ? P.PLATE_LIGHT : P.PLATE));
  }
  s.round(5, 9, -2, 4, -3, 2, 1, P.GOLD, 'x').box(8, 11, -2, 0, -2, 1, P.GOLD).box(8, 10, -4, -3, -2, 1, P.BRONZE_DARK).box(11, 11, -3, -3, -2, -2, P.IVORY).box(11, 11, -3, -3, 1, 1, P.IVORY).box(9, 9, 1, 2, -2, -2, P.QI).box(9, 9, 1, 2, 1, 1, P.QI).box(8, 9, 3, 4, -3, -2, P.GOLD_LIGHT).box(8, 9, 3, 4, 1, 2, P.GOLD_LIGHT);
  stroke(s, [[4, 4, 0], [7, 7, 1], [8, 11, 2]], (k) => 3 - 2.2 * k, (k) => (k < 0.3 ? P.GOLD : k < 0.75 ? P.HORN : P.HORN_TIP));
};

const head = (s: Sculpt): void => {
  tower(s, -2, 1, () => ({ w: 3.6, d: 3.4, n: 3 }), clay);
  // A clay face, long dead and very stern.
  tower(s, 1, 8, () => ({ w: 4.4, d: 4.4, n: 3.4 }), P.CLAY);
  s.pair(0, 3, 5, 6, -5, -5, P.CLAY_LIGHT).pair(1, 2, 4, 4, -5, -5, P.QI).pair(3, 3, 4, 4, -5, -5, P.CLAY_DARK).pair(1, 3, 5, 5, -6, -6, P.CLAY_DARK).pair(0, 0, 2, 4, -6, -5, P.CLAY_LIGHT).pair(3, 3, 2, 3, -5, -5, P.SEAM);
  s.pair(0, 2, 1, 1, -6, -5, P.LACQUER).pair(3, 3, -1, 1, -6, -5, P.LACQUER).c(2, -3, 0, -6, -4, P.LACQUER);
};
const helm = (s: Sculpt): void => {
  // Bowl, brow band, cheek guards and a lamellar curtain over the neck.
  tower(s, 6, 13, (y) => ({ w: 5.9 - Math.max(0, y - 9) * 0.95, d: 6 - Math.max(0, y - 9) * 0.95, z: 0.2, n: 2.6 }), (x, y) => (x === -1 || x === 0 ? P.GOLD : y === 9 || y === 12 ? P.PLATE_DARK : y > 12 ? P.PLATE_LIGHT : P.PLATE)).erase(-4, 3, 6, 6, -6, -3);
  tower(s, 6, 8, () => ({ w: 6.4, d: 6.4, z: 0.2, n: 2.8 }), (x, y, z) => (z < -4 && y === 6 ? null : y === 8 ? P.GOLD_LIGHT : P.GOLD));
  s.pair(4, 5, 0, 5, -4, 1, rim(lamellar(3, 3), (_x, y, z) => y === 0 || z === -4));
  tower(s, -2, 5, (y) => ({ w: 6.2 + (5 - y) * 0.28, d: 6 + (5 - y) * 0.28, z: 0.4, n: 2.6 }), (x, y, z) => (z < 1 ? null : y === -2 ? P.GOLD : Math.hypot((x + 0.5) / 5.4, z / 5.2) < 0.8 ? null : mod(y, 3) === 0 ? P.PLATE_DEEP : mod(y, 3) === 2 ? P.PLATE_LIGHT : P.PLATE));
  // Jade between the horns, and a gilded finial.
  s.c(4, 7, 10, -8, -6, P.GOLD_LIGHT).c(2, 8, 9, -9, -8, P.QI).c(4, 13, 14, -1, 2, P.GOLD).c(2, 15, 17, 0, 1, P.GOLD_LIGHT);
};
const horn = (s: Sculpt): void => { stroke(s, [[0, 0, 0], [4, 0, -1], [7, 3, -2], [8, 7, -3], [6, 11, -3]], (k) => 4 - 3.1 * k, (k) => (k < 0.14 ? P.GOLD : k < 0.2 ? P.BRONZE_DARK : k < 0.7 ? P.HORN : k < 0.86 ? 0xc9a87c : P.HORN_TIP)); };
const plume = (s: Sculpt): void => {
  for (let i = 0; i < 12; i++) { const y = Math.round(3 - 0.055 * i * i * 1.2), w = i > 8 ? 2 : 4; s.c(w, y - 3 + (i >> 2), y, i, i, i > 9 ? P.CAPE_DARK : mod(i, 3) === 0 ? P.CAPE_LIGHT : P.CAPE); }
};

// ============================================================================ limbs

const limbs: BossBone[] = pairs([
  { id: 'arm', parent: 'chest', at: [0.76, 0.86, 0], sculpt: (s) => {
    tower(s, -9, 3, (y) => ({ w: y > -3 ? 4.2 : 3.9, d: 4.2, n: 2.8 }), clay);
    tower(s, -10, -8, () => ({ w: 4.4, d: 4.6, n: 2.8 }), (_x, y) => (y === -9 ? P.BRONZE_DARK : P.GOLD));
  } },
  // Rides on the shoulder, and only follows the arm part of the way.
  { id: 'pauldron', parent: 'chest', at: [0.8, 0.98, 0], rest: [0, 0, 0.1], sculpt: pauldron },
  { id: 'fore', parent: 'arm*', at: [0, -FRAME.arm, 0], sculpt: (s) => {
    tower(s, -8, 2, (y) => ({ w: lerp(3.5, 4.4, clamp01((-1 - y) / 4)) , d: lerp(3.6, 4.6, clamp01((-1 - y) / 4)), n: 3 }), rim(lamellar(4, 3), (_x, y) => y === -8 || y === -7 || y === 2));
    s.box(-2, 1, -2, 1, 3, 5, P.GOLD).box(-1, 0, 0, 3, 4, 6, P.GOLD_LIGHT);
  } },
  { id: 'hand', parent: 'fore*', at: [0, -FRAME.fore, 0], sculpt: (s) => {
    s.round(-3, 2, -4, 0, -3, 3, 1, P.CLAY, 'y').box(-3, 2, -4, -3, -3, 3, (_x, y, z) => (mod(z, 2) ? P.CLAY_DARK : y === -3 ? P.CLAY_LIGHT : P.CLAY)).box(-4, -4, -3, -1, -3, 0, P.CLAY_LIGHT).box(3, 3, -2, 0, -2, 2, P.PLATE);
  } },
  { id: 'leg', parent: 'body', at: [0.27, -0.14, 0], sculpt: (s) => {
    tower(s, -11, 2, (y) => ({ w: lerp(4.4, 3.8, -y / 11), d: lerp(4.8, 4.1, -y / 11), n: 2.9 }), P.LACQUER);
    tower(s, -10, -1, () => ({ w: 4.9, d: 5.4, n: 2.9 }), (x, y, z) => (z > -2 ? null : y === -10 || y === -1 ? P.GOLD : (lamellar(4, 4) as (x: number, y: number, z: number) => Tone)(x, y, z)));
  } },
  { id: 'shin', parent: 'leg*', at: [0, -FRAME.thigh!, 0], sculpt: (s) => {
    tower(s, -11, 2, (y) => ({ w: [3.5, 3.5, 3.6, 3.8, 4.1, 4.4, 4.5, 4.4, 4.2, 4, 3.9, 3.9, 3.8, 3.4][y + 11], d: [3.7, 3.7, 3.8, 4.1, 4.5, 4.8, 4.9, 4.7, 4.4, 4.2, 4, 4, 3.8, 3.4][y + 11], n: 2.9 }), (x, y, z) => (y === -11 || y === -10 ? P.GOLD : z < 1 ? (Math.abs(x + 0.5) < 1 ? P.PLATE_LIGHT : mod(y, 5) === 0 ? P.PLATE_DARK : P.PLATE) : mod(y, 5) === 0 ? P.BRONZE_DARK : P.LACQUER));
    // Beast-faced knee.
    s.rc(6, -2, 3, -6, -4, 1, P.GOLD).pair(1, 1, 1, 1, -7, -6, P.QI).c(2, -1, 0, -7, -7, P.GOLD_LIGHT).pair(2, 3, 3, 4, -6, -5, P.GOLD_LIGHT);
  } },
  { id: 'foot', parent: 'shin*', at: [0, -FRAME.shin!, 0], sculpt: (s) => {
    s.round(-4, 3, -3, 1, -5, 4, 1, P.PLATE_DARK, 'y').round(-4, 3, -3, -1, -9, -4, 1, P.PLATE, 'y').c(8, -3, -3, -8, 4, P.LACQUER).c(4, -1, 0, -10, -9, P.GOLD).c(4, 0, 0, -8, -5, P.PLATE_LIGHT).c(2, 0, 1, -11, -10, P.GOLD_LIGHT);
  } },
]);

// ============================================================================ cape

const CAPE_W = [17, 20, 23, 25];
const cape = (i: number, long: number, last: boolean) => (s: Sculpt): void => {
  for (let y = 1; y > -long; y--) {
    const half = lerp(CAPE_W[i], CAPE_W[i + 1], clamp01(-y / long)) / 2;
    for (let x = -Math.round(half); x < Math.round(half); x++) {
      // Deep folds run the whole length; the hem is rent by old battles.
      const fold = Math.floor(x / 2) * 2 + 1, wave = Math.round(1.25 * Math.sin(fold * 0.95) + 0.5 * Math.sin(fold * 0.41)), torn = last ? Math.round(6 * hash(x >> 1, 3, 0, 8) * (0.4 + Math.abs(x + 0.5) / half)) : 0;
      if (-y > long - 1 - torn) continue;
      const side = Math.abs(x + 0.5) > half - 1.4, hemline = last && -y > long - 4 - torn && torn < 3;
      s.box(x, x, y, y, wave, wave + 1, side || hemline ? P.GOLD : wave > 0 ? P.CAPE_LIGHT : wave < 0 ? P.CAPE_DARK : P.CAPE);
    }
  }
};

// ============================================================================ halberd and shield

const TIP = 40, BUTT = 27;
const halberd = (s: Sculpt): void => {
  s.box(-1, 0, -1, 0, -24, BUTT - 3, (_x, _y, z) => (mod(z, 12) === 0 ? P.GOLD_LIGHT : mod(z, 12) === 1 || mod(z, 12) === 11 ? P.BRONZE : mod(Math.floor(z / 2), 3) ? P.LACQUER : 0x4c2527));
  s.round(-2, 1, -2, 1, BUTT - 4, BUTT - 1, 1, P.GOLD).box(-1, 0, -1, 0, BUTT - 1, BUTT, P.PLATE_LIGHT);
  // Dragon-neck socket.
  s.round(-2, 1, -2, 1, -28, -22, 1, P.GOLD).box(-2, 1, -3, 2, -25, -24, P.GOLD_LIGHT);
  // Spear point.
  for (let z = 0; z <= 12; z++) { const w = z < 2 ? 1 : z < 8 ? 2 : z < 11 ? 1 : 0; s.box(-1, 0, -1 - w, w, -28 - z, -28 - z, (_x, y) => (y === -1 - w || y === w ? P.QI : P.PLATE_LIGHT)); }
  // Crescent axe: a great jade moon whose edge burns; its back carries a hook.
  for (let z = -33; z <= -9; z++) for (let y = 1; y <= 14; y++) {
    const c = z + 21.5, r = Math.hypot(y - 1.5, c), cut = Math.hypot(y - 0.2 + 3, c);
    if (r > 12 || (cut < 9.4 && Math.abs(c) > 2.4)) continue;
    const edge = r > 10.9;
    s.box(-1, 0, y, y, z, z, edge ? P.QI : r > 9.6 ? P.PLATE_LIGHT : Math.abs(c) < 2.4 && y < 5 ? P.GOLD : mod(z + y, 6) === 0 ? P.PLATE_DARK : P.PLATE);
  }
  stroke(s, [[0, -2, -22], [0, -6, -22], [0, -9, -18], [0, -9, -15]], (k) => 2.6 - 1.4 * k, (k) => (k < 0.3 ? P.GOLD : k < 0.8 ? P.PLATE_LIGHT : P.QI));
};
const tassel = (s: Sculpt): void => {
  s.box(-1, 0, -2, 0, -1, 0, P.GOLD);
  for (let y = -3; y > -11; y--) { const w = y < -5 ? 2 : 1; s.box(-w, w - 1, y, y, -w, w - 1, (x, _y, z) => (y < -9 && mod(x + z, 2) ? null : mod(x + z, 2) ? P.CAPE_DARK : P.SCARLET)); }
};

/** The emitter on his forearm: small, solid, always there. */
const emitter = (s: Sculpt): void => {
  s.disc('z', -1, 0, 10.4, P.GOLD).disc('z', -2, -2, 8.4, P.PLATE).disc('z', -3, -3, 5, P.GOLD_LIGHT, 2.9).c(2, -1, 0, -4, -3, P.QI_CORE);
  for (const [x, y] of [[-1, 5], [-1, -7], [5, -1], [-7, -1]]) s.box(x, x + 1, y, y + 1, -2, 0, P.PLATE_LIGHT);
};
/** One pane of the spirit shield: a bright frame around light, each corner cut by its own amount (top in, top out, bottom in, bottom out; out = +x). */
const pane = (w: number, h: number, cuts: readonly [number, number, number, number], rune: readonly string[] | null) => (s: Sculpt): void => {
  s.c(w, -h / 2, h / 2 - 1, 0, 0, (x, y) => {
    const ex = Math.min(x + w / 2, w / 2 - 1 - x), ey = Math.min(y + h / 2, h / 2 - 1 - y), cut = cuts[(y < 0 ? 2 : 0) + (x < 0 ? 0 : 1)];
    if (ex + ey < cut) return null;
    if (ex === 0 || ey === 0 || ex + ey <= cut + 1 && cut > 0) return P.QI;
    return ex === 1 || ey === 1 ? P.QI_DEEP : mod(y, 6) === 0 ? P.QI_LINE : P.QI_DEEP;
  });
  rune?.forEach((row, r) => [...row].forEach((ch, i) => { if (ch === 'x') s.set(i - row.length / 2, rune.length / 2 - 1 - r, 0, P.QI_CORE); }));
};
/** Heaven above, heaven below: two trigrams either side of the emitter. */
const TRIGRAM = ['xxxxxxxxxx', '..........', 'xxxx..xxxx', ...Array.from({ length: 12 }, () => '..........'), 'xxxx..xxxx', '..........', 'xxxxxxxxxx'];

const bones: BossBone[] = [
  { id: 'body', at: [0, BODY_Y, 0] },
  { id: 'hips', parent: 'body', at: [0, 0, 0], sculpt: hips },
  { id: 'chest', parent: 'body', at: [0, 0.24, 0], sculpt: chest },
  { id: 'coreRing', parent: 'chest', at: [0, 0.48, -0.42], sculpt: coreRing },
  { id: 'core', parent: 'coreRing', at: [0, 0, -0.12], pulse: true, sculpt: core },
  { id: 'head', parent: 'chest', at: [0, 1.03, -0.06], sculpt: head },
  { id: 'helm', parent: 'head', at: [0, 0, 0], scale: [1.015, 1, 1.015], sculpt: helm },
  ...pairs([{ id: 'horn', parent: 'helm', at: [0.32, 0.45, -0.12], sculpt: horn }]),
  { id: 'plume', parent: 'helm', at: [0, 0.94, 0.05], motion: { sway: [0.06, 0.05, 0], freq: 0.4 }, sculpt: plume },
  ...limbs,
  ...pairs([
    { id: 'flapF', parent: 'body', at: [0.22, 0.04, -0.36], rest: [0.1, 0, 0], sculpt: flap(6, 13) },
    { id: 'flapS', parent: 'body', at: [0.47, 0.04, 0], rest: [0, -Math.PI / 2, 0.12], sculpt: flap(8, 12) },
    { id: 'flapB', parent: 'body', at: [0.22, 0.04, 0.38], rest: [-0.1, Math.PI, 0], sculpt: flap(6, 12) },
  ]),
  { id: 'loin', parent: 'body', at: [0, 0.02, -0.4], rest: [0.06, 0, 0], motion: { sway: [0.03, 0, 0.015], freq: 0.3 }, sculpt: (s) => { s.box(-2, 1, -14, 0, 0, 0, (x, y) => (y < -12 && (x === -2 || x === 1) ? null : x === -2 || x === 1 || y < -12 ? P.GOLD : mod(y, 5) === 0 ? P.CAPE_LIGHT : P.CAPE)); } },
  { id: 'clasps', parent: 'chest', at: [0, 0.9, 0.4], sculpt: (s) => { s.pair(5, 8, -2, 1, -1, 1, P.GOLD).pair(6, 7, -1, 0, 2, 2, P.QI).c(10, -1, 0, 0, 1, P.GOLD_LIGHT); } },
  { id: 'cape1', parent: 'chest', at: [0, 0.86, 0.5], rest: [-0.14, 0, 0], motion: { sway: [0.02, 0, 0.01], freq: 0.27 }, sculpt: cape(0, 14, false) },
  { id: 'cape2', parent: 'cape1', at: [0.012, -0.84, 0], scale: [0.985, 1, 0.94], motion: { sway: [0.045, 0.015, 0.015], freq: 0.27, phase: -0.9 }, sculpt: cape(1, 13, false) },
  { id: 'cape3', parent: 'cape2', at: [0, -0.78, 0], motion: { sway: [0.07, 0.02, 0.02], freq: 0.27, phase: -1.8 }, sculpt: cape(2, 11, true) },
  { id: 'halberd', parent: 'handR', at: [0, -FRAME.grip, 0], pulse: true, sculpt: halberd },
  { id: 'tassel', parent: 'halberd', at: [0, -0.1, -1.66], sculpt: tassel },
  // The shield faces whatever he faces; its panes slide out from behind the emitter.
  { id: 'shield', parent: 'foreL', at: [-0.3, -0.3, 0], pulse: true, sculpt: emitter },
  { id: 'paneC', parent: 'shield', at: [0, 0, -0.04], effect: true, pulse: true, veil: 0.6, sculpt: pane(18, 22, [2, 2, 2, 2], TRIGRAM) },
  { id: 'paneU', parent: 'shield', at: [0, 0, -0.02], effect: true, pulse: true, veil: 0.5, sculpt: pane(18, 12, [7, 7, 1, 1], null) },
  { id: 'paneD', parent: 'shield', at: [0, 0, -0.02], effect: true, pulse: true, veil: 0.5, sculpt: pane(18, 12, [1, 1, 7, 7], null) },
  ...pairs([{ id: 'pane', parent: 'shield', at: [0, 0, 0], effect: true, pulse: true, veil: 0.44, sculpt: pane(8, 30, [1, 6, 1, 6], null) }]),
];

// ============================================================================ movement

interface WarlordStance extends Record<string, readonly number[]> {
  body: readonly number[];
  lean: readonly number[];
  chest: readonly number[];
  head: readonly number[];
  footR: readonly number[];
  footL: readonly number[];
  handR: readonly number[];
  handL: readonly number[];
  /** Which way the halberd's point and its moon blade look. */
  aim: readonly number[];
  edge: readonly number[];
  /** Left hand on the shaft: how firmly, and how far behind the right. */
  grab: readonly number[];
  /** Shield: 0 folded behind the emitter, 1 open. Then how squarely it faces ahead. */
  shield: readonly number[];
  /** Cape: pitch along its length, sideways drift. */
  cape: readonly number[];
  glow: readonly number[];
}

const GUARD: WarlordStance = {
  body: [0, -0.05, 0], lean: [0, 0.14, 0], chest: [0.02, 0.06, 0], head: [-0.04, -0.2, 0],
  footR: [0.42, 0, 0.12, 0, 0.45], footL: [-0.4, 0, -0.16, 0, 0.25],
  handR: [1.14, 1.72, -0.42], handL: [-0.98, 1.5, -0.2], aim: [0, 1, 0], edge: [0.9, 0, -0.5], grab: [0, 0.6], shield: [0, 0], cape: [0, 0], glow: [1],
};

const SWEEP: readonly Key<WarlordStance>[] = [
  [0, GUARD],
  // Turns away from the blow, blade far behind him.
  [0.2, { body: [0.04, -0.16, 0.04], lean: [-0.06, -0.3, 0], chest: [0, -0.4, 0], head: [0, 0.55, 0], handR: [0.98, 2.0, -0.2], handL: [0.3, 1.8, -0.72], aim: [0.75, 0.3, 0.1], edge: [0.1, 0.2, -1], grab: [1, 0.55], footR: [0.52, 0, 0.3, 0, 0.6], footL: [-0.42, 0, -0.28, 0, 0.2], glow: [1.2], cape: [0.1, 0.1] }],
  [0.38, { lean: [-0.06, -0.5, 0], chest: [0, -0.62, 0], head: [0, 0.95, 0], handR: [1.06, 2.04, 0.12], aim: [0.72, 0.16, 0.66], edge: [0.66, 0, -0.72], glow: [1.6] }],
  // All the way round.
  [0.47, { body: [0, -0.24, -0.1], lean: [-0.16, 0.1, 0], chest: [-0.06, 0.15, 0], head: [0, -0.15, 0], handR: [0.5, 1.84, -0.86], aim: [0.2, -0.12, -0.97], edge: [-1, 0, -0.2], glow: [2], cape: [0.5, -0.5] }],
  [0.55, { lean: [-0.16, 0.55, 0], chest: [-0.06, 0.55, 0], head: [0.02, -0.7, 0], handR: [-0.22, 1.86, -0.94], handL: [-0.9, 1.7, 0.1], aim: [-0.94, -0.06, -0.33], edge: [-0.33, 0, 0.94], grab: [0, 0.55], glow: [1.7], cape: [0.45, -0.6] }],
  [0.68, { lean: [-0.1, 0.6, 0], aim: [-0.97, 0, 0.1], handR: [-0.3, 1.88, -0.9], edge: [0.1, 0, 1], glow: [1.2], cape: [0.1, -0.2] }],
  [0.84, { lean: [-0.02, 0.25, 0], chest: [0, 0.2, 0], head: [0, -0.3, 0], handR: [0.7, 1.9, -0.8], handL: [-0.98, 1.55, -0.15], aim: [-0.3, 0.75, -0.6], edge: [-0.9, -0.3, 0.1] }],
  [1, GUARD],
];

const CLEAVE: readonly Key<WarlordStance>[] = [
  [0, GUARD],
  [0.16, { body: [0, -0.14, 0.06], lean: [-0.08, -0.25, 0], chest: [0, -0.35, 0], head: [0, 0.5, 0], handR: [0.46, 2.16, -0.8], handL: [0.2, 1.66, -0.7], aim: [0.45, 0.88, -0.1], edge: [0, 0.2, -1], grab: [1, 0.55], footR: [0.46, 0, 0.34, 0, 0.5], footL: [-0.42, 0, -0.3, 0, 0.25] }],
  // Heaves it overhead and towers there.
  [0.36, { body: [0, 0.01, 0.1], lean: [0.07, 0, 0], chest: [0.07, 0, 0], head: [-0.12, 0, 0], handR: [0.12, 3.38, -0.4], handL: [0.1, 3.2, -0.6], aim: [0.26, 0.5, 0.82], edge: [0, 0.85, -0.5], grab: [1, 0.42], glow: [1.8] }],
  [0.5, { lean: [0.1, 0, 0], chest: [0.1, 0, 0], handR: [0.12, 3.4, -0.36], aim: [0.24, 0.36, 0.9], edge: [0, 0.9, -0.42], glow: [2.2], cape: [-0.1, 0] }],
  // Down through whatever stands there.
  [0.54, { handR: [0.24, 2.85, -0.86], aim: [0, 0.8, -0.6], edge: [0, -0.6, -0.8] }],
  [0.57, { body: [0, -0.28, -0.14], lean: [-0.34, 0, 0], chest: [-0.34, 0, 0], head: [0.36, 0, 0], handR: [0.2, 1.62, -1.12], aim: [0, -0.28, -0.96], edge: [0, -0.96, 0.28], glow: [2.3], cape: [0.6, 0] }],
  [0.61, { body: [0, -0.34, -0.12], handR: [0.2, 1.42, -1.08], aim: [0, -0.3, -0.95], edge: [0, -0.95, 0.3], glow: [1.7] }],
  [0.74, { cape: [0.15, 0], glow: [1.2] }],
  [0.88, { body: [0, -0.16, 0], lean: [-0.1, 0.1, 0], chest: [-0.05, 0.05, 0], head: [0.05, -0.1, 0], handR: [0.8, 1.8, -0.74], handL: [-0.7, 1.55, -0.5], aim: [0, 0.6, -0.8], edge: [0, -0.8, -0.6], grab: [0, 0.55] }],
  [1, GUARD],
];

const STAGGER: readonly Key<WarlordStance>[] = [
  [0, GUARD],
  [0.13, { body: [0, -0.1, 0.34], lean: [0.3, -0.25, 0.06], chest: [0.24, -0.2, 0], head: [0.3, 0.2, 0.14], handR: [1.34, 2.2, -0.1], handL: [-1.2, 2.3, -0.3], aim: [0.5, 0.85, 0.15], edge: [0.6, -0.3, -0.6], footR: [0.48, 0, 0.5, 0, 0.5], footL: [-0.4, 0.16, -0.2, 0.45, 0.2], glow: [0.4], cape: [0.2, 0.2] }],
  // Goes down on one knee and props himself on the halberd.
  [0.34, { body: [0.02, -0.44, 0.22], lean: [-0.3, 0.1, -0.06], chest: [-0.26, 0.05, 0], head: [-0.3, 0, -0.1], handR: [0.86, 1.72, -0.62], handL: [-0.38, 1.1, -0.68], aim: [0.08, 1, 0.08], footR: [0.44, 0.34, 0.86, -0.75, 0.2], footL: [-0.42, 0, -0.3, 0, 0.25], glow: [0.25], cape: [-0.1, 0] }],
  [0.68, { body: [0.02, -0.42, 0.22], head: [-0.05, 0.15, 0.06], glow: [0.55] }],
  [0.86, { body: [0, -0.25, 0.1], lean: [-0.12, 0.1, 0], chest: [-0.08, 0, 0], handR: [1.06, 1.72, -0.5], handL: [-0.9, 1.5, -0.3], footR: [0.42, 0.16, 0.4, -0.3, 0.4] }],
  [1, GUARD],
];

const BRACE: WarlordStance = {
  ...GUARD,
  body: [0.04, -0.4, 0.14], lean: [-0.2, -0.42, 0], chest: [-0.1, -0.12, 0], head: [0.14, 0.52, 0],
  footR: [0.56, 0, 0.62, 0, 0.7], footL: [-0.4, 0, -0.44, 0, 0.1],
  handR: [1.06, 1.5, 0.06], handL: [-0.02, 1.62, -1.0], aim: [-0.04, 0.16, -1], edge: [0, -1, -0.16], shield: [1, 1], glow: [1.25], cape: [0.1, 0],
};
const IDLE: readonly Key<WarlordStance>[] = [[0, GUARD], [1, GUARD]], HOLD: readonly Key<WarlordStance>[] = [[0, BRACE], [1, BRACE]];

/** One stride is two steps; he covers a little more ground than his height. */
const CYCLE = 2.4;

function animate(p: PoseBuffer, { t, state, distance }: PoseMoment): void {
  const { period } = STATES[state], u = period ? loop(t, period) : 0, breath = Math.sin(t * 1.5), marching = state === 'march';
  const st = timeline(u, state === 'halberd_sweep' ? SWEEP : state === 'overhead_cleave' ? CLEAVE : state === 'stagger' ? STAGGER : state === 'shield_brace' ? HOLD : IDLE);
  if (!period) {
    st.chest[0] += 0.018 * breath; st.body[1] += 0.012 * breath; st.head[1] += state === 'idle' ? 0.22 * Math.sin(t * 0.42) * ease(0.5 + Math.sin(t * 0.23)) : 0.05 * Math.sin(t * 0.8);
    st.glow[0] += 0.14 * breath;
    st.handL[1] += 0.015 * breath;
  }
  if (marching) {
    const s = Math.sin((distance / CYCLE) * Math.PI * 2), two = Math.cos((distance / CYCLE) * Math.PI * 4);
    st.body = [0.05 * s, -0.12 - 0.035 * two, -0.02]; st.lean = [-0.07, 0.1 * s, -0.03 * s]; st.chest = [-0.03, -0.18 * s, 0.03 * s]; st.head = [0.08, 0.08 * s, 0];
    st.handR = add([1.12, 1.7, -0.3], [0, 0.05 * two, -0.14 * s]); st.handL = [-0.94, 1.52 + 0.06 * two, -0.24 + 0.34 * s];
    st.aim = [0.3, 0.95, -0.2 - 0.06 * s]; st.cape = [0.34 + 0.06 * two, 0.06 * s];
    for (const side of ['R', 'L'] as const) {
      const f = stride(distance, CYCLE, side === 'R' ? 0.5 : 0, 0.6, 0.26), out = side === 'R' ? 0.3 : -0.3;
      // Heel down first, rolls off the toe.
      st[side === 'R' ? 'footR' : 'footL'] = [out, f.y, f.z, f.down ? 0 : lerp(-0.55, 0.3, ease(f.swing * 1.15)) * Math.sin(Math.PI * f.swing) ** 0.8, 0.15];
    }
  }
  if (state === 'overhead_cleave') { const k = bump(u, 0.34, 0.54) * 0.012; st.handR[0] += k * Math.sin(t * 57); st.body[0] += k * Math.sin(t * 49); }

  p.shift('body', st.body[0], st.body[1], st.body[2]);
  p.turn('body', st.lean[0], st.lean[1], st.lean[2]);
  p.turn('chest', st.chest[0], st.chest[1], st.chest[2]);
  p.turn('head', st.head[0], st.head[1], st.head[2]);
  p.glow = st.glow[0];
  footTo(p, FRAME, 'R', st.footR);
  footTo(p, FRAME, 'L', st.footL);
  handTo(p, FRAME, 'R', st.handR);
  p.orient('halberd', qAim(st.aim, st.edge));
  handTo(p, FRAME, 'L', mix3(st.handL, p.point('halberd', [0, 0, st.grab[1]]), st.grab[0]), state === 'shield_brace' ? [0.9, -0.9, 0.2] : undefined);
  p.orient('tassel', qEuler(0.16 * Math.sin(t * 3.3) + 0.3 * st.cape[0], 0, 0.11 * Math.sin(t * 2.6 + 1) + 0.5 * st.cape[1]));

  // Armour gives way to the limbs under it.
  const [lean] = st.lean;
  for (const side of ['R', 'L'] as const) {
    const thigh = p.dir(`leg${side}`, [0, -1, 0]), ahead = clamp01(-thigh[2]), behind = clamp01(thigh[2]), out = Math.abs(thigh[0]), s = side === 'R' ? 1 : -1;
    p.turn(`flapF${side}`, 1.05 * ahead - lean * 0.6); p.turn(`flapB${side}`, 0.9 * behind - lean * 0.3); p.turn(`flapS${side}`, 0.7 * out);
    const arm = p.dir(`arm${side}`, [0, -1, 0]), lift = clamp01((arm[1] + 0.95) / 1.9);
    p.turn(`pauldron${side}`, 0.5 * clamp01(-arm[2]) * (1 - lift), 0, s * 0.75 * lift);
  }
  p.turn('loin', 0.5 * Math.max(0, -lean));

  // The cape hangs from a moving back: it lags, and swings wide of the turns.
  const [drag, drift] = st.cape, upright = Math.max(0, lean + st.chest[0]), bow = Math.max(0, -(lean + st.chest[0]));
  p.turn('cape1', -0.35 * drag - upright * 0.9 + bow * 0.35, 0, 0.25 * drift); p.turn('cape2', -0.4 * drag + 0.1 * bow, 0, 0.3 * drift); p.turn('cape3', -0.35 * drag + 0.15 * bow, 0, 0.3 * drift);
  // Keep the hem out of the floor when he sinks.
  const sink = clamp01((-st.body[1] - 0.12) / 0.5);
  p.turn('cape2', -0.55 * sink); p.turn('cape3', -0.95 * sink); p.turn('loin', 0.7 * sink);

  const open = ease(st.shield[0]), square = clamp01(st.shield[1]);
  p.orient('shield', qAim(mix3(p.dir('foreL', [-1, 0, 0]), [0.06, 0.02, -1], square), mix3(p.dir('foreL', [0, 1, 0]), [0, 1, 0], square)));
  p.place('shield', add(p.point('handL'), [0.04, -0.12, -0.34]), square);
  const shimmer = 0.012 * Math.sin(t * 3.1);
  p.stretch('paneC', open); p.stretch('paneU', open * 0.98); p.stretch('paneD', open * 0.98); p.stretch('paneR', open); p.stretch('paneL', open);
  p.shift('paneU', 0, (1.09 + shimmer) * open, 0); p.shift('paneD', 0, -(1.09 + shimmer) * open, 0);
  p.shift('paneR', (0.83 + shimmer) * open, 0, 0.07 * open); p.shift('paneL', -(0.83 + shimmer) * open, 0, 0.07 * open);
  p.turn('paneR', 0, -0.42 * open); p.turn('paneL', 0, 0.42 * open); p.turn('paneU', -0.1 * open); p.turn('paneD', 0.06 * open);
}

const STATES: Readonly<Record<string, { period: number; strikes?: readonly number[]; airborne?: boolean }>> = {
  idle: { period: 0 },
  march: { period: 0 },
  halberd_sweep: { period: 2.3, strikes: [1.1] },
  overhead_cleave: { period: 2.6, strikes: [1.52] },
  shield_brace: { period: 0 },
  stagger: { period: 2.4 },
};

export const JADE_ARMORED_WARLORD = defineBoss({
  id: 'jade_armored_warlord',
  name: 'Jade-Armoured Warlord',
  bones,
  sockets: [
    { id: 'core', bone: 'core', at: [0, 0, -0.12] },
    { id: 'head', bone: 'head', at: [0, 0.35, 0] },
    { id: 'handR', bone: 'handR', at: [0, -FRAME.grip, 0] },
    { id: 'handL', bone: 'handL', at: [0, -FRAME.grip, 0] },
    { id: 'halberdTip', bone: 'halberd', at: [0, 0, -TIP * CELL] },
    { id: 'halberdButt', bone: 'halberd', at: [0, 0, BUTT * CELL] },
    { id: 'blade', bone: 'halberd', at: [0, 12 * CELL, -21.5 * CELL] },
    { id: 'shield', bone: 'shield', at: [0, 0, 0] },
    { id: 'footR', bone: 'footR', at: [0, -3 * CELL, 0] },
    { id: 'footL', bone: 'footL', at: [0, -3 * CELL, 0] },
  ],
  lights: [{ socket: 'core', color: 0x3fdcff, intensity: 2.4, distance: 5 }],
  budget: 18000,
  speed: 1.76,
  states: STATES,
  hitBoxes: [
    { id: 'head', bone: 'helm' }, { id: 'chest', bone: 'chest' }, { id: 'hips', bone: 'hips' },
    ...['R', 'L'].flatMap((k) => ['pauldron', 'arm', 'fore', 'hand', 'leg', 'shin', 'foot'].map((b) => ({ id: b + k, bone: b + k }))),
  ],
  weakPoints: [{ socket: 'core', radius: 0.32, states: ['idle', 'march', 'halberd_sweep', 'overhead_cleave', 'stagger'] }, { socket: 'head', radius: 0.42, states: ['stagger'] }],
  animate,
});
