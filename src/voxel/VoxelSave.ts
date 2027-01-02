/**
 * VoxelSave: the voxel half of a save file. Pure: no three.js, no DOM.
 *
 * What is written is what differs from the generated world, and nothing that can be rebuilt
 * from it:
 *   chunks      every chunk that differs from the sealed world, run-length coded, base64
 *   durability  what is left of each cracked block (`Durability.serialize`)
 *   stamps      the buildings commissioned since generation, in the order they were registered
 *               (so each gets the prefab id the sim's build jobs know it by), each with the
 *               palette theme of the town that ordered it
 *   props       ids of the shattered micro-props, and the loose ones that lie away from home
 *   doors       the doors that stand open
 *
 * Loading puts the sealed world back, stands the commissions up, lays the saved chunks over
 * them and only then resyncs the registry: the registry's blueprints come from the stamps, the
 * voxels from the file, and the difference between the two is the damage.
 */
import { BLOCK_COUNT } from './blocks';
import { CHUNK_VOLUME, decodeChunk } from './ChunkCodec';
import type { DoorField } from './doors/field';
import type { Durability } from './Durability';
import type { PrefabRegistry } from './PrefabRegistry';
import { getAnyPrefab } from './prefabs/catalog';
import { isPaletteThemeId } from './prefabs/palette';
import { registerStamp, stampBlueprint } from './prefabs/place';
import type { Rotation } from './prefabs/schema';
import type { PropField } from './props/field';
import type { VoxelWorld } from './VoxelWorld';
import type { LooseRow } from './props/loose';
import type { Vec3i } from '../types';

/** One building stamped on the sealed world (a commission). */
export interface StampRecord {
  /** Catalog id of the blueprint. */
  blueprint: string;
  origin: [number, number, number];
  rot: number;
  /** The name it is registered under. */
  name: string;
  /** The palette theme it was stamped in (`PALETTE_THEMES` id). Absent = as the catalog draws it. */
  remap?: string;
}

const copyStamp = (r: StampRecord): StampRecord => {
  const out: StampRecord = { blueprint: r.blueprint, origin: [r.origin[0], r.origin[1], r.origin[2]], rot: r.rot, name: r.name };
  if (r.remap !== undefined) out.remap = r.remap;
  return out;
};

/** The commissions of this session, in registration order. */
export class StampLog {
  private readonly list: StampRecord[] = [];

  record(r: StampRecord): void {
    this.list.push(copyStamp(r));
  }

  serialize(): StampRecord[] {
    return this.list.map(copyStamp);
  }

  clear(): void {
    this.list.length = 0;
  }

  get size(): number {
    return this.list.length;
  }
}

export type { LooseRow };

/** Loose props that can be saved (`props/loose.ts`); absent in a build without them. */
export interface LooseStore {
  serialize(): LooseRow[];
  restore(rows: readonly LooseRow[]): void;
  reset(): void;
}

export interface VoxelSaveData {
  chunks: [number, string][];
  durability: number[][];
  stamps: StampRecord[];
  props: { shattered: number[]; loose: LooseRow[] };
  doors: [number, number][];
}

export interface VoxelParts {
  world: VoxelWorld;
  prefabs: PrefabRegistry;
  durability: Durability;
  props: PropField;
  doors: DoorField;
  stamps: StampLog;
  loose?: LooseStore | null;
}

// ------------------------------------------------------------------ base64 (no DOM, no Node)

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_OF = new Int16Array(128).fill(-1);
for (let i = 0; i < 64; i++) B64_OF[B64.charCodeAt(i)] = i;

export function toBase64(bytes: Uint8Array): string {
  let out = '';
  const n = bytes.length;
  for (let i = 0; i < n; i += 3) {
    const a = bytes[i], b = i + 1 < n ? bytes[i + 1] : 0, c = i + 2 < n ? bytes[i + 2] : 0;
    out += B64[a >> 2] + B64[((a & 3) << 4) | (b >> 4)];
    out += i + 1 < n ? B64[((b & 15) << 2) | (c >> 6)] : '=';
    out += i + 2 < n ? B64[c & 63] : '=';
  }
  return out;
}

/** Throws on anything that is not padded base64. */
export function fromBase64(text: string): Uint8Array {
  const n = text.length;
  if (n % 4 !== 0) throw new Error('bad base64 length');
  const pad = n === 0 ? 0 : text[n - 1] === '=' ? (text[n - 2] === '=' ? 2 : 1) : 0;
  const out = new Uint8Array((n / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < n; i += 4) {
    const v = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const ch = text.charCodeAt(i + k);
      if (ch === 61 && i + k >= n - pad) continue; // '=' in the padding
      const d = ch < 128 ? B64_OF[ch] : -1;
      if (d < 0) throw new Error('bad base64 character');
      v[k] = d;
    }
    const word = (v[0] << 18) | (v[1] << 12) | (v[2] << 6) | v[3];
    if (o < out.length) out[o++] = word >> 16;
    if (o < out.length) out[o++] = (word >> 8) & 255;
    if (o < out.length) out[o++] = word & 255;
  }
  return out;
}

// ------------------------------------------------------------------ which world this is

/** What a save must agree with the running build on before its voxels can be laid over the world. */
export interface WorldFingerprint {
  size: [number, number, number];
  /** `VoxelWorld.pristineHash()` of the generated world. */
  pristine: number;
  /** Prefabs, micro-props and doors that generation made (their ids are what the file refers to). */
  prefabs: number;
  props: number;
  doors: number;
}

export function worldFingerprint(p: VoxelParts): WorldFingerprint {
  return {
    size: [p.world.sizeX, p.world.sizeY, p.world.sizeZ],
    pristine: p.world.pristineHash(),
    prefabs: p.prefabs.generated,
    props: p.props.props.length,
    doors: p.doors.doors.length,
  };
}

/** Why a file's world is not this one, or null when it is. */
export function fingerprintMismatch(saved: unknown, now: WorldFingerprint): string | null {
  const f = saved as Partial<WorldFingerprint> | null;
  if (!f || typeof f !== 'object' || !Array.isArray(f.size)) return 'the file does not say which world it was saved in';
  if (f.size[0] !== now.size[0] || f.size[1] !== now.size[1] || f.size[2] !== now.size[2]) return 'the file was saved in a world of another size';
  if (f.pristine !== now.pristine) return 'the file was saved in a differently generated world';
  if (f.prefabs !== now.prefabs || f.props !== now.props || f.doors !== now.doors) return 'the file was saved in a world with other buildings and furniture';
  return null;
}

// ------------------------------------------------------------------ save

export function saveVoxels(p: VoxelParts): VoxelSaveData {
  return {
    chunks: p.world.exportEdits().map(([ck, bytes]) => [ck, toBase64(bytes)]),
    durability: p.durability.serialize(),
    stamps: p.stamps.serialize(),
    props: { shattered: p.props.serialize(), loose: p.loose ? p.loose.serialize() : [] },
    doors: p.doors.serialize(),
  };
}

// ------------------------------------------------------------------ check

const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Is this a voxel save this world can take? Returns the reason it is not, or null. Decodes
 * every chunk, so a file that passes cannot fail half-way through `loadVoxels`.
 */
export function checkVoxelSave(data: unknown, world: VoxelWorld): string | null {
  const d = data as Partial<VoxelSaveData> | null;
  if (!d || typeof d !== 'object') return 'the voxel section is missing';
  if (!Array.isArray(d.chunks) || !Array.isArray(d.durability) || !Array.isArray(d.stamps) || !Array.isArray(d.doors)) return 'the voxel section is incomplete';
  if (!d.props || !Array.isArray(d.props.shattered) || !Array.isArray(d.props.loose)) return 'the prop list is missing';
  const scratch = new Uint8Array(CHUNK_VOLUME);
  let last = -1;
  for (const row of d.chunks) {
    if (!Array.isArray(row) || !isInt(row[0]) || typeof row[1] !== 'string') return 'a saved chunk is malformed';
    if (row[0] <= last || row[0] >= world.chunkCount) return `saved chunk ${row[0]} does not belong to this world`;
    last = row[0];
    try {
      decodeChunk(fromBase64(row[1]), scratch);
    } catch {
      return `saved chunk ${row[0]} is damaged`;
    }
    for (let i = 0; i < CHUNK_VOLUME; i++) if (scratch[i] >= BLOCK_COUNT) return `saved chunk ${row[0]} holds a block this build does not know`;
  }
  for (const row of d.durability) if (!Array.isArray(row) || row.length % 2 !== 1 || !row.every(isInt)) return 'a durability row is malformed';
  for (const s of d.stamps) {
    if (!s || typeof s.blueprint !== 'string' || typeof s.name !== 'string' || !Array.isArray(s.origin) || s.origin.length !== 3 || !s.origin.every(isInt)) return 'a commissioned building is malformed';
    if (s.rot !== 0 && s.rot !== 1 && s.rot !== 2 && s.rot !== 3) return `${s.name}: a building cannot be turned ${String(s.rot)}`;
    if (s.remap !== undefined && !isPaletteThemeId(s.remap)) return `${s.name}: this build has no palette called '${String(s.remap)}'`;
    try {
      getAnyPrefab(s.blueprint);
    } catch {
      return `${s.name}: this build has no plan called '${s.blueprint}'`;
    }
  }
  if (!d.props.shattered.every(isInt)) return 'the shattered prop list is malformed';
  for (const row of d.props.loose) if (!Array.isArray(row) || row.length < 5 || !row.every(isNum)) return 'a loose prop is malformed';
  for (const row of d.doors) if (!Array.isArray(row) || row.length !== 2 || !isInt(row[0]) || !isNum(row[1])) return 'a door is malformed';
  return null;
}

// ------------------------------------------------------------------ load

/** Inclusive bounds of a set of voxel keys (`world.index`), or null for none. */
function changedBox(world: VoxelWorld, keys: Iterable<number>): { min: Vec3i; max: Vec3i } | null {
  const sx = world.sizeX, layer = world.sizeX * world.sizeZ;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const i of keys) {
    const y = Math.floor(i / layer), rem = i - y * layer, z = Math.floor(rem / sx), x = rem - z * sx;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  return x1 < x0 ? null : { min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } };
}

/**
 * Make the voxel world what the file says. Bypasses voxel change listeners for the chunk data
 * (as a reset does), so the caller re-syncs what it tracks besides the registry: lantern light,
 * resource nodes, meshes. Run `checkVoxelSave` first.
 */
export function loadVoxels(p: VoxelParts, data: VoxelSaveData): void {
  const { world, prefabs } = p;
  // 1. The generated world, and the registry as generation left it.
  prefabs.truncate();
  p.stamps.clear();
  world.restoreBox({ x: 0, y: 0, z: 0 }, { x: world.sizeX - 1, y: world.sizeY - 1, z: world.sizeZ - 1 });
  p.durability.clear();
  p.props.reset();
  p.doors.reset();
  p.loose?.reset();
  prefabs.resync();
  // 2. The commissions, whole, in the order they were first registered.
  const written: { min: Vec3i; max: Vec3i }[] = [];
  for (const s of data.stamps) {
    const bp = getAnyPrefab(s.blueprint);
    const remap = isPaletteThemeId(s.remap) ? s.remap : undefined;
    const stamp = stampBlueprint(world, bp, { x: s.origin[0], y: s.origin[1], z: s.origin[2] }, s.rot as Rotation, remap ? { remap } : {});
    registerStamp(prefabs, world, stamp, s.name);
    p.stamps.record(s);
    const box = changedBox(world, stamp.previous.keys());
    if (box) written.push(box);
  }
  // 3. The voxels as they were saved: craters, half-raised walls, mined veins, cut crops. The
  //    file holds only chunks that differ from the sealed world, so that goes back underneath
  //    first (a lot that is still only staked is, voxel for voxel, the meadow it stands on).
  //    Since step 1 only the stamps have written, so only their own boxes need it: a save
  //    without commissions restores nothing here, and the whole world is restored once per load.
  for (const box of written) world.restoreBox(box.min, box.max);
  world.importEdits(data.chunks.map(([ck, text]) => [ck, fromBase64(text)] as const));
  prefabs.resync();
  // 4. What hangs on the voxels.
  p.props.load(data.props.shattered);
  p.durability.load(data.durability);
  p.doors.restore(data.doors);
  p.loose?.restore(data.props.loose);
}
