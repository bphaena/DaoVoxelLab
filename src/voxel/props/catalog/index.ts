/** The micro-prop catalog (furniture, the two door leaves the field keeps books with, the loose props, and the school-dojo pack's two), looked up by id. Pure data. */
import { DOJO_PROPS } from '../../dojo/props';
import type { MicroPropDef } from '../schema';
import { CIVIC_PROPS } from './civic';
import { CRAFT_PROPS } from './craft';
import { DOOR_PROPS } from './doors';
import { HOME_PROPS } from './home';
import { LIGHTING_PROPS } from './lighting';
import { LOOSE_PROPS } from './loose';
import { TAVERN_PROPS } from './tavern';

export const PROPS: readonly MicroPropDef[] = [...HOME_PROPS, ...TAVERN_PROPS, ...CRAFT_PROPS, ...CIVIC_PROPS, ...LIGHTING_PROPS, ...DOOR_PROPS, ...LOOSE_PROPS, ...DOJO_PROPS];

const BY_ID = new Map(PROPS.map((p) => [p.id, p]));

export function getProp(id: string): MicroPropDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown prop '${id}'`);
  return def;
}
