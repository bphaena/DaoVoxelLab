/**
 * Putting the tree into a world. Stamping is the prefab library's; this turns the furniture and
 * the anchors with it.
 *
 *   const tree = getTreeDungeon(), origin = { x, y: treeOriginY(surfaceOriginY(world, tree, x, z)), z };
 *   const at = { blueprint: tree, origin, rotation };
 *   registerStamp(registry, world, stampBlueprint(world, tree, origin, rotation));
 *   new PropField(world, treeProps(at));
 */
import { localToWorld, type PlacedPrefab } from '../prefabs/place';
import { getProp } from '../props/catalog';
import { rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import type { TreeDungeon, TreePropPlacement } from './schema';

export interface PlacedTree extends PlacedPrefab {
  blueprint: TreeDungeon;
}

/** Origin height that sets the cavern's floor level with the turf, given the first free y of the plot. */
export const treeOriginY = (plotY: number): number => plotY - 1;

/** One anchor in world space, its other fields untouched. */
export function treeAnchor<T extends { x: number; y: number; z: number }>(at: PlacedTree, anchor: T): T {
  return { ...anchor, ...localToWorld(at, anchor.x, anchor.y, anchor.z) };
}

/** The tree's furniture in world space, turned with it. Strongboxes keep their chest id as `tag`. */
export function treeProps(at: PlacedTree): (PlacedProp & { tag?: string })[] {
  return at.blueprint.propPlacements.map((p: TreePropPlacement) => {
    const f = rotatedFootprint(getProp(p.propId), p.rot);
    const a = localToWorld(at, p.x, p.y, p.z), b = localToWorld(at, p.x + f.w - 1, p.y, p.z + f.d - 1);
    return { ...p, x: Math.min(a.x, b.x), y: a.y, z: Math.min(a.z, b.z), rot: ((p.rot + at.rotation) % 4) as PropRotation };
  });
}
