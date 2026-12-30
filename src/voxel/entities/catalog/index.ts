/** Every entity and wearable in the pack, by id. Pure data: safe to import without three.js. */
import type { EntityDef, WearableDef } from '../schema';
import { BEASTS } from './beasts';
import { CARAVAN } from './caravan';
import { BACK_GEAR, HAND_GEAR, HEAD_GEAR, SADDLE_GEAR } from './gear';
import { OUTFITS } from './outfits';
import { PEOPLE } from './people';

export const ENTITIES: readonly EntityDef[] = [...CARAVAN, ...PEOPLE.filter((p) => p.category === 'faction'), ...BEASTS, ...PEOPLE.filter((p) => p.category === 'reference')];
export const WEARABLES: readonly WearableDef[] = [...HEAD_GEAR, ...BACK_GEAR, ...OUTFITS, ...HAND_GEAR, ...SADDLE_GEAR];

const byId = <T extends { id: string }>(kind: string, list: readonly T[]) => {
  const map = new Map(list.map((d) => [d.id, d]));
  if (map.size !== list.length) throw new Error(`duplicate ${kind} id`);
  return (id: string): T => {
    const def = map.get(id);
    if (!def) throw new Error(`unknown ${kind} '${id}'`);
    return def;
  };
};
export const getEntity = byId('entity', ENTITIES);
export const getWearable = byId('wearable', WEARABLES);

export { CARGO_BONES, CARGO_CAPACITY, CARGO_KINDS, CARGO_SLOTS, defaultLoad, type CargoKind } from './cargo';
export { SWATCHES, type Swatch, type SwatchId } from './outfits';
