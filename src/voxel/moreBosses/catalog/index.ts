import type { BossDef } from '../schema';
import { MOUNTAIN_WHITE_APE } from './ape';
import { CRIMSON_ECLIPSE_PRIEST } from './priest';
import { JADE_ARMORED_WARLORD } from './warlord';

export const BOSSES: readonly BossDef[] = [MOUNTAIN_WHITE_APE, CRIMSON_ECLIPSE_PRIEST, JADE_ARMORED_WARLORD];
const BY_ID: ReadonlyMap<string, BossDef> = new Map(BOSSES.map((b) => [b.id, b]));

export function getBoss(id: string): BossDef {
  const def = BY_ID.get(id);
  if (!def) throw new Error(`unknown boss '${id}'`);
  return def;
}
