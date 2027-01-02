/**
 * Boss relics, reward props and the player's martial and cultivation clips: the shared data model.
 * Pure data, no three.js.
 */
import type { BoneDef, EntityDef } from '../entities/schema';

export const RELIC_IDS = [
  'sky_breaker_jade_slip', 'monarch_silk_scroll', 'white_ape_sutra', 'crimson_eclipse_tome', 'jade_warlord_tablet', 'thunder_drum_scroll',
] as const;
export type RelicId = (typeof RELIC_IDS)[number];

/** A technique relic: an `EntityDef` like any other, only it floats and nothing in it walks. */
export interface RelicDef extends EntityDef {
  id: RelicId;
  /** Who leaves it behind. */
  boss: string;
}

/** Height of a relic's middle over the spot it hovers on, world units. Its lowest tassel clears the spot. */
export const HOVER = 1.08;

/** `defineRelic` puts every relic under one 'hover' bone: a slow bob and a slower turn. */
export function defineRelic(id: RelicId, name: string, boss: string, turn: number, bones: readonly BoneDef[]): RelicDef {
  return {
    id, name, boss, category: 'reference', family: 'cart', budget: 1400,
    // (Gait is for things that walk; the pose layer only divides by the speed.)
    gait: { leg: 0, thigh: 1, swing: 0, speed: 1 },
    bones: [
      { id: 'hover', at: [0, HOVER, 0], motion: { bob: 0.045, freq: 0.24, spin: [0, turn, 0] } },
      ...bones.map((b) => (b.parent === undefined ? { ...b, parent: 'hover' } : b)),
    ],
    sockets: [{ id: 'core', bone: 'hover', at: [0, 0, 0] }],
  };
}
