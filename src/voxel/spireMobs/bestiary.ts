import type { MobDef } from './creature';
import { CINDER_DRAKE_HOUND } from './hound';
import { SKY_GUARD_LANCER } from './lancer';
import { TERRACOTTA_SENTINEL } from './sentinel';
import { SCROLL_WRAITH } from './wraith';

export type SpireMobId = 'spire_terracotta_sentinel' | 'cinder_drake_hound' | 'scroll_wraith' | 'sky_guard_lancer';

/** In the order of the storeys they guard. */
export const SPIRE_MOBS: readonly MobDef[] = [TERRACOTTA_SENTINEL, CINDER_DRAKE_HOUND, SCROLL_WRAITH, SKY_GUARD_LANCER];

export function getSpireMob(id: SpireMobId): MobDef {
  const d = SPIRE_MOBS.find((m) => m.id === id);
  if (!d) throw new Error(`unknown spire mob '${id}'`);
  return d;
}
