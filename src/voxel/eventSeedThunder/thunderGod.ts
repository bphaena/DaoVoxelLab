/**
 * The Wrathful Thunder God, after Lei Gong: storm-blue and hook-beaked, in bronze lames over indigo, a wheel
 * of eight drums turning behind the shoulders, a mallet in the right hand and a thunder chisel in the left.
 */
import { CREAM, INDIGO, INDIGO_DARK, INDIGO_LIGHT, INK, SCARLET, CRIMSON_DARK } from '../entities/palette';
import { type BoneDef, type Sculpt, type Tone } from '../entities/schema';
import { TAU, arcRing, crackle, ramp, stroke, wave, type AddPose, type StormDef, type StormFrame } from './creature';
import {
  ARC, ARC_DEEP, ARC_WHITE, BRONZE, BRONZE_DARK, BRONZE_LIGHT, FLAME, FLAME_DARK, FLAME_TIP, HIDE, STORM_SKIN, STORM_SKIN_DARK,
} from './tones';

const SIDES = [['L', -1], ['R', 1]] as const;
const DRUMS = 8;
/** Distance of the drums from the hub of the wheel, and how far out the barrage throws them. */
const WHEEL = 1.2;

/** Lapped plates: a lit edge on every third row, a seam under it. */
const lames = (_x: number, y: number, _z: number): Tone => {
  const row = ((y % 3) + 3) % 3;
  return row === 2 ? BRONZE_LIGHT : row === 1 ? BRONZE : BRONZE_DARK;
};
const cloth = (y0: number) => (x: number, y: number): Tone => (y <= y0 + 1 ? BRONZE_LIGHT : Math.abs(x + 0.5) === 4.5 ? INDIGO_LIGHT : INDIGO);

// ============================================================================ trunk

function pelvis(s: Sculpt): void {
  s.rc(14, -3, 3, -5, 4, 2, INDIGO_DARK, 'y').rc(16, 1, 3, -6, 5, 2, BRONZE_DARK, 'y').rc(16, 2, 2, -6, 5, 2, BRONZE_LIGHT, 'y');
  // Beast-mask buckle: brow, eyes, fangs.
  s.c(8, -2, 4, -7, -7, BRONZE).c(6, -3, -3, -7, -7, BRONZE).c(8, 3, 4, -8, -8, BRONZE_LIGHT).c(2, 1, 4, -8, -8, BRONZE_LIGHT).pair(1, 2, 1, 2, -8, -8, INK).pair(4, 4, 3, 6, -7, -7, BRONZE_LIGHT);
  s.c(4, -1, -1, -8, -8, INK).pair(1, 1, -3, -1, -8, -8, CREAM);
}

function torso(s: Sculpt): void {
  s.rc(12, 0, 5, -4, 3, 2, INDIGO_DARK, 'y').rc(14, 0, 4, -4, 3, 2, lames, 'y');
  s.rc(16, 5, 7, -5, 4, 2, lames, 'y').rc(18, 8, 15, -5, 4, 3, BRONZE, 'y').rc(16, 16, 17, -4, 3, 2, BRONZE_DARK, 'y').rc(10, 18, 18, -4, 3, 2, BRONZE_LIGHT, 'y');
  // Two breast mirrors, round and rimmed, and the seal between them where the thunder is kept.
  for (const cx of [-5, 5]) s.disc('z', -6, -6, 7, BRONZE_LIGHT, 0, cx, 11.5).disc('z', -7, -7, 5, INDIGO, 0, cx, 11.5).disc('z', -7, -7, 2, BRONZE_LIGHT, 0, cx, 11.5);
  s.c(4, 8, 14, -6, -6, BRONZE_DARK).c(4, 9, 13, -7, -7, BRONZE_DARK).c(2, 10, 12, -8, -7, ARC_WHITE).c(2, 9, 9, -7, -7, ARC).c(2, 13, 13, -7, -7, ARC);
  s.c(10, 7, 7, -6, -6, BRONZE_LIGHT).c(4, 5, 6, -6, -6, BRONZE_LIGHT);
  // A scarlet sash round the waist.
  s.rc(16, 3, 4, -5, 4, 2, SCARLET, 'y').pair(2, 3, 1, 3, -5, -5, CRIMSON_DARK);
  // Upright collar.
  s.c(12, 17, 20, 3, 4, BRONZE).c(12, 21, 21, 3, 4, BRONZE_LIGHT).pair(5, 6, 17, 19, -2, 4, BRONZE).pair(5, 6, 20, 20, -1, 4, BRONZE_LIGHT);
  s.rc(6, 18, 20, -3, 2, 1, STORM_SKIN_DARK, 'y');
}

function head(s: Sculpt): void {
  s.rc(8, 0, 10, -5, 4, 1, STORM_SKIN, 'y').c(8, 0, 2, -5, 3, STORM_SKIN_DARK);
  // Heavy brow in gold, deep sockets, eyes lit from inside.
  s.pair(1, 3, 6, 6, -6, -6, FLAME).pair(3, 4, 7, 7, -6, -5, FLAME).pair(4, 5, 8, 9, -5, -4, FLAME).pair(1, 2, 5, 5, -6, -6, ARC_WHITE).pair(3, 3, 5, 5, -6, -6, INK).pair(1, 3, 4, 4, -6, -6, STORM_SKIN_DARK);
  // The hooked beak.
  s.c(2, 3, 6, -7, -6, BRONZE).c(2, 3, 6, -8, -8, BRONZE_LIGHT).c(2, 2, 5, -9, -9, BRONZE_LIGHT).c(2, 0, 4, -10, -10, BRONZE_LIGHT).c(2, 0, 1, -11, -11, BRONZE).c(4, 2, 3, -7, -6, BRONZE).c(2, 1, 1, -8, -6, INK);
  // Flame beard and whiskers, torn by wind.
  s.pair(3, 4, 0, 2, -6, -2, FLAME).c(6, -2, -1, -6, -4, FLAME).c(4, -4, -3, -6, -5, FLAME).c(2, -6, -5, -6, -6, FLAME_TIP).pair(4, 4, 2, 5, -3, 1, FLAME_DARK).pair(4, 5, -1, 1, -4, -3, FLAME_TIP).pair(2, 2, -5, -4, -5, -5, FLAME_TIP);
  // Crown: a band with a lit gem, a fan of plates, and two horns cut like bolts.
  s.rc(10, 10, 11, -6, 5, 1, BRONZE, 'y').rc(10, 10, 10, -6, 5, 1, BRONZE_LIGHT, 'y').c(4, 11, 13, -6, -6, BRONZE_LIGHT).c(2, 14, 16, -6, -6, BRONZE_LIGHT).c(2, 12, 13, -7, -6, ARC);
  for (const k of [-1, 1]) {
    const X = (x: number): number => (k > 0 ? x : -1 - x);
    stroke(s, [[X(5), 10, -2], [X(9), 13, -1], [X(7), 15, -1], [X(11), 20, 0]], 2.4, 1, (q) => (q > 0.85 ? ARC_WHITE : q > 0.45 ? BRONZE_LIGHT : BRONZE));
  }
}

/** Hair standing straight up like a struck fire. */
function mane(s: Sculpt): void {
  const lock = (x: number, z: number, h: number, lean: number): void => {
    stroke(s, [[x, -3, z], [x + lean * 0.4, h * 0.5, z + 1], [x + lean, h, z + 2.5]], 3.4, 1, (k) => (k > 0.78 ? FLAME_TIP : k < 0.3 ? FLAME_DARK : FLAME));
  };
  s.rc(8, -4, 1, -2, 4, 1, FLAME_DARK, 'y');
  lock(-1, 0, 11, -1); lock(1, 1, 9, 2); lock(-3, 1, 8, -3); lock(3, 0, 7, 3);
  // And down the nape.
  for (const x of [-2, 2]) stroke(s, [[x, 0, 4], [x * 1.3, -6, 5], [x * 1.9, -12 + x, 7]], 3.2, 1, (k) => (k > 0.8 ? FLAME_TIP : FLAME));
}

// ============================================================================ limbs

function upperArm(s: Sculpt, side: number): void {
  s.rc(5, -12, 0, -2, 2, 1, INDIGO, 'y').c(5, -9, -9, -2, 2, BRONZE_LIGHT);
  // Three-tiered pauldron, flaring outwards to a horned edge.
  const X = (a: number, b: number): [number, number] => (side > 0 ? [a, b] : [-b, -a]);
  const tier = (a: number, b: number, y0: number, y1: number, d: number, p: Tone): void => { const [x0, x1] = X(a, b); s.round(x0, x1, y0, y1, -d, d, 1, p, 'y'); };
  tier(-4, 5, 1, 4, 5, BRONZE); tier(-4, 5, 4, 4, 5, BRONZE_LIGHT); tier(-3, 3, 5, 5, 4, BRONZE_DARK);
  tier(-3, 6, -2, 0, 5, BRONZE); tier(-3, 6, -2, -2, 5, BRONZE_LIGHT);
  tier(-2, 6, -5, -3, 4, BRONZE_DARK); tier(-2, 6, -5, -5, 4, BRONZE_LIGHT);
  const horn = (z: number, h: number): void => { stroke(s, [[side * 5, 3, z], [side * 8, 5, z], [side * 9, 5 + h, z]], 2, 1, (k) => (k > 0.55 ? BRONZE_LIGHT : BRONZE)); };
  horn(0, 5);
  s.disc('z', -6, -6, 3, INDIGO_LIGHT, 0, side * 1, 2);
}

function forearm(s: Sculpt, side: number): void {
  s.rc(5, -3, 1, -2, 2, 1, STORM_SKIN, 'y').rc(7, -10, -3, -3, 3, 1, lames, 'y').rc(7, -3, -3, -3, 3, 1, BRONZE_LIGHT, 'y').rc(7, -10, -10, -3, 3, 1, BRONZE_LIGHT, 'y');
  // A fin along the outside of the bracer.
  s.box(side * 4, side * 4, -9, -4, -1, 1, BRONZE).box(side * 5, side * 5, -6, -1, 0, 0, BRONZE_LIGHT);
  // Fist, knuckles and thumb.
  s.rc(5, -14, -11, -3, 2, 1, STORM_SKIN, 'y').c(5, -13, -11, -4, -4, STORM_SKIN_DARK).box(-side * 3, -side * 3, -13, -11, -2, 0, STORM_SKIN_DARK);
}

function thigh(s: Sculpt): void {
  s.rc(7, -12, 1, -3, 3, 1, INDIGO_DARK, 'y').c(5, -10, 0, -4, -4, INDIGO).c(7, -8, -8, -3, 3, INDIGO_LIGHT);
}
function shin(s: Sculpt): void {
  s.rc(5, -13, 1, -2, 2, 1, INDIGO_DARK, 'y').rc(7, -13, -2, -3, 3, 1, BRONZE, 'y').rc(7, -13, -13, -3, 3, 1, BRONZE_LIGHT, 'y').rc(7, -2, -2, -3, 3, 1, BRONZE_LIGHT, 'y');
  // Knee cop with a raised boss, ridge down the greave.
  s.c(7, -2, 2, -4, -3, BRONZE).c(5, 3, 3, -4, -3, BRONZE_LIGHT).c(3, -1, 1, -5, -5, BRONZE_LIGHT).c(1, -11, -3, -4, -4, BRONZE_LIGHT);
}
function foot(s: Sculpt): void {
  s.rc(7, -2, 1, -5, 3, 1, INDIGO_DARK, 'y').c(7, -2, -2, -6, 3, BRONZE_DARK).c(5, -1, 0, -8, -6, INDIGO).c(5, -2, -2, -8, -7, BRONZE_DARK).c(3, 0, 1, -9, -8, BRONZE_LIGHT).c(1, 2, 2, -10, -9, BRONZE_LIGHT).c(7, 1, 1, -4, 3, BRONZE);
}

// ============================================================================ cloth

/** Front panel with a squared thunder spiral on it. */
function tabard(s: Sculpt): void {
  for (let y = 0; y >= -19; y--) {
    const half = y < -15 ? 4 - Math.floor((-15 - y) / 2) + 1 : 5;
    s.box(-half, half - 1, y, y, -1, 0, (x) => (x === -half || x === half - 1 || y === -19 ? BRONZE_LIGHT : INDIGO));
  }
  const L = BRONZE_LIGHT;
  s.decal('-z', 0, -13, ['######', '#....#', '#.##.#', '#.#..#', '#.####', '#.....', '######'], { '#': L });
  s.decal('-z', 0, -5, ['..##..', '.#..#.', '..##..'], { '#': L });
}
const tasset = (s: Sculpt): void => {
  for (let y = 0; y >= -13; y--) s.box(-1, 0, y, y, -5 + (y < -11 ? 1 : 0), 4 - (y < -11 ? 1 : 0), (_x, yy, z) => (yy === -13 || z === -5 || z === 4 ? BRONZE_LIGHT : yy % 4 === 0 ? BRONZE : INDIGO));
};
const trainTop = (s: Sculpt): void => { for (let y = 0; y >= -12; y--) s.c(12 + 2 * Math.floor(-y / 5), y, y, 0, 1, cloth(-99)); };
const trainHem = (s: Sculpt): void => {
  for (let y = 0; y >= -11; y--) s.c(16, y, y, 0, 1, cloth(-11));
  // Torn by the storm.
  s.erase(-5, -4, -11, -9, 0, 1).erase(1, 2, -11, -8, 0, 1).erase(6, 7, -11, -10, 0, 1);
};

/** The heavenly scarf: two long ends that never hang still. */
const scarf = (id: string, side: number): BoneDef[] => [0, 1, 2, 3].map((i) => ({
  id: `scarf${id}${i}`, parent: i ? `scarf${id}${i - 1}` : 'waist', at: i ? [0, 0, 0.56] : [side * 0.5, 0.86, 0.3],
  rest: i ? [0.12, side * -0.06, 0] : [-0.25, side * 0.62, side * 0.5], odd: 'y', motion: { sway: [0.16, 0.1, 0.06], freq: 0.42, phase: -i * 0.9 + side }, scale: [1 - i * 0.02, 1, 1],
  sculpt: (s) => {
    const half = i === 3 ? 2 : 3;
    s.box(-half, half - 1, 0, 0, 0, 8, (x) => (x === -half || x === half - 1 ? FLAME_TIP : SCARLET));
    if (i === 3) s.box(-1, 0, 0, 0, 9, 11, FLAME_TIP);
  },
}));

// ============================================================================ the wheel of drums

function wheel(s: Sculpt): void {
  // Hub and four spokes (the rim is carried by the drums); the seal on the back of it is the wheel's own heart.
  s.disc('z', -1, 2, 11, BRONZE).disc('z', 3, 3, 8, BRONZE_LIGHT).disc('z', 4, 4, 6, INDIGO_DARK).disc('z', 5, 5, 3, ARC_WHITE);
  s.box(-1, 0, 5, 16, 0, 1, BRONZE_DARK).box(-1, 0, -17, -6, 0, 1, BRONZE_DARK).box(5, 16, -1, 0, 0, 1, BRONZE_DARK).box(-17, -6, -1, 0, 0, 1, BRONZE_DARK);
}

function drumSculpt(s: Sculpt): void {
  // One straight length of the eight-sided rim runs through each drum.
  s.box(-9, 8, -1, 0, 0, 1, BRONZE);
  s.disc('z', -4, 3, 10, (x, y, z) => (z !== -4 && z !== 3 ? SCARLET : Math.hypot(x + 0.5, y + 0.5) < 4 ? HIDE : BRONZE_LIGHT));
  // The three-armed whorl on both heads.
  const mark = ['.##.', '#..#', '#.##', '.#..'];
  s.decal('-z', 0, -2, mark, { '#': INDIGO_DARK }).decal('+z', 0, -2, mark, { '#': INDIGO_DARK });
}

const drums = Array.from({ length: DRUMS }, (_, i): BoneDef => {
  const a = ((i + 0.5) / DRUMS) * TAU;
  return { id: `drum${i}`, parent: 'wheel', at: [Math.sin(a) * WHEEL, Math.cos(a) * WHEEL, 0.03], rest: [0, 0, -a], sculpt: drumSculpt };
});

// ============================================================================ weapons

/** Thunder mallet: a barrel head across the haft, both faces lit. */
function mallet(s: Sculpt): void {
  s.box(-1, 0, -1, 0, -15, 7, (_x, _y, z) => ((z & 3) === 0 ? BRONZE_LIGHT : BRONZE_DARK)).box(-2, 1, -2, 1, 7, 9, BRONZE_LIGHT).box(-1, 0, -1, 0, 10, 11, BRONZE);
  const z = -18.5;
  s.disc('y', -7, 6, 10, (_x, y) => (y === -4 || y === 3 || y === -7 || y === 6 ? BRONZE_LIGHT : y > -4 && y < 3 ? INDIGO : BRONZE), 0, 0, z);
  s.disc('y', -8, -8, 7, BRONZE_LIGHT, 4, 0, z).disc('y', 7, 7, 7, BRONZE_LIGHT, 4, 0, z).disc('y', -8, -8, 4, ARC, 0, 0, z).disc('y', 7, 7, 4, ARC, 0, 0, z);
  // A bolt cut into each flank, and a spike on the crown.
  for (const [y, dz] of [[2, -1], [1, 0], [0, 1], [0, 0], [-1, -1], [-2, 0]]) s.pair(4, 4, y, y, -19 + dz, -19 + dz, ARC);
  s.box(-1, 0, -1, 0, -25, -24, BRONZE_LIGHT).box(-1, 0, -1, 0, -26, -26, BRONZE);
}

/** Thunder chisel: a four-sided spike with a burning channel. */
function chisel(s: Sculpt): void {
  s.box(-1, 0, -1, 0, -4, 5, (_x, _y, z) => ((z & 3) === 0 ? BRONZE_LIGHT : BRONZE_DARK)).box(-3, 2, -3, 2, 6, 8, BRONZE).box(-3, 2, -3, 2, 9, 9, BRONZE_LIGHT);
  s.box(-4, 3, -2, 1, -6, -5, BRONZE_LIGHT).pair(4, 5, -1, 0, -7, -5, BRONZE).pair(5, 5, -1, 0, -9, -8, BRONZE_LIGHT);
  for (let z = -7; z >= -30; z--) {
    const k = (-7 - z) / 23, h = Math.max(1, Math.round(3.4 * (1 - k))), w = Math.max(1, Math.round(2.4 * (1 - k)));
    s.box(-w, w - 1, -h, h - 1, z, z, (x, y) => (z < -27 ? ARC_WHITE : y === h - 1 || y === -h ? BRONZE_LIGHT : x === -w || x === w - 1 ? BRONZE : BRONZE_DARK));
    if (z >= -25 && w > 0) s.pair(w - 1, w - 1, -1, 0, z, z, (z & 3) === 0 ? ARC_DEEP : ARC);
  }
}

// ============================================================================ skeleton

const bones: BoneDef[] = [
  { id: 'lift', at: [0, 1.98, 0], sculpt: pelvis },
  { id: 'waist', parent: 'lift', at: [0, 0.2, 0], sculpt: torso },
  { id: 'head', parent: 'waist', at: [0, 1.22, -0.06], sculpt: head },
  { id: 'mane', parent: 'head', at: [0, 0.66, 0.02], motion: { sway: [0.05, 0, 0.04], freq: 0.9 }, sculpt: mane, scale: [0.97, 1, 0.97] },
  ...SIDES.flatMap(([id, side]): BoneDef[] => [
    { id: `arm${id}`, parent: 'waist', at: [side * 0.8, 0.92, 0], rest: [0, 0, side * 0.16], odd: 'xz', sculpt: (s) => upperArm(s, side) },
    { id: `forearm${id}`, parent: `arm${id}`, at: [0, -0.74, 0], rest: [0.35, 0, 0], odd: 'xz', sculpt: (s) => forearm(s, side), scale: [0.98, 1, 0.98] },
    { id: `thigh${id}`, parent: 'lift', at: [side * 0.27, -0.1, 0], rest: [0.06, 0, side * 0.06], odd: 'xz', sculpt: thigh },
    { id: `shin${id}`, parent: `thigh${id}`, at: [0, -0.84, 0], rest: [-0.1, 0, side * -0.03], odd: 'xz', sculpt: shin, scale: [1.02, 1, 1.02] },
    { id: `foot${id}`, parent: `shin${id}`, at: [0, -0.88, 0], rest: [0.04, 0, side * -0.03], odd: 'xz', sculpt: foot },
  ]),
  { id: 'mallet', parent: 'forearmR', at: [0, -0.78, -0.02], sculpt: mallet },
  { id: 'chisel', parent: 'forearmL', at: [0, -0.78, -0.02], sculpt: chisel },
  { id: 'tabard', parent: 'lift', at: [0, -0.04, -0.4], rest: [0.1, 0, 0], motion: { sway: [0.06, 0, 0.02], freq: 0.5 }, sculpt: tabard },
  ...SIDES.map(([id, side]): BoneDef => ({ id: `tasset${id}`, parent: 'lift', at: [side * 0.53, 0.06, 0], rest: [0, 0, side * 0.2], motion: { sway: [0, 0, 0.03], freq: 0.5, phase: side }, sculpt: tasset })),
  { id: 'train', parent: 'lift', at: [0, 0, 0.32], rest: [-0.2, 0, 0], motion: { sway: [0.06, 0, 0.02], freq: 0.45, phase: 1 }, sculpt: trainTop },
  { id: 'trainHem', parent: 'train', at: [0, -0.8, 0.01], rest: [-0.1, 0, 0], motion: { sway: [0.11, 0, 0.03], freq: 0.45, phase: 0.1 }, sculpt: trainHem, scale: [1, 1, 0.9] },
  ...SIDES.flatMap(([id, side]) => scarf(id, side)),
  { id: 'halo', parent: 'waist', at: [0, 1.2, 0.78] },
  { id: 'wheel', parent: 'halo', at: [0, 0, 0], sculpt: wheel },
  ...drums,
  // Lightning leaping from drum to drum, turning against the wheel.
  { id: 'arc', parent: 'halo', at: [0, 0, 0.02], odd: 'z', motion: { spin: [0, 0, -0.9] }, sculpt: (s) => { arcRing(s, 13, 14, 1.5, 31, [3, 8, 12], (k) => (k < 0.5 ? ARC : ARC_WHITE), 'z'); } },
];

// ============================================================================ motion

/** Three knocks a second, left and right by turns: 1 at the instant a stick is down. */
const BEATS = 3;
const knock = (t: number, off: number): number => Math.max(0, Math.sin(TAU * (((t * BEATS) / 2 + off) % 1))) ** 2;

function animate({ t, clip, k }: StormFrame, add: AddPose): void {
  const breathe = wave(t, 0.3);
  const spin = (turns: number): void => add('wheel', 0, 0, (turns * TAU) % TAU);
  add('arc', 0, 0, 0.12 * crackle(t, 10, 41));
  /** Hanging in the air: one knee drawn up, toes down. `a` scales it. */
  const float = (a: number, high: number): void => {
    add('lift', 0, 0, 0, 0, (high + 0.06 * breathe) * a);
    add('thighL', 0.62 * a, 0, 0); add('shinL', -1.05 * a, 0, 0); add('footL', -0.3 * a);
    add('thighR', -0.08 * a, 0, 0.05 * a); add('shinR', -0.3 * a, 0, 0); add('footR', -0.5 * a);
    add('tabard', 0.24 * a); add('train', -0.06 * a);
  };
  const aim = (arm: 'L' | 'R', shoulder: number, out: number, elbow: number, outward = 0): void => {
    add(`arm${arm}`, shoulder, 0, (arm === 'R' ? 1 : -1) * out);
    add(`forearm${arm}`, elbow, (arm === 'R' ? -1 : 1) * outward);
  };
  if (clip === 'hover') {
    float(1, 0.5);
    spin(t * 0.045);
    add('waist', 0.02 * breathe, 0.1, 0);
    add('head', -0.06 + 0.02 * breathe, 0.12 * wave(t, 0.11), 0);
    // Mallet cocked beside the head, chisel levelled at whoever is below.
    aim('R', 0.2 + 0.03 * breathe, 0.7, 1.35, 0.85);
    aim('L', 0.5 - 0.03 * breathe, 0.2, 0.15);
  } else if (clip === 'slam') {
    const up = ramp(k, 0, 0.4), fall = k <= 0.42 ? 0 : Math.min(1, ((k - 0.42) / 0.1) ** 2), rise = ramp(k, 0.74, 1), hang = up * (1 - fall), hit = fall * (1 - rise);
    float(1 - fall + rise * fall, 0.5 + 0.55 * hang);
    spin(t * 0.045 + 0.5 * up - 0.5 * rise);
    // Coming down: knees take it, both weapons drive into the floor ahead.
    add('lift', 0, 0, 0, 0, -0.5 * hit, -0.1 * hit);
    for (const s of ['L', 'R'] as const) { add(`thigh${s}`, 0.86 * hit, 0, (s === 'R' ? 0.22 : -0.22) * hit); add(`shin${s}`, -1.5 * hit, 0, (s === 'R' ? -0.1 : 0.1) * hit); add(`foot${s}`, 0.64 * hit, 0, (s === 'R' ? -0.12 : 0.12) * hit); }
    add('waist', 0.3 * hang - 0.62 * hit, 0, 0); add('head', -0.2 * hang + 0.45 * hit);
    const rest = 1 - up + rise * up, r = Math.max(0, Math.min(1, rest));
    aim('R', 0.2 * r + 2.75 * hang + 1.0 * hit, 0.7 * r + 0.1 * hang + 0.08 * hit, 1.35 * r + 0.5 * hang - 0.5 * hit, 0.85 * r);
    aim('L', 0.5 * r + 2.6 * hang + 0.95 * hit, 0.2 * r + 0.1 * hang + 0.05 * hit, 0.15 * r + 0.6 * hang - 0.75 * hit);
    add('tabard', 0.55 * hit); add('train', -0.5 * hang - 0.35 * hit); add('trainHem', -0.3 * hang);
    add('halo', -0.1 * hang + 0.15 * hit, 0, 0, 0, 0.1 * hit, 0.08 * hit);
  } else if (clip === 'barrage') {
    float(1, 0.75);
    spin(t * 0.3);
    const r = knock(t, 0), l = knock(t, 0.5);
    add('waist', 0.1 - 0.05 * (r + l), 0.14 * (r - l), 0); add('head', -0.05 + 0.06 * (r + l), -0.1 * (r - l));
    // Arms thrown wide and up, beating the air; the drums answer one after another.
    aim('R', 1.15 - 0.55 * r, 1.0, 1.45 - 0.95 * r, 0.6); aim('L', 1.15 - 0.55 * l, 1.0, 1.45 - 0.95 * l, 0.6);
    for (let i = 0; i < DRUMS; i++) {
      const beat = Math.max(0, Math.cos(TAU * ((t * BEATS) / DRUMS - i / DRUMS))) ** 12, a = ((i + 0.5) / DRUMS) * TAU, out = 0.12 + 0.12 * beat;
      add(`drum${i}`, 0, 0, 0, Math.sin(a) * out, Math.cos(a) * out, -0.14 * beat);
    }
    add('halo', 0, 0, 0, 0, 0.12, 0.04);
  } else if (clip === 'stagger') {
    // Struck down on one knee, the wheel knocked askew and its hub laid bare; then up into the air again.
    const down = ramp(k, 0, 0.14) * (1 - ramp(k, 0.8, 1)), heave = down * wave(t, 0.8);
    float(1 - down, 0.5);
    spin(t * 0.045 * (1 - down));
    add('lift', 0, 0, 0, 0, -0.57 * down * down, 0);
    add('thighL', 1.1 * down, 0, -0.16 * down); add('shinL', -1.06 * down, 0, 0.1 * down); add('footL', 0.02 * down);
    add('thighR', -0.1 * down, 0, 0.12 * down); add('shinR', -1.3 * down); add('footR', -1.25 * down);
    add('waist', -0.55 * down + 0.03 * heave, -0.2 * down, 0.1 * down); add('head', -0.3 * down - 0.03 * heave, 0.15 * down, 0.1 * down);
    aim('R', 0.2 * (1 - down) + 0.5 * down, 0.7 * (1 - down) + 0.3 * down, 1.35 * (1 - down) - 0.2 * down, 0.85 * (1 - down));
    aim('L', 0.5 * (1 - down) + 0.95 * down, 0.2 * (1 - down) + 0.12 * down, 0.15 * (1 - down) - 0.1 * down);
    add('halo', 0.25 * down, 0.15 * down, -0.42 * down, 0.1 * down, -0.02 * down, 0.14 * down);
    add('tabard', 0.9 * down); add('tassetL', 0.5 * down, 0, 0); add('train', 0.2 * down); add('trainHem', -0.8 * down);
  }
}

export const WRATHFUL_THUNDER_GOD: StormDef = {
  id: 'wrathful_thunder_god',
  name: 'Wrathful Thunder God',
  category: 'faction',
  family: 'humanoid',
  gait: { leg: 0, thigh: 1, swing: 0, speed: 5 },
  bones,
  sockets: [
    { id: 'core', bone: 'waist', at: [0, 0.7, -0.5] },
    { id: 'head', bone: 'head', at: [0, 0.3, 0] },
    { id: 'handL', bone: 'forearmL', at: [0, -0.78, 0] },
    { id: 'handR', bone: 'forearmR', at: [0, -0.78, 0] },
    { id: 'malletHead', bone: 'mallet', at: [0, 0, -1.16] },
    { id: 'chiselTip', bone: 'chisel', at: [0, 0, -1.88] },
    { id: 'hub', bone: 'wheel', at: [0, 0, 0.3] },
    ...Array.from({ length: DRUMS }, (_, i) => ({ id: `drum${i}`, bone: `drum${i}`, at: [0, 0, -0.34] as const })),
  ],
  lights: [{ socket: 'core', color: 0x6fc4ff, intensity: 2.4, distance: 6 }, { socket: 'hub', color: 0x6fc4ff, intensity: 2, distance: 5 }],
  clips: { hover: { seconds: 4, loop: true }, slam: { seconds: 2, loop: false, hitAt: 0.52 }, barrage: { seconds: 8 / 3, loop: true }, stagger: { seconds: 3.6, loop: false } },
  animate,
  hitboxes: [
    { id: 'head', bone: 'head', at: [0, 0.5, -0.06], half: [0.5, 0.86, 0.66] },
    { id: 'chest', bone: 'waist', at: [0, 0.62, 0], half: [0.62, 0.74, 0.5] },
    { id: 'hips', bone: 'lift', at: [0, -0.02, 0], half: [0.56, 0.36, 0.54] },
    { id: 'shoulderL', bone: 'armL', at: [-0.12, -0.1, 0], half: [0.5, 0.72, 0.38] },
    { id: 'shoulderR', bone: 'armR', at: [0.12, -0.1, 0], half: [0.5, 0.72, 0.38] },
    { id: 'forearmL', bone: 'forearmL', at: [0, -0.42, 0], half: [0.36, 0.52, 0.28] },
    { id: 'forearmR', bone: 'forearmR', at: [0, -0.42, 0], half: [0.36, 0.52, 0.28] },
    { id: 'thighL', bone: 'thighL', at: [0, -0.36, 0], half: [0.25, 0.46, 0.27] },
    { id: 'thighR', bone: 'thighR', at: [0, -0.36, 0], half: [0.25, 0.46, 0.27] },
    { id: 'shinL', bone: 'shinL', at: [0, -0.46, -0.04], half: [0.25, 0.56, 0.34] },
    { id: 'shinR', bone: 'shinR', at: [0, -0.46, -0.04], half: [0.25, 0.56, 0.34] },
    { id: 'wheel', bone: 'halo', at: [0, 0, 0.03], half: [1.42, 1.42, 0.3] },
  ],
  weakPoints: [
    { id: 'thunder_seal', bone: 'waist', at: [0, 0.72, -0.44], radius: 0.24, openIn: ['barrage', 'stagger'] },
    { id: 'wheel_hub', bone: 'wheel', at: [0, 0, 0.22], radius: 0.3, openIn: ['slam', 'stagger'] },
  ],
  scale: 0.94,
  budget: 15000,
  glowBudget: 8,
};
