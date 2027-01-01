/**
 * Putting the dojo to work: stamp it in a region's materials, and carry its doors, furniture and
 * anchors into the world with it. Pure logic.
 *
 *   const { stamp, anchors, doors, props } = stampDojo(world, origin, 1, 'redstone_slate');
 *   registerStamp(registry, world, stamp);
 */
import type { Vec3i } from '../../types';
import { BlockId as B } from '../blocks';
import { getDoor } from '../gear/doors';
import type { PaletteSource } from '../prefabs/palette';
import { stampBlueprint, type PrefabStamp } from '../prefabs/place';
import { rotateSide, rotateXZ, type BlueprintGrid, type Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import type { VoxelWorld } from '../VoxelWorld';
import { rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import type { MicroPropDef } from '../props/schema';
import { buildDojo } from './compound';
import { DOJO_PROPS } from './props';
import type { DojoAnchor, DojoAnchors, DojoBlueprint, DojoDoorPlacement } from './schema';

/** Looks a prop up in this pack first, then in the main catalog. Throws for an unknown id. */
export const getDojoProp = (id: string): MicroPropDef => DOJO_PROPS.find((p) => p.id === id) ?? getProp(id);

/** Blocks that carry a light halo. */
const GLOWING: ReadonlySet<number> = new Set([B.Lantern, B.SpiritLantern, B.SpiritCrystal, B.OvenGlow]);

/** How many voxels of a grid count against the glow budget. */
export const glowCount = (grid: BlueprintGrid): number => grid.cells.reduce((n, c) => n + (GLOWING.has(c) ? 1 : 0), 0);

let built: DojoBlueprint | undefined;

/** The compound, built once and shared: treat it as read-only. */
export const getDojo = (): DojoBlueprint => (built ??= buildDojo());

/** A continuous local point of a `w` x `d` footprint after `r` clockwise quarter turns. */
function turn(x: number, z: number, w: number, d: number, r: Rotation): readonly [number, number] {
  return r === 0 ? [x, z] : r === 1 ? [d - z, x] : r === 2 ? [w - x, d - z] : [z, w - x];
}

/** Everything about a placed dojo that is not a voxel, in world space. */
export interface PlacedDojo {
  anchors: DojoAnchors;
  doors: DojoDoorPlacement[];
  /** Ready for `PropField` / `PropRenderer` once `DOJO_PROPS` are in the prop catalog. */
  props: (PlacedProp & { tag: string })[];
}

/** `origin` and `rotation` are the stamp's own. */
export function placeDojo(dojo: DojoBlueprint, origin: Vec3i, rotation: Rotation = 0): PlacedDojo {
  const { x: w, z: d } = dojo.dims, a = dojo.anchors;
  const spin = (rot: PropRotation): PropRotation => ((rot + rotation) % 4) as PropRotation;
  const anchor = (c: DojoAnchor): DojoAnchor => {
    const p = rotateXZ(c.x, c.z, w, d, rotation);
    return { x: origin.x + p.x, y: origin.y + c.y, z: origin.z + p.z, facing: rotateSide(c.facing, rotation) };
  };
  /** Minimum corner of a `bw` x `bd` box at local (x, z), once it has been turned. */
  const corner = (x: number, z: number, bw: number, bd: number): readonly [number, number] => {
    const [cx, cz] = turn(x + bw / 2, z + bd / 2, w, d, rotation), odd = rotation % 2 === 1;
    return [origin.x + cx - (odd ? bd : bw) / 2, origin.z + cz - (odd ? bw : bd) / 2];
  };
  return {
    anchors: {
      gateEntry: anchor(a.gateEntry),
      masterSpot: anchor(a.masterSpot),
      discipleSpots: [anchor(a.discipleSpots[0]), anchor(a.discipleSpots[1]), anchor(a.discipleSpots[2]), anchor(a.discipleSpots[3])],
      dummySpots: [anchor(a.dummySpots[0]), anchor(a.dummySpots[1]), anchor(a.dummySpots[2])],
      workbenchSpot: anchor(a.workbenchSpot),
      steleSpot: anchor(a.steleSpot),
      meditationSpot: anchor(a.meditationSpot),
      sparringCenter: anchor(a.sparringCenter),
    },
    doors: dojo.doorPlacements.map((p) => {
      const { width } = getDoor(p.style, p.size), across = p.rot % 2 === 1;
      const [x, z] = corner(p.x, p.z, across ? 1 : width, across ? width : 1);
      return { ...p, x, y: origin.y + p.y, z, rot: spin(p.rot) };
    }),
    props: dojo.propPlacements.map((p) => {
      const f = rotatedFootprint(getDojoProp(p.propId), p.rot), [x, z] = corner(p.x, p.z, f.w, f.d);
      return { ...p, x, y: origin.y + p.y, z, rot: spin(p.rot) };
    }),
  };
}

/**
 * Writes the compound into the world. `palette` is any `PALETTE_THEMES` id (or other repaint) of the
 * prefab library, which keeps collision and adds no glow; left out, it stands as drawn.
 * Throws a RangeError when it does not fit. Registering the stamp is the caller's.
 */
export function stampDojo(world: VoxelWorld, origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): PlacedDojo & { stamp: PrefabStamp } {
  const dojo = getDojo(), stamp = stampBlueprint(world, dojo, origin, rotation, { remap: palette });
  return { stamp, ...placeDojo(dojo, stamp.origin, stamp.rotation) };
}
