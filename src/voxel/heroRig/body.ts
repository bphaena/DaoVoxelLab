/**
 * The hero cultivator: a tapered martial artist, 1.8 tall, feet at y = 0, facing -Z. Pure data.
 *
 * Every joint sits where the pose layer expects it (`RIG` in `src/combat/anim/pose.ts`), so a move
 * baked there puts these hands exactly on the weapon. The legs are two bones and a foot, solved
 * against the ground by `legs.ts`. Sculpts are on the pack's 1/16 lattice, squeezed per bone (as
 * held gear is) to taper limbs and leave room for a face, knuckles and boot cuffs.
 */
import { RIG } from '../../combat/anim/pose';
import * as P from '../entities/palette';
import { CELL, type BoneDef, type EntityDef, type Sculpt, type SocketDef, type Vec3 } from '../entities/schema';

export const PELVIS_Y = RIG.leanY;
export const HIP_X = 0.115;
export const HIP_Y = RIG.hipY;
export const NECK_Y = 1.45;
/** Hip to knee, knee to ankle, ankle to sole. Straight, they are exactly the height of the hip. */
export const THIGH = 0.41;
export const SHIN = 0.37;
export const ANKLE = HIP_Y - THIGH - SHIN;
/** From the ankle forward to the ball of the foot: what a raised heel turns about. */
export const BALL = 0.12;

const SKIN = P.SKIN, SHADE = P.SKIN_SHADE, HAIR = P.HAIR, INK = P.INK;
const CLOTH = P.CREAM, CLOTH_SHADE = P.CREAM_SHADE, TRIM = P.JADE, TRIM_DARK = P.JADE_DARK;
const KNUCKLE = 0xdfb58c, INNER = 0x2c3242, TROUSER = 0x39415a, TROUSER_DARK = 0x2a3046, LEATHER = 0x3a2a2c, LEATHER_EDGE = 0x553a33;

const neg = (v: Vec3, side: number): Vec3 => [v[0] * side, v[1], v[2]];

// ============================================================================ head

const head = (s: Sculpt): void => {
  s.c(4, -2, -1, -2, 1, SHADE);
  // Jaw narrower than the cheeks, cheeks narrower than the brow.
  s.c(4, 0, 0, -4, 1, SKIN).c(6, 0, 0, -3, 2, SKIN).c(6, 1, 1, -4, 3, SKIN).rc(8, 2, 5, -4, 3, 1, SKIN, 'y');
  s.pair(4, 4, 2, 3, -1, 0, SKIN);
  // Hair: a cap, swept back over the ears to the nape.
  s.rc(8, 6, 6, -4, 3, 1, HAIR, 'y').rc(8, 7, 7, -4, 3, 2, HAIR, 'y').c(8, 4, 6, 0, 2, HAIR).c(6, 1, 6, 3, 4, HAIR).c(8, 3, 5, 2, 3, HAIR).c(4, -1, 0, 2, 3, HAIR);
  // A parted fringe, longer toward the temples.
  s.c(6, 6, 7, -5, -5, HAIR).box(-4, -4, 2, 6, -4, -3, HAIR).box(3, 3, 3, 6, -4, -3, HAIR).box(-3, -1, 5, 5, -5, -5, HAIR).box(2, 2, 5, 5, -5, -5, HAIR);
  // Lashes, jade eyes, a set mouth.
  s.decal('-z', 0, 1, ['##..##', 'wj..jw', '..mm..'], { '#': INK, w: 0xfbf7ee, j: 0x17705f, m: 0xd99a80 });
};

const bun = (s: Sculpt): void => {
  // A gold ring, the knot standing out of it, and a gold pin through the knot.
  s.c(4, 0, 1, -2, 1, P.GOLD);
  s.c(4, 2, 5, -2, 1, HAIR).c(6, 3, 4, -2, 1, HAIR);
  s.box(-6, 5, 3, 3, 0, 0, P.GOLD_LIGHT);
};

// ============================================================================ trunk

/** The trunk from the waist up: [cells across, bottom row, top row, front z, back z]. */
const TRUNK = [[6, 0, 2, -2, 1], [8, 3, 4, -3, 1], [10, 5, 8, -3, 2], [8, 9, 9, -2, 2]] as const;

const torso = (s: Sculpt): void => {
  for (const [w, y0, y1, z0, z1] of TRUNK) s.rc(w, y0, y1, z0, z1, 1, CLOTH, 'y');
  // The chest stands proud of the ribs.
  s.c(8, 6, 8, -4, -4, CLOTH);
  s.c(6, 10, 10, -2, 2, TRIM).c(4, 10, 10, -1, 1, INNER);
  // Crossed collar, left over right, over a dark undershirt.
  s.decal('-z', 0, 2, ['.Jkk.J..', '.JJkkJJ.', '..JJJJ..', '...JJ...', '....JJ..', '....JJ..', '.....JJ.'].map((r) => r.slice(1, 7)), { J: TRIM, k: INNER });
  // The sect's cloud ring between the shoulder blades, where the camera sees it.
  s.decal('+z', 0, 3, ['.JJJ..', 'J...J.', 'J.G.J.', 'J..JJ.', '.JJ...'], { J: TRIM, G: P.GOLD });
};

const belt = (s: Sculpt): void => {
  s.rc(8, -2, 1, -4, 3, 1, INK, 'y').tint(-4, 3, 1, 1, -4, 3, P.BRASS);
  s.c(2, -2, 1, -5, -5, P.GOLD);
  // The sash's knot at the left hip.
  s.box(-4, -3, -2, 0, -5, -5, P.CRIMSON);
};

const hips = (s: Sculpt): void => {
  s.c(8, -4, 1, -3, 2, TROUSER_DARK);
};

// ============================================================================ limbs

const upperArm = (s: Sculpt): void => {
  s.c(3, -7, -1, -1, 1, CLOTH);
  // A rounded shoulder under a jade-edged cap.
  s.disc('y', -2, 0, 5, CLOTH).c(3, 1, 1, -1, 1, CLOTH).tint(-2, 2, -2, -2, -2, 2, TRIM);
};
const foreArm = (s: Sculpt): void => {
  // The sleeve bells at the elbow and is bound under a bracer.
  s.c(3, -2, 1, -1, 1, CLOTH).disc('y', -3, -2, 5, CLOTH).tint(-2, 2, -3, -3, -2, 2, TRIM);
  s.c(3, -7, -4, -1, 1, LEATHER).tint(-1, 1, -4, -4, -1, 1, P.BRASS);
};
/** A closed hand round a shaft that runs along z. `side`: where the thumb lies. */
const fist = (side: 1 | -1) => (s: Sculpt): void => {
  s.box(-1, 1, -1, 2, -2, 1, SKIN).erase(-1, 1, 2, 2, -2, -2).erase(-1, 1, 2, 2, 1, 1);
  // Knuckles along the underside, a line between the fingers, the thumb laid over them.
  s.box(-1, 1, -2, -2, -2, 1, SKIN).tint(-1, 1, -2, -1, -1, -1, KNUCKLE);
  s.box(-2 * side, -2 * side, -1, 0, -2, -1, SKIN);
};
/** Two fingers held straight out: the jian's empty hand. */
const swordFingers = (s: Sculpt): void => {
  s.box(-1, 0, -7, -3, -1, -1, SKIN).tint(-1, 0, -7, -7, -1, -1, SHADE);
};

const thigh = (s: Sculpt): void => {
  s.disc('y', -6, 0, 5, TROUSER).c(3, -9, -7, -1, 1, TROUSER);
};
const shin = (s: Sculpt): void => {
  // Trousers bloused over the boot; a guard on the knee.
  s.c(3, 0, 1, -1, 1, TROUSER).disc('y', -3, -1, 5, TROUSER);
  s.c(3, -1, 0, -3, -3, LEATHER_EDGE);
  s.c(3, -8, -4, -1, 1, LEATHER);
};
const boot = (s: Sculpt): void => {
  s.c(3, -1, 0, -2, 1, LEATHER).c(3, -2, -2, -5, 1, INK).c(3, -1, -1, -5, -3, LEATHER).c(1, 0, 0, -3, -3, LEATHER_EDGE);
  // The toe turns up.
  s.c(1, -1, 0, -6, -6, TRIM_DARK);
};

// ============================================================================ cloth

/** One hanging strip of the coat, a ribbon or a sash: bones swung by `cloth.ts`, root first. */
export interface ClothChain {
  bones: readonly string[];
  /** The bone it hangs from. */
  from: string;
  /** Facing of the strip about the vertical, radians (0: its face to the front). */
  yaw: number;
  /** Where it would hang by its own cut, in its parent's space (a flared coat stands out a little). */
  rest: Vec3;
  /** 0: limp silk, 1: stiff coat cloth. */
  stiff: number;
  /** The leg it has to lie on top of, and which side of it. */
  over?: { leg: 'L' | 'R'; face: 1 | -1 };
}

const chains: ClothChain[] = [];
const clothBones: BoneDef[] = [];

/** A strip of `lengths.length` hinged pieces. `paint(piece)` sculpts downward from y = 0, its face along z. */
function strip(id: string, chain: Omit<ClothChain, 'bones'>, at: Vec3, lengths: readonly number[], scale: Vec3, paint: (s: Sculpt, piece: number) => void, odd = ''): void {
  const ids = lengths.map((_, i) => `${id}${i}`);
  lengths.forEach((_, i) => clothBones.push({
    id: ids[i], parent: i === 0 ? chain.from : ids[i - 1], at: i === 0 ? at : [0, -lengths[i - 1], 0], odd: `${odd}z`, scale, fade: 0.9, sculpt: (s) => paint(s, i),
  }));
  chains.push({ ...chain, bones: ids });
}

/** A coat panel `w0` cells wide at the belt and `w1` at the hem, edged in jade and cut to a point on its `slant` side. */
const panel = (w0: number, w1: number, slant: number, main: number, edge: number) => (s: Sculpt, piece: number): void => {
  if (piece === 0) s.c(w0, -6, 0, 0, 0, main).c(w1, -6, -3, 0, 0, main);
  else {
    s.c(w1, -5, 0, 0, 0, main);
    const last = w1 / 2;
    for (let x = -last; x < last; x++) {
      const drop = slant === 0 ? 0 : Math.round(((slant > 0 ? x + last : last - 1 - x) * 3) / w1);
      s.box(x, x, -5 - drop, -5, 0, 0, main).set(x, -6 - drop, 0, edge);
    }
  }
  if (slant !== 0) { const x = slant > 0 ? w1 / 2 - 1 : -w1 / 2; if (piece === 1) s.tint(x, x, -8, 0, 0, 0, edge); else s.tint(x, x, -6, -3, 0, 0, edge); }
};

const K = 0.78, LEN = 6 * CELL * K;
for (const side of [-1, 1] as const) {
  const leg = side < 0 ? 'L' : 'R';
  strip(`coatFront${leg}`, { from: 'pelvis', yaw: 0, rest: [0.1 * side, -1, -0.16], stiff: 0.62, over: { leg, face: -1 } },
    [0.105 * side, -0.01, -0.165], [LEN, LEN], [0.72, K, 0.5], panel(4, 6, side, CLOTH, TRIM));
  strip(`coatSide${leg}`, { from: 'pelvis', yaw: (side * -Math.PI) / 2, rest: [0.3 * side, -1, 0], stiff: 0.7 },
    [0.185 * side, -0.01, 0.0], [LEN, LEN * 0.7], [0.72, K * 0.86, 0.5], panel(6, 6, 0, CLOTH_SHADE, TRIM));
  strip(`coatTail${leg}`, { from: 'pelvis', yaw: 0, rest: [0.12 * side, -1, 0.24], stiff: 0.5, over: { leg, face: 1 } },
    [0.1 * side, 0, 0.16], [LEN * 1.16, LEN], [0.78, K * 1.16, 0.5], panel(4, 6, -side, CLOTH, TRIM));
  strip(`ribbon${leg}`, { from: 'head', yaw: 0, rest: [0.25 * side, -1, 0.7], stiff: 0.06 },
    [0.045 * side, 0.385, 0.14], [0.17, 0.17, 0.16, 0.15], [0.62, 0.68, 0.42],
    (s, i) => { s.c(2, -4, 0, 0, 0, i & 1 ? P.CRIMSON : P.SCARLET); if (i === 3) s.erase(side < 0 ? 0 : -1, side < 0 ? 0 : -1, -4, -4, 0, 0).tint(-1, 0, -3, -2, 0, 0, P.GOLD); });
}
// A darker under-layer fills the vent between the two tails.
strip('coatUnder', { from: 'pelvis', yaw: 0, rest: [0, -1, 0.1], stiff: 0.6 }, [0, -0.02, 0.125], [LEN, LEN * 0.6], [0.72, K * 0.9, 0.5],
  (s, i) => { s.c(6, i ? -4 : -6, 0, 0, 0, TRIM_DARK); if (i) s.tint(-3, 2, -4, -4, 0, 0, P.BRASS); });
// The sash's two ends.
strip('sashA', { from: 'waist', yaw: 0.2, rest: [-0.05, -1, -0.1], stiff: 0.1, over: { leg: 'L', face: -1 } }, [-0.13, -0.08, -0.215], [0.19, 0.17], [0.6, 0.72, 0.42],
  (s, i) => { s.c(3, -4, 0, 0, 0, P.CRIMSON); if (i) s.tint(-1, 1, -4, -4, 0, 0, P.GOLD); }, 'x');
strip('sashB', { from: 'waist', yaw: 0.5, rest: [-0.2, -1, -0.05], stiff: 0.1, over: { leg: 'L', face: -1 } }, [-0.185, -0.08, -0.19], [0.14, 0.13], [0.6, 0.72, 0.42],
  (s, i) => { s.c(3, -3, 0, 0, 0, P.SCARLET); if (i) s.tint(-1, 1, -3, -3, 0, 0, P.GOLD); }, 'x');

export const CLOTH_CHAINS: readonly ClothChain[] = chains;

// ============================================================================ the figure

const LIMB: Vec3 = [0.72, 0.76, 0.74], HAND: Vec3 = [0.77, 0.62, 0.72], LEG: Vec3 = [0.72, 0.76, 0.76];

function side(k: 1 | -1): BoneDef[] {
  const S = k > 0 ? 'R' : 'L';
  return [
    { id: `arm${S}`, parent: 'waist', at: [k * RIG.shoulderX, RIG.shoulderY, 0], role: `arm${S}`, rest: neg([0, 0, 0.1], k), odd: 'xz', scale: LIMB, sculpt: upperArm, fade: 0.92 },
    { id: `fore${S}`, parent: `arm${S}`, at: [0, -RIG.upperArm, 0], rest: [0.28, 0, 0], odd: 'xz', scale: [0.72, 0.66, 0.72], sculpt: foreArm },
    { id: `hand${S}`, parent: `fore${S}`, at: [0, -RIG.foreArm, 0], odd: 'x', scale: HAND, sculpt: fist(k) },
    { id: `grip${S}`, parent: `hand${S}`, at: [0, 0, 0], role: `grip${S}`, rest: [-0.28, 0, 0] },
  ];
}
function leg(k: 1 | -1): BoneDef[] {
  const S = k > 0 ? 'R' : 'L';
  return [
    { id: `leg${S}`, parent: 'pelvis', at: [k * HIP_X, HIP_Y - PELVIS_Y, 0], role: `leg${S}`, odd: 'xz', scale: [0.74, 0.76, 0.8], sculpt: thigh, fade: 0.9 },
    // (The entity pack's walk bends a knee for a beast's hind leg in step with the person's leg on that side.)
    { id: `shin${S}`, parent: `leg${S}`, at: [0, -THIGH, 0], role: `kneeB${S}`, odd: 'xz', scale: LEG, sculpt: shin, fade: 0.94 },
    { id: `foot${S}`, parent: `shin${S}`, at: [0, -SHIN, 0], odd: 'xz', shift: [0, 0.2, 0], scale: [0.78, 0.76, 0.76], sculpt: boot },
  ];
}

export const HERO_BONES: readonly BoneDef[] = [
  { id: 'lift', at: [0, 0, 0], role: 'lift' },
  // Pivot of a somersault: the middle of the body. It never moves in a walk.
  { id: 'tumble', parent: 'lift', at: [0, 1, 0] },
  { id: 'pelvis', parent: 'tumble', at: [0, PELVIS_Y - 1, 0], scale: [0.72, 0.72, 0.72], sculpt: hips },
  ...leg(-1), ...leg(1),
  { id: 'waist', parent: 'pelvis', at: [0, RIG.waistY - PELVIS_Y, 0], role: 'waist', scale: [0.75, 0.75, 0.75], sculpt: torso, fade: 0.92 },
  { id: 'belt', parent: 'waist', at: [0, 0.005, 0], scale: [0.68, 0.68, 0.62], sculpt: belt },
  ...side(-1), ...side(1),
  { id: 'fingersL', parent: 'handL', at: [0, 0, 0], odd: 'x', scale: HAND, sculpt: swordFingers },
  { id: 'head', parent: 'waist', at: [0, NECK_Y - RIG.waistY, 0], role: 'head', scale: [0.7, 0.71, 0.7], sculpt: head },
  { id: 'bun', parent: 'head', at: [0, 0.345, 0.05], rest: [0.3, 0, 0], scale: [0.58, 0.54, 0.58], sculpt: bun },
  ...clothBones,
];

/** What a worn look replaces, as `PlayerAvatar.dress` has it: a hat the bun, a back piece nothing, an outfit the coat. */
export const OWN_PARTS = {
  hat: ['bun'],
  back: [] as string[],
  robe: ['belt', ...chains.filter((c) => c.from !== 'head').flatMap((c) => c.bones)],
} as const;

/** The person rig's sockets, at the person rig's places, so everything wearable fits. */
const SOCKETS: readonly SocketDef[] = [
  { id: 'head', bone: 'head', at: [0, 0, 0] },
  { id: 'torso', bone: 'waist', at: [0, 0.9 - RIG.waistY, 0] },
  { id: 'back', bone: 'waist', at: [0, 1.2 - RIG.waistY, 0.16] },
  { id: 'hips', bone: 'pelvis', at: [0, 0, 0] },
  { id: 'armL', bone: 'armL', at: [0, 0, 0] },
  { id: 'armR', bone: 'armR', at: [0, 0, 0] },
  { id: 'legL', bone: 'legL', at: [0, 0, 0] },
  { id: 'legR', bone: 'legR', at: [0, 0, 0] },
  { id: 'handL', bone: 'gripL', at: [0, 0, 0] },
  { id: 'handR', bone: 'gripR', at: [0, 0, 0] },
];

export const HERO: EntityDef = {
  id: 'hero_cultivator',
  name: 'Hero Cultivator (1.8)',
  category: 'reference',
  family: 'humanoid',
  gait: { leg: HIP_Y, thigh: THIGH / HIP_Y, swing: 0.52, speed: 2.4 },
  bones: HERO_BONES,
  sockets: SOCKETS,
  budget: 3500,
};
