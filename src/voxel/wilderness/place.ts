/**
 * Siting — bed a set-piece into uneven land. Pure logic (no three.js, no DOM).
 *
 *   const piece = getSetPiece('bandit_ambush_camp');
 *   const y = siteGroundY(world, piece, x, z);
 *   if (!siteProblem(world, piece, { x, y, z })) {
 *     const stamp = stampSetPiece(world, piece, { x, y, z });
 *     const furniture = new PropField(world, pieceProps(stamp));
 *   }
 *   ...a season later, nobody having raided it: upgradeSetPiece(world, stamp, next)
 *
 * The stamp is a normal PrefabStamp, so registerStamp / releaseStamp / removeStamp all apply.
 */
import type { Vec3i } from '../../types';
import { BlockId as B, SOLID } from '../blocks';
import type { VoxelWorld } from '../VoxelWorld';
import { getProp } from '../props/catalog';
import { rotatedFootprint, type PlacedProp, type PropRotation } from '../props/placement';
import { hash } from '../prefabs/builder';
import { OUTWARD, localToWorld, placementProblem, removeStamp, stampBlueprint, type PrefabStamp } from '../prefabs/place';
import { Unchanged, rotateSide, rotateXZ, rotatedDims, type LocalCell, type Rotation } from '../prefabs/schema';
import type { WildernessSetPiece } from './schema';

/** How far the land is reshaped around the apron, and the steepest site it can absorb. */
const BLEND_REACH = 10;
const BLEND_SLOPE = 0.8;
export const MAX_RELIEF = 7;
const RAMP_REACH = 20;
const SKIRT_DEPTH = 24;

const TRUNKS: ReadonlySet<number> = new Set([B.PineTrunk, B.Bamboo]);
const LEAVES: ReadonlySet<number> = new Set([B.PineLeaves, B.BambooLeaves, B.BlossomLeaves]);

export interface SetPieceStamp extends PrefabStamp {
  blueprint: WildernessSetPiece;
  /** Minimum corner of the rotated footprint; y is the ground layer (outside feet stand at y + 1). */
  ground: Vec3i;
}

/** Top solid voxel of the land in a column, looking through trees. */
export function landY(world: VoxelWorld, x: number, z: number): number {
  for (let y = world.sizeY - 1; y > 0; y--) {
    const id = world.getBlock(x, y, z);
    if (SOLID[id] === 1 && !TRUNKS.has(id) && !LEAVES.has(id)) return y;
  }
  return 0;
}

/** World columns [x, z] of the piece's apron. */
function apronColumns(piece: WildernessSetPiece, at: { x: number; z: number }, r: Rotation): [number, number][] {
  const { dims, grid, groundY } = piece, out: [number, number][] = [];
  for (let z = 0; z < dims.z; z++)
    for (let x = 0; x < dims.x; x++) {
      if (grid.get(x, groundY, z) === Unchanged) continue; // hollow ground is still ours
      const c = rotateXZ(x, z, dims.x, dims.z, r);
      out.push([at.x + c.x, at.z + c.z]);
    }
  return out;
}

/** Ground layer that moves the least earth: the median land height under the apron. */
export function siteGroundY(world: VoxelWorld, piece: WildernessSetPiece, x: number, z: number, rotation: Rotation = 0): number {
  const h = apronColumns(piece, { x, z }, rotation).map(([cx, cz]) => landY(world, cx, cz)).sort((a, b) => a - b);
  return Math.max(piece.groundY + 1, h[h.length >> 1]);
}

/** Why a piece should not go there, or null when it fits. `at.y` is the ground layer. */
export function siteProblem(world: VoxelWorld, piece: WildernessSetPiece, at: Vec3i, rotation: Rotation = 0): string | null {
  const problem = placementProblem(world, { blueprint: piece, origin: { x: at.x, y: at.y - piece.groundY, z: at.z }, rotation }, 'surface');
  if (problem) return problem;
  let wet = 0;
  const columns = apronColumns(piece, at, rotation);
  for (const [x, z] of columns) {
    const h = landY(world, x, z);
    if (Math.abs(h - at.y) > MAX_RELIEF) return 'too steep';
    if (world.getBlock(x, h + 1, z) === B.Water) wet++;
  }
  return wet > columns.length * 0.1 ? 'under water' : null;
}

/** World cell of a local anchor (spawn, loot, fire, spot). */
export const anchorToWorld = (stamp: SetPieceStamp, cell: LocalCell): Vec3i => localToWorld(stamp, cell.x, cell.y, cell.z);

/** The piece's furniture as world placements, ready for PropField or PropRenderer. */
export function pieceProps(stamp: SetPieceStamp): PlacedProp[] {
  const { blueprint: { dims, propPlacements }, origin, rotation } = stamp;
  return propPlacements.map((p) => {
    const def = getProp(p.propId), local = rotatedFootprint(def, p.rot);
    // Turn the middle of the footprint, then step back to its new minimum corner.
    const mid = rotateXZ(p.x + local.w / 2 - 0.5, p.z + local.d / 2 - 0.5, dims.x, dims.z, rotation);
    const rot = (((p.rot ?? 0) + rotation) % 4) as PropRotation, turned = rotatedFootprint(def, rot);
    return { ...p, rot, x: origin.x + mid.x + 0.5 - turned.w / 2, y: origin.y + p.y, z: origin.z + mid.z + 0.5 - turned.d / 2 };
  });
}

/**
 * Write a set-piece into the world: fell the trees in its way, ease the land around it up or
 * down to its ground layer, lay a walkable ramp out of every entry, stamp the voxels, and carry
 * the apron down to solid ground on stone footings.
 */
export function stampSetPiece(world: VoxelWorld, piece: WildernessSetPiece, at: Vec3i, rotation: Rotation = 0): SetPieceStamp {
  const problem = placementProblem(world, { blueprint: piece, origin: { x: at.x, y: at.y - piece.groundY, z: at.z }, rotation }, 'surface');
  if (problem) throw new RangeError(`cannot place ${piece.id}: ${problem}`);
  const previous = new Map<number, B>();
  const write = (x: number, y: number, z: number, id: B): void => {
    const old = world.getBlock(x, y, z);
    if (world.setBlock(x, y, z, id) && !previous.has(world.index(x, y, z))) previous.set(world.index(x, y, z), old);
  };

  /** Cut a whole tree, not just the trunk voxels in the way. */
  const fell = (x0: number, y0: number, z0: number): void => {
    const stack = [[x0, y0, z0]];
    while (stack.length) {
      const [x, y, z] = stack.pop()!;
      const id = world.getBlock(x, y, z);
      if (!TRUNKS.has(id) && !LEAVES.has(id)) continue;
      write(x, y, z, B.Air);
      for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (Math.max(Math.abs(x + dx - x0), Math.abs(z + dz - z0)) <= 5) stack.push([x + dx, y + dy, z + dz]);
      }
    }
  };
  const clearTrees = (x: number, z: number, from: number): void => {
    for (let y = from; y < world.sizeY; y++) if (TRUNKS.has(world.getBlock(x, y, z))) fell(x, y, z);
  };
  /** Raise or lower one column of land. `paved` is laid on top; otherwise it keeps its own turf. */
  const shape = (x: number, z: number, target: number, paved = false): void => {
    if (!world.inBounds(x, target, z)) return;
    const land = landY(world, x, z), turf = world.getBlock(x, land, z);
    if (land === target && !paved) return;
    clearTrees(x, z, land + 1);
    for (let y = land + 1; y < target; y++) write(x, y, z, B.Dirt);
    if (land < target) write(x, land, z, turf === B.Grass ? B.Dirt : turf);
    for (let y = target + 1; y <= land; y++) write(x, y, z, B.Air);
    write(x, target, z, paved ? (hash(x, 0, z, 251) < 0.4 ? B.Cobble : B.Dirt) : turf);
  };

  // ---- the land around the apron eases towards its level
  const apron = apronColumns(piece, at, rotation);
  const own = new Set(apron.map(([x, z]) => x + z * world.sizeX));
  const rim = apron.filter(([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => !own.has(x + dx + (z + dz) * world.sizeX)));
  for (const [x, z] of apron) clearTrees(x, z, landY(world, x, z) + 1);
  const size = rotatedDims(piece.dims, rotation);
  for (let z = Math.max(0, at.z - BLEND_REACH); z < Math.min(world.sizeZ, at.z + size.z + BLEND_REACH); z++)
    for (let x = Math.max(0, at.x - BLEND_REACH); x < Math.min(world.sizeX, at.x + size.x + BLEND_REACH); x++) {
      if (own.has(x + z * world.sizeX)) continue;
      let d = Infinity;
      for (const [rx, rz] of rim) d = Math.min(d, Math.hypot(rx - x, rz - z));
      if (d > BLEND_REACH) continue;
      const slack = Math.floor(d * BLEND_SLOPE), land = landY(world, x, z);
      shape(x, z, Math.max(at.y - slack, Math.min(at.y + slack, land)));
    }

  // ---- a ramp out of every entry, one step at a time (every other voxel for carts)
  const road = new Set<number>();
  for (const e of piece.entries) {
    const { dims } = piece, mid = (n: number) => (e.side === 'N' || e.side === 'S' ? { x: e.offset, z: n } : { x: n, z: e.offset });
    const c = mid(e.side === 'N' || e.side === 'W' ? 0 : (e.side === 'S' ? dims.z : dims.x) - 1);
    const edge = rotateXZ(c.x, c.z, dims.x, dims.z, rotation), out = OUTWARD[rotateSide(e.side, rotation)];
    const half = (e.width - 1) / 2, run = e.carts ? 2 : 1;
    let level = at.y, since = run;
    for (let k = 1; k <= RAMP_REACH; k++) {
      const x = at.x + edge.x + out.x * k, z = at.z + edge.z + out.z * k;
      if (!world.inBounds(x, 0, z)) break;
      const across = (t: number): [number, number] => [x + (out.x ? 0 : t), z + (out.x ? t : 0)];
      const land = landY(world, x, z);
      since++;
      if (land !== level && since >= run && k > 1) {
        level += Math.sign(land - level);
        since = 0;
      }
      let flush = land === level;
      for (let t = -half; t <= half; t++) {
        const [cx, cz] = across(t);
        if (landY(world, cx, cz) !== level) flush = false;
        shape(cx, cz, level, k <= 3 || land !== level);
        road.add(cx + cz * world.sizeX);
      }
      for (const t of [-half - 1, half + 1]) {
        const [cx, cz] = across(t), h = landY(world, cx, cz);
        if (world.inBounds(cx, 0, cz) && !own.has(cx + cz * world.sizeX)) shape(cx, cz, Math.max(level - 1, Math.min(level + 1, h)));
      }
      if (flush && k > 3) break;
    }
  }

  // ---- fill the one-column holes that easing and ramps leave behind: they trip feet and wheels
  const lift = RAMP_REACH + 1, cache = new Map<number, number>();
  const heightAt = (x: number, z: number): number => {
    const k = x + z * world.sizeX;
    if (own.has(k)) return at.y;
    let h = cache.get(k);
    if (h === undefined) cache.set(k, (h = landY(world, x, z)));
    return h;
  };
  for (let pass = 0; pass < 3; pass++)
    for (let z = Math.max(1, at.z - lift); z < Math.min(world.sizeZ - 1, at.z + size.z + lift); z++)
      for (let x = Math.max(1, at.x - lift); x < Math.min(world.sizeX - 1, at.x + size.x + lift); x++) {
        const k = x + z * world.sizeX;
        if (own.has(k) || road.has(k)) continue;
        const h = heightAt(x, z), above = [heightAt(x + 1, z), heightAt(x - 1, z), heightAt(x, z + 1), heightAt(x, z - 1)].filter((n) => n > h);
        if (above.length < 3 || world.getBlock(x, h + 1, z) === B.Water) continue;
        shape(x, z, Math.min(...above));
        cache.set(k, Math.min(...above));
      }

  // ---- the piece itself, then its footings
  const stamp = stampBlueprint(world, piece, { x: at.x, y: at.y - piece.groundY, z: at.z }, rotation, { skirtDepth: 0 });
  for (const [i, id] of stamp.previous) if (!previous.has(i)) previous.set(i, id);
  const rooms = new Set(stamp.carved);
  for (const [x, z] of apron) {
    for (let y = at.y - 1; y >= Math.max(1, at.y - SKIRT_DEPTH); y--) {
      const i = world.index(x, y, z);
      if (stamp.voxels.has(i) || rooms.has(i)) continue;
      if (SOLID[world.data[i]] === 1) break;
      const h = hash(x, y, z, 253), id = h < 0.5 ? B.Stone : h < 0.8 ? B.Cobble : B.CobbleMossy;
      write(x, y, z, id);
      stamp.voxels.set(i, id);
      stamp.min.y = Math.min(stamp.min.y, y);
    }
  }
  return { ...stamp, blueprint: piece, previous, ground: { ...at } };
}

/** Replace a standing piece with the one it grows into, on the same plot, facing and ground. */
export function upgradeSetPiece(world: VoxelWorld, stamp: SetPieceStamp, next: WildernessSetPiece): SetPieceStamp {
  const from = stamp.blueprint;
  if (from.upgradeTo !== next.id) throw new Error(`${from.id} grows into ${from.upgradeTo ?? 'nothing'}, not ${next.id}`);
  const problem = placementProblem(world, { blueprint: next, origin: { ...stamp.ground, y: stamp.ground.y - next.groundY }, rotation: stamp.rotation }, 'surface');
  if (problem) throw new RangeError(`cannot place ${next.id}: ${problem}`);
  removeStamp(world, stamp);
  return stampSetPiece(world, next, stamp.ground, stamp.rotation);
}
