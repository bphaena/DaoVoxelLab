/**
 * SaveGame: one save file, composed, checked and migrated. Pure: no DOM, no three.js.
 *
 *   { format, version, app, generator, realm, player, voxel }
 *
 * `realm` is `src/bridge/realmSave.ts` (sims, news, societies: everything the player has earned
 * lives there), `voxel` is `src/voxel/VoxelSave.ts` (what differs from the generated world) and
 * `player` is where they stand and how they are. `generator` names the generated world the
 * voxel section is a difference against; a file from another world is refused whole, because
 * its chunks, prop ids, door ids and the town layouts inside its sims all mean something else here.
 *
 * Not saved, by rule: anything that can be rebuilt from the above (meshes, bodies, caravan
 * views, cracks' geometry) and whatever a fight has in the air (projectiles, a bout in progress).
 */
import { checkRealmSave, type RealmSaveData } from '../bridge/realmSave';
import { fingerprintMismatch, type VoxelSaveData, type WorldFingerprint } from '../voxel/VoxelSave';

export const SAVE_FORMAT = 'dao-voxel-lab-save';
export const SAVE_VERSION = 1;

export interface PlayerSave {
  pos: [number, number, number];
  yaw: number;
  pitch: number;
  hp: number;
  qi: number;
  strain: number;
  activeSlot: number;
}

export interface SaveFile {
  format: typeof SAVE_FORMAT;
  version: number;
  /** The build that wrote it (package.json version), for the message when a file is refused. */
  app: string;
  generator: WorldFingerprint;
  realm: RealmSaveData;
  player: PlayerSave;
  voxel: VoxelSaveData;
}

export type Validation = { ok: true; file: SaveFile } | { ok: false; reason: string };

export function compose(parts: { app: string; generator: WorldFingerprint; realm: RealmSaveData; player: PlayerSave; voxel: VoxelSaveData }): SaveFile {
  return { format: SAVE_FORMAT, version: SAVE_VERSION, app: parts.app, generator: parts.generator, realm: parts.realm, player: parts.player, voxel: parts.voxel };
}

/** `daovoxellab-day-37.json` */
export function saveFileName(day: number): string {
  return `daovoxellab-day-${Math.max(1, Math.floor(day))}.json`;
}

/**
 * One step per version: `MIGRATIONS[n]` turns a version-n file into version n + 1. Version 1 is
 * the first, so the table is empty; a later build adds its step here and old files keep loading.
 */
const MIGRATIONS: Record<number, (file: Record<string, unknown>) => void> = {};

/** Bring a parsed file up to `SAVE_VERSION` in place. Throws on a version this build cannot reach. */
export function migrate(file: Record<string, unknown>): void {
  let v = file.version;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new Error('the file does not say which save version it is');
  if (v > SAVE_VERSION) throw new Error(`the file is from a newer build (save version ${v}; this build reads up to ${SAVE_VERSION})`);
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (!step) throw new Error(`this build cannot read save version ${v}`);
    step(file);
    v++;
    file.version = v;
  }
}

/** The first `NaN`, `Infinity` or `undefined` under `v`, as a path, or null: a save is plain JSON data. */
export function notPlain(v: unknown, path = 'save'): string | null {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? null : path;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) {
      const bad = notPlain(v[i], `${path}[${i}]`);
      if (bad) return bad;
    }
    return null;
  }
  if (typeof v === 'object') {
    const proto = Object.getPrototypeOf(v) as unknown;
    if (proto !== Object.prototype && proto !== null) return path;
    for (const k of Object.keys(v)) {
      const bad = notPlain((v as Record<string, unknown>)[k], `${path}.${k}`);
      if (bad) return bad;
    }
    return null;
  }
  return path;
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function checkPlayer(p: unknown): string | null {
  const q = p as Partial<PlayerSave> | null;
  if (!q || typeof q !== 'object') return 'the file does not say where the player stands';
  if (!Array.isArray(q.pos) || q.pos.length !== 3 || !q.pos.every(num)) return 'the player has no position';
  if (!num(q.yaw) || !num(q.pitch) || !num(q.hp) || !num(q.qi) || !num(q.strain) || !num(q.activeSlot)) return 'the player has lost a vital';
  return null;
}

/**
 * Read a save file's text. `now` is the running build's world; `checkVoxel` is the world's own
 * check of the voxel section (it decodes every chunk). A file that passes can be applied
 * without a half-way failure of its own making.
 */
export function validate(text: string, now: WorldFingerprint, checkVoxel: (voxel: unknown) => string | null): Validation {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'That file is not a save: it is not JSON' };
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return { ok: false, reason: 'That file is not a save' };
  const file = raw as Record<string, unknown>;
  if (file.format !== SAVE_FORMAT) return { ok: false, reason: 'That file is not a DaoVoxelLab save' };
  try {
    migrate(file);
  } catch (err) {
    return { ok: false, reason: `Save refused: ${err instanceof Error ? err.message : 'unknown version'}` };
  }
  const app = typeof file.app === 'string' ? ` (written by build ${file.app})` : '';
  const world = fingerprintMismatch(file.generator, now);
  if (world) return { ok: false, reason: `Save refused: ${world}${app}. Nothing was changed` };
  const why = checkRealmSave(file.realm) ?? checkPlayer(file.player) ?? checkVoxel(file.voxel);
  if (why) return { ok: false, reason: `Save refused: ${why}${app}. Nothing was changed` };
  return { ok: true, file: file as unknown as SaveFile };
}
