/**
 * The Thunder Peak event seed: three stages of one plot, and the two storm creatures that haunt it.
 * Everything exported here is headless; the three.js side of the creatures is in `./rig`.
 */
export * from './schema';
export * from './place';
export * from './bestiary';
export {
  clipOf, glowFlux, poseStorm,
  type ClipInfo, type HitBox, type StormClip, type StormDef, type StormInput, type StormState, type WeakPoint,
} from './creature';
