/** Every boss and dungeon creature, by id. Pure data: safe to import without three.js. */
import type { BossDef } from '../schema';
import { butterfly } from './butterfly';
import { caterpillar } from './caterpillar';
import { cocoon } from './cocoon';
import { dragon } from './dragon';
import { spider } from './spider';
import { wasp } from './wasp';

export const BOSSES: readonly BossDef[] = [dragon, caterpillar, cocoon, butterfly, wasp, spider];

const byId = new Map(BOSSES.map((b) => [b.id, b]));
export function getBoss(id: string): BossDef {
  const def = byId.get(id);
  if (!def) throw new Error(`unknown boss '${id}'`);
  return def;
}

/** The tree boss sheds one body for the next: its three forms, in order. */
export const TREE_BOSS_FORMS = ['silk_wurm_caterpillar', 'spirit_cocoon', 'monarch_spirit_butterfly'] as const;
