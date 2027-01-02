/**
 * How a wyvern holds itself. Both share one skeleton (see `frame.ts`), so a pose is a `Stance`: a handful of
 * angles that read like stage directions, blended as numbers and turned into bone transforms in one place.
 * All angles in radians. Pitches are absolute where noted, so raising the body does not tip the feet.
 */

/** Right / left numbers: upper, shank, instep and foot, each as its pitch against the ground (0 = straight down; foot: 0 = flat). Forward is positive. */
export type Leg = readonly [thigh: number, shin: number, hock: number, foot: number];
/**
 * lift: the whole wing up (+) or down; tilt: pitch of the wing's plane against the ground; then within the
 * plane, how far back each part points from straight out: arm, forearm, first finger; fan: angle between
 * fingers; cup: bend of forearm and fingers out of the plane, downwards positive.
 */
export type Wing = readonly [lift: number, tilt: number, arm: number, fore: number, finger: number, fan: number, cup: number];

export interface Stance {
  /** Height of the soles above the ground, and a shift along z, in cells. */
  air: number;
  slide: number;
  pitch: number;
  yaw: number;
  roll: number;
  /** Pitch of each part against the one before it: chest, three necks, head. */
  chest: number;
  neck: readonly [number, number, number];
  head: number;
  /** Sideways turn of each neck part, and of the head. */
  look: number;
  tip: number;
  /** How far the jaw hangs open. */
  jaw: number;
  /** Tail against the ground: pitch at the root (up positive), then added at each joint; the same sideways (+ = to its right). */
  tail: readonly [root: number, curl: number, sideRoot: number, side: number];
  legL: Leg;
  legR: Leg;
  wingL: Wing;
  wingR: Wing;
}

const mixOf = (a: unknown, b: unknown, k: number): unknown =>
  typeof a === 'number' ? a + ((b as number) - a) * k : Array.isArray(a) ? a.map((v, i) => mixOf(v, (b as unknown[])[i], k)) : Object.fromEntries(Object.entries(a as object).map(([n, v]) => [n, mixOf(v, (b as Record<string, unknown>)[n], k)]));
export const blend = (a: Stance, b: Stance, k: number): Stance => mixOf(a, b, k) as Stance;

/** Lengths the skeleton gives the solver, in cells. */
export interface LegSize {
  thigh: number;
  shin: number;
  hock: number;
  /** Ankle to sole, and ankle to the tips of the toes. */
  sole: number;
  toe: number;
}
/** Height of the hip over the lowest point of a leg, in cells. */
export function legDrop(l: Leg, s: LegSize): number {
  return s.thigh * Math.cos(l[0]) + s.shin * Math.cos(l[1]) + s.hock * Math.cos(l[2]) + s.sole * Math.max(0, Math.cos(l[3])) + Math.max(0, -Math.sin(l[3])) * s.toe + Math.max(0, Math.sin(l[3])) * s.toe * 0.35;
}

export const WING_FINGERS = 4;
export const TAIL_JOINTS = 5;

/** Every bone the stance moves: rotation, then position offset from the bone's pivot in cells. */
export function channels(st: Stance, legs: LegSize): Map<string, number[]> {
  const out = new Map<string, number[]>(), rot = (id: string, x: number, y = 0, z = 0): void => { out.set(id, [x, y, z, 0, 0, 0]); };
  const hip = Math.max(legDrop(st.legL, legs), legDrop(st.legR, legs)) + st.air;
  out.set('lift', [0, st.yaw, st.roll, 0, hip, st.slide]);
  rot('hips', st.pitch);
  rot('chest', st.chest);
  st.neck.forEach((p, i) => rot(`neck${i + 1}`, p, st.look, 0));
  rot('head', st.head, st.look, st.tip);
  rot('jaw', -st.jaw);
  // The tail hangs on the hips: take their pitch out again. Up is a negative turn for a part that points backwards.
  const [root, curl, sideRoot, side] = st.tail;
  rot('tail1', -st.pitch - root, sideRoot);
  for (let i = 2; i <= TAIL_JOINTS; i++) rot(`tail${i}`, -curl, side);
  for (const [id, l] of [['L', st.legL], ['R', st.legR]] as const) {
    rot(`thigh${id}`, l[0]); rot(`shin${id}`, l[1] - l[0]); rot(`hock${id}`, l[2] - l[1]); rot(`foot${id}`, l[3] - l[2]);
  }
  for (const [id, s, w] of [['L', -1, st.wingL], ['R', 1, st.wingR]] as const) {
    const [lift, tilt, arm, fore, finger, fan, cup] = w;
    rot(`wing${id}`, tilt - st.pitch - st.chest, 0, s * lift);
    rot(`arm${id}`, 0, -s * arm, 0);
    rot(`fore${id}`, 0, -s * (fore - arm), -s * cup * 0.5);
    for (let i = 1; i <= WING_FINGERS; i++) rot(`finger${id}${i}`, 0, -s * (finger + fan * (i - 1) - fore), -s * cup);
  }
  return out;
}

// ============================================================================ the vocabulary

const both = (l: Leg, w: Wing): Pick<Stance, 'legL' | 'legR' | 'wingL' | 'wingR'> => ({ legL: l, legR: l, wingL: w, wingR: w });
export const SPREAD: Wing = [0.08, 0, 0.28, -0.3, 0.22, 0.45, 0];
/** Folded upright along the flank: elbow back, wrist high in front, fingers swept down and back. */
export const FOLDED: Wing = [1.36, 0, 1.2, -0.3, 2.2, 0.06, 0];
const STAND: Leg = [0.78, -0.72, 0.5, 0];

/** The stance the bones are modelled in: level, wings spread, standing. */
export const GLIDE: Stance = {
  air: 0, slide: 0, pitch: 0, yaw: 0, roll: 0, chest: 0, neck: [0, 0, 0], head: 0, look: 0, tip: 0, jaw: 0, tail: [0, 0, 0, 0], ...both(STAND, SPREAD),
};
export const PERCH: Stance = {
  ...GLIDE, pitch: 0.62, chest: 0.16, neck: [0.34, -0.08, -0.5], head: -0.72, tail: [-0.34, 0.11, 0.12, 0.13], ...both(STAND, FOLDED),
};
export const HOVER: Stance = {
  ...GLIDE, air: 15, pitch: 0.52, chest: 0.1, neck: [0.2, -0.1, -0.42], head: -0.52, tail: [-0.55, 0.12, 0, 0.05], ...both([0.35, -0.75, 0.15, -0.75], [0.1, 0.16, 0.22, -0.3, 0.2, 0.46, 0.08]),
};
