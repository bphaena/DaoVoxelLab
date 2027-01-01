/** Held weapons, Qi launchers, boss drops and swinging doors. Only `rig` needs three.js. */
export * from './schema';
export { MATERIALS, type MaterialSwatch } from './palette';
export { GEAR, MELEE_GEAR, gearWearable, getGear } from './catalog';
export { LAUNCHERS } from './launchers';
export { LEGENDARIES } from './legendary';
export { DOORS, DOOR_STYLES, HINGE_Z, LEAF_SIDES, getDoor, type DoorDef, type DoorSize, type DoorStyle, type LeafSide } from './doors';
export * from './swing';
export { DoorRig, GearRig, buildDoor, buildGear, heldGroup, wieldGear, type GearOptions } from './rig';
