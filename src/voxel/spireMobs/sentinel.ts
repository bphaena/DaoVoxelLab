/** Terracotta Spire Sentinel, floor 1: a tomb soldier of cracked clay who keeps the gate until somebody passes it. */
import { type BoneDef, type Sculpt, type Tone, CELL, hash } from '../entities/schema';
import { SIDES, bipedBones, solveBiped, swingPanels, type BipedStance, type Build } from './biped';
import { along, defineMob, footfall, walkSpeed, type Frame } from './creature';
import { TAU, wave } from './math';
import {
  BRONZE, BRONZE_DARK, BRONZE_LIGHT, CLAY, CLAY_DARK, CLAY_DUST, CLAY_LIGHT, CRACK, GLAZE, PATINA, PATINA_DARK, SEAL, SEAL_DEAD, SEAL_EDGE,
} from './tones';

const BUILD: Build = {
  hipX: 2.7, thigh: 6, shin: 6, ankle: 2, toe: 4, heel: 2, waist: 1.8, neck: [9.6, -0.3], shoulder: [6.6, 7.6], upper: 5.5, fore: 6, shield: true,
};

const SCALE = 0.96;

// ============================================================================ clay

/** Lamellar armour: lapped rows with a shadow under each, a rivet on every third plate. */
const lames = (x: number, y: number, z: number): Tone => {
  const row = ((y % 3) + 3) % 3;
  if (row === 0) return CLAY_DARK;
  return row === 2 && ((x + z) % 3 + 3) % 3 === 0 ? CLAY_DUST : CLAY;
};
/** A crack running over whatever is there: cells of the front (or back) surface. */
function crack(s: Sculpt, path: readonly (readonly [number, number])[], side: 1 | -1 = -1): void {
  for (const [x, y] of path) for (let z = 9 * side; z !== -9 * side; z -= side) if (s.has(x, y, z)) { s.set(x, y, z, CRACK); break; }
}

function pelvis(s: Sculpt): void {
  s.rc(10, -3, 1, -3, 2, 1, CLAY_DARK, 'y').rc(12, 0, 1, -4, 3, 1, BRONZE_DARK, 'y');
  s.c(4, -1, 2, -5, -5, BRONZE).c(2, 0, 1, -5, -5, PATINA).c(2, -4, -2, -4, -4, GLAZE);
}

function chest(s: Sculpt): void {
  s.rc(10, 0, 3, -3, 2, 1, lames, 'y').rc(12, 3, 8, -3, 2, 1, lames, 'y').rc(8, 9, 9, -3, 2, 1, CLAY_LIGHT, 'y');
  // The kiln: a hollow behind the breastplates where the last of the firing still glows.
  s.erase(-2, 1, 2, 7, -3, -3).box(-2, 1, 2, 7, -2, -2, CRACK).box(-1, 0, 3, 6, -2, -2, SEAL_EDGE).box(-1, 0, 4, 5, -2, -2, SEAL);
  // Neck cloth, knotted.
  s.rc(8, 9, 10, -4, 3, 1, GLAZE, 'y').c(4, 8, 8, -5, -4, GLAZE);
  // A piece gone from the back, and the crack it left.
  s.erase(2, 4, 6, 7, 2, 2).box(2, 4, 6, 7, 1, 1, CLAY_DUST);
  crack(s, [[1, 6], [0, 5], [0, 4], [-1, 3], [-2, 3], [-3, 2], [5, 5], [-1, 2]], 1);
}

/** One of the two breastplates, hung on its outer edge. `side` +1 is its right. */
const plate = (side: number) => (s: Sculpt): void => {
  const X = (a: number, b: number): [number, number] => (side > 0 ? [-1 - b, -1 - a] : [a, b]);
  const box = (a: number, b: number, y0: number, y1: number, z0: number, z1: number, p: Tone | typeof lames): void => { const [x0, x1] = X(a, b); s.box(x0, x1, y0, y1, z0, z1, p); };
  box(1, 5, -3, -1, -1, -1, lames); box(0, 5, 0, 3, -1, -1, lames);
  // Raised round boss with a bronze rim.
  box(1, 4, 0, 3, -2, -2, BRONZE); box(2, 3, 1, 2, -3, -3, PATINA);
  if (side > 0) crack(s, [[-2, -3], [-3, -2], [-3, -1], [-4, -1]]); else s.erase(1, 2, -3, -3, -1, -1);
};

function head(s: Sculpt): void {
  s.rc(4, -1, 0, -2, 1, 0, CLAY_DARK, 'y').rc(6, 0, 6, -3, 2, 1, CLAY_LIGHT, 'y').c(4, 0, 0, -3, -3, CLAY);
  // A broad calm face: lidded eyes, straight nose, moustache and chin tuft.
  s.c(2, 2, 4, -4, -4, CLAY_LIGHT).pair(1, 2, 3, 3, -3, -3, CRACK).pair(0, 2, 1, 1, -4, -4, CLAY_DARK).pair(3, 3, 0, 1, -3, -3, CLAY_DARK).c(2, -1, 0, -4, -4, CLAY_DARK);
  s.pair(3, 3, 2, 4, -1, 0, CLAY_LIGHT);
  // Hair drawn back in clay, a bronze band, and the topknot tilted to the right as the real ones wear it.
  s.rc(8, 5, 6, -3, 3, 1, CLAY_DARK, 'y').rc(6, 7, 7, -2, 2, 1, CLAY_DARK, 'y').box(-4, 3, 1, 4, 2, 3, CLAY_DARK).rc(8, 4, 5, -4, 3, 1, BRONZE, 'y');
  s.box(0, 3, 7, 7, -1, 2, GLAZE).box(0, 3, 8, 9, -1, 2, CLAY_DARK).box(1, 2, 10, 10, 0, 1, CLAY_DARK);
  // The forehead plate that carries the seal.
  s.c(4, 5, 8, -5, -4, BRONZE).c(2, 9, 9, -5, -4, BRONZE_LIGHT);
  crack(s, [[-3, 2], [-2, 1], [-3, 0]]);
}
/** The warding seal: a squared eye. Dark while the soldier is only a statue. */
const seal = (edge: Tone, pupil: Tone) => (s: Sculpt): void => { s.c(2, 0, 2, -1, -1, edge).c(2, 1, 1, -1, -1, pupil); };

function arm(s: Sculpt): void {
  s.rc(5, -6, 1, -2, 2, 1, CLAY_DARK, 'y').c(5, -5, -5, -2, 2, GLAZE);
}
/** Shoulder guard: three lapped rows stepping outwards. */
const pauldron = (side: number) => (s: Sculpt): void => {
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
  const row = (a: number, b: number, y0: number, y1: number, d: number, p: Tone | typeof lames): void => { const [x0, x1] = X(a, b); s.round(x0, x1, y0, y1, -d, d, 1, p, 'y'); };
  row(-3, 3, 2, 3, 3, CLAY_LIGHT); row(-2, 4, 0, 1, 4, CLAY); row(-2, 4, 0, 0, 4, CLAY_DARK); row(0, 5, -3, -1, 4, lames);
  if (side > 0) s.erase(3, 5, -3, -2, -4, -2); else s.erase(-3, -1, 3, 3, 1, 3);
};
function fore(s: Sculpt, side: number): void {
  s.rc(5, -4, 1, -2, 2, 1, CLAY, 'y').c(5, -2, -2, -2, 2, CLAY_DARK).rc(5, -4, -4, -2, 2, 0, BRONZE, 'y').rc(5, -8, -5, -2, 2, 1, CLAY_LIGHT, 'y').box(-side * 2, -side * 2, -7, -5, -3, -3, CLAY_LIGHT);
}
function thigh(s: Sculpt): void { s.rc(5, -7, 1, -2, 2, 1, CLAY_DARK, 'y'); }
function shin(s: Sculpt, side: number): void {
  s.rc(5, -6, 1, -2, 2, 1, CLAY, 'y').c(5, -4, -4, -2, 2, CLAY_DARK).c(3, -1, 2, -3, -3, CLAY_LIGHT);
  if (side < 0) crack(s, [[0, -2], [1, -3], [1, -5]]);
}
function foot(s: Sculpt): void { s.c(5, -2, 0, -2, 2, CLAY_DARK).c(5, -2, -1, -5, -3, CLAY_DARK).c(5, -2, -2, -5, 2, BRONZE_DARK).c(5, 0, 0, -5, -5, CLAY); }

const panel = (w: number, h: number, seed: number) => (s: Sculpt): void => {
  s.c(w, -h, 0, -1, 0, lames).c(w, -h - 1, -h - 1, -1, 0, GLAZE);
  // Broken along the hem.
  for (let x = -w / 2; x < w / 2; x++) if (hash(x >> 1, seed, 0) < 0.35) s.erase(x, x, -h - 1, -h, -1, 0);
};

function halberd(s: Sculpt): void {
  s.c(2, -1, 0, -19, 15, BRONZE_DARK).c(2, -1, 0, -2, 2, GLAZE).c(4, -2, 1, 15, 16, BRONZE).c(4, -2, 1, -20, -18, BRONZE).c(2, -1, 0, -26, -21, BRONZE_LIGHT).c(1 + 1, -1, 0, -28, -27, PATINA);
  // The dagger-axe: a long beard of a blade on the lower side, a hooked beak above.
  s.c(2, -4, -2, -21, -16, BRONZE).c(2, -7, -5, -23, -15, BRONZE).c(2, -9, -8, -24, -14, BRONZE_LIGHT).c(2, -9, -8, -25, -25, PATINA).c(2, -6, -5, -14, -14, PATINA);
  s.c(2, 1, 3, -20, -18, BRONZE).c(2, 4, 5, -19, -18, BRONZE_LIGHT).c(2, 5, 5, -17, -16, PATINA);
}

/** Tower shield: bronze rim round green bronze, a beast mask for a boss. Carried by its upper half. */
function shield(s: Sculpt): void {
  const edge = (y: number): number => (y > 6 ? 4 : y < -11 ? 5 : 6);
  for (let y = -13; y <= 8; y++) {
    const h = edge(y), rim = y === -13 || y === 8;
    s.box(-h, h - 1, y, y, -3, -3, (x) => (rim || x === -h || x === h - 1 ? BRONZE : PATINA)).box(-h + 1, h - 2, y, y, -2, -2, PATINA_DARK);
  }
  s.box(-6, 5, -3, -2, -4, -4, BRONZE).c(2, -12, -4, -4, -4, BRONZE);
  // Mask: horned brow, eyes, fanged mouth.
  s.pair(1, 4, 4, 5, -4, -4, BRONZE_LIGHT).pair(4, 4, 6, 6, -4, -4, BRONZE_LIGHT).c(2, 0, 5, -5, -4, BRONZE_LIGHT).pair(1, 3, 2, 3, -4, -4, BRONZE).pair(2, 2, 2, 2, -5, -5, CRACK).pair(1, 3, -1, 0, -4, -4, BRONZE_DARK).pair(2, 2, -2, -1, -5, -5, CLAY_DUST);
  // A bite out of the rim, and the crack below it.
  s.erase(3, 5, 5, 8, -4, -2).erase(4, 5, -13, -11, -3, -2);
  for (const [x, y] of [[2, 4], [3, -5], [4, -6], [3, -7], [3, -8], [-4, -9], [-5, -10], [-4, -6]]) if (s.has(x, y, -3)) s.set(x, y, -3, PATINA_DARK);
}

// ============================================================================ skeleton

const c = (x: number, y: number, z: number): [number, number, number] => [x * CELL, y * CELL, z * CELL];
const bones: BoneDef[] = [
  ...bipedBones(BUILD, { pelvis, chest, head, arm, fore, thigh, shin, foot, weapon: halberd, shield }),
  { id: 'seal', parent: 'head', at: c(0, 5, -4.9), sculpt: seal(SEAL_EDGE, SEAL) },
  { id: 'sealDark', parent: 'head', at: c(0, 5, -4.9), sculpt: seal(SEAL_DEAD, CRACK) },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `plate${id}`, parent: 'chest', at: c(side * 6.04, 4.5, -3.04), sculpt: plate(side) },
    { id: `pauldron${id}`, parent: `arm${id}`, at: c(0, 0, 0), odd: 'xz', sculpt: pauldron(side) },
    { id: `panel${id}`, parent: 'lift', at: c(side * 3.05, -0.9, -3.1), sculpt: panel(6, 7, 3 + side) },
  ]),
  { id: 'panelB', parent: 'lift', at: c(0, -0.9, 3.1), sculpt: panel(10, 7, 9) },
];

// ============================================================================ motion

const STATUE: BipedStance = {
  hips: [0, 13.9, 0], pelvis: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0],
  footL: [-2.9, 0, -0.5, 0, 0.2], footR: [2.9, 0, -0.5, 0, -0.2],
  hand: [9, 1.2, -4.2], aim: [Math.PI / 2, 0, 0], slip: 0, off: [-6, -1.4, -5.4], hold: 0, reach: 0, shield: [0, 0.12, 0], elbowL: 0.5, elbowR: 0.5, loose: 0,
};
/** Awake and on its guard; what every action starts from. */
const READY: BipedStance = {
  ...STATUE, hips: [0, 13, 0.3], pelvis: [-0.04, -0.18, 0], chest: [-0.05, -0.1, 0], head: [-0.06, 0, 0], footL: [-3.2, 0, -2.6, 0, 0.12], footR: [3.6, 0, 2.6, 0, -0.45],
  hand: [9.2, 2, -3.5], aim: [1.5, 0.1, 0], off: [-5.5, 2.6, -6.4], shield: [0.03, 0.05, 0],
};
const ready = (t: number): BipedStance => { const b = wave(t, 0.3); return { ...READY, hips: [0, 13 + 0.18 * b, 0.3], chest: [-0.05 + 0.02 * b, -0.1, 0] }; };

const MARCH = { stride: 9, duty: 0.6, seconds: 1.4 }, PRESS = { stride: 6.5, duty: 0.62, seconds: 0.9 };

/** Heavy tread: the weight drops onto each foot and the whole figure jars with it. */
function patrol(k: number): BipedStance {
  const l = footfall(k, MARCH.stride, 3, MARCH.duty), r = footfall(k + 0.5, MARCH.stride, 3, MARCH.duty), sway = Math.sin(TAU * k + 0.6), jar = Math.abs(Math.cos(TAU * k + 0.6)) ** 3;
  return {
    ...STATUE, hips: [0.5 * sway, 13.4 - 0.6 * jar, 0], pelvis: [-0.05, 0.1 * sway, 0.03 * sway], chest: [-0.03 - 0.03 * jar, -0.16 * sway, -0.04 * sway], head: [-0.05 - 0.05 * jar, 0, 0],
    footL: [-2.9, l.y, l.z, l.pitch, 0.08], footR: [2.9, r.y, r.z, r.pitch, -0.08],
    hand: [7.6, 3.2 - 0.3 * jar, -5.4], aim: [1.86, 0.06 * sway, 0], slip: 0, off: [-8.6, -0.6, -3.6 + 0.9 * sway], shield: [0.04, 0.5, 0.05], elbowR: 0.8,
  };
}
/** Behind the shield, halberd levelled over its shoulder, one short step after another. */
function press(k: number): BipedStance {
  const l = footfall(k, PRESS.stride, 1.8, PRESS.duty), r = footfall(k + 0.5, PRESS.stride, 1.8, PRESS.duty), jar = Math.abs(Math.cos(TAU * k + 0.5)) ** 3;
  return {
    ...STATUE, hips: [0, 10.6 - 0.5 * jar, -0.4], pelvis: [-0.16, -0.22, 0], chest: [-0.2, -0.28, 0], head: [-0.1, 0.02, 0],
    footL: [-3.6, l.y, l.z - 2.2, l.pitch, 0.1], footR: [3.8, r.y, r.z + 2.2, r.pitch, -0.3],
    hand: [7.4, 9.6 + 0.3 * jar, 1.6], aim: [-0.06, 0.1, 0], slip: 3, off: [-1.2, 5.6 + 0.5 * jar, -9.4], shield: [0.08, 0.04, 0], elbowL: 1.1, elbowR: 1.4,
  };
}
function chop(t: number, k: number): BipedStance {
  const coil: BipedStance = {
    ...READY, hips: [0.6, 12.4, 2.4], pelvis: [0.1, -0.4, 0], chest: [0.28, -0.34, -0.08], head: [0.02, -0.05, 0], footL: [-3.4, 0, -4.5, 0.3, 0.1], footR: [4.2, 0, 4.8, 0, -0.6],
    hand: [6.4, 17.6, 1.6], aim: [2.45, 0.12, 0], slip: -1, off: [-12.6, 6, -3.4], shield: [0.1, 0.75, 0.3], elbowR: 1.5, elbowL: 1,
  };
  const hit: BipedStance = {
    ...READY, hips: [-0.4, 9.6, -3.6], pelvis: [-0.3, 0.2, 0], chest: [-0.5, 0.3, 0.05], head: [-0.12, 0, 0], footL: [-3.6, 0, -9, 0, 0.1], footR: [4, 0, 5.6, -0.5, -0.5],
    hand: [1.4, 5.4, -9.6], aim: [-0.07, 0.06, 0], slip: -3, off: [-11, 2.6, -1.6], shield: [-0.1, 1, 0.25], elbowR: 0.7, elbowL: 1,
  };
  return along([[0, ready(t)], [0.3, coil, 'brake'], [0.42, { ...coil, hips: [0.6, 12.1, 2.8], aim: [2.6, 0.12, 0] }], [0.5, hit, 'snap'], [0.7, { ...hit, hips: [-0.4, 9.9, -3.3] }], [1, ready(t)]], k);
}
/** The clay lets go along every crack: plates swing open on the kiln, the soldier goes down on a knee; then the seal draws it together. */
function shatter(t: number, k: number): BipedStance {
  const tremble = 0.02 * wave(t, 11);
  const reel: BipedStance = {
    ...READY, hips: [0.6, 12.6, 4], pelvis: [0.3, 0.1, -0.06], chest: [0.34, 0.15, -0.1], head: [0.35, 0.2, 0.1], footL: [-3.6, 0, -3, 0.3, 0.2], footR: [4, 0, 6.4, 0, -0.4],
    hand: [13.4, 9, 1], aim: [1.1, -0.9, 0], off: [-13.4, 8, 0.5], shield: [0.3, 1.1, 0.4], elbowL: 1.2, elbowR: 1.2, loose: 0.7,
  };
  const down: BipedStance = {
    ...READY, hips: [0.4, 8.6, 1.6], pelvis: [-0.06, 0.1, -0.05], chest: [-0.16 + tremble, 0.1, 0.1], head: [-0.5, 0.15 + tremble, 0.16], footL: [-3.8, 0, -4.4, 0, 0.15], footR: [3.6, 0, 7.2, -1.15, -0.1],
    hand: [10.4, 2.4, -3.6], aim: [1.45, -0.15, 0], slip: -5, off: [-10.4, 3.6, -1.5], shield: [-0.05, 0.9, 0.3], elbowL: 0.9, elbowR: 0.9, loose: 1,
  };
  return along([[0, ready(t)], [0.08, reel, 'brake'], [0.2, down, 'snap'], [0.72, { ...down, loose: 0.85 }], [1, ready(t)]], k);
}

const MOVES: Record<string, (t: number, k: number) => BipedStance> = { dormant_statue: () => STATUE, patrol: (_t, k) => patrol(k), shield_advance: (_t, k) => press(k), overhead_chop: chop, shatter_stagger: shatter };

export const TERRACOTTA_SENTINEL = defineMob<BipedStance>({
  id: 'spire_terracotta_sentinel',
  name: 'Terracotta Spire Sentinel',
  floor: 1,
  family: 'humanoid',
  bones,
  sockets: [
    { id: 'head', bone: 'head', at: c(0, 3, 0) },
    { id: 'handL', bone: 'foreL', at: c(0, -6, 0) },
    { id: 'handR', bone: 'foreR', at: c(0, -6, 0) },
    { id: 'weaponTip', bone: 'weapon', at: c(0, 0, -28) },
    { id: 'weaponEdge', bone: 'weapon', at: c(0, -9, -19) },
    { id: 'seal', bone: 'head', at: c(0, 6.5, -6) },
    { id: 'kiln', bone: 'chest', at: c(0, 5, -3) },
  ],
  lights: [{ socket: 'seal', color: 0xffa63c, intensity: 1, distance: 3 }],
  clips: {
    dormant_statue: { seconds: 1, loop: true },
    patrol: { seconds: MARCH.seconds, loop: true, speed: walkSpeed(MARCH.stride, MARCH.duty, MARCH.seconds, SCALE) },
    shield_advance: { seconds: PRESS.seconds, loop: true, speed: walkSpeed(PRESS.stride, PRESS.duty, PRESS.seconds, SCALE) },
    overhead_chop: { seconds: 1.7, loop: false, tell: [0.28, 0.42], hitAt: 0.5 },
    shatter_stagger: { seconds: 2.8, loop: false },
  },
  stance: ({ t, clip, k }: Frame) => MOVES[clip](t, k),
  solve: (s) => solveBiped(BUILD, s, (x) => {
    swingPanels(x, s, 9.5, 0.06, 0);
    const a = s.loose;
    for (const [id, side] of SIDES) {
      x.set(`plate${id}`, [0.12 * a, side * -1.25 * a, 0], [side * 0.8 * a, 0, -0.8 * a]);
      x.set(`pauldron${id}`, [0, 0, side * 0.3 * a], [side * 1.5 * a, 1.6 * a, 0]);
    }
  }),
  hides: ({ clip }) => [clip === 'dormant_statue' ? 'seal' : 'sealDark'],
  hitboxes: [
    { id: 'head', bone: 'head', at: c(0, 4, -0.5), half: c(4.4, 5.6, 4.2) },
    { id: 'chest', bone: 'chest', at: c(0, 4.5, -0.8), half: c(6.4, 5.4, 4.6) },
    { id: 'hips', bone: 'lift', at: c(0, -3, 0), half: c(6.4, 5.4, 4.8) },
    ...SIDES.flatMap(([id, side]) => [
      { id: `arm${id}`, bone: `arm${id}`, at: c(side * 0.8, -1.2, 0), half: c(4.4, 5.2, 4.6) },
      { id: `fore${id}`, bone: `fore${id}`, at: c(0, -3.4, 0), half: c(3, 5, 3.2) },
      { id: `thigh${id}`, bone: `thigh${id}`, at: c(0, -3, 0), half: c(3, 4.4, 3) },
      { id: `shin${id}`, bone: `shin${id}`, at: c(0, -3.4, -0.8), half: c(3, 5, 4) },
    ]),
    { id: 'shield', bone: 'shield', at: c(0, -2.5, -3), half: c(6.2, 11.2, 2.2) },
  ],
  strikes: [
    { id: 'halberd', bone: 'weapon', at: c(0, -3.5, -20), half: c(2, 6.5, 8.5), clip: 'overhead_chop', from: 0.43, to: 0.56 },
    { id: 'shield_shove', bone: 'shield', at: c(0, -2.5, -4), half: c(6.5, 11, 2.5), clip: 'shield_advance', from: 0, to: 1 },
  ],
  weakPoints: [
    { id: 'brow_seal', bone: 'head', at: c(0, 6.5, -5), radius: 0.16, openIn: ['patrol', 'overhead_chop', 'shatter_stagger'] },
    { id: 'kiln_heart', bone: 'chest', at: c(0, 5, -3), radius: 0.2, openIn: ['shatter_stagger'] },
  ],
  scale: SCALE,
  budget: 5500,
  glowBudget: 3,
});
