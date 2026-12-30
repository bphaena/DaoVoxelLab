/**
 * The person rig. Pivots are copied from PlayerAvatar / avatarParts.ts (feet at y = 0, facing -Z,
 * 1.8 units tall), which is what lets one set of gear fit the player, villagers and enemies.
 *
 * Lattices are shifted so sculpts are easy to author:
 *   head   x -3..2, y 0..5 up from the neck, z -3..2        (even)
 *   torso  x -4..3, y 0..8 up from the waist, z -2..1       (even)
 *   skirt  y 0 = just off the ground, y 14 = waist          (even; front half z < 0, back half z >= 0)
 *   arm    y 0..1 = hand, y 10 = top of the shoulder        (odd x and z, centred on 0)
 *   leg    y 0 = sole, y 13 = hip                           (odd x and z, centred on 0)
 */
import { CELL, type BoneDef, type Gait, type Sculpt, type SocketDef, type Vec3 } from '../schema';

export const HIP_X = 0.115;
export const HIP_Y = 0.86;
export const WAIST_Y = 0.9;
export const SHOULDER_X = 0.3;
export const SHOULDER_Y = 1.38;
export const NECK_Y = 1.45;
/** Hand centre relative to the shoulder pivot. */
export const HAND_AT: Vec3 = [0, -0.56, 0];
/** Between the shoulder blades, relative to the waist pivot. */
export const BACK_AT: Vec3 = [0, 0.3, 0.16];

const ARM_SHIFT: Vec3 = [0, HAND_AT[1] / CELL - 1, 0];
const LEG_SHIFT: Vec3 = [0, -HIP_Y / CELL, 0];
const SKIRT_SHIFT: Vec3 = [0, -14, 0];

type Sculptor = (s: Sculpt) => void;
type Extra = Partial<BoneDef>;

/** Bone fragments in the shared lattices above, for bodies and for gear alike. */
export const headBone = (id: string, sculpt: Sculptor, x: Extra = {}): BoneDef => ({ id, at: [0, 0, 0], sculpt, ...x });
export const torsoBone = (id: string, sculpt: Sculptor, x: Extra = {}): BoneDef => ({ id, at: [0, 0, 0], sculpt, ...x });
export const armBone = (id: string, sculpt: Sculptor, x: Extra = {}): BoneDef => ({ id, at: [0, 0, 0], odd: 'xz', shift: ARM_SHIFT, sculpt, ...x });
export const legBone = (id: string, sculpt: Sculptor, x: Extra = {}): BoneDef => ({ id, at: [0, 0, 0], odd: 'xz', shift: LEG_SHIFT, sculpt, ...x });
/** Two robe panels hinged at the waist that part to make room for the stride. */
export const skirtBones = (sculpt: (s: Sculpt, front: boolean) => void, x: Extra = {}): BoneDef[] => [
  { id: 'skirtF', at: [0, 0, 0], shift: SKIRT_SHIFT, motion: { step: 0.62 }, sculpt: (s) => sculpt(s, true), ...x },
  { id: 'skirtB', at: [0, 0, 0], shift: SKIRT_SHIFT, motion: { step: -0.62, stream: -0.05 }, sculpt: (s) => sculpt(s, false), ...x },
];

/** One robe panel widening from the waist (`top`) to the hem. Both are [width, front-to-back depth] of the whole skirt. */
export function robePanel(s: Sculpt, front: boolean, y0: number, y1: number, top: readonly [number, number], hem: readonly [number, number], paint: (x: number, y: number, z: number) => number): void {
  for (let y = y0; y <= y1; y++) {
    const k = (y1 - y) / Math.max(1, y1 - y0);
    const half = Math.round((top[0] + (hem[0] - top[0]) * k) / 2), depth = Math.round((top[1] + (hem[1] - top[1]) * k) / 2);
    s.box(-half, half - 1, y, y, front ? -depth : 0, front ? -1 : depth - 1, paint);
    // Take the corners off the flare, or the hem reads as a box. At the hips they cover the legs.
    if (half > 4) for (const x of [-half, half - 1]) s.erase(x, x, y, y, front ? -depth : depth - 1, front ? -depth : depth - 1);
  }
}

export interface PersonParts {
  head: Sculptor;
  torso: Sculptor;
  arm: Sculptor;
  /** Right arm when it differs. */
  armR?: Sculptor;
  leg: Sculptor;
  hips?: Sculptor;
  skirt?: (s: Sculpt, front: boolean) => void;
  bun?: Sculptor;
  restArmL?: Vec3;
  restArmR?: Vec3;
  restHead?: Vec3;
  restWaist?: Vec3;
  /** Brightness at the bottom of cloth parts. */
  fade?: number;
  extra?: readonly BoneDef[];
}

/** Hair-thin differences in size, so hoods over mantles and belts over robes never share a plane. */
const HEAD_FIT: Vec3 = [1.012, 1, 1.012];
const SKIRT_FIT: Vec3 = [0.985, 1, 0.985];

export function personBones(p: PersonParts): BoneDef[] {
  const fade = p.fade ?? 0.86;
  return [
    { id: 'lift', at: [0, 0, 0], role: 'lift' },
    legBone('legL', p.leg, { parent: 'lift', at: [-HIP_X, HIP_Y, 0], role: 'legL', fade }),
    legBone('legR', p.leg, { parent: 'lift', at: [HIP_X, HIP_Y, 0], role: 'legR', fade }),
    { id: 'hips', parent: 'lift', at: [0, WAIST_Y, 0], shift: SKIRT_SHIFT, sculpt: p.hips },
    ...(p.skirt ? skirtBones(p.skirt, { parent: 'lift', at: [0, WAIST_Y, 0], fade: fade - 0.1, scale: SKIRT_FIT }) : []),
    torsoBone('waist', p.torso, { parent: 'lift', at: [0, WAIST_Y, 0], role: 'waist', rest: p.restWaist, fade }),
    armBone('armL', p.arm, { parent: 'waist', at: [-SHOULDER_X, SHOULDER_Y - WAIST_Y, 0], role: 'armL', rest: p.restArmL ?? [0, 0, -0.07] }),
    armBone('armR', p.armR ?? p.arm, { parent: 'waist', at: [SHOULDER_X, SHOULDER_Y - WAIST_Y, 0], role: 'armR', rest: p.restArmR ?? [0, 0, 0.07] }),
    { id: 'gripL', parent: 'armL', at: HAND_AT, role: 'gripL' },
    { id: 'gripR', parent: 'armR', at: HAND_AT, role: 'gripR' },
    headBone('head', p.head, { parent: 'waist', at: [0, NECK_Y - WAIST_Y, 0], role: 'head', rest: p.restHead, scale: HEAD_FIT }),
    ...(p.bun ? [headBone('bun', p.bun, { parent: 'head', scale: HEAD_FIT })] : []),
    ...(p.extra ?? []),
  ];
}

export const PERSON_SOCKETS: readonly SocketDef[] = [
  { id: 'head', bone: 'head', at: [0, 0, 0] },
  { id: 'torso', bone: 'waist', at: [0, 0, 0] },
  { id: 'back', bone: 'waist', at: BACK_AT },
  { id: 'hips', bone: 'lift', at: [0, WAIST_Y, 0] },
  { id: 'armL', bone: 'armL', at: [0, 0, 0] },
  { id: 'armR', bone: 'armR', at: [0, 0, 0] },
  { id: 'legL', bone: 'legL', at: [0, 0, 0] },
  { id: 'legR', bone: 'legR', at: [0, 0, 0] },
  { id: 'handL', bone: 'gripL', at: [0, 0, 0] },
  { id: 'handR', bone: 'gripR', at: [0, 0, 0] },
];

export const personGait = (speed: number, swing = 0.5): Gait => ({ leg: HIP_Y, thigh: 1, swing, speed });

// ---------------------------------------------------------------------------- shared body details

/** Bare head: face, eyes, hair cap with side locks. */
export function plainHead(s: Sculpt, skin: number, hair: number, eyes: number): Sculpt {
  s.c(6, 0, 5, -3, 2, skin);
  s.c(6, 5, 5, -3, 2, hair).c(6, 1, 4, 1, 2, hair).c(6, 4, 4, -3, -3, hair);
  s.pair(2, 2, 2, 4, -1, 0, hair);
  s.decal('-z', 0, 2, ['#..#'], { '#': eyes });
  return s;
}

/** Straight sleeve with a hand. */
export function plainArm(s: Sculpt, sleeve: number, cuff: number, skin: number): Sculpt {
  s.c(3, 0, 1, -1, 1, skin);
  return s.c(3, 2, 10, -1, 1, sleeve).c(3, 2, 2, -1, 1, cuff);
}

/** Trouser leg and boot. */
export function plainLeg(s: Sculpt, trouser: number, boot: number, shaft = 3): Sculpt {
  s.c(3, shaft, 13, -1, 1, trouser).c(3, 0, shaft - 1, -1, 1, boot);
  return s.c(3, 0, 1, -2, -2, boot);
}
