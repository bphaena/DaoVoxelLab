import { BROOD_WYVERN } from './broodWyvern';
import { CLIFF_WYVERN } from './cliffWyvern';
import type { WyvernDef } from './creature';

export type WyvernId = 'cliff_wyvern' | 'brood_wyvern';

export const WYVERNS: readonly WyvernDef[] = [CLIFF_WYVERN, BROOD_WYVERN];

export function getWyvern(id: WyvernId): WyvernDef {
  const d = WYVERNS.find((c) => c.id === id);
  if (!d) throw new Error(`unknown wyvern '${id}'`);
  return d;
}
