/**
 * The firing forms: a ready stance, a three-shot chain with its finisher and one charged shot per
 * weapon. Keys are authored as in Gate A's `tracks.ts` (figure frame: feet at the origin, facing -Z,
 * shoulders at y 1.38). `rig` keys beside them say what the string, the crank and the arrow do.
 *
 * Shots leave at `shots[].t`, inside the strike window. A charged shot is held at `marks.anticipate`
 * and leaves 0.12 s of 0.54 s later, which is exactly where the driver's Heavy lands.
 */
import type { Vec3 } from '../../combat/anim/math';
import type { Marks } from '../../combat/anim/sample';
import { STAND, back, makeForm, type Hold, type KeySpec, type RangedForm, type RangedSpec, type RigKey, type Stance } from './anim';
import { getSignatureRanged } from './catalog';
import type { SignatureRangedId } from './schema';
import { CRANK } from './zhugeCrossbow';

/** The window a loose is live in, and when the next input may cut in. */
const loosing = (from: number, to: number, recover: number, anticipate = 0): Marks => ({ anticipate, strikeOpen: from, strikeClose: to, recover });
/** Released from the coil at `a`, a Heavy lands 0.12 s into 0.54 s. */
const HEAVY_LANDS = 0.12 / 0.54;

// ============================================================================ bows

const archery = (id: 'spirit_horn_bow' | 'celestial_longbow'): Hold => {
  const bow = getSignatureRanged(id).bow!;
  return {
    at: (s) => [0, bow.braceY - s.pull, bow.nockW], offHand: 'free', offAlong: null,
    // Side-on to the mark, the torso's own left is straight back: the elbow goes there, a little high.
    pole: [-1, 0.28, 0.25], fullPull: 0.34,
  };
};

/** Draw to `full` by `t`, loose at `at`, let the hand fly back, and have it on the string again at `again`. */
const shoot = (full: number, t: number, at: number, again: number, start = 0.05): RigKey[] => {
  const away = Math.min(at + 0.24, (at + again) / 2);
  return [
    { t: start }, { t, draw: full * 0.96, pull: full * 0.96 }, { t: at, draw: full, pull: full }, { t: at + 0.02, draw: 0, load: 0, pull: full + 0.03 },
    { t: away, pull: full + 0.08, on: 0 }, { t: Math.max(away + 0.01, again - 0.2), pull: 0 }, { t: again, on: 1 }, { t: Math.min(1, again + 0.08), load: 1 },
  ];
};

/** Side-on over the front foot, bow arm out, the arrow passing just outside the left cheek. */
const ANCHOR: Partial<KeySpec> = { hipYaw: 0.62, waistYaw: 0.72, waistPitch: -0.1, waistRoll: 0, handR: [-0.14, 1.38, -0.78], bladeR: [0, 0.02, -1], edgeR: [0.16, -1, 0] };

const HORN_READY: Stance = {
  ...STAND, hipYaw: 0.1, waistYaw: 0, handR: [0.05, 1.08, -0.42], bladeR: [-0.22, -0.42, -0.87], edgeR: [0.5, -0.8, 0.3],
  handL: [-0.3, 1.1, -0.1], wristL: [0, 0, 0],
};

const spiritHorn = (): RangedForm => makeForm('spirit_horn_bow', HORN_READY, archery('spirit_horn_bow'), [
  // Draw and loose, standing tall.
  { id: 'spirit_horn_1', seconds: 0.62, marks: loosing(0.44, 0.58, 0.72), shots: [{ t: 0.46, hand: 'R', count: 1, spread: 0 }], rig: shoot(0.42, 0.34, 0.46, 0.88), keys: [
    { t: 0.3, ...ANCHOR, stride: 1, legLead: 0.3, legTrail: -0.3 },
    { t: 0.46, ease: 'hold', ...ANCHOR },
    { t: 0.58, handR: [-0.12, 1.33, -0.8], bladeR: [0.02, -0.12, -1], handL: [-0.3, 1.5, 0.42], waistPitch: -0.14 },
    { t: 0.76, handR: [-0.02, 1.26, -0.7], bladeR: [0, -0.2, -1], handL: [-0.36, 1.2, 0.05], waistYaw: 0.45, hipYaw: 0.45, waistPitch: 0 },
    { t: 1, handR: [0, 1.2, -0.49], bladeR: [-0.02, -0.2, -1], edgeR: [0.3, -1, 0], handL: [-0.3, 1.2, -0.1], waistYaw: 0.4, legLead: 0.25, legTrail: -0.25 },
  ] },
  // Snap shot, stepped into: the bow goes out with the foot.
  { id: 'spirit_horn_2', seconds: 0.5, lead: 'R', marks: loosing(0.4, 0.56, 0.7), shots: [{ t: 0.42, hand: 'R', count: 1, spread: 0 }], rig: shoot(0.38, 0.32, 0.42, 0.88, 0.03), keys: [
    { t: 0.14, handR: [0.02, 1.24, -0.6], bladeR: [0, -0.06, -1], stride: 1, legLead: 0.3, legTrail: -0.1, hipYaw: 0.3, waistYaw: 0.6 },
    { t: 0.38, ease: 'hold', ...ANCHOR, hipYaw: 0.5, waistYaw: 0.78, handR: [-0.13, 1.28, -0.88], leanFwd: 0.2, crouch: 0.12, legLead: 0.85, legTrail: -0.6 },
    { t: 0.46, ease: 'hold' },
    { t: 0.6, handR: [-0.1, 1.24, -0.9], bladeR: [0.04, -0.16, -1], handL: [-0.34, 1.34, 0.3] },
    { t: 1, handR: [0.04, 1.1, -0.5], bladeR: [-0.05, -0.3, -1], edgeR: [0.35, -0.95, 0.2], handL: [-0.3, 1.1, -0.1], hipYaw: 0.35, waistYaw: 0.35, waistPitch: 0.06, leanFwd: 0.05, crouch: 0.1, legLead: 0.3, legTrail: -0.3 },
  ] },
  // Vaulting Volley: sink, over backwards with the knees tucked, and three arrows from the top of the leap.
  { id: 'spirit_horn_3', seconds: 1.15, lead: 'R', marks: loosing(0.57, 0.68, 0.84), shots: [{ t: 0.6, hand: 'R', count: 3, spread: 0.24 }], rig: shoot(0.44, 0.5, 0.6, 0.92, 0.24),
    root: [{ t: 0.14 }, { t: 0.36, rise: 0.75 }, { t: 0.52, flip: 1, rise: 0.8 }, { t: 0.64 }, { t: 0.82, rise: 0 }], keys: [
      { t: 0.14, ease: 'hold', handR: [0.08, 0.88, -0.66], bladeR: [-0.1, -0.2, -0.95], crouch: 0.3, leanFwd: 0.35, waistPitch: 0.15, stride: 1, legLead: 0.25, legTrail: -0.25 },
      { t: 0.3, handR: [0.06, 1.85, -0.46], bladeR: [0, 0.1, -1], crouch: 0, lift: 0.5, leanFwd: -0.15, waistPitch: 0.1, legLead: 1.3, legTrail: 1.1 },
      { t: 0.5, ...ANCHOR, handR: [-0.14, 1.9, -0.78], bladeR: [0, -0.3, -1], lift: 0.6, leanFwd: 0.05, waistPitch: -0.05, legLead: 1.15, legTrail: -0.35 },
      { t: 0.62, ease: 'hold', lift: 0.55 },
      { t: 0.7, handR: [-0.12, 1.66, -0.78], bladeR: [0.02, -0.34, -1], handL: [-0.34, 1.8, 0.38], lift: 0.35, legLead: 0.8, legTrail: -0.5 },
      { t: 0.84, ease: 'hold', handR: [0.04, 0.98, -0.66], bladeR: [0, -0.2, -1], handL: [-0.42, 0.9, 0.05], lift: 0, crouch: 0.24, leanFwd: 0.2, waistPitch: 0.05, waistYaw: 0.4, hipYaw: 0.4, legLead: 0.55, legTrail: -0.5 },
      back(HORN_READY),
    ] },
], {
  // Charged Piercing Draw: wide and low, the string drawn past the ear and held.
  id: 'spirit_horn_heavy', seconds: 1.15, marks: loosing(0.6, 0.76, 0.84, 0.4), shots: [{ t: 0.4 + HEAVY_LANDS, hand: 'R', count: 1, spread: 0 }], rig: shoot(0.5, 0.38, 0.4 + HEAVY_LANDS, 0.94, 0.08), keys: [
    { t: 0.14, handR: [-0.02, 1.3, -0.6], bladeR: [0, 0.2, -1], hipYaw: 0.5, waistYaw: 0.5, stride: 1, legLead: 0.3, legTrail: -0.3 },
    { t: 0.4, ease: 'hold', ...ANCHOR, hipYaw: 0.8, waistYaw: 0.72, waistPitch: -0.16, handR: [-0.17, 1.2, -0.8], bladeR: [0, 0.03, -1], crouch: 0.17, leanFwd: 0, legLead: 0.72, legTrail: -0.62 },
    { t: 0.62, ease: 'hold', handR: [-0.17, 1.2, -0.82], waistPitch: -0.2 },
    { t: 0.7, handR: [-0.14, 1.16, -0.84], bladeR: [0.04, -0.14, -1], handL: [-0.3, 1.32, 0.52], waistPitch: -0.24, leanFwd: -0.06 },
    { t: 0.84, handR: [0.02, 1.08, -0.62], bladeR: [0, -0.3, -1], handL: [-0.44, 1.05, 0.15], hipYaw: 0.5, waistYaw: 0.35, waistPitch: -0.05, leanFwd: 0, crouch: 0.08, legLead: 0.4, legTrail: -0.35 },
    back(HORN_READY),
  ],
});

const SKY_READY: Stance = {
  ...STAND, hipYaw: 0.2, waistYaw: 0, handR: [0.04, 1.18, -0.44], bladeR: [-0.1, -0.1, -1], edgeR: [0.22, -1, 0.1],
  handL: [-0.3, 1.1, -0.1], wristL: [0, 0, 0], stride: 1, legLead: 0.16, legTrail: -0.16,
};

/** The arrow swells on the string as it is held. */
const overcharge = (rig: RigKey[]): RigKey[] => rig.map((k, i) => (i === 1 ? { ...k, load: 1.25 } : i === 2 ? { ...k, load: OVERCHARGE } : k));
/** How much larger the charged lance has grown by the time it leaves. */
export const OVERCHARGE = 1.4;

/** The whole trunk laid back to put the bow at the sky. */
const up = (pitch: number): Vec3 => [0, Math.sin(pitch), -Math.cos(pitch)];
const under = (pitch: number): Vec3 => [0.1, -Math.cos(pitch), -Math.sin(pitch)];

const celestial = (): RangedForm => makeForm('celestial_longbow', SKY_READY, archery('celestial_longbow'), [
  // The grand draw: raised over the head and brought down onto the mark as it opens.
  { id: 'celestial_1', seconds: 0.78, marks: loosing(0.5, 0.64, 0.76), shots: [{ t: 0.52, hand: 'R', count: 1, spread: 0 }], rig: shoot(0.46, 0.42, 0.52, 0.9, 0.16), keys: [
    { t: 0.18, handR: [0, 1.52, -0.64], bladeR: up(0.26), edgeR: under(0.26), hipYaw: 0.5, waistYaw: 0.5, waistPitch: -0.1 },
    { t: 0.42, ease: 'hold', ...ANCHOR, handR: [-0.15, 1.42, -0.77], bladeR: up(0.12), edgeR: [0.12, -1, -0.1], legLead: 0.34, legTrail: -0.34 },
    { t: 0.54, ease: 'hold' },
    { t: 0.64, handR: [-0.13, 1.38, -0.8], bladeR: up(0), edgeR: [0.12, -1, 0], handL: [-0.26, 1.5, 0.46], waistPitch: -0.15 },
    { t: 1, handR: [-0.02, 1.3, -0.52], bladeR: up(0.1), edgeR: [0.15, -1, -0.1], handL: [-0.3, 1.2, -0.1], hipYaw: 0.5, waistYaw: 0.45, waistPitch: 0, legLead: 0.3, legTrail: -0.3 },
  ] },
  // A second, lofted, stepping across.
  { id: 'celestial_2', seconds: 0.68, lead: 'R', marks: loosing(0.44, 0.58, 0.72), shots: [{ t: 0.46, hand: 'R', count: 1, spread: 0 }], rig: shoot(0.46, 0.36, 0.46, 0.9, 0.06), keys: [
    { t: 0.16, handR: [0, 1.42, -0.6], bladeR: up(0.3), edgeR: under(0.3), hipYaw: 0.35, waistYaw: 0.6, legLead: 0.35, legTrail: -0.15 },
    { t: 0.38, ease: 'hold', ...ANCHOR, handR: [-0.14, 1.56, -0.7], bladeR: up(0.42), edgeR: under(0.42), waistPitch: -0.14, leanFwd: -0.1, legLead: 0.55, legTrail: -0.4 },
    { t: 0.48, ease: 'hold' },
    { t: 0.58, handR: [-0.12, 1.54, -0.74], bladeR: up(0.28), edgeR: under(0.28), handL: [-0.28, 1.45, 0.48] },
    { t: 1, handR: [0, 1.28, -0.53], bladeR: up(0.15), edgeR: under(0.15), handL: [-0.3, 1.15, -0.08], hipYaw: 0.5, waistYaw: 0.4, waistPitch: 0, leanFwd: 0, legLead: 0.3, legTrail: -0.3 },
  ] },
  // Arrow Rain: down on the back leg, the bow at the zenith, five at once.
  { id: 'celestial_3', seconds: 1.2, marks: loosing(0.54, 0.68, 0.82), shots: [{ t: 0.56, hand: 'R', count: 5, spread: 0.5 }], rig: shoot(0.48, 0.44, 0.56, 0.92, 0.14), keys: [
    { t: 0.16, handR: [0.02, 1.2, -0.62], bladeR: up(0), edgeR: under(0), crouch: 0.16, leanFwd: 0.12, legLead: 0.45, legTrail: -0.4 },
    { t: 0.42, ease: 'hold', hipYaw: 0.75, waistYaw: 0.62, waistPitch: -0.2, waistRoll: 0, leanFwd: -0.34, crouch: 0.14, handR: [-0.15, 1.72, -0.36], bladeR: up(1.05), edgeR: under(1.05), legLead: 0.8, legTrail: -0.4 },
    { t: 0.58, ease: 'hold', leanFwd: -0.38 },
    { t: 0.68, handR: [-0.13, 1.74, -0.36], bladeR: up(0.95), edgeR: under(0.95), handL: [-0.34, 1.0, 0.56], leanFwd: -0.32 },
    { t: 0.84, handR: [0.02, 1.4, -0.52], bladeR: up(0.35), edgeR: under(0.35), handL: [-0.42, 1.05, 0.14], hipYaw: 0.5, waistYaw: 0.4, waistPitch: -0.05, leanFwd: -0.05, crouch: 0.05, legLead: 0.4, legTrail: -0.25 },
    back(SKY_READY),
  ] },
], {
  // Overcharged Spirit Lance: drawn as far as the arms go, weight on the back foot; the loose throws the body open.
  id: 'celestial_heavy', seconds: 1.35, marks: loosing(0.61, 0.78, 0.86, 0.42), shots: [{ t: 0.42 + HEAVY_LANDS, hand: 'R', count: 1, spread: 0 }], rig: overcharge(shoot(0.52, 0.4, 0.42 + HEAVY_LANDS, 0.95, 0.12)), keys: [
    { t: 0.16, handR: [0, 1.46, -0.66], bladeR: up(0.2), edgeR: under(0.2), hipYaw: 0.5, waistYaw: 0.55, legLead: 0.35, legTrail: -0.35 },
    { t: 0.42, ease: 'hold', ...ANCHOR, hipYaw: 0.82, waistYaw: 0.74, waistPitch: -0.18, handR: [-0.18, 1.26, -0.79], bladeR: up(0.02), edgeR: [0.1, -1, 0], crouch: 0.13, leanFwd: -0.05, legLead: 0.72, legTrail: -0.5 },
    { t: 0.65, ease: 'hold', waistPitch: -0.22, handR: [-0.18, 1.26, -0.8] },
    { t: 0.72, handR: [-0.1, 1.3, -0.74], bladeR: up(0.22), edgeR: under(0.22), handL: [-0.24, 1.3, 0.62], waistPitch: -0.3, leanFwd: -0.16, legLead: 0.85, legTrail: -0.42 },
    { t: 0.86, handR: [0.02, 1.24, -0.6], bladeR: up(0.05), edgeR: under(0.05), handL: [-0.44, 1.05, 0.16], hipYaw: 0.5, waistYaw: 0.4, waistPitch: -0.05, leanFwd: -0.02, crouch: 0.04, legLead: 0.4, legTrail: -0.3 },
    back(SKY_READY),
  ],
});

// ============================================================================ repeating crossbow

const CRANKING: Hold = {
  at: (s) => {
    const a = CRANK.forward + (CRANK.back - CRANK.forward) * s.crank;
    return [0, CRANK.at[1] - CRANK.arm * Math.sin(a), CRANK.at[2] + CRANK.arm * Math.cos(a)];
  },
  offHand: 'grip', offAlong: CRANK.at[1] - CRANK.arm * Math.sin(CRANK.forward),
};

/** Butt against the ribs, muzzle level, the left hand on the crank. */
const BRACE: Stance = {
  ...STAND, hipYaw: -0.2, waistYaw: -0.38, waistPitch: 0.14, handR: [0.2, 0.95, -0.3], bladeR: [-0.05, 0, -1], edgeR: [0.06, -1, 0], wristL: [0, 0, 0],
  stride: 1, legLead: 0.28, legTrail: -0.28, crouch: 0.03,
};

/**
 * `n` turns of the crank between `from` and `to`. The string is caught forward, hauled back with the
 * box and let go at the end of the pull; each shot knocks the weapon up and back. `turn` walks the
 * burst across the front.
 */
function burst(n: number, from: number, to: number, hand: Vec3, turn: readonly [number, number], kick = 1): { rig: RigKey[]; keys: KeySpec[]; times: number[] } {
  const step = (to - from) / n, rig: RigKey[] = [{ t: from }], keys: KeySpec[] = [], times: number[] = [];
  for (let i = 0; i < n; i++) {
    const t0 = from + step * i, at = t0 + step * 0.62, yaw = turn[0] + ((turn[1] - turn[0]) * (i + 0.5)) / n;
    const aim: Vec3 = [-Math.sin(yaw) - 0.05, 0, -Math.cos(yaw)];
    rig.push({ t: t0 + step * 0.2, crank: 0, load: 1 }, { t: at, crank: 1, draw: 0.2 }, { t: at + step * 0.08, draw: 0, load: 0 }, { t: t0 + step, crank: 0.15 });
    keys.push(
      { t: at - step * 0.1, handR: hand, bladeR: aim, waistYaw: -0.4 + yaw * 0.5, waistPitch: 0.16 },
      { t: at + step * 0.16, handR: [hand[0], hand[1] + 0.035 * kick, hand[2] + 0.07 * kick], bladeR: [aim[0], 0.13 * kick, aim[2]], waistPitch: 0.14 - 0.1 * kick },
    );
    times.push(at);
  }
  return { rig, keys, times };
}

const volley = (id: string, seconds: number, b: ReturnType<typeof burst>, recover: number, before: KeySpec[], after: KeySpec[]): RangedSpec => ({
  id, seconds, marks: loosing(b.times[0] - 0.03, b.times[b.times.length - 1] + 0.05, recover),
  shots: b.times.map((t) => ({ t, hand: 'R', count: 1, spread: 0 })),
  rig: [...b.rig, { t: Math.min(0.96, recover + 0.1), crank: 0, load: 1 }], keys: [...before, ...b.keys, ...after],
});

const zhuge = (): RangedForm => {
  const first = burst(2, 0.06, 0.72, [0.2, 0.96, -0.32], [0, 0]);
  const second = burst(2, 0.14, 0.76, [0.2, 0.97, -0.33], [0.06, -0.06]);
  const third = burst(4, 0.16, 0.8, [0.19, 0.86, -0.35], [0.2, -0.26], 1.25);
  const out: Stance = { ...BRACE, handR: [0.2, 0.96, -0.32], waistPitch: 0.14 };
  return makeForm('zhuge_repeating_crossbow', BRACE, CRANKING, [
    volley('zhuge_1', 0.56, first, 0.8, [], [back(out)]),
    // The second burst is walked in behind a step.
    { ...volley('zhuge_2', 0.6, second, 0.84, [{ t: 0.1, handR: [0.2, 0.96, -0.32], legLead: 0.1, legTrail: -0.1 }], [{ ...back(out), legLead: 0.4, legTrail: -0.4, crouch: 0.06 }]), lead: 'L' },
    // The sweep: four turns of the crank from left to right, sunk into a horse stance.
    (() => {
      const v = volley('zhuge_3', 1.05, third, 0.86, [{ t: 0.12, handR: [0.19, 0.86, -0.35], bladeR: [-0.2, 0.02, -0.95], crouch: 0.14, legLead: 0.55, legTrail: -0.5, hipYaw: -0.2, waistYaw: -0.3 }], [back(BRACE)]);
      return v;
    })(),
  ], {
    // Kneeling shot: down on the rear knee, one slow haul of the crank, one heavy bolt.
    id: 'zhuge_heavy', seconds: 1.2, marks: loosing(0.6, 0.72, 0.84, 0.4), shots: [{ t: 0.4 + HEAVY_LANDS, hand: 'R', count: 1, spread: 0 }],
    rig: [{ t: 0.14 }, { t: 0.38, crank: 0.92, draw: 0.19 }, { t: 0.56 }, { t: 0.4 + HEAVY_LANDS, crank: 1, draw: 0.2 }, { t: 0.645, draw: 0, load: 0 }, { t: 0.72 }, { t: 0.9, crank: 0 }, { t: 0.97, load: 1 }], keys: [
      { t: 0.18, crouch: 0.24, leanFwd: 0.14, handR: [0.19, 0.77, -0.44], bladeR: [-0.04, 0.05, -1], legLead: 0.75, legTrail: -0.6, hipYaw: -0.2, waistYaw: -0.38 },
      { t: 0.4, ease: 'hold', crouch: 0.4, leanFwd: 0.12, waistPitch: 0.1, handR: [0.18, 0.66, -0.49], bladeR: [-0.03, 0.02, -1], legLead: 1.25, legTrail: -0.98, hipYaw: -0.2, waistYaw: -0.4 },
      { t: 0.63, ease: 'hold' },
      { t: 0.69, handR: [0.18, 0.65, -0.44], bladeR: [-0.03, 0.22, -0.97], leanFwd: 0.04, waistPitch: 0 },
      { t: 0.82, handR: [0.18, 0.7, -0.46], bladeR: [-0.04, 0.02, -1], leanFwd: 0.1, waistPitch: 0.12, crouch: 0.3, legLead: 0.95, legTrail: -0.78 },
      back(BRACE),
    ],
  });
};

// ============================================================================ throwing knives

/** Crossed guard: one fan at the chin, the other low by the hip, weight on the back foot. */
const ASSASSIN: Stance = {
  ...STAND, hipYaw: 0.35, waistYaw: 0.15, waistPitch: 0.06, crouch: 0.07, stride: 1, legLead: 0.35, legTrail: -0.38,
  handR: [0.2, 1.34, -0.36], bladeR: [-0.35, 0.8, -0.5], edgeR: [-0.7, 0, -0.7],
  handL: [-0.34, 1.02, -0.26], bladeL: [-0.25, -0.15, -0.95], edgeL: [0.3, -0.9, 0.1],
};
/** Knives let go one at a time, hand about, from `from` every `gap`: thrown from a spin, they go out as a ring. */
function ring(from: number, gap: number): Pick<RangedSpec, 'shots' | 'rig'> {
  const shots = Array.from({ length: 6 }, (_, i) => ({ t: from + gap * i, hand: i % 2 ? 'L' as const : 'R' as const, count: 1, spread: 0 }));
  const rig = shots.flatMap((s, i): RigKey[] => {
    const left = 1 - (Math.floor(i / 2) + 1) / 3;
    return [{ t: s.t }, { t: s.t + 0.01, ...(s.hand === 'L' ? { loadL: left } : { load: left }) }];
  });
  return { shots, rig: [...rig, { t: 0.86 }, { t: 0.97, load: 1, loadL: 1 }] };
}
const PAIR: Hold = { at: null, offHand: 'free', offAlong: null };

const feidao = (): RangedForm => makeForm('jade_throwing_knives', ASSASSIN, PAIR, [
  // Right: cocked behind the ear, whipped over the front foot.
  { id: 'feidao_1', seconds: 0.46, marks: loosing(0.38, 0.6, 0.68), shots: [{ t: 0.42, hand: 'R', count: 3, spread: 0.3 }], rig: [{ t: 0.42 }, { t: 0.43, load: 0 }, { t: 0.84 }, { t: 0.98, load: 1 }], keys: [
    { t: 0.2, handR: [0.44, 1.56, 0.14], bladeR: [0.15, 0.75, 0.65], edgeR: [0, 0.65, -0.75], handL: [-0.24, 1.3, -0.44], bladeL: [0.1, 0.2, -0.97], waistYaw: -0.6, hipYaw: -0.05, waistPitch: -0.08 },
    { t: 0.42, handR: [0.12, 1.42, -0.74], bladeR: [-0.05, 0.02, -1], edgeR: [-0.3, -0.95, 0], handL: [-0.36, 1.12, -0.06], bladeL: [-0.3, -0.2, -0.93], waistYaw: 0.55, hipYaw: 0.3, waistPitch: 0.12, leanFwd: 0.14, legLead: 0.6, legTrail: -0.5 },
    { t: 0.6, ease: 'hold', handR: [-0.1, 1.12, -0.6], bladeR: [-0.5, -0.4, -0.77], waistYaw: 0.75 },
    { t: 1, handR: [0.06, 1.14, -0.48], bladeR: [-0.5, 0.1, -0.86], edgeR: [-0.3, -0.9, 0], handL: [-0.42, 1.2, -0.02], bladeL: [-0.45, 0.3, -0.84], edgeL: [0.3, -0.9, 0], waistYaw: 0.6, leanFwd: 0.06, legLead: 0.4, legTrail: -0.4 },
  ] },
  // Left: out of the turn the first one left, flat across the chest and past it.
  { id: 'feidao_2', seconds: 0.44, lead: 'R', marks: loosing(0.36, 0.58, 0.66), shots: [{ t: 0.4, hand: 'L', count: 3, spread: 0.3 }], rig: [{ t: 0.4 }, { t: 0.41, loadL: 0 }, { t: 0.84 }, { t: 0.98, loadL: 1 }], keys: [
    { t: 0.18, handL: [-0.52, 1.36, 0.2], bladeL: [-0.75, 0.45, 0.45], edgeL: [0.5, 0, 0.6], waistYaw: 0.85, hipYaw: 0.35, leanFwd: 0, legLead: 0.1, legTrail: -0.1 },
    { t: 0.4, handL: [-0.1, 1.36, -0.74], bladeL: [0.04, 0, -1], edgeL: [1, 0, 0], handR: [0.34, 1.14, -0.12], bladeR: [0.1, 0.2, -0.97], waistYaw: -0.5, hipYaw: -0.25, waistPitch: 0.1, leanFwd: 0.14, legLead: 0.65, legTrail: -0.5 },
    { t: 0.58, ease: 'hold', handL: [0.16, 1.26, -0.56], bladeL: [0.7, 0, -0.7], edgeL: [0.7, 0, 0.7], waistYaw: -0.8 },
    { t: 1, handR: [0.4, 1.24, -0.1], bladeR: [0.35, 0.5, -0.8], edgeR: [-0.5, -0.5, -0.5], handL: [0.02, 1.16, -0.48], bladeL: [0.5, 0.1, -0.86], waistYaw: -0.6, waistPitch: 0.06, leanFwd: 0.04, crouch: 0.1, legLead: 0.35, legTrail: -0.35 },
  ] },
  // Fan of Knives: wound to the left, then right round on the ball of the foot with both arms out.
  { id: 'feidao_3', seconds: 1.0, marks: loosing(0.3, 0.68, 0.8), ...ring(0.36, 0.06),
    root: [{ t: 0.16 }, { t: 0.7, spin: -1 }], keys: [
      { t: 0.18, handR: [0.02, 1.2, -0.42], bladeR: [-0.85, 0.3, -0.4], edgeR: [-0.4, 0, 0.9], handL: [-0.02, 1.34, -0.4], bladeL: [0.85, 0.3, -0.4], edgeL: [0.4, 0, 0.9], waistYaw: 0.5, hipYaw: 0.3, crouch: 0.2, leanFwd: 0.08, legLead: 0.35, legTrail: -0.35 },
      { t: 0.34, handR: [0.72, 1.44, -0.12], bladeR: [0.97, 0.05, -0.2], edgeR: [0.2, 0, 0.95], handL: [-0.72, 1.44, -0.12], bladeL: [-0.97, 0.05, -0.2], edgeL: [-0.2, 0, 0.95], waistYaw: 0, hipYaw: 0, crouch: 0.02, lift: 0.1, leanFwd: 0, waistPitch: 0, legLead: 0.35, legTrail: -0.5 },
      { t: 0.66, ease: 'hold', handR: [0.74, 1.36, -0.06], handL: [-0.74, 1.36, -0.06], lift: 0.05 },
      { t: 0.78, ease: 'hold', handR: [0.66, 1.22, -0.2], bladeR: [0.8, -0.1, -0.55], edgeR: [0.55, 0, 0.8], handL: [-0.6, 1.12, -0.18], bladeL: [-0.85, -0.1, -0.5], waistYaw: -0.35, hipYaw: -0.2, lift: 0, crouch: 0.2, leanFwd: 0.14, legLead: 0.6, legTrail: -0.55 },
      back(ASSASSIN),
    ] },
], {
  // Leaping Downward Volley: up with both fans behind the head, and everything thrown at the ground ahead.
  id: 'feidao_heavy', seconds: 1.05, marks: loosing(0.5, 0.66, 0.8, 0.32), shots: [{ t: 0.32 + HEAVY_LANDS, hand: 'R', count: 3, spread: 0.36 }, { t: 0.32 + HEAVY_LANDS, hand: 'L', count: 3, spread: 0.36 }],
  rig: [{ t: 0.32 + HEAVY_LANDS }, { t: 0.55, load: 0, loadL: 0 }, { t: 0.86 }, { t: 0.97, load: 1, loadL: 1 }],
  root: [{ t: 0.14 }, { t: 0.32, rise: 0.35 }, { t: 0.44, rise: 0.6 }, { t: 0.56, rise: 0.55 }, { t: 0.76, rise: 0 }], keys: [
    { t: 0.12, crouch: 0.3, leanFwd: 0.3, hipYaw: 0, waistYaw: 0, handR: [0.42, 0.72, -0.1], bladeR: [0.25, -0.3, -0.9], edgeR: [0, -0.9, 0.3], handL: [-0.42, 0.72, -0.1], bladeL: [-0.25, -0.3, -0.9], edgeL: [0, -0.9, 0.3], legLead: 0.3, legTrail: -0.3 },
    { t: 0.32, ease: 'hold', crouch: 0, lift: 0.6, leanFwd: -0.2, waistPitch: -0.2, handR: [0.36, 2.36, 0.12], bladeR: [0.2, 0.75, 0.6], edgeR: [0, 0.6, -0.75], handL: [-0.36, 2.36, 0.12], bladeL: [-0.2, 0.75, 0.6], edgeL: [0, 0.6, -0.75], legLead: 1.2, legTrail: -0.5 },
    { t: 0.4, lift: 0.66, handR: [0.34, 2.44, 0.1], handL: [-0.34, 2.44, 0.1] },
    { t: 0.55, handR: [0.2, 1.7, -0.72], bladeR: [0.06, -0.55, -0.83], edgeR: [0, -0.83, 0.55], handL: [-0.2, 1.7, -0.72], bladeL: [-0.06, -0.55, -0.83], edgeL: [0, -0.83, 0.55], leanFwd: 0.34, waistPitch: 0.28, lift: 0.5, legLead: 0.5, legTrail: -0.9 },
    { t: 0.64, ease: 'hold', handR: [0.3, 1.2, -0.66], bladeR: [0.15, -0.8, -0.6], handL: [-0.3, 1.2, -0.66], bladeL: [-0.15, -0.85, -0.5], lift: 0.3 },
    { t: 0.78, ease: 'hold', lift: 0, crouch: 0.28, leanFwd: 0.28, waistPitch: 0.15, handR: [0.48, 0.78, -0.4], bladeR: [0.5, -0.2, -0.8], handL: [-0.48, 0.78, -0.4], bladeL: [-0.5, -0.2, -0.8], legLead: 0.6, legTrail: -0.6 },
    back(ASSASSIN),
  ],
});

export const RANGED_FORMS: Readonly<Record<SignatureRangedId, RangedForm>> = {
  spirit_horn_bow: spiritHorn(), zhuge_repeating_crossbow: zhuge(), jade_throwing_knives: feidao(), celestial_longbow: celestial(),
};
export const formOf = (id: SignatureRangedId): RangedForm => RANGED_FORMS[id];
