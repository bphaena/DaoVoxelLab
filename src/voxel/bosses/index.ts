/** Articulated bosses and dungeon creatures. Only `rig` and `material` need three.js. */
export * from './schema';
export * from './pose';
export { BOSSES, TREE_BOSS_FORMS, getBoss } from './catalog';
export { createBossSurface } from './material';
export { BossRig, applyPose, buildBoss, type HitBox } from './rig';
