/** Puts a building's `propPlacements` into the world, following the stamp's origin and rotation. Pure. */
import type { PlacedPrefab } from '../prefabs/place';
import type { Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import type { PropSeed } from '../props/field';
import { rotatedFootprint, type PropRotation } from '../props/placement';
import type { PropPlacement } from './kit';

/** A continuous local point of a `w` x `d` footprint after `r` clockwise quarter turns. */
function turn(x: number, z: number, w: number, d: number, r: Rotation): [number, number] {
  switch (r) {
    case 0: return [x, z];
    case 1: return [d - z, x];
    case 2: return [w - x, d - z];
    case 3: return [z, w - x];
  }
}

/**
 * World seeds for a `PropField`, ready for the constructor:
 *
 *   const stamp = stampBlueprint(world, inn, origin, 1);
 *   const field = new PropField(world, propSeeds(stamp, inn.propPlacements));
 */
export function propSeeds(placed: PlacedPrefab, placements: readonly PropPlacement[], place: string | null = null, prefabId = -1): PropSeed[] {
  const { origin: o, rotation: r } = placed, { dims } = placed.blueprint;
  return placements.map((p) => {
    const def = getProp(p.propId), foot = rotatedFootprint(def, p.rot);
    const [cx, cz] = turn(p.x + foot.w / 2, p.z + foot.d / 2, dims.x, dims.z, r);
    const rot = ((p.rot + r) % 4) as PropRotation, turned = rotatedFootprint(def, rot);
    const seed: PropSeed = { propId: p.propId, x: o.x + cx - turned.w / 2, y: o.y + p.y, z: o.z + cz - turned.d / 2, rot, tag: p.tag ?? '', place, prefabId };
    if (p.variant !== undefined) seed.variant = p.variant;
    return seed;
  });
}
