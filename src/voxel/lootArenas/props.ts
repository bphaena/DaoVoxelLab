/** The ten loot, relic and shop props of this pack, ready to join the prop catalog. Pure data. */
import { getProp } from '../props/catalog';
import type { MicroPropDef } from '../props/schema';
import { SHOPWARE_PROPS } from './shopware';
import { TREASURE_PROPS } from './treasure';

export const LOOT_PROPS: readonly MicroPropDef[] = [...TREASURE_PROPS, ...SHOPWARE_PROPS];

const BY_ID = new Map(LOOT_PROPS.map((p) => [p.id, p]));

/** A prop of this pack, or failing that one of the town catalog's. Throws for an id neither knows. */
export const lootProp = (id: string): MicroPropDef => BY_ID.get(id) ?? getProp(id);
