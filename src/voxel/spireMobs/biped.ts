/** The two-legged guardians: one skeleton, posed by where the feet stand, where the hands are and where the weapon points. */
import { CELL, type BoneDef, type Sculpt } from '../entities/schema';
import { type Figure } from './creature';
import { add, clamp, compose, dot, heading, inverse, len, lerp, sub, toEuler, turn, twoBone, type Heading, type M3, type V3 } from './math';

export const SIDES = [['L', -1], ['R', 1]] as const;
type Sculptor = (s: Sculpt) => void;

/** Lengths in cells. */
export interface Build {
  hipX: number;
  thigh: number;
  shin: number;
  /** Ankle above the sole, and how far toes and heel reach from under it. */
  ankle: number;
  toe: number;
  heel: number;
  /** Chest pivot above the hips, and from there the neck and the shoulders. */
  waist: number;
  neck: readonly [y: number, z: number];
  shoulder: readonly [x: number, y: number];
  upper: number;
  /** Elbow to the middle of the fist. */
  fore: number;
  shield?: boolean;
}

/** x, z where the sole stands; y above the ground; pitch (toes up positive) and yaw (out to its left positive). */
export type Foot = readonly [x: number, y: number, z: number, pitch: number, yaw: number];
/** All in cells and radians. Headings of pelvis, head, weapon and shield are against the ground; the chest's is against the pelvis. */
export type BipedStance = {
  hips: readonly [x: number, y: number, z: number];
  pelvis: Heading;
  chest: Heading;
  head: Heading;
  footL: Foot;
  footR: Foot;
  /** Right fist, from the chest's pivot and in the chest's own space. */
  hand: readonly [x: number, y: number, z: number];
  /** Where the weapon points: level and ahead = 0, 0, 0; its edge down. */
  aim: Heading;
  /** Right fist's place on the shaft, towards the tip positive. */
  slip: number;
  /** Left fist when it is free, like `hand`; how far it is given to the shaft instead (0..1), and where on it, from the right fist. */
  off: readonly [x: number, y: number, z: number];
  hold: number;
  reach: number;
  /** What the left hand carries. */
  shield: Heading;
  /** How far the elbows stand out from the body. */
  elbowL: number;
  elbowR: number;
  /** Free use: armour working loose, cloth thrown about. */
  loose: number;
};

export interface BipedParts {
  pelvis: Sculptor;
  chest: Sculptor;
  head: Sculptor;
  arm: (s: Sculpt, side: number) => void;
  fore: (s: Sculpt, side: number) => void;
  thigh: (s: Sculpt, side: number) => void;
  shin: (s: Sculpt, side: number) => void;
  foot: (s: Sculpt, side: number) => void;
  weapon: Sculptor;
  shield?: Sculptor;
}

/** Limbs hang from their pivot along -Y, lattice centred on it. The next part of a limb is a hair slimmer, so the two never share a plane. */
export function bipedBones(b: Build, p: BipedParts): BoneDef[] {
  const at = (x: number, y: number, z: number): V3 => [x * CELL, y * CELL, z * CELL];
  return [
    { id: 'lift', at: [0, 0, 0], sculpt: p.pelvis },
    { id: 'chest', parent: 'lift', at: at(0, b.waist, 0), sculpt: p.chest, scale: [1.01, 1, 1.01] },
    { id: 'head', parent: 'chest', at: at(0, b.neck[0], b.neck[1]), sculpt: p.head },
    ...SIDES.flatMap(([id, s]): BoneDef[] => [
      { id: `arm${id}`, parent: 'chest', at: at(s * b.shoulder[0], b.shoulder[1], 0), odd: 'xz', sculpt: (q) => p.arm(q, s) },
      { id: `fore${id}`, parent: `arm${id}`, at: at(0, -b.upper, 0), odd: 'xz', sculpt: (q) => p.fore(q, s), scale: [1.03, 1, 1.03] },
      { id: `thigh${id}`, parent: 'lift', at: at(s * b.hipX, 0, 0), odd: 'xz', sculpt: (q) => p.thigh(q, s) },
      { id: `shin${id}`, parent: `thigh${id}`, at: at(0, -b.thigh, 0), odd: 'xz', sculpt: (q) => p.shin(q, s), scale: [1.03, 1, 1.03] },
      { id: `foot${id}`, parent: `shin${id}`, at: at(0, -b.shin, 0), odd: 'xz', sculpt: (q) => p.foot(q, s), scale: [1.05, 1, 1.05] },
    ]),
    { id: 'weapon', parent: 'foreR', at: at(0, -b.fore, 0), sculpt: p.weapon },
    ...(p.shield ? [{ id: 'shield', parent: 'foreL', at: at(0, -b.fore, 0), sculpt: p.shield }] : []),
  ];
}

export interface BipedExtras {
  /** How far each thigh is swung forward against the pelvis, radians: what hanging armour has to make room for. */
  swing: { L: number; R: number };
  set: (id: string, rot: V3, move?: V3) => void;
}

/** Turn a stance into bones. The hips sink by themselves when a stride is longer than the legs. */
export function solveBiped(b: Build, s: BipedStance, more?: (x: BipedExtras) => void): Figure {
  const out: Figure = new Map();
  const set = (id: string, rot: V3, move?: V3): void => { out.set(id, { rot, move }); };
  const pelvis = heading(s.pelvis), chest = compose(pelvis, heading(s.chest));

  const ankles = SIDES.map(([id, side]) => {
    const [x, y, z, pitch, yaw] = s[`foot${id}`], m = heading([pitch, yaw, 0]);
    const lift = Math.max(0, -Math.sin(pitch)) * b.toe + Math.max(0, Math.sin(pitch)) * b.heel;
    return { id, m, at: add([x, y + lift, z], turn(m, [0, b.ankle, 0])), hip: turn(pelvis, [side * b.hipX, 0, 0]), yaw };
  });
  const hips: V3 = [...s.hips];
  for (const a of ankles) {
    const dx = hips[0] + a.hip[0] - a.at[0], dz = hips[2] + a.hip[2] - a.at[2], reach = (b.thigh + b.shin - 0.06) ** 2 - dx * dx - dz * dz;
    hips[1] = Math.min(hips[1], a.at[1] - a.hip[1] + Math.sqrt(Math.max(0, reach)));
  }
  set('lift', toEuler(pelvis), hips);
  set('chest', toEuler(heading(s.chest)));
  set('head', toEuler(compose(inverse(chest), heading(s.head))));

  const swing = { L: 0, R: 0 };
  for (const a of ankles) {
    const pole = turn(heading([0, a.yaw * 0.7 + s.pelvis[1] * 0.3, 0]), [0, 0.15, -1]);
    const leg = twoBone(add(hips, a.hip), a.at, b.thigh, b.shin, pole, -1), local = compose(inverse(pelvis), leg.upper), d = turn(local, [0, -1, 0]);
    swing[a.id] = Math.atan2(-d[2], -d[1]);
    set(`thigh${a.id}`, toEuler(local));
    set(`shin${a.id}`, toEuler(compose(inverse(leg.upper), leg.lower)));
    set(`foot${a.id}`, toEuler(compose(inverse(leg.lower), a.m)));
  }

  // Arms are solved in the chest's space.
  const toChest = inverse(chest), weapon = compose(toChest, heading(s.aim)), tip = turn(weapon, [0, 0, -1]);
  const arm = (id: 'L' | 'R', side: number, target: V3, out_: number): { fore: M3; end: V3 } => {
    const from: V3 = [side * b.shoulder[0], b.shoulder[1], 0];
    const a = twoBone(from, target, b.upper, b.fore, [side * out_, -0.8, 0.55], 1);
    set(`arm${id}`, toEuler(a.upper));
    set(`fore${id}`, toEuler(compose(inverse(a.upper), a.lower)));
    return { fore: a.lower, end: a.end };
  };
  const right = arm('R', 1, [...s.hand], s.elbowR), slide = turn(compose(inverse(right.fore), weapon), [0, 0, 1]);
  set('weapon', toEuler(compose(inverse(right.fore), weapon)), [slide[0] * s.slip, slide[1] * s.slip, slide[2] * s.slip]);
  // The left fist slides along the shaft to where it can reach.
  const shoulder: V3 = [-b.shoulder[0], b.shoulder[1], 0], to = sub(shoulder, right.end), mid = dot(to, tip), off = len(sub(to, [tip[0] * mid, tip[1] * mid, tip[2] * mid]));
  const span = Math.sqrt(Math.max(0, (b.upper + b.fore - 0.3) ** 2 - off * off)), d = clamp(s.reach, mid - span, mid + span);
  const left = arm('L', -1, [0, 1, 2].map((i) => lerp(s.off[i], right.end[i] + tip[i] * d, s.hold)) as V3, s.elbowL);
  if (b.shield) set('shield', toEuler(compose(inverse(left.fore), toChest, heading(s.shield))));
  more?.({ swing, set });
  return out;
}

/** How far something `long` cells in length has to lean from the plumb line to hang clear of the floor `room` cells below. */
export const clearLean = (room: number, long: number): number => Math.acos(clamp(room / long, 0, 1));
/** Hanging armour: two panels that the thighs push forward, one that they push back. Near the floor they spread. */
export function swingPanels(x: BipedExtras, s: BipedStance, long: number, flare: number, drag: number): void {
  const least = clearLean(s.hips[1] - 1.5, long), fwd = (a: number): number => Math.max(Math.max(0, a) * 0.86 + flare, least - s.pelvis[0]);
  x.set('panelL', [fwd(x.swing.L), 0, -0.05]);
  x.set('panelR', [fwd(x.swing.R), 0, 0.05]);
  x.set('panelB', [Math.min(Math.min(0, x.swing.L, x.swing.R) * 0.8 - flare - drag, -least - s.pelvis[0]), 0, 0]);
}
