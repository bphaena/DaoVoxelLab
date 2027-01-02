/**
 * Measurements of the Sky-Breaker Dragon Spire. Pure data.
 *
 * Centred space: u = x - MID (+ east), v = z - MID (+ south); y is the blueprint's own height
 * (0 = the Vault's floor layer). The whole dungeon hangs on one vertical axis, u = v = 0.
 */
import type { Rotation } from '../prefabs/schema';

/** Plot edge (odd, so the shaft has a middle voxel) and total height. */
export const SIZE = 49;
export const HEIGHT = 80;
export const MID = 24;

/** Floor layer of the Gate Bastion: flush with the ground outside, `GROUND` above the Vault's floor. */
export const GROUND = 14;
/** From one floor layer to the next: twelve clear voxels and the slab. */
export const PITCH = 13;
/** Floor layers of floors 1-4. */
export const FLOOR_Y = [GROUND, GROUND + PITCH, GROUND + 2 * PITCH, GROUND + 3 * PITCH] as const;
/** Floor layer of the open crown. */
export const CROWN_Y = GROUND + 4 * PITCH;
/** Distance from the axis to the outer wall, floors 1-4: one voxel of taper per storey. */
export const HALF = [19, 18, 17, 16] as const;
/** The crown's deck overhangs the storey below. */
export const DECK_HALF = 18;

/** Breach shaft: every floor is broken through over u, v in [-SEAL, SEAL] (11 x 11). */
export const SEAL = 5;
/** Floor layers of the five seals, bottom to top: the ceilings of the Vault and of floors 1-4. */
export const SEAL_Y = [...FLOOR_Y, CROWN_Y] as const;

/** Vault: octagon radius, and the half-width of the square kept free of everything. */
export const VAULT_R = 20;
export const VAULT_CLEAR = 14;
/** The crown keeps a cylinder of this radius clear, from the deck to the sky. */
export const CROWN_CLEAR = 10;

/** Stairs: inner edge of the three-wide lane on a floor of half-width `h` (outer edge is h - 2). */
export const laneOf = (h: number): number => h - 4;
/** Each floor's stair starts a quarter turn on from the one below, so every floor has to be crossed. */
export const STAIR_TURN: readonly Rotation[] = [0, 1, 2, 3];

/** Distance from the axis to a regular octagon through (u, v). */
export const oct = (u: number, v: number): number => Math.max(Math.abs(u), Math.abs(v), (Math.abs(u) + Math.abs(v)) * Math.SQRT1_2);

/** Half-width of the tower's masonry at height y (0 above the crown's deck). */
export function towerHalf(y: number): number {
  if (y > CROWN_Y) return 0;
  if (y === CROWN_Y) return DECK_HALF;
  for (let f = 3; f >= 0; f--) if (y > FLOOR_Y[f]) return HALF[f];
  return MID;
}
