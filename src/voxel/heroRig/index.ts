/** The hero cultivator and the five snap-and-hold forms. Only `rig`, `cloth` and `StrikeArc` need three.js. */
export { CLOTH_CHAINS, HERO, HERO_BONES, OWN_PARTS, type ClothChain } from './body';
export { legJoints, solveLeg, type Foot, type LegPose } from './legs';
export {
  BEAT, STRIKE_ISSUES, WHIP, bladeAt, groundAt, standGround, strikeClock, type Form, type Ground, type Key, type Strike, type StrikeSpec,
} from './strike';
export { startPose } from './strike';
export { HERO_CLASSES, HERO_COMBOS, HERO_FORMS, STRIKES, type HeroClass } from './forms';
export { HeroRig, type HeroHinges } from './rig';
export { HeroCloth } from './cloth';
export { StrikeArc } from './StrikeArc';
