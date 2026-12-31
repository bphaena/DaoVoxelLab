/**
 * Putting mega-structures to work: re-skin one, find its height on a plot, and turn its furniture
 * anchors into world props. Pure logic. Stamping itself is the prefab library's:
 *
 *   const hall = withPalette(getMegaStructure('imperial_throne_palace'), 'frost_sanctum');
 *   const origin = { x, y: megaOriginY(hall, surfaceOriginY(world, hall, x, z)), z };
 *   const stamp = stampBlueprint(world, hall, origin, rotation);
 *   new PropField(world, megaProps(hall, origin, rotation));
 */
import type { Vec3i } from '../../types';
import { measureCost } from '../prefabs/builder';
import type { Rotation } from '../prefabs/schema';
import { getProp } from '../props/catalog';
import { barrierCells } from '../props/field';
import { propBounds, rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import { applyPalette, type PaletteThemeId } from './palettes';
import type { MegaPropAnchor, MegaStructure } from './schema';

/** The same building in another region's colours. Costs are read off the new blocks. */
export function withPalette(mega: MegaStructure, theme: PaletteThemeId): MegaStructure {
  const grid = applyPalette(mega.grid, theme);
  return { ...mega, grid, theme, materialCost: measureCost(grid) };
}

/** Origin height that sets the building level with the land, given the first free y of the plot. */
export const megaOriginY = (mega: MegaStructure, plotY: number): number => plotY - mega.groundY;

/** The furniture of a placed mega-structure in world space, turned with the building. */
export function megaProps(mega: MegaStructure, origin: Vec3i, rotation: Rotation = 0): PlacedProp[] {
  const { x: w, z: d } = mega.dims;
  return mega.props.map((a) => {
    const def = getProp(a.propId), f = rotatedFootprint(def, a.rot);
    const cx = a.x + f.w / 2, cz = a.z + f.d / 2;
    const [rx, rz] = rotation === 0 ? [cx, cz] : rotation === 1 ? [d - cz, cx] : rotation === 2 ? [w - cx, d - cz] : [cz, w - cx];
    const rot = ((a.rot + rotation) % 4) as PropRotation, g = rotatedFootprint(def, rot);
    const placed: PlacedProp = { propId: a.propId, x: origin.x + rx - g.w / 2, y: origin.y + a.y, z: origin.z + rz - g.d / 2, rot };
    if (a.variant !== undefined) placed.variant = a.variant;
    return placed;
  });
}

/** Why a piece of furniture cannot stand where it is anchored, one line each. Empty when all is well. */
export function propProblems(mega: MegaStructure): string[] {
  const g = mega.grid, out: string[] = [];
  const boxes: { a: MegaPropAnchor; min: { x: number; y: number; z: number }; max: { x: number; y: number; z: number } }[] = [];
  for (const a of mega.props) {
    const def = getProp(a.propId), b = propBounds(def, a), at = `${a.propId} at ${a.x},${a.y},${a.z}`;
    for (let y = Math.floor(b.min.y); y < b.max.y; y++)
      for (let z = Math.floor(b.min.z); z < b.max.z; z++)
        for (let x = Math.floor(b.min.x); x < b.max.x; x++) {
          if (!g.inside(x, y, z)) out.push(`${at} leaves the plot`);
          else if (g.isBlock(x, y, z)) out.push(`${at} is stuck in the block at ${x},${y},${z}`);
        }
    if (def.mount === 'ceiling') {
      const mx = Math.floor((b.min.x + b.max.x) / 2), mz = Math.floor((b.min.z + b.max.z) / 2);
      if (!g.isBlock(mx, Math.round(b.max.y), mz)) out.push(`${at} hangs from nothing`);
    } else {
      const cells = barrierCells({ ...def, solid: true }, a);
      const foot = Math.min(...cells.map((c) => c.y));
      if (a.y !== foot) out.push(`${at} does not stand on whole-voxel height`);
      for (const c of cells) if (c.y === foot && !g.isBlock(c.x, c.y - 1, c.z)) out.push(`${at} has no floor under ${c.x},${c.z}`);
    }
    for (const o of boxes) if ((['x', 'y', 'z'] as const).every((k) => b.min[k] < o.max[k] && o.min[k] < b.max[k])) out.push(`${at} overlaps ${o.a.propId} at ${o.a.x},${o.a.y},${o.a.z}`);
    boxes.push({ a, min: b.min, max: b.max });
  }
  return [...new Set(out)];
}
