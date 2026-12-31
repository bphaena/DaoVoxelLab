/** Articulated voxel entities, mounts and wearable gear. Only `rig` and `material` need three.js. */
export * from './schema';
export * from './mesher';
export * from './pose';
export {
  CARGO_BONES, CARGO_CAPACITY, CARGO_KINDS, CARGO_SLOTS, ENTITIES, SWATCHES, WEARABLES,
  defaultLoad, getEntity, getWearable, type CargoKind, type Swatch, type SwatchId,
} from './catalog';
export { bindEntityUniforms, createEntityMaterial, lanternLit, type EntityUniforms } from './material';
export {
  EntityRig, WornItem, applyPose, boneGeometry, buildEntity, hitch, socketsFromHinges,
  type AvatarHinges, type EntityOptions, type SocketSet,
} from './rig';
