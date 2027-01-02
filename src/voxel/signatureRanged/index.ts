/** Four signature ranged weapons with their own firing forms. Only `rig` needs three.js. */
export * from './schema';
export * from './flex';
export * from './anim';
export { SIGNATURE_RANGED, getSignatureRanged } from './catalog';
export { CRANK, MAGAZINE_TRAVEL } from './zhugeCrossbow';
export { KNIVES_PER_HAND } from './jadeKnives';
export { OVERCHARGE, RANGED_FORMS, formOf } from './moves';
export { RangedRig, applyRootMotion, buildProjectile, buildSignatureRanged, crankAngle } from './rig';
