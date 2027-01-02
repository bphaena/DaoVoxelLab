/**
 * The seam to the school-dojo art pack (`src/voxel/dojo`). This is the ONLY file in the game that
 * imports the pack's compound and placement (the prop catalog takes `DOJO_PROPS` alone, by the one
 * line the pack's own header prescribes). Everything else asks `schoolDojoPack()` and falls back
 * to the catalog's buildings where it answers null. Pure: the pack is three.js-free and so is this.
 */
import type { Vec3i } from '../types';
import { DOJO_GLOW_BUDGET, DOJO_PROPS, RUNE_SLOTS, getDojo, placeDojo, stampDojo, type DojoBlueprint, type PlacedDojo } from '../voxel/dojo';
import type { PaletteSource } from '../voxel/prefabs/palette';
import type { PrefabStamp } from '../voxel/prefabs/place';
import type { Rotation } from '../voxel/prefabs/schema';
import type { MicroPropDef } from '../voxel/props/schema';
import type { VoxelWorld } from '../voxel/VoxelWorld';

export type { DojoAnchor, DojoAnchors, DojoArea, DojoBlueprint, DojoDoorPlacement, DojoPropPlacement, PlacedDojo } from '../voxel/dojo';

export interface SchoolDojoPack {
  /** The compound, built once and shared: read-only. */
  blueprint(): DojoBlueprint;
  /** Writes the compound and answers its stamp with the world-space anchors, doors and props. Registering the stamp is the caller's. Throws a RangeError when it does not fit. */
  stamp(world: VoxelWorld, origin: Vec3i, rotation: Rotation, palette?: PaletteSource): PlacedDojo & { stamp: PrefabStamp };
  /** The same world-space anchors, doors and props without writing a voxel. */
  place(origin: Vec3i, rotation: Rotation): PlacedDojo;
  /** The pack's two micro-props (Technique Rune Workbench, Technique Stele). */
  readonly props: readonly MicroPropDef[];
  /** Centres of the workbench's five rune slots on its top, in prop cells: the far one first, then clockwise. */
  readonly runeSlots: readonly (readonly [number, number])[];
  /** Most halo voxels the compound may hold. */
  readonly glowBudget: number;
}

const REAL: SchoolDojoPack = {
  blueprint: getDojo,
  stamp: (world, origin, rotation, palette) => stampDojo(world, origin, rotation, palette),
  place: (origin, rotation) => placeDojo(getDojo(), origin, rotation),
  props: DOJO_PROPS,
  runeSlots: RUNE_SLOTS,
  glowBudget: DOJO_GLOW_BUDGET,
};

/** Whether the pack can be used at all: its compound builds and it brings its two props. */
function usable(): boolean {
  try {
    return getDojo().propPlacements.length > 0 && DOJO_PROPS.length === 2;
  } catch {
    return false;
  }
}

let override: SchoolDojoPack | null | undefined;
let checked: SchoolDojoPack | null | undefined;

/** The pack, or null: the game then stamps the catalog fallback. */
export function schoolDojoPack(): SchoolDojoPack | null {
  if (override !== undefined) return override;
  return (checked ??= usable() ? REAL : null);
}

/**
 * Stand a stub (or null, "the pack is gone") in for the pack; `undefined` puts the real one back.
 * For tests and for backing the pack out: nothing downstream may read `src/voxel/dojo` directly.
 */
export function stubSchoolDojoPack(pack: SchoolDojoPack | null | undefined): void {
  override = pack;
}
