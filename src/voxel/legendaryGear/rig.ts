/** three.js side: the gear pack's own rig does all the work. */
import { GearRig, type GearOptions } from '../gear/rig';
import { getLegendaryWeapon } from './catalog';
import type { LegendaryWeaponId } from './schema';

/** `buildLegendaryWeapon('blood_moon_jian').update(time)`. Arm a figure with `wieldGear(rig, getLegendaryWeapon(id))`. */
export const buildLegendaryWeapon = (id: LegendaryWeaponId, options?: GearOptions): GearRig => new GearRig(getLegendaryWeapon(id), options);
