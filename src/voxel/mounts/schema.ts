/**
 * Rideable aerial mounts, flying swords and the mid-air foot aura: the data model.
 *
 * Pure data and logic, no three.js / DOM imports. A mount is an `EntityDef` (the entity pack's bones,
 * sculpts, sockets and mesher, CELL = 1/16) plus the way it flies.
 *
 * Space: everything faces -Z and y = 0 is the lowest point of the resting hover, so a mount that is set
 * down on a floor touches it. The first bone, 'flight', is the pivot of every roll, pitch and bob.
 *
 * SOCKETS every mount has:
 *   mountSeat  astride: the rider's hip joints; standing: the point between the rider's soles
 *   footL/R    the middle of each sole
 *   core       the brightest glow
 * plus trail points: trailL / trailR (wing tips, hooves, rims) and trailNose / trailTail.
 */
import { HIP_X, HIP_Y } from '../entities/catalog/body';
import type { EntityDef, SocketDef, Vec3 } from '../entities/schema';

/**
 * hover   holding still in the air
 * cruise  travelling: the crane beats its wings, the qilin gallops
 * sprint  the dash or dive
 * rear    a flourish: the qilin rears, the crane flares, the rest pitch their noses up
 */
export const MOUNT_CLIPS = ['hover', 'cruise', 'sprint', 'rear'] as const;
export type MountClip = (typeof MOUNT_CLIPS)[number];

export interface MountState {
  clip: MountClip;
  /** -1 (hard right) .. 1 (hard left). Combines with every clip. */
  bank?: number;
  /** Foot aura only: 0 = closed bud, nothing to see; 1 = full flower. Default 1. */
  bloom?: number;
  /** Clip being left, and how far the change has come (0..1, default 1). */
  from?: MountClip;
  mix?: number;
  /** Offsets the clock so that a flock does not beat in step. */
  seed?: number;
}

/** One instant, as the animators see it. */
export interface FlightFrame {
  t: number;
  clip: MountClip;
  bank: number;
  bloom: number;
}

/** Adds to a bone's offsets: rotation in radians, then translation in world units. */
export type AddPose = (bone: string, rx: number, ry?: number, rz?: number, x?: number, y?: number, z?: number) => void;

/** How the rider is carried. */
export type Stance = 'astride' | 'stand' | 'surf';

export interface RiderFit {
  stance: Stance;
  /** Astride: how far the thighs reach forward and spread, radians. */
  pitch?: number;
  splay?: number;
}

export interface MountDef extends EntityDef {
  kind: 'beast' | 'cloud' | 'sword' | 'aura';
  rider: RiderFit;
  /** The poses worth showing, by name. */
  poses: Readonly<Record<string, MountState>>;
  animate: (f: FlightFrame, add: AddPose) => void;
  /** Uniform scale of the whole figure for this instant (the aura grows out of nothing). Default 1. */
  grow?: (f: FlightFrame) => number;
  /** Drawn see-through. */
  translucent?: boolean;
  /** Upper limit for `glowFlux`. */
  glowBudget: number;
}

/** Entity fields no flying thing uses: it has no stride. */
export const FLYING = { category: 'beast', family: 'quadruped', gait: { leg: 0, thigh: 1, swing: 0, speed: 8 } } as const;

export const TAU = Math.PI * 2;
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
export const smooth = (v: number): number => { const k = clamp01(v); return k * k * (3 - 2 * k); };
/** Sine of `freq` cycles per second, wrapped so that it is still exact after a week of uptime. */
export const wave = (t: number, freq: number, phase = 0): number => Math.sin(TAU * ((t * freq) % 1) + phase);

/** 'mountSeat' at the hips of an astride rider, and the foot sockets where those thighs put the soles. */
export function astrideSockets(bone: string, seat: Vec3, { pitch = 0.8, splay = 0.7 }: RiderFit): SocketDef[] {
  const x = HIP_X + HIP_Y * Math.sin(splay), down = HIP_Y * Math.cos(splay);
  const foot = (side: number): Vec3 => [seat[0] + side * x, seat[1] - down * Math.cos(pitch), seat[2] - down * Math.sin(pitch)];
  return [{ id: 'mountSeat', bone, at: seat }, { id: 'footL', bone, at: foot(-1) }, { id: 'footR', bone, at: foot(1) }];
}
