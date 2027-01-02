/** The guardians of the Dragon Spire's four fighting floors. Everything exported here is headless; the three.js side is in `./rig`. */
export * from './bestiary';
export {
  clipOf, glowFlux, hiddenBones, liveStrikes, poseMob, restClip, travelled,
  type ClipInfo, type HitBox, type MobDef, type MobInput, type MobState, type Strike, type WeakPoint,
} from './creature';
