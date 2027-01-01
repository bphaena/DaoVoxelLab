/**
 * blast / chip — how block damage reaches the world. Pure (no three.js, no DOM), tested in Node.
 *
 * `blast` is what `voxel.explode` carves with: it walks the same ragged sphere as
 * `VoxelWorld.carveSphere`, takes the blast's power (shaped by `blastProfile`) against each
 * block's hardness off its durability, and removes the blocks that reach zero exactly as
 * `carveSphere` removes them (never Bedrock, Barrier or the y == 0 layer; water and crops go
 * silently; every solid block removed is returned for debris and prefab bookkeeping).
 * `chip` is the one-voxel melee counterpart.
 */
import { BlockId, INDESTRUCTIBLE, SOLID } from './blocks';
import type { Durability } from './Durability';
import { BLOCK_HARDNESS, blastProfile, effective, type TierName } from './hardness';
import type { VoxelRecord, VoxelWorld } from './VoxelWorld';

/** Power of an explosion whose caller names none: breaches Medium blocks in one hit. */
export const DEFAULT_BLAST_POWER = 200;
/** Raggedness of the blast's rim, as `carveSphere`'s default. */
const JITTER = 0.35;

/** `VoxelWorld`'s rim hash, so a blast that overwhelms everything leaves `carveSphere`'s crater. */
function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967295;
}

/** What a blast did besides removing blocks. Pass one to `blast` to have it filled in. */
export interface BlastStats {
  /** Solid blocks left standing with less durability than before. */
  cracked: number;
  /** Solid blocks in the sphere whose armor turned the blast away altogether. */
  resisted: number;
  /** Of those, Warded blocks (the caller shows the ward ripple). */
  warded: number;
}

export function blast(
  world: VoxelWorld,
  durability: Durability,
  position: { x: number; y: number; z: number },
  radius: number,
  power: number,
  stats?: BlastStats,
): VoxelRecord[] {
  const removed: VoxelRecord[] = [];
  if (stats) stats.cracked = stats.resisted = stats.warded = 0;
  const cx = position.x, cy = position.y, cz = position.z;
  if (!(radius > 0) || !(power > 0) || !Number.isFinite(cx + cy + cz + radius + power)) return removed;
  const ragged = JITTER * Math.min(1.5, radius * 0.5);
  const x0 = Math.floor(cx - radius), x1 = Math.floor(cx + radius);
  const y0 = Math.max(1, Math.floor(cy - radius)), y1 = Math.min(world.sizeY - 1, Math.floor(cy + radius));
  const z0 = Math.floor(cz - radius), z1 = Math.floor(cz + radius);
  for (let y = y0; y <= y1; y++) {
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        const id = world.getBlock(x, y, z);
        if (id === BlockId.Air || INDESTRUCTIBLE[id] === 1) continue;
        const dx = x + 0.5 - cx, dy = y + 0.5 - cy, dz = z + 0.5 - cz;
        const d2 = dx * dx + dy * dy + dz * dz;
        const r = radius - ragged * hash3(x, y, z);
        if (d2 > r * r) continue;
        const tier = BLOCK_HARDNESS[id];
        const hit = effective(blastProfile(Math.sqrt(d2), radius) * power, tier, 'blast');
        if (SOLID[id] !== 1) {
          // Water, crops and saplings hold no cracks: touched is gone.
          if (hit > 0) world.setBlock(x, y, z, BlockId.Air);
          continue;
        }
        if (!(hit > 0)) {
          if (stats) {
            stats.resisted++;
            if (tier.name === 'warded') stats.warded++;
          }
          continue;
        }
        const result = durability.damage(x, y, z, hit);
        if (result === 'broken') {
          if (world.setBlock(x, y, z, BlockId.Air)) removed.push({ x, y, z, id });
        } else if (result === 'cracked' && stats) stats.cracked++;
      }
    }
  }
  return removed;
}

export interface ChipResult {
  /** 'broken': the voxel is Air now. 'none': the block took nothing (see `tier`). */
  result: 'none' | 'cracked' | 'broken';
  /** The block that was struck (as it was before the blow). */
  id: BlockId;
  tier: TierName;
  /** Its crack stage after the blow (0 when it broke or took nothing and was pristine). */
  stage: 0 | 1 | 2 | 3;
}

/** One melee blow of `power` on one voxel. A block that breaks is removed from the world. */
export function chip(world: VoxelWorld, durability: Durability, x: number, y: number, z: number, power: number): ChipResult {
  x = Math.floor(x);
  y = Math.floor(y);
  z = Math.floor(z);
  const id = world.getBlock(x, y, z);
  const tier = BLOCK_HARDNESS[id];
  const hit = SOLID[id] === 1 ? effective(power, tier, 'melee') : 0;
  let result = hit > 0 ? durability.damage(x, y, z, hit) : 'none';
  if (result === 'broken' && !world.setBlock(x, y, z, BlockId.Air)) result = 'none';
  return { result, id, tier: tier.name, stage: result === 'broken' ? 0 : durability.stage(x, y, z) };
}
