/** Rideable flying mounts, flying swords and the air-step aura. Only `rig` needs three.js. */
export * from './schema';
export * from './pose';
export { MOUNTS, getMount } from './catalog';
export { MountRig, buildMount, createAuraMaterial, poseRider } from './rig';
