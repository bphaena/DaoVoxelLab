/**
 * The Wyvern Crag event seed: three stages of one plot, and the two winged creatures that hold it.
 * Everything exported here is headless; the three.js side of the creatures is in `./rig`.
 */
export * from './schema';
export * from './place';
export * from './bestiary';
export {
  clipOf, glowFlux, hiddenBones, poseWyvern, wyvernGlow,
  type ClipInfo, type Effect, type HitBox, type WeakPoint, type WyvernClip, type WyvernDef, type WyvernInput, type WyvernState,
} from './creature';
