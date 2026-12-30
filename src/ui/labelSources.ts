/**
 * Where the building labels come from: plain lists of `{ name, min, max }` built from data the
 * game already has (the sim layout's place names, the prefab registry's bounds, the cave
 * manifest). No name is invented here; a renamed place shows its new name with no change.
 *
 * Pure (types only), so it is tested against the generated region. A second town is just more
 * entries: call `placeLabels` with its places and prefabs and concatenate the lists.
 */
import type { BuildingLabel, PrefabInfo } from '../types';

/** The slice of a sim layout place this needs (a `PlaceLayout` fits). */
export interface LabelPlace {
  id: string;
  name: string;
  rect?: { x0: number; z0: number; x1: number; z1: number };
}

type PrefabBox = Pick<PrefabInfo, 'name' | 'kind' | 'min' | 'max'>;

/**
 * One label per BUILDING in a layout: every place that has a wall footprint (`rect`) and a
 * prefab of the same name. The footprint is the walls (so "closer than 6" measures from the
 * shop front, not the eaves) and the height is the prefab's, roof included.
 */
export function placeLabels(places: readonly LabelPlace[], prefabs: readonly PrefabBox[]): BuildingLabel[] {
  const out: BuildingLabel[] = [];
  for (const place of places) {
    if (!place.rect) continue;
    const p = prefabs.find((q) => q.kind === 'structure' && q.name === place.name);
    if (!p) continue;
    out.push({
      name: place.name,
      min: { x: place.rect.x0, y: p.min.y, z: place.rect.z0 },
      max: { x: place.rect.x1, y: p.max.y, z: place.rect.z1 },
    });
  }
  return out;
}

/** One label over the union of every structure prefab `match` accepts (a compound such as the Dojo), or null. */
export function groupLabel(name: string, prefabs: readonly PrefabBox[], match: (p: PrefabBox) => boolean): BuildingLabel | null {
  let box: BuildingLabel | null = null;
  for (const p of prefabs) {
    if (p.kind !== 'structure' || !match(p)) continue;
    if (!box) box = { name, min: { ...p.min }, max: { ...p.max } };
    else {
      box.min.x = Math.min(box.min.x, p.min.x);
      box.min.y = Math.min(box.min.y, p.min.y);
      box.min.z = Math.min(box.min.z, p.min.z);
      box.max.x = Math.max(box.max.x, p.max.x);
      box.max.y = Math.max(box.max.y, p.max.y);
      box.max.z = Math.max(box.max.z, p.max.z);
    }
  }
  return box;
}

/** A terrain prefab's name without its tile number ("Stone Guardian Mountain #3" -> "Stone Guardian Mountain"). */
function terrainNameAt(prefabs: readonly PrefabBox[], x: number, z: number): string | null {
  for (const p of prefabs) {
    if (p.kind === 'structure') continue;
    if (x >= p.min.x && x <= p.max.x && z >= p.min.z && z <= p.max.z) return p.name.replace(/\s+#\d+$/, '');
  }
  return null;
}

/** What `regionLabels` reads from a region manifest (a `RegionManifest` fits). */
export interface LabelRegion {
  layout: { places: readonly LabelPlace[] };
  cave?: {
    mouth: { x: number; y: number; z: number };
    entry: { x: number; z: number };
    corridors: readonly { id: string; to: { x: number; z: number } }[];
  };
}

/**
 * Every label of one generated region: its buildings, the Dojo, the quarry and the cave mouth.
 *
 *  - Buildings: `placeLabels`.
 *  - Dojo: the compound of prefabs the generator names "Dojo ..." (walls, gate, training floor).
 *  - Quarry: the `mine` place's own name, over the adit in the quarry face.
 *  - Cave mouth: the timber frame in the cliff, under the name of the mountain it opens into
 *    (the terrain prefab at the inner end of the entry tunnel).
 */
export function regionLabels(region: LabelRegion, prefabs: readonly PrefabBox[]): BuildingLabel[] {
  const out = placeLabels(region.layout.places, prefabs);
  const dojo = groupLabel('Dojo', prefabs, (p) => p.name.startsWith('Dojo '));
  if (dojo) out.push({ ...dojo, open: true });
  const mine = region.layout.places.find((p) => p.id === 'mine');
  if (mine) {
    const adit = groupLabel(mine.name, prefabs, (p) => p.name === 'Quarry Adit');
    if (adit) out.push({ ...adit, open: true });
  }
  const cave = region.cave;
  if (cave) {
    const inner = cave.corridors.find((c) => c.id === 'entry')?.to ?? cave.entry;
    const name = terrainNameAt(prefabs, inner.x, inner.z);
    if (name) {
      // The mouth frame: posts 4 either side of the centre line, a lintel 6 above the floor and
      // a crystal on top, standing 3 cells inside the `mouth` feet cell.
      out.push({
        name,
        min: { x: cave.mouth.x - 5, y: cave.mouth.y, z: cave.mouth.z - 3 },
        max: { x: cave.mouth.x + 5, y: cave.mouth.y + 7, z: cave.mouth.z - 3 },
        open: true,
      });
    }
  }
  return out;
}
