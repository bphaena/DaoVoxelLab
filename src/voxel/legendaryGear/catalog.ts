/** The six by id. Pure data: safe to import without three.js. */
import type { WeaponClass } from '../gear/schema';
import { mountainCleaver } from './cleaver';
import { nineTails } from './daggers';
import { phoenixDao } from './dao';
import { skyPiercer } from './halberd';
import { bloodMoon } from './jian';
import type { LegendaryWeaponDef } from './schema';
import { cloudSplitter } from './staff';

export const LEGENDARY_WEAPONS: readonly LegendaryWeaponDef[] = [cloudSplitter, bloodMoon, skyPiercer, nineTails, mountainCleaver, phoenixDao];

const byId = new Map<string, LegendaryWeaponDef>(LEGENDARY_WEAPONS.map((w) => [w.id, w]));

export function getLegendaryWeapon(id: string): LegendaryWeaponDef {
  const def = byId.get(id);
  if (!def) throw new Error(`unknown legendary weapon '${id}'`);
  return def;
}

/** The boss weapon that a fighter of this class wants. */
export const legendaryOfClass = (c: WeaponClass): LegendaryWeaponDef => LEGENDARY_WEAPONS.find((w) => w.weaponClass === c)!;
