/**
 * The societies this realm knows how to raise, by the town name the sim's settlement carries.
 * Data only: a bridge looks its town up here unless it is handed a society of its own.
 */

import type { SocietySpec } from '../cast';
import { EMERALD_HOLLOW_SOCIETY } from './emeraldHollow';
import { REDSTONE_GORGE_SOCIETY } from './redstoneGorge';

export const SOCIETIES: readonly SocietySpec[] = [EMERALD_HOLLOW_SOCIETY, REDSTONE_GORGE_SOCIETY];

/** The society written for a town of this name, or null when nobody has written one. */
export function societyOf(town: string): SocietySpec | null {
  for (let i = 0; i < SOCIETIES.length; i++) if (SOCIETIES[i].town === town) return SOCIETIES[i];
  return null;
}
