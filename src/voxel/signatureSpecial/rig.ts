/** three.js side: the gear pack's own rig, with this pack's catalog behind it. */
import { GearRig, type GearOptions } from '../gear/rig';
import { getSpecial } from './catalog';
import type { SpecialId, SpecialOptions } from './schema';

/** `buildSpecial('dragon_kwan_dao', { element: 'flame' })`: a `GearRig` like any other held weapon. */
export const buildSpecial = (id: SpecialId, options: SpecialOptions & GearOptions = {}): GearRig => new GearRig(getSpecial(id, options), options);
