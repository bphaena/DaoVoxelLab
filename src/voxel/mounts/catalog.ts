/** Every aerial mount, by id. Pure data. */
import { AIR_STEP } from './lotus';
import { CRANE } from './crane';
import { FLYING_SWORDS } from './swords';
import { QILIN } from './qilin';
import { SPIRIT_CLOUD } from './cloud';
import type { MountDef } from './schema';

export const MOUNTS: readonly MountDef[] = [CRANE, QILIN, SPIRIT_CLOUD, ...FLYING_SWORDS, AIR_STEP];

const byId = new Map(MOUNTS.map((m) => [m.id, m]));
export function getMount(id: string): MountDef {
  const def = byId.get(id);
  if (!def) throw new Error(`unknown mount '${id}'`);
  return def;
}
