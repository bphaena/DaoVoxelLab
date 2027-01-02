/** Six legendary boss weapons, one per melee class. Only `rig` needs three.js. */
export { LEGENDARY_WEAPON_IDS, type LegendaryWeaponDef, type LegendaryWeaponId } from './schema';
export { LEGENDARY_WEAPONS, getLegendaryWeapon, legendaryOfClass } from './catalog';
export { buildLegendaryWeapon } from './rig';
