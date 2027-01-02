/** The four weapons in their five elements. Pure data: safe to import without three.js. */
import type { GearDef, GearPart } from '../gear/schema';
import { fan } from './fan';
import { hooks } from './hooks';
import { kwandao } from './kwandao';
import { wheels } from './wheels';
import { swatchOf } from './palette';
import { ELEMENTS, SPECIAL_IDS, type Element, type ElementSwatch, type SpecialDef, type SpecialId, type SpecialOptions } from './schema';

interface Model extends Pick<GearDef, 'name' | 'aim' | 'dangles' | 'budget'> {
  parts: (e: ElementSwatch) => GearPart[];
}
const MODELS: Readonly<Record<SpecialId, Model>> = {
  iron_war_fan: { name: 'Dragon-Coil Iron War Fan', parts: fan, aim: 0.95, dangles: ['tassel'], budget: 2400 },
  twin_hook_swords: { name: 'Twin Tiger Hook Swords', parts: hooks, aim: 0.6, dangles: ['tassel'], budget: 2400 },
  dragon_kwan_dao: { name: 'Imperial Dragon-Tooth Kwan Dao', parts: kwandao, aim: 1.25, dangles: [], budget: 2400 },
  wind_fire_wheels: { name: 'Twin Wind-Fire Moon Wheels', parts: wheels, aim: 0.9, dangles: ['tassel'], budget: 2400 },
};

const made = new Map<string, SpecialDef>();

/** `getSpecial('iron_war_fan')`, `getSpecial('iron_war_fan', { element: 'frost' })`. Each variant is made once. */
export function getSpecial(weapon: SpecialId, { element = 'default' }: SpecialOptions = {}): SpecialDef {
  const model = MODELS[weapon];
  if (!model) throw new Error(`unknown special weapon '${weapon}'`);
  if (!ELEMENTS.includes(element)) throw new Error(`unknown element '${element}'`);
  const id = element === 'default' ? weapon : `${weapon}:${element}`;
  let def = made.get(id);
  if (!def) made.set(id, (def = { ...model, id, kind: 'legendary', weapon, element, parts: model.parts(swatchOf(weapon, element)) }));
  return def;
}

/** Every weapon in every element, weapon by weapon. */
export const allSpecials = (): SpecialDef[] => SPECIAL_IDS.flatMap((w) => ELEMENTS.map((element) => getSpecial(w, { element })));
