/** The four-legged rig: neck, head, tail and four two-part legs. */
import type { BoneDef, Gait, Motion, Sculpt, SocketDef, Vec3 } from '../schema';

type Sculptor = (s: Sculpt) => void;

export interface QuadrupedParts {
  /** Hip height = leg length. */
  leg: number;
  /** Share of the leg above the knee. */
  thigh: number;
  /** Leg pivots: x offset, z of the fore and hind pairs. */
  foreAt: readonly [number, number];
  hindAt: readonly [number, number];
  /** Feet-space sculpt of the trunk (cell y = 0 is the ground). */
  body: Sculptor;
  neckAt: Vec3;
  neckRest?: Vec3;
  neck: Sculptor;
  headAt: Vec3;
  headRest?: Vec3;
  head: Sculptor;
  tailAt: Vec3;
  tailRest?: Vec3;
  tail: Sculptor;
  tailMotion?: Motion;
  /** Leg sculpts hang down from their pivot: cells y -1 and below. */
  foreUpper: Sculptor;
  hindUpper: Sculptor;
  foreLower: Sculptor;
  hindLower?: Sculptor;
  /** Parity of the leg lattices. */
  legOdd?: string;
  extra?: readonly BoneDef[];
}

/** Shins are a hair slimmer than thighs, so the two never share a plane where they overlap. */
const SHIN_FIT: Vec3 = [0.96, 1, 0.96];
/** Likewise necks between trunk and head. */
const NECK_FIT: Vec3 = [0.97, 1, 1];

export function quadrupedBones(p: QuadrupedParts): BoneDef[] {
  const legs = (['FL', 'FR', 'BL', 'BR'] as const).flatMap((k): BoneDef[] => {
    const fore = k[0] === 'F', [x, z] = fore ? p.foreAt : p.hindAt;
    return [
      { id: `hip${k}`, parent: 'body', at: [k[1] === 'L' ? -x : x, p.leg, z], role: `hip${k}`, odd: p.legOdd, sculpt: fore ? p.foreUpper : p.hindUpper },
      { id: `knee${k}`, parent: `hip${k}`, at: [0, -p.leg * p.thigh, 0], role: `knee${k}`, odd: p.legOdd, scale: SHIN_FIT, sculpt: fore ? p.foreLower : p.hindLower ?? p.foreLower, fade: 0.85 },
    ];
  });
  return [
    { id: 'body', at: [0, 0, 0], role: 'lift', sculpt: p.body, fade: 0.8 },
    ...legs,
    { id: 'neck', parent: 'body', at: p.neckAt, rest: p.neckRest, role: 'neck', scale: NECK_FIT, sculpt: p.neck },
    { id: 'head', parent: 'neck', at: p.headAt, rest: p.headRest, sculpt: p.head },
    { id: 'tail', parent: 'body', at: p.tailAt, rest: p.tailRest, sculpt: p.tail, motion: p.tailMotion ?? { sway: [0.06, 0, 0.16], freq: 0.35 } },
    ...(p.extra ?? []),
  ];
}

export const quadrupedGait = (leg: number, thigh: number, speed: number, swing = 0.42): Gait => ({ leg, thigh, swing, speed });

/** Where the shafts meet the collar. Every draft animal carries it at the same height as the hitch. */
export const HITCH_Y = 1.0;
export const harnessSocket = (z: number): SocketDef => ({ id: 'harness', bone: 'body', at: [0, HITCH_Y, z] });
