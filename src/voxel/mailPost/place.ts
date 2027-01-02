/** Puts the Post House in a world: voxels, then its furniture, anchors and door turned to match. Pure logic. */
import type { Vec3i } from '../../types';
import { frameAt, type DoorAt } from '../doors/doorways';
import { OUTWARD, localToWorld, stampBlueprint, type PlacedPrefab, type PrefabStamp } from '../prefabs/place';
import type { PaletteSource } from '../prefabs/palette';
import { rotateSide, type LocalCell, type Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import type { PlacedProp, PropRotation } from '../props/placement';
import type { MicroPropDef } from '../props/schema';
import type { VoxelWorld } from '../VoxelWorld';
import { POST_ANCHORS, mapAnchors, type PostAnchors } from './anchors';
import { POST_PROP_PLACEMENTS, type PostProp } from './furnish';
import { drawPostHouse, townPostHouse, type PostPass } from './house';
import { HALL, MID } from './plan';
import { MAIL_PROPS } from './props';

/** A world-space prop seed: `PropField` takes it as it is once the pack's own props are in the catalog. */
export type PlacedPostProp = PlacedProp & { tag: string };

export interface PostHouseStamp {
  stamp: PrefabStamp;
  /** In world space, facings turned with the building. */
  anchors: PostAnchors;
  /** The street door: a 3 x 4 doorway for a lacquered double door. Pass `at` to the door field as it is. */
  door: { at: DoorAt; size: '3x4'; style: 'lacquer_pavilion_door' };
  props: PlacedPostProp[];
}

export interface PostHouseOptions {
  rotation?: Rotation;
  palette?: PaletteSource;
  /** Stop after an earlier building pass (the gallery shows how the house was put together). Default 3, the finished house. */
  pass?: PostPass;
}

const OWN = new Map(MAIL_PROPS.map((p) => [p.id, p]));
/** A prop used in the Post House: one of the pack's own, or the shared catalog's. */
export const getPostProp = (id: string): MicroPropDef => OWN.get(id) ?? getProp(id);

/** Turn and shift a prop placed in local blueprint space. */
function propToWorldSeed(placed: PlacedPrefab, p: PostProp): PlacedPostProp {
  const { w: fw, d: fd } = getPostProp(p.propId).footprintVoxels;
  const w = p.rot % 2 === 0 ? fw : fd, d = p.rot % 2 === 0 ? fd : fw;
  const { x: W, z: D } = placed.blueprint.dims;
  const [x, z] = [
    [p.x, p.z],
    [D - p.z - d, p.x],
    [W - p.x - w, D - p.z - d],
    [p.z, W - p.x - w],
  ][placed.rotation];
  const seed: PlacedPostProp = {
    propId: p.propId, x: placed.origin.x + x, y: placed.origin.y + p.y, z: placed.origin.z + z,
    rot: ((p.rot + placed.rotation) % 4) as PropRotation, tag: p.tag ?? '',
  };
  if (p.variant !== undefined) seed.variant = p.variant;
  return seed;
}

const turnCell = (placed: PlacedPrefab, c: LocalCell): LocalCell => localToWorld(placed, c.x, c.y, c.z);

/**
 * Stamp the Post House with its cobbled apron at `origin.y`, optionally in a region's palette. Register
 * the result with `registerStamp(registry, world, house.stamp)` to make it hammer-repairable.
 */
export function stampPostHouse(world: VoxelWorld, origin: Vec3i, { rotation = 0, palette, pass = 3 }: PostHouseOptions = {}): PostHouseStamp {
  const stamp = stampBlueprint(world, pass === 3 ? townPostHouse : drawPostHouse(pass), origin, rotation, palette === undefined ? {} : { remap: palette });
  const c = turnCell(stamp, { x: MID, y: HALL + 1, z: 12 }), step = OUTWARD[rotateSide('N', rotation)];
  const f = frameAt(world, c.x, c.y, c.z, step.x, step.z);
  if (!f) throw new Error("the Post House's street door is not framed");
  return {
    stamp,
    anchors: mapAnchors(POST_ANCHORS, (a) => ({ ...turnCell(stamp, a), facing: rotateSide(a.facing, rotation) })),
    door: { at: { x: f.x, y: f.y, z: f.z, rot: f.rot }, size: '3x4', style: 'lacquer_pavilion_door' },
    props: POST_PROP_PLACEMENTS.filter((p) => p.pass <= pass).map((p) => propToWorldSeed(stamp, p)),
  };
}
