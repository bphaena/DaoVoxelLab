/** Every held item in the pack, by id. Pure data: safe to import without three.js. */
import type { BoneDef, SocketId, WearableDef } from '../entities/schema';
import { LAUNCHERS } from './launchers';
import { LEGENDARIES } from './legendary';
import { MELEE } from './melee';
import { MATERIALS } from './palette';
import { MATERIAL_TIERS, WEAPON_CLASSES, type GearDef, type MaterialTier, type WeaponClass } from './schema';

const forge = (weaponClass: WeaponClass, material: MaterialTier): GearDef => {
  const { parts, name, dangles = [], ...rest } = MELEE[weaponClass], swatch = MATERIALS[material];
  return { ...rest, dangles, id: `${weaponClass}:${material}`, name: `${swatch.name} ${name}`, kind: 'melee', weaponClass, material, parts: parts(swatch) };
};

/** 6 classes x 4 materials, class by class. */
export const MELEE_GEAR: readonly GearDef[] = WEAPON_CLASSES.flatMap((c) => MATERIAL_TIERS.map((m) => forge(c, m)));
export const GEAR: readonly GearDef[] = [...MELEE_GEAR, ...LAUNCHERS, ...LEGENDARIES];

const byId = new Map(GEAR.map((g) => [g.id, g]));

/** `getGear('jian', 'iron')`, `getGear('jian:iron')`, `getGear('qi_launcher_t2')`. A bare class is its starter tier. */
export function getGear(id: string, material?: MaterialTier): GearDef {
  const melee = (WEAPON_CLASSES as readonly string[]).includes(id);
  const def = byId.get(melee ? `${id}:${material ?? MATERIAL_TIERS[0]}` : id);
  if (!def) throw new Error(`unknown gear '${id}'${material ? ` in '${material}'` : ''}`);
  return def;
}

const LAID_FORWARD = -Math.PI / 2;
const wearables = new Map<GearDef, WearableDef>();

/**
 * The same item as a hand wearable of the entity pack, for anything with that pack's hand sockets:
 * `new WornItem(gearWearable(def), sockets)`. Those sockets point forward, so a root bone lays the
 * weapon along -Z, and tassels get the fixed angle that hangs them straight down at the resting aim.
 */
export function gearWearable(def: GearDef): WearableDef {
  let w = wearables.get(def);
  if (!w) {
    w = {
      id: def.id, name: def.name, slot: 'hand', grip: def.aim > 1.1 ? 'upright' : 'forward', budget: def.budget,
      pieces: def.parts.map((p) => ({
        socket: `hand${p.hand}` as SocketId,
        bones: p.bones.map((b): BoneDef => (b.parent === undefined ? { ...b, rest: [LAID_FORWARD, 0, 0] } : def.dangles.includes(b.id) ? { ...b, rest: [-LAID_FORWARD - def.aim, 0, 0] } : b)),
      })),
    };
    wearables.set(def, w);
  }
  return w;
}
