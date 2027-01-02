/** Three more articulated bosses: fast, floating and armoured. Only `rig` and `material` need three.js. */
export * from './schema';
export * from './pose';
export { BOSSES, getBoss } from './catalog';
export { createPulseSurface } from './material';
export { BossRig, applyPose, buildBoss, type BossOptions, type HitBox } from './rig';
