/**
 * Putting a school into the world. Pure logic; the writing itself is the prefab library's.
 *
 *   const dojo = getDojo('iron_fist_foundry_dojo');
 *   const origin = { x, y: dojoOriginY(dojo, surfaceOriginY(world, dojo, x, z)), z };
 *   registerStamp(registry, world, stampDojo(world, dojo, origin, 0));
 *   const furniture = dojoProps(dojo, origin, 0);
 *   const master = dojoAnchors(dojo, origin, 0).masterSpot;
 */
import type { Vec3i } from '../../types';
import { EMISSIVE } from '../blocks';
import type { PaletteSource } from '../prefabs/palette';
import { localToWorld, stampBlueprint, type PrefabStamp } from '../prefabs/place';
import { CarveAir, type Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import { rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import type { VoxelWorld } from '../VoxelWorld';
import type { DojoAnchors, DojoBlueprint } from './schema';

/** Origin height that sets the foot of the gate steps into the turf, given the first free y of the plot. */
export const dojoOriginY = (dojo: DojoBlueprint, plotY: number): number => plotY - 1 - dojo.groundY;

/** Stamped in the school's own palette unless another is given. */
export const stampDojo = (world: VoxelWorld, dojo: DojoBlueprint, origin: Vec3i, rotation: Rotation = 0, palette: PaletteSource = dojo.palette): PrefabStamp =>
  stampBlueprint(world, dojo, origin, rotation, { remap: palette });

/** The furniture in world space, turned with the compound. */
export function dojoProps(dojo: DojoBlueprint, origin: Vec3i, rotation: Rotation = 0): PlacedProp[] {
  const { x: w, z: d } = dojo.dims;
  return dojo.propPlacements.map((a) => {
    const def = getProp(a.propId), f = rotatedFootprint(def, a.rot);
    const cx = a.x + f.w / 2, cz = a.z + f.d / 2;
    const [rx, rz] = rotation === 0 ? [cx, cz] : rotation === 1 ? [d - cz, cx] : rotation === 2 ? [w - cx, d - cz] : [cz, w - cx];
    const rot = ((a.rot + rotation) % 4) as PropRotation, g = rotatedFootprint(def, rot);
    return { propId: a.propId, x: origin.x + rx - g.w / 2, y: origin.y + a.y, z: origin.z + rz - g.d / 2, rot };
  });
}

/** Every anchor as a world feet cell. */
export function dojoAnchors(dojo: DojoBlueprint, origin: Vec3i, rotation: Rotation = 0): DojoAnchors {
  const to = (c: Vec3i): Vec3i => localToWorld({ blueprint: dojo, origin, rotation }, c.x, c.y, c.z);
  const a = dojo.anchors;
  const [d0, d1, d2, d3] = a.discipleSpots, [s0, s1, s2] = a.dummySpots;
  return {
    gateEntry: to(a.gateEntry),
    masterSpot: to(a.masterSpot),
    discipleSpots: [to(d0), to(d1), to(d2), to(d3)],
    dummySpots: [to(s0), to(s1), to(s2)],
    workbenchSpot: to(a.workbenchSpot),
    steleSpot: to(a.steleSpot),
    meditationSpot: to(a.meditationSpot),
    sparringCenter: to(a.sparringCenter),
  };
}

/** Light sources of a compound: blocks that carry a halo, and props with a glowing part. */
export function dojoGlow(dojo: DojoBlueprint): { blocks: number; props: number; total: number } {
  let blocks = 0;
  for (const c of dojo.grid.cells) if (c < CarveAir && EMISSIVE[c] >= 1) blocks++;
  const props = dojo.propPlacements.filter((p) => getProp(p.propId).emissive).length;
  return { blocks, props, total: blocks + props };
}
