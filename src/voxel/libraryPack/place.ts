/** Puts the archive in a world: voxels, then its anchors and furniture turned to match. Pure logic. */
import type { Vec3i } from '../../types';
import type { PlacedProp, PropRotation } from '../props/placement';
import type { MicroPropDef } from '../props/schema';
import { localToWorld, stampBlueprint, type PlacedPrefab, type PrefabStamp, type StampOptions } from '../prefabs/place';
import type { PaletteSource } from '../prefabs/palette';
import { rotateSide, type PrefabBlueprint, type Rotation } from '../prefabs/schema';
import { LIBRARY_ANCHORS, LIBRARY_PROP_PLACEMENTS, grandImperialArchive, type LibraryAnchor, type LibraryAnchors, type LibraryProp } from './archive';
import { LIBRARY_PROPS } from './props';

/** A world-space prop seed: `PropField` takes it as it is once the pack's props are in the catalog. */
export type PlacedLibraryProp = PlacedProp & { tag: string };

export interface LibraryStamp {
  stamp: PrefabStamp;
  /** World feet cells; `facing` is turned with the building. */
  anchors: LibraryAnchors;
  props: PlacedLibraryProp[];
}

export const getLibrary = (): PrefabBlueprint => grandImperialArchive;

const BY_ID = new Map(LIBRARY_PROPS.map((p) => [p.id, p]));

export function getLibraryProp(id: string): MicroPropDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown library prop '${id}'`);
  return def;
}

/** Turn and shift a prop placed in local blueprint space (its corner may sit on a half voxel). */
function propToWorldSeed(placed: PlacedPrefab, p: LibraryProp): PlacedLibraryProp {
  const { w: fw, d: fd } = getLibraryProp(p.propId).footprintVoxels;
  const w = p.rot % 2 === 0 ? fw : fd, d = p.rot % 2 === 0 ? fd : fw;
  const { x: W, z: D } = placed.blueprint.dims;
  const [x, z] = [
    [p.x, p.z],
    [D - p.z - d, p.x],
    [W - p.x - w, D - p.z - d],
    [p.z, W - p.x - w],
  ][placed.rotation];
  return {
    propId: p.propId,
    x: placed.origin.x + x,
    y: placed.origin.y + p.y,
    z: placed.origin.z + z,
    rot: ((p.rot + placed.rotation) % 4) as PropRotation,
    tag: p.tag ?? '',
  };
}

export function libraryProps(placed: PlacedPrefab): PlacedLibraryProp[] {
  return LIBRARY_PROP_PLACEMENTS.map((p) => propToWorldSeed(placed, p));
}

export function libraryAnchors(placed: PlacedPrefab): LibraryAnchors {
  const turn = (a: LibraryAnchor): LibraryAnchor => ({ ...localToWorld(placed, a.x, a.y, a.z), facing: rotateSide(a.facing, placed.rotation) });
  const A = LIBRARY_ANCHORS, [r1, r2, r3, r4] = A.readingSpots, [m1, m2, m3] = A.royalManualPedestals;
  return {
    entrance: turn(A.entrance),
    librarianDesk: turn(A.librarianDesk),
    historianDesk: turn(A.historianDesk),
    readingSpots: [turn(r1), turn(r2), turn(r3), turn(r4)],
    royalVaultDoor: turn(A.royalVaultDoor),
    royalManualPedestals: [turn(m1), turn(m2), turn(m3)],
    copyingCorner: turn(A.copyingCorner),
    observatory: turn(A.observatory),
  };
}

/**
 * Stamp the archive with its floor layer at `origin.y`, optionally in a region's palette. Register
 * the result with `registerStamp(registry, world, library.stamp)` to make it hammer-repairable.
 */
export function stampLibrary(world: Parameters<typeof stampBlueprint>[0], origin: Vec3i, rotation: Rotation = 0, palette?: PaletteSource): LibraryStamp {
  const opts: StampOptions = palette === undefined ? {} : { remap: palette };
  const stamp = stampBlueprint(world, grandImperialArchive, origin, rotation, opts);
  return { stamp, anchors: libraryAnchors(stamp), props: libraryProps(stamp) };
}
