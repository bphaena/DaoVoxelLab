/**
 * Wilds — what grows and lies between the towns: the woods and meadows of Jade Serpent Valley,
 * the bamboo of the river banks, the lone pines and boulders of the South Downs, the scrub and
 * rock spires of the red country. Pure and deterministic.
 *
 * None of it is registered here: it is planted before the ground tiles, so each tile owns the
 * trees that stand on it and the hammer mends a felled wood with its tile.
 */
import { BlockId as B } from './blocks';
import { gorgeDistance, isRedGround, riverX } from './RealmTerrain';
import { groundTop } from './SiteTools';
import { vnoise } from './Terrain';
import { hash } from './TownGenerator';
import type { VoxelWorld } from './VoxelWorld';

/**
 * Crane-Pine Wood: the pines the Mountain Dojo's trail climbs through, between the Trade Road and
 * the dojo's gate. It stops short of the gate's forecourt (which the dojo keeps clear).
 */
export const CRANE_PINE_WOOD = { name: 'Crane-Pine Wood', x: 274, z: 222, radius: 40 } as const;

export interface WildsOptions {
  /** Columns nothing may be planted on (towns, the road, camps). Crowns keep two voxels clear of them. */
  keepClear(x: number, z: number): boolean;
  /** Woods that are named on the map: dense stands around a point. */
  woods?: readonly { x: number; z: number; radius: number }[];
}

type Put = (x: number, y: number, z: number, id: B) => void;

function pine(put: Put, x: number, y: number, z: number, seed: number, small = false): void {
  const height = small ? 3 + Math.floor(hash(x, z, seed) * 2) : 7 + Math.floor(hash(x, z, seed) * 4);
  for (let k = 0; k < height; k++) put(x, y + k, z, B.PineTrunk);
  const pads = small ? 2 : 3 + (hash(x, z, seed + 1) < 0.5 ? 1 : 0);
  for (let p = 0; p < pads; p++) {
    const py = y + height - 1 - p * (small ? 1 : 2);
    const radius = (small ? 1.1 : 1.6) + p * (small ? 0.6 : 0.75);
    const ox = small ? 0 : Math.round((hash(x + p, z, seed + 2) - 0.5) * 2.4);
    const oz = small ? 0 : Math.round((hash(x, z + p, seed + 3) - 0.5) * 2.4);
    const ri = Math.ceil(radius);
    for (let dz = -ri; dz <= ri; dz++)
      for (let dx = -ri; dx <= ri; dx++) {
        const d = Math.hypot(dx, dz);
        if (d > radius + 0.3 * (hash(x + dx, z + dz, seed + p) - 0.5)) continue;
        put(x + ox + dx, py, z + oz + dz, B.PineLeaves);
        if (d < radius - 1.2) put(x + ox + dx, py + 1, z + oz + dz, B.PineLeaves);
      }
  }
  put(x, y + height, z, B.PineLeaves);
}

/** A round-crowned tree: valley oak (light and dark green) or a plum in blossom. */
function broadleaf(put: Put, x: number, y: number, z: number, seed: number, blossom: boolean): void {
  const trunk = 3 + Math.floor(hash(x, z, seed) * 3);
  for (let k = 0; k < trunk; k++) put(x, y + k, z, B.WoodDark);
  const rad = blossom ? 3.2 : 2.7 + hash(x, z, seed + 1) * 1.1;
  const cy = y + trunk + rad * 0.45;
  const ri = Math.ceil(rad);
  for (let dy = -ri; dy <= ri; dy++)
    for (let dz = -ri; dz <= ri; dz++)
      for (let dx = -ri; dx <= ri; dx++) {
        const d = Math.hypot(dx, dy * 1.35, dz);
        const hh = hash(x + dx * 7 + dy * 13, z + dz * 5 - dy * 3, seed + 4);
        if (d > rad - hh * 1.1) continue;
        const yy = Math.round(cy + dy);
        if (yy < y + 2) continue;
        put(x + dx, yy, z + dz, blossom ? B.BlossomLeaves : hh < 0.3 || dy < 0 ? B.PineLeaves : B.BambooLeaves);
      }
}

function bamboo(put: Put, x: number, y: number, z: number, seed: number): void {
  for (const [dx, dz] of [[0, 0], [1, 1], [-1, 1], [1, -1], [-2, 0], [0, 2]] as const) {
    if (hash(x + dx, z + dz, seed + 9) < 0.25) continue;
    const height = 5 + Math.floor(hash(x + dx, z + dz, seed) * 5);
    for (let k = 0; k < height; k++) put(x + dx, y + k, z + dz, B.Bamboo);
    put(x + dx, y + height, z + dz, B.BambooLeaves);
    put(x + dx + 1, y + height - 1, z + dz, B.BambooLeaves);
    put(x + dx, y + height - 2, z + dz - 1, B.BambooLeaves);
  }
}

function boulder(put: Put, x: number, y: number, z: number, seed: number, rock: B, moss: B): void {
  const big = hash(x, z, seed + 5) < 0.3 ? 1 : 0;
  for (let dy = 0; dy <= 2 + big; dy++)
    for (let dz = -1 - big; dz <= 1 + big; dz++)
      for (let dx = -1 - big; dx <= 1 + big; dx++) {
        if (Math.abs(dx) + Math.abs(dz) + dy * 1.2 > 1.6 + big + hash(x + dx, z + dz + dy, seed) * 1.4) continue;
        put(x + dx, y + dy, z + dz, hash(x + dx, z + dz, seed + dy) < 0.3 ? moss : rock);
      }
}

/** A weathered red-rock spire: a stump of the mesa the wind left standing. */
function spire(put: Put, x: number, y: number, z: number, seed: number): void {
  const height = 3 + Math.floor(hash(x, z, seed) * 5);
  for (let k = 0; k < height; k++) {
    const wide = k < height * 0.45;
    const id = (y + k) % 6 === 3 ? B.RedRockDark : B.RedRock;
    put(x, y + k, z, id);
    if (wide) {
      put(x + 1, y + k, z, id);
      put(x, y + k, z + 1, id);
      if (k < 2) put(x + 1, y + k, z + 1, id);
    }
  }
}

function snag(put: Put, x: number, y: number, z: number, seed: number): void {
  const height = 3 + Math.floor(hash(x, z, seed) * 3);
  for (let k = 0; k < height; k++) put(x, y + k, z, B.PineTrunk);
  put(x + (hash(x, z, seed + 1) < 0.5 ? 1 : -1), y + height - 2, z, B.PineTrunk);
}

/** Plant the wilds. Returns how many things were planted (for the tests). */
export function plantWilds(world: VoxelWorld, opts: WildsOptions): number {
  const put: Put = (x, y, z, id) => {
    if (world.inBounds(x, y, z) && world.getBlock(x, y, z) === B.Air) world.setBlock(x, y, z, id);
  };
  const woods = opts.woods ?? [];
  const CELL = 5;
  let planted = 0;
  for (let gz = 1; gz * CELL < world.sizeZ - CELL; gz++)
    for (let gx = 1; gx * CELL < world.sizeX - CELL; gx++) {
      const x = gx * CELL + Math.floor(hash(gx, gz, 141) * CELL), z = gz * CELL + Math.floor(hash(gx, gz, 142) * CELL);
      if (x < 4 || z < 4 || x >= world.sizeX - 4 || z >= world.sizeZ - 4) continue;
      let blocked = false;
      for (let dz = -3; dz <= 3 && !blocked; dz += 3) for (let dx = -3; dx <= 3; dx += 3) if (opts.keepClear(x + dx, z + dz)) blocked = true;
      if (blocked) continue;
      const top = groundTop(world, x, z);
      const ground = world.getBlock(x, top, z);
      if (world.getBlock(x, top + 1, z) !== B.Air) continue; // water, or somebody's wall
      // Level footing: nothing grows out of a cliff face.
      let level = true;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) if (Math.abs(groundTop(world, x + dx, z + dz) - top) > 1) level = false;
      if (!level) continue;
      const r = hash(x, z, 143), seed = 150 + ((gx * 7 + gz * 13) % 40);
      const y = top + 1;
      const dRiver = Math.abs(x - riverX(z));

      if (isRedGround(x, z) || ground === B.RedSand || ground === B.RedRock || ground === B.RedRockDark) {
        // ---- red country: scrub, snags and spires; nothing on the town's own floor
        if (gorgeDistance(x, z) <= 1) continue;
        if (r < 0.05) pine(put, x, y, z, seed, true);
        else if (r < 0.075) snag(put, x, y, z, seed);
        else if (r < 0.13) spire(put, x, y, z, seed);
        else if (r < 0.16) boulder(put, x, y, z, seed, B.RedRock, B.RedRockDark);
        else continue;
        planted++;
        continue;
      }
      if (ground !== B.Grass) {
        // Rock: the odd pine clinging to a mountain ledge.
        if (ground === B.Stone && r < 0.06 && top < 40) {
          pine(put, x, y, z, seed);
          planted++;
        }
        continue;
      }
      if (dRiver < 18 && r < 0.2) {
        bamboo(put, x, y, z, seed);
        planted++;
        continue;
      }
      let wood = 0;
      for (const w of woods) wood = Math.max(wood, 1 - Math.hypot(x - w.x, z - w.z) / w.radius);
      const patch = vnoise(x / 46, z / 46, 131);
      const dense = wood > 0 ? 0.62 : patch > 0.58 ? 0.5 : 0;
      if (dense > 0) {
        if (r < dense) {
          if (hash(x, z, 144) < (wood > 0 ? 0.75 : 0.45)) pine(put, x, y, z, seed);
          else broadleaf(put, x, y, z, seed, false);
          planted++;
        }
        continue;
      }
      // Open meadow and downs: lone trees, a plum here and there, field stones.
      if (r < 0.03) pine(put, x, y, z, seed);
      else if (r < 0.055) broadleaf(put, x, y, z, seed, false);
      else if (r < 0.065) broadleaf(put, x, y, z, seed, true);
      else if (r < 0.09) boulder(put, x, y, z, seed, B.Stone, B.CobbleMossy);
      else continue;
      planted++;
    }
  return planted;
}
