/**
 * The four forms: a carry stance, a three-hit combo whose last hit is the finisher, and a Heavy.
 * Hands, blade and edge directions are in the figure's frame (feet at the origin, facing -Z, +X its
 * right, shoulders at y 1.38). Timings follow `strikeTiming.ts`: a light hit lands on the click, a
 * Heavy is let go from its coil at t = 0.16 and lands 0.12 s later.
 */
import { STAND, type Stance } from '../../combat/anim/bake';
import type { Carry, Marks } from '../../combat/anim';
import { back, carry, chain, solo, turned, type Hold, type SpecialKey, type SpecialMove } from './bake';
import type { SpecialId } from './schema';

export interface SpecialForm {
  /** How it is held between moves, for `PlayerAvatar.carry`. */
  carry: Carry;
  /** Hit one, hit two, finisher. */
  light: readonly [SpecialMove, SpecialMove, SpecialMove];
  heavy: SpecialMove;
  /** Seconds between light hits the moves were drawn for (as `ClassStats.cadence`). */
  cadence: number;
  /** Blows the Heavy lands, `MULTI_HIT_GAP` apart. */
  heavyHits: number;
}

const LIGHT = (strikeClose: number, recover: number): Marks => ({ anticipate: 0, strikeOpen: 0, strikeClose, recover });
const HEAVY: Marks = { anticipate: 0.16, strikeOpen: 0.2, strikeClose: 0.55, recover: 0.66 };
const three = (m: SpecialMove[]): [SpecialMove, SpecialMove, SpecialMove] => [m[0], m[1], m[2]];

// ============================================================================ iron war fan

/** The open fan stands before the chest, its picture to the opponent; the other hand rests behind the back. */
const FAN: Stance = {
  ...STAND, handR: [0.3, 1.1, -0.36], bladeR: [-0.22, 0.93, -0.3], edgeR: [-0.95, -0.22, 0.1],
  handL: [-0.2, 1.0, 0.24], wristL: [-0.6, 0, 0], poleL: [-1, -0.3, 0.2],
};

const fanForm: SpecialForm = {
  cadence: 0.32, heavyHits: 1,
  carry: carry('iron_war_fan', FAN, true),
  light: three(chain(FAN, [
    // Fan-cut: lifted past the ear and let fall across the body, the far hand opening behind it.
    { id: 'war_fan_1', marks: LIGHT(0.6, 0.66), keys: [
      turned(-0.6, { t: 0.16, handR: [0.44, 1.56, -0.04], bladeR: [0.35, 0.9, 0.25], edgeR: [-0.5, 0.2, -0.85], handL: [-0.2, 1.2, -0.36], poleL: null }),
      turned(0.1, { t: 0.38, handR: [0.16, 1.3, -0.52], bladeR: [-0.15, 0.25, -0.95], edgeR: [-0.7, -0.7, -0.1], handL: [-0.4, 1.2, -0.2] }),
      turned(0.75, { t: 0.58, ease: 'hold', handR: [0.1, 1.05, -0.37], bladeR: [-0.62, -0.4, -0.66], edgeR: [-0.55, -0.45, 0.7], handL: [-0.6, 1.3, 0.16], leanFwd: 0.1 }),
    ] },
    // Wrist flick: the arm hardly moves, the fan snaps over and out to the right, flat and rising.
    { id: 'war_fan_2', marks: LIGHT(0.54, 0.62), keys: [
      turned(0.35, { t: 0.2, handR: [0.06, 1.16, -0.48], bladeR: [-0.9, 0.1, -0.4], edgeR: [0.35, 0.3, -0.88], handL: [-0.5, 1.2, 0] }),
      turned(-0.55, { t: 0.46, ease: 'hold', handR: [0.5, 1.42, -0.3], bladeR: [0.72, 0.62, -0.32], edgeR: [0.45, -0.75, 0.45], handL: [-0.3, 1.16, -0.34], leanFwd: 0 }),
    ] },
    // Cyclone: gathered low, then one whole turn on the ball of the foot with the fan at arm's length.
    { id: 'war_fan_3', marks: LIGHT(0.72, 0.8), keys: [
      turned(-0.5, { t: 0.14, crouch: 0.18, handR: [0.5, 1.12, -0.14], bladeR: [0.9, 0.05, -0.43], edgeR: [-0.43, 0, -0.9], handL: [-0.1, 1.05, -0.42], stride: 1, legLead: 0.3, legTrail: -0.2, turn: 0 }),
      turned(-0.1, { t: 0.34, crouch: 0, lift: 0.16, handR: [0.82, 1.42, -0.18], bladeR: [0.97, 0.12, -0.2], edgeR: [-0.2, 0, -0.97], handL: [-0.8, 1.5, 0], legLead: 0.9, legTrail: -0.15, turn: 0.42 }),
      turned(0.2, { t: 0.56, lift: 0.1, handR: [0.78, 1.3, -0.26], bladeR: [0.9, 0.05, -0.42], edgeR: [-0.42, 0, -0.9], handL: [-0.78, 1.42, 0.1], legLead: 0.6, legTrail: -0.3, turn: 0.86 }),
      turned(0.7, { t: 0.72, ease: 'hold', lift: 0, crouch: 0.2, leanFwd: 0.12, handR: [0.3, 1.1, -0.5], bladeR: [-0.25, 0.05, -0.97], edgeR: [-0.97, -0.1, 0.25], handL: [-0.66, 1.4, 0.24], legLead: 0.5, legTrail: -0.5, turn: 1 }),
      back(FAN),
    ] },
  ])),
  // Gale Palm Thrust: drawn to the hip, then the open face of the fan is pushed down the line with a palm behind it.
  heavy: solo(FAN, { id: 'war_fan_heavy', lead: 'R', marks: HEAVY, keys: [
    turned(-0.9, { t: 0.16, ease: 'hold', handR: [0.36, 1.0, -0.02], bladeR: [0.1, 0.95, 0.28], edgeR: [-1, 0.1, 0], handL: [-0.1, 1.26, -0.5], wristL: [0.9, 0, 0], poleL: null, crouch: 0.2, stride: 1, legLead: -0.25, legTrail: 0.3 }),
    { t: 0.34, hipYaw: 0.3, waistYaw: 0.35, handR: [0.14, 1.28, -0.86], bladeR: [0, 0.97, -0.24], edgeR: [-1, 0, 0], handL: [-0.1, 1.16, -0.52], leanFwd: 0.34, crouch: 0.16, legLead: 0.95, legTrail: -0.65 },
    { t: 0.54, ease: 'hold' },
    { t: 0.8, hipYaw: 0.1, waistYaw: 0.1, handR: [0.26, 1.16, -0.5], bladeR: [-0.1, 0.97, -0.24], handL: [-0.3, 1.06, -0.2], leanFwd: 0.1, crouch: 0.05, legLead: 0.3, legTrail: -0.2 },
    back(FAN),
  ] }),
};

// ============================================================================ tiger hook swords

/** Claws out: the right hook high and back, the left low and forward. */
const HOOKS: Stance = {
  ...STAND, hipYaw: -0.15, waistYaw: -0.2,
  handR: [0.34, 1.32, -0.24], bladeR: [-0.14, 0.72, -0.68], edgeR: [-0.1, -0.68, -0.72],
  handL: [-0.22, 1.08, -0.46], bladeL: [0.12, 0.4, -0.9], edgeL: [0.1, -0.9, -0.4],
};

const hookForm: SpecialForm = {
  cadence: 0.3, heavyHits: 1,
  carry: carry('twin_hook_swords', HOOKS, true),
  light: three(chain(HOOKS, [
    // Cross-hooks: the right rakes down across, and the left answers over the top of it.
    { id: 'tiger_hooks_1', marks: LIGHT(0.7, 0.76), keys: [
      turned(-0.5, { t: 0.12, handR: [0.48, 1.56, -0.06], bladeR: [0.3, 0.85, 0.42], edgeR: [-0.5, 0.3, -0.8], handL: [-0.26, 1.12, -0.34], bladeL: [-0.1, 0.5, -0.86], edgeL: [0, -0.86, -0.5] }),
      turned(0.55, { t: 0.36, handR: [0.08, 1.1, -0.43], bladeR: [-0.25, -0.25, -0.93], edgeR: [-0.95, -0.25, 0], handL: [-0.46, 1.52, -0.14], bladeL: [-0.35, 0.85, 0.35], edgeL: [0.5, 0.25, -0.82] }),
      turned(-0.6, { t: 0.68, ease: 'hold', handR: [0.5, 1.02, -0.12], bladeR: [0.3, -0.2, -0.93], edgeR: [0.1, -0.95, 0.2], handL: [-0.08, 1.16, -0.45], bladeL: [0.2, -0.1, -0.97], edgeL: [0.95, -0.3, 0], leanFwd: 0.1 }),
    ] },
    // Ankle sweep: down on one leg, both hooks skimming the ground from right to left.
    { id: 'tiger_hooks_2', marks: LIGHT(0.66, 0.74), keys: [
      turned(-1.1, { t: 0.2, crouch: 0.36, leanFwd: 0.2, handR: [0.36, 0.72, -0.28], bladeR: [0.25, -0.3, -0.92], edgeR: [-0.95, -0.1, -0.25], handL: [-0.1, 0.74, -0.38], bladeL: [0.2, -0.28, -0.93], edgeL: [-0.95, -0.1, -0.2], stride: 1, legLead: 0.2, legTrail: -0.3 }),
      turned(0, { t: 0.42, crouch: 0.4, leanFwd: 0.26, handR: [0.24, 0.66, -0.44], bladeR: [0.1, -0.24, -0.96], edgeR: [-1, 0, -0.1], handL: [-0.16, 0.66, -0.44], bladeL: [0, -0.24, -0.97], edgeL: [-1, 0, 0], legLead: 0.6, legTrail: -0.5 }),
      turned(1.05, { t: 0.64, ease: 'hold', handR: [0.14, 0.72, -0.46], bladeR: [-0.12, -0.28, -0.95], edgeR: [-0.97, 0, 0.12], handL: [-0.3, 0.72, -0.32], bladeL: [-0.25, -0.28, -0.92], edgeL: [-0.95, 0, 0.25], legLead: 0.75, legTrail: -0.55 }),
    ] },
    // Rising Tiger: sprung out of the crouch, both hooks torn up the line together and the feet after them.
    { id: 'tiger_hooks_3', lead: 'R', marks: LIGHT(0.62, 0.74), keys: [
      { t: 0.14, hipYaw: 0, waistYaw: 0, crouch: 0.4, leanFwd: 0.3, handR: [0.28, 0.7, -0.3], bladeR: [0.05, -0.18, -0.98], edgeR: [0, 0.98, -0.18], handL: [-0.28, 0.7, -0.3], bladeL: [-0.05, -0.18, -0.98], edgeL: [0, 0.98, -0.18], legLead: 0.5, legTrail: -0.45 },
      { t: 0.3, crouch: 0.1, lift: 0.1, leanFwd: 0.05, handR: [0.24, 1.27, -0.56], bladeR: [0.02, 0.45, -0.89], edgeR: [0, 0.89, 0.45], handL: [-0.24, 1.27, -0.56], bladeL: [-0.02, 0.45, -0.89], edgeL: [0, 0.89, 0.45], legLead: 0.9, legTrail: -0.3 },
      { t: 0.48, ease: 'hold', crouch: 0, lift: 0.5, leanFwd: -0.2, handR: [0.32, 2.2, -0.12], bladeR: [0.22, 0.95, 0.15], edgeR: [0, -0.15, 0.95], handL: [-0.32, 2.2, -0.12], bladeL: [-0.22, 0.95, 0.15], edgeL: [0, -0.15, 0.95], legLead: 1.25, legTrail: -0.4 },
      { t: 0.6, lift: 0.42 },
      { t: 0.8, lift: 0, crouch: 0.16, leanFwd: 0.1, handR: [0.38, 1.36, -0.34], bladeR: [0, 0.7, -0.71], edgeR: [0, -0.71, -0.7], handL: [-0.32, 1.2, -0.4], bladeL: [0, 0.5, -0.86], edgeL: [0, -0.86, -0.5], legLead: 0.4, legTrail: -0.35 },
      back(HOOKS),
    ] },
  ])),
  // Scissor Hook Lunge: thrown wide open, then the long step, and the two hooks close on what is between them.
  heavy: solo(HOOKS, { id: 'tiger_hooks_heavy', lead: 'R', marks: HEAVY, keys: [
    { t: 0.16, ease: 'hold', hipYaw: 0, waistYaw: 0, handR: [0.66, 1.42, 0.02], bladeR: [0.8, 0.3, -0.52], edgeR: [-0.52, 0, -0.85], handL: [-0.66, 1.42, 0.02], bladeL: [-0.8, 0.3, -0.52], edgeL: [0.52, 0, -0.85], crouch: 0.2, leanFwd: -0.05, stride: 1, legLead: -0.25, legTrail: 0.3 },
    { t: 0.27, handR: [0.46, 1.24, -0.66], bladeR: [0.3, 0.05, -0.95], edgeR: [-0.95, 0, -0.3], handL: [-0.46, 1.3, -0.66], bladeL: [-0.3, 0.05, -0.95], edgeL: [0.95, 0, -0.3], leanFwd: 0.3, crouch: 0.14, legLead: 0.7, legTrail: -0.45 },
    { t: 0.38, ease: 'hold', handR: [0.24, 0.92, -0.66], bladeR: [-0.32, 0.06, -0.95], edgeR: [-0.95, 0, 0.32], handL: [-0.24, 1.12, -0.7], bladeL: [0.32, -0.02, -0.95], edgeL: [0.95, 0, 0.32], leanFwd: 0.36, crouch: 0.18, legLead: 1.0, legTrail: -0.7 },
    { t: 0.54, ease: 'hold' },
    { t: 0.8, handR: [0.34, 1.2, -0.42], bladeR: [0, 0.4, -0.92], edgeR: [0, -0.92, -0.4], handL: [-0.26, 1.12, -0.5], bladeL: [0, 0.3, -0.95], edgeL: [0, -0.95, -0.3], leanFwd: 0.12, crouch: 0.06, legLead: 0.3, legTrail: -0.2 },
    back(HOOKS),
  ] }),
};

// ============================================================================ kwan dao

/** The right hand drives from the rear, the left guides ahead of it. */
const POLE: Hold = { offAlong: 0.58, offSlide: [-0.3, 0.25] };
const KWAN: Stance = { ...STAND, hipYaw: -0.2, waistYaw: -0.3, handR: [0.26, 1.02, -0.02], bladeR: [-0.42, 0.52, -0.74], edgeR: [0, -0.82, -0.57] };
/** The pole held level at the hip while the body carries it round. */
const LEVEL = { handR: [0.3, 1.09, -0.12], bladeR: [-0.74, 0, -0.67], edgeR: [-0.67, 0, 0.74] } as const;
const level = (): Pick<Stance, 'handR' | 'bladeR' | 'edgeR'> => ({ handR: [...LEVEL.handR], bladeR: [...LEVEL.bladeR], edgeR: [...LEVEL.edgeR] });

const kwanForm: SpecialForm = {
  cadence: 0.46, heavyHits: 1,
  carry: carry('dragon_kwan_dao', KWAN, true, POLE),
  light: three(chain(KWAN, [
    // Reaping arc: both hands hold the pole still and the whole trunk swings it, right to left.
    { id: 'kwan_dao_1', marks: LIGHT(0.64, 0.72), keys: [
      turned(-1.25, { ...level(), t: 0.2, crouch: 0.08, stride: 1, legLead: -0.1, legTrail: 0.2 }),
      turned(0.1, { ...level(), t: 0.42, crouch: 0.12, leanFwd: 0.08, legLead: 0.3, legTrail: -0.2 }),
      turned(1.15, { ...level(), t: 0.62, ease: 'hold', crouch: 0.14, leanFwd: 0.12, legLead: 0.55, legTrail: -0.4 }),
    ] },
    // Butt-end jab: the blade goes back over the left shoulder and the steel butt is driven out in front.
    { id: 'kwan_dao_2', lead: 'R', marks: LIGHT(0.56, 0.66), keys: [
      { t: 0.24, hipYaw: 0.25, waistYaw: 0.5, crouch: 0.06, leanFwd: 0, handR: [0.12, 1.18, -0.3], bladeR: [-0.72, 0.5, 0.48], edgeR: [0, 0.69, -0.72], legLead: -0.1, legTrail: 0.15 },
      { t: 0.46, ease: 'hold', hipYaw: 0.45, waistYaw: 0.75, crouch: 0.1, leanFwd: 0.24, handR: [0.06, 1.15, -0.6], bladeR: [-0.58, 0.36, 0.73], edgeR: [0, 0.94, -0.33], legLead: 0.7, legTrail: -0.45 },
    ] },
    // Spinning Dragon Cleave: one whole turn with the blade out level, climbing, then straight down in front.
    { id: 'kwan_dao_3', lead: 'R', marks: LIGHT(0.76, 0.84), keys: [
      turned(-0.4, { ...level(), t: 0.18, crouch: 0.1, leanFwd: 0, legLead: 0.2, legTrail: -0.2, turn: 0.12 }),
      turned(-0.3, { t: 0.36, crouch: 0, lift: 0.12, handR: [0.26, 1.26, -0.06], bladeR: [-0.5, 0.3, -0.81], edgeR: [-0.81, 0, 0.5], legLead: 0.7, legTrail: -0.3, turn: 0.56 }),
      { t: 0.52, hipYaw: 0, waistYaw: -0.1, lift: 0.34, leanFwd: -0.1, handR: [0.24, 1.72, -0.36], bladeR: [-0.45, 0.85, 0.25], edgeR: [0, 0.28, -0.96], legLead: 0.9, legTrail: 0.1, turn: 0.95 },
      { t: 0.68, ease: 'hold', waistYaw: -0.55, lift: 0, crouch: 0.2, leanFwd: 0.3, handR: [0.18, 0.94, -0.18], bladeR: [-0.12, -0.28, -0.95], edgeR: [0, -0.95, 0.3], legLead: 0.8, legTrail: -0.55, turn: 1 },
      back(KWAN),
    ] },
  ], POLE)),
  // Sky-Vault Slam: sunk behind the pole, up past head height with the knees tucked, and down behind the blade.
  heavy: solo(KWAN, { id: 'kwan_dao_heavy', lead: 'R', marks: HEAVY, keys: [
    { t: 0.16, ease: 'hold', hipYaw: -0.2, waistYaw: -0.35, crouch: 0.36, leanFwd: 0.2, handR: [0.3, 0.78, -0.12], bladeR: [-0.45, 0.5, -0.74], edgeR: [0, -0.83, -0.56], stride: 1, legLead: 0.35, legTrail: -0.35 },
    { t: 0.28, hipYaw: 0, waistYaw: 0, crouch: 0, lift: 0.7, leanFwd: -0.2, handR: [0.22, 2.1, -0.3], bladeR: [-0.4, 0.84, 0.36], edgeR: [0, 0.4, -0.92], legLead: 1.3, legTrail: 0.5 },
    { t: 0.38, ease: 'hold', waistYaw: -0.55, lift: 0, crouch: 0.3, leanFwd: 0.36, handR: [0.18, 0.84, -0.22], bladeR: [-0.1, -0.25, -0.96], edgeR: [0, -0.96, 0.26], legLead: 0.9, legTrail: -0.6 },
    { t: 0.55, ease: 'hold' },
    { t: 0.8, waistYaw: -0.2, crouch: 0.06, leanFwd: 0.1, handR: [0.22, 1.0, -0.12], bladeR: [-0.35, 0.3, -0.89], edgeR: [0, -0.95, -0.3], legLead: 0.3, legTrail: -0.2 },
    back(KWAN),
  ] }, POLE),
};

// ============================================================================ wind-fire wheels

/** The rings stand up ahead of the knuckles, one before the other. */
const WHEELS: Stance = {
  ...STAND, hipYaw: -0.1, waistYaw: -0.15,
  handR: [0.26, 1.24, -0.32], bladeR: [-0.1, 0.95, 0.2], edgeR: [-0.1, 0.2, -0.97],
  handL: [-0.2, 1.14, -0.46], bladeL: [0.1, 0.95, 0.2], edgeL: [0.1, 0.2, -0.97],
};
const ARMS_WIDE = {
  handR: [0.82, 1.38, -0.12], bladeR: [0, 0, -1], edgeR: [1, 0, 0],
  handL: [-0.84, 1.38, -0.12], bladeL: [0, 0, -1], edgeL: [-1, 0, 0],
} satisfies Omit<SpecialKey, 't'>;
const wide = (y: number, lean = 0): Omit<SpecialKey, 't'> => ({ ...ARMS_WIDE, handR: [0.77, y + lean, -0.12], handL: [-0.77, y - lean, -0.12] });

const wheelForm: SpecialForm = {
  cadence: 0.28, heavyHits: 3,
  carry: carry('wind_fire_wheels', WHEELS, true),
  light: three(chain(WHEELS, [
    // Wheel cuts: right across, then left across, the trunk rolling from one into the other.
    { id: 'moon_wheels_1', marks: LIGHT(0.72, 0.78), keys: [
      turned(-0.5, { t: 0.12, handR: [0.56, 1.44, -0.16], bladeR: [-0.3, 0.3, -0.9], edgeR: [0.85, 0.2, -0.45], handL: [-0.2, 1.16, -0.38], bladeL: [0.1, 0.95, 0.2], edgeL: [0.1, 0.2, -0.97] }),
      turned(0.6, { t: 0.36, handR: [0.06, 1.22, -0.47], bladeR: [-0.95, -0.15, 0.05], edgeR: [-0.1, -0.15, -0.98], handL: [-0.58, 1.44, -0.12], bladeL: [0.3, 0.3, -0.9], edgeL: [-0.85, 0.2, -0.45] }),
      turned(-0.6, { t: 0.7, ease: 'hold', handR: [0.46, 1.06, -0.2], bladeR: [-0.2, 0.9, -0.3], edgeR: [0.35, -0.1, -0.92], handL: [-0.06, 1.22, -0.47], bladeL: [0.95, -0.15, 0.05], edgeL: [0.1, -0.15, -0.98], leanFwd: 0.08 }),
    ] },
    // Cross-slash out of a turn: wound up over the chest, spun, and both rings ripped open.
    { id: 'moon_wheels_2', marks: LIGHT(0.72, 0.78), keys: [
      { t: 0.2, hipYaw: 0, waistYaw: -0.1, crouch: 0.12, leanFwd: 0, handR: [-0.05, 1.34, -0.38], bladeR: [-0.3, 0.9, 0], edgeR: [-0.75, 0, -0.65], handL: [0.02, 1.16, -0.34], bladeL: [0.3, 0.9, 0], edgeL: [0.75, 0, -0.65], stride: 1, legLead: 0.3, legTrail: -0.2, turn: 0.1 },
      { t: 0.38, crouch: 0, lift: 0.14, legLead: 0.8, legTrail: -0.2, turn: 0.48 },
      { t: 0.68, ease: 'hold', waistYaw: 0, waistRoll: 0.14, lift: 0, crouch: 0.22, leanFwd: 0.16, ...wide(1.2, 0.14), legLead: 0.7, legTrail: -0.5, turn: 1 },
    ] },
    // Vortex Spiral: gathered low, then a long leap in with one turn in the air, the two rings lying flat one over the other and closing as they go out.
    { id: 'moon_wheels_3', lead: 'R', marks: LIGHT(0.66, 0.76), keys: [
      { t: 0.16, hipYaw: -0.2, waistYaw: -0.4, waistRoll: 0, crouch: 0.3, leanFwd: 0.1, handR: [0.46, 1.3, -0.26], bladeR: [-0.9, 0, -0.43], edgeR: [0.43, 0, -0.9], handL: [-0.02, 0.96, -0.34], bladeL: [0.95, 0, -0.3], edgeL: [-0.3, 0, -0.95], legLead: -0.15, legTrail: 0.25, turn: 0.1 },
      { t: 0.34, hipYaw: 0, waistYaw: 0, crouch: 0, lift: 0.36, leanFwd: 0.2, handR: [0.3, 1.78, -0.52], bladeR: [-1, 0, 0], edgeR: [0, 0, -1], handL: [-0.3, 1.38, -0.46], bladeL: [1, 0, 0], edgeL: [0, 0, -1], legLead: 1.0, legTrail: -0.6, turn: 0.7 },
      { t: 0.5, ease: 'hold', lift: 0, crouch: 0.2, leanFwd: 0.42, handR: [0.18, 1.1, -0.74], handL: [-0.14, 0.86, -0.64], legLead: 1.1, legTrail: -0.8, turn: 1 },
      { t: 0.64, ease: 'hold' },
      back(WHEELS),
    ] },
  ])),
  // Twin-Ring Whirlwind: two whole turns with the rings at arm's length, tilting as they go: three blows.
  heavy: solo(WHEELS, { id: 'moon_wheels_heavy', marks: { anticipate: 0.16, strikeOpen: 0.2, strikeClose: 0.72, recover: 0.8 }, keys: [
    { t: 0.16, ease: 'hold', hipYaw: -0.4, waistYaw: -0.8, crouch: 0.3, handR: [0.62, 1.0, 0.2], bladeR: [0.3, 0, -0.95], edgeR: [0.9, -0.2, 0.3], handL: [0.16, 1.06, -0.4], bladeL: [0.3, 0.9, 0.3], edgeL: [0.8, 0, -0.6], stride: 1, legLead: 0.3, legTrail: -0.3, turn: 0 },
    { t: 0.3, hipYaw: 0, waistYaw: 0, waistRoll: 0.12, crouch: 0.05, ...wide(1.4, 0.14), legLead: 0.7, legTrail: -0.3, turn: 0.45 },
    { t: 0.48, waistRoll: -0.12, crouch: 0, lift: 0.2, ...wide(1.4, -0.14), legLead: 0.9, legTrail: -0.2, turn: 1.15 },
    { t: 0.68, ease: 'hold', waistRoll: 0, lift: 0, crouch: 0.24, leanFwd: 0.1, ...wide(1.24), legLead: 0.5, legTrail: -0.5, turn: 2 },
    back(WHEELS),
  ] }),
};

export const SPECIAL_FORMS: Readonly<Record<SpecialId, SpecialForm>> = {
  iron_war_fan: fanForm, twin_hook_swords: hookForm, dragon_kwan_dao: kwanForm, wind_fire_wheels: wheelForm,
};
