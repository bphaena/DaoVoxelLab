/**
 * Weapon classes, materials and launchers: the combat numbers (pure data, no three.js).
 *
 * Item ids are the weapon pack's own: `'jian:iron'` for a class in a material, `'qi_launcher_t2'`
 * for a launcher. Fists are the class `unarmed` and are not an item.
 *
 * The `jian` row is the sword the game has always had (cadence 0.28 s, a 110 degree cone, 28
 * damage, knock 4.5, a crescent wave on the third hit). Sustained damage is deliberately close
 * across the blades; the choice between them is reach, arc, Strain and block power, not a ladder.
 *
 * Reach is the blade's own: the hit test ends where the model's tip is at full extension plus
 * the step-in (a spear 4.5, a jian 3.6), so nothing is struck from across a room. Every chain
 * ends in a recovery pause after its finisher (`finisher.recovery`), so a mashed attack button is
 * a chain, a gap, a chain: the gap is when the other side gets its turn.
 */
import type { Weight } from '../impact';

export const WEAPON_CLASSES = ['jian', 'twin_daggers', 'dao', 'greatsword', 'spear', 'staff'] as const;
export type WeaponClass = (typeof WEAPON_CLASSES)[number];
export type CombatClass = WeaponClass | 'unarmed';

export const MATERIAL_TIERS = ['wood_bronze', 'iron', 'spirit_steel', 'jade_gold'] as const;
export type MaterialTier = (typeof MATERIAL_TIERS)[number];

export const LAUNCHER_IDS = ['qi_launcher_t1', 'qi_launcher_t2', 'qi_launcher_t3'] as const;
export type LauncherId = (typeof LAUNCHER_IDS)[number];

/** How the weapon moves in the hand on a swing. */
export type SwingKind = 'slash' | 'thrust' | 'punch' | 'heavy';

/** A Heavy (hold and release) or a Dash art (attack during a dash). */
export interface ArtStats {
  name: string;
  /** What the hit test looks like: a cone ahead, or a ring around the fighter. */
  shape: 'cone' | 'ring';
  /** Multiplier on the class's damage, Strain and block power. */
  damage: number;
  strain: number;
  blockPower?: number;
  reach: number;
  /** Full cone angle in degrees (ignored for a ring). */
  cone: number;
  knock: number;
  lift: number;
  weight: Weight;
  /** Strikes in a row (Cross Cut is two). */
  hits?: number;
  /** Dash arts: how far the art carries the fighter. */
  travel?: number;
  /** Multiplier when the blow lands on the victim's back. */
  backstab?: number;
  swing: SwingKind | 'kick';
  /** The art's payoff: what the blow looks and feels like where it lands. Data only (see `Melee.landArt`). */
  fx?: ArtFx;
}

export interface ArtFx {
  /** Upward speed given to the fighter at the wind-up (Ground Pound's hop). */
  vault?: number;
  /** Shockwave rings, 60 ms apart, sized by the art's reach. */
  rings?: number;
  /** Dust puffs around the impact, on the ground the art struck. */
  dust?: number;
  /** Extra upward speed on everything hit (added to `lift`). */
  pop?: number;
  /** Sends a standing target up and holds it `hang` seconds at the top: the air juggle's opener. */
  launch?: { lift: number; hang: number };
  /** Added screen shake. */
  quake?: number;
  /** A scorch mark on the ground (drawn, not carved: no block is touched). */
  scuff?: boolean;
}

export interface ClassStats {
  name: string;
  /** Hits in the combo; the last is the finisher. */
  hits: number;
  /** Seconds between hits. */
  cadence: number;
  /** Range of the hit test: the blade at full extension plus the step-in. */
  reach: number;
  /** Full cone angle, degrees. */
  cone: number;
  damage: number;
  knock: number;
  lift: number;
  strain: number;
  weight: Weight;
  blockPower: number;
  /** Forward step on each hit. */
  lunge: number;
  swing: SwingKind;
  /** `recovery`: the pause after the finisher before the next chain may start (on top of the cadence). */
  finisher: { damage: number; knock: number; lift: number; strain: number; weight: Weight; wave?: boolean; recovery: number };
  heavy: ArtStats;
  dashArt: ArtStats | null;
}

export const CLASS_STATS: Record<CombatClass, ClassStats> = {
  unarmed: {
    name: 'Fists', hits: 4, cadence: 0.2, reach: 2.4, cone: 90, damage: 9, knock: 2.5, lift: 1.2, strain: 10, weight: 'light', blockPower: 2, lunge: 2.2, swing: 'punch',
    finisher: { damage: 1.5, knock: 2, lift: 2.2, strain: 1.5, weight: 'medium', recovery: 0.22 },
    heavy: { name: 'Palm Strike', shape: 'cone', damage: 2.2, strain: 2.4, reach: 2.8, cone: 70, knock: 7, lift: 2.5, weight: 'medium', swing: 'punch', fx: { rings: 1, pop: 1 } },
    dashArt: { name: 'Flying Kick', shape: 'cone', damage: 2.4, strain: 3, reach: 3.2, cone: 80, knock: 10, lift: 3, weight: 'heavy', travel: 5, swing: 'kick' },
  },
  jian: {
    name: 'Jian', hits: 3, cadence: 0.28, reach: 3.6, cone: 110, damage: 28, knock: 4.5, lift: 2.2, strain: 14, weight: 'medium', blockPower: 6, lunge: 3, swing: 'slash',
    finisher: { damage: 1.6, knock: 8 / 4.5, lift: 4.5, strain: 22 / 14, weight: 'finisher', wave: true, recovery: 0.32 },
    heavy: { name: 'Piercing Thrust', shape: 'cone', damage: 1.8, strain: 1.8, reach: 4.8, cone: 28, knock: 7, lift: 1.5, weight: 'heavy', swing: 'thrust', fx: { quake: 0.06 } },
    dashArt: { name: 'Dash-and-Slash', shape: 'cone', damage: 1.5, strain: 1.5, reach: 3.6, cone: 120, knock: 6, lift: 2, weight: 'medium', travel: 6, swing: 'slash' },
  },
  twin_daggers: {
    name: 'Twin Spirit Daggers', hits: 5, cadence: 0.17, reach: 2.8, cone: 100, damage: 13, knock: 2, lift: 1, strain: 8, weight: 'light', blockPower: 3, lunge: 2.6, swing: 'slash',
    finisher: { damage: 1.5, knock: 2.5, lift: 2.4, strain: 1.6, weight: 'medium', recovery: 0.28 },
    heavy: { name: 'Cross Cut', shape: 'cone', damage: 1.4, strain: 1.6, reach: 3, cone: 110, knock: 4, lift: 1.5, weight: 'medium', hits: 2, swing: 'slash' },
    dashArt: { name: 'Shadow Step', shape: 'cone', damage: 1.6, strain: 1.5, reach: 2.8, cone: 110, knock: 3, lift: 1, weight: 'medium', travel: 6.5, backstab: 1.5, swing: 'slash' },
  },
  dao: {
    name: 'Ring-Guard Dao', hits: 3, cadence: 0.36, reach: 3.5, cone: 130, damage: 36, knock: 6, lift: 2.4, strain: 20, weight: 'medium', blockPower: 8, lunge: 3, swing: 'slash',
    finisher: { damage: 1.5, knock: 1.6, lift: 4, strain: 1.5, weight: 'finisher', recovery: 0.38 },
    heavy: { name: 'Rising Cleave', shape: 'cone', damage: 1.7, strain: 1.7, reach: 3.7, cone: 120, knock: 5, lift: 7, weight: 'heavy', swing: 'heavy', fx: { dust: 3, launch: { lift: 9, hang: 0.35 } } },
    dashArt: { name: 'Dash-and-Slash', shape: 'cone', damage: 1.5, strain: 1.5, reach: 3.5, cone: 130, knock: 7, lift: 2, weight: 'medium', travel: 6, swing: 'slash' },
  },
  greatsword: {
    name: 'Zhanmadao', hits: 2, cadence: 0.62, reach: 4.2, cone: 140, damage: 62, knock: 10, lift: 3, strain: 38, weight: 'heavy', blockPower: 14, lunge: 2.4, swing: 'heavy',
    finisher: { damage: 1.3, knock: 1.3, lift: 5, strain: 1.3, weight: 'finisher', recovery: 0.5 },
    heavy: { name: 'Overhead Cleave', shape: 'cone', damage: 1.6, strain: 1.8, blockPower: 24 / 14, reach: 4.4, cone: 60, knock: 12, lift: 3, weight: 'finisher', swing: 'heavy', fx: { rings: 1, dust: 14, quake: 0.35, scuff: true } },
    dashArt: null,
  },
  spear: {
    name: 'Red-Tassel Spear', hits: 3, cadence: 0.4, reach: 4.5, cone: 50, damage: 32, knock: 6, lift: 2, strain: 18, weight: 'medium', blockPower: 7, lunge: 2.6, swing: 'thrust',
    finisher: { damage: 1.5, knock: 1.5, lift: 3.5, strain: 1.5, weight: 'finisher', recovery: 0.45 },
    heavy: { name: 'Sweeping Arc', shape: 'cone', damage: 1.3, strain: 1.5, reach: 4.5, cone: 160, knock: 9, lift: 2.5, weight: 'heavy', swing: 'slash', fx: { dust: 6 } },
    dashArt: { name: 'Lunge', shape: 'cone', damage: 1.6, strain: 1.5, reach: 6, cone: 30, knock: 8, lift: 2, weight: 'heavy', travel: 5, swing: 'thrust' },
  },
  staff: {
    name: 'Bo Staff', hits: 4, cadence: 0.32, reach: 4, cone: 150, damage: 20, knock: 7, lift: 2.2, strain: 26, weight: 'medium', blockPower: 9, lunge: 2.6, swing: 'slash',
    finisher: { damage: 1.5, knock: 1.5, lift: 4, strain: 1.4, weight: 'finisher', recovery: 0.4 },
    heavy: { name: 'Ground Pound', shape: 'ring', damage: 1.5, strain: 1.8, blockPower: 0, reach: 3, cone: 360, knock: 8, lift: 5, weight: 'heavy', swing: 'heavy', fx: { vault: 4.2, rings: 2, dust: 10, pop: 2, quake: 0.18, scuff: true } },
    dashArt: { name: 'Vault Kick', shape: 'cone', damage: 1.5, strain: 2, reach: 3.6, cone: 90, knock: 10, lift: 4, weight: 'heavy', travel: 5.5, swing: 'kick' },
  },
};

export interface TierStats {
  name: string;
  damage: number;
  blockPower: number;
  strain: number;
  knock: number;
}

/** Index = the old sword tier 0..3; the damage column is the forge's tempering multipliers. */
export const TIER_STATS: Record<MaterialTier, TierStats> = {
  wood_bronze: { name: 'Wood & Bronze', damage: 1, blockPower: 1, strain: 1, knock: 1 },
  iron: { name: 'Forged Iron', damage: 1.25, blockPower: 1.25, strain: 1.1, knock: 1.05 },
  spirit_steel: { name: 'Spirit Steel', damage: 1.5, blockPower: 1.5, strain: 1.2, knock: 1.1 },
  jade_gold: { name: 'Jade & Gold', damage: 1.8, blockPower: 1.8, strain: 1.3, knock: 1.15 },
};

/** The kick: any slot, any weapon. It is the guard-break tool and it goes through a block stance. */
export const KICK = {
  windup: 0.18, cooldown: 0.75, reach: 2.8, cone: 70, damage: 14, knock: 11, lift: 3, strain: 45,
  weight: 'heavy' as Weight, blockPower: 12, staminaPips: 1,
  /** What it does to a loose prop. */
  propForward: 9, propUp: 5,
} as const;

/** A Heavy costs this much Qi; a Dash art costs the dash's own stamina pip plus this. */
export const HEAVY_QI = 8;
export const DASH_ART_QI = 10;
/** A Dash art must start within this long of the dash starting. */
export const DASH_ART_WINDOW = 0.3;

export interface LauncherStats {
  name: string;
  blastRadius: number;
  blockPower: number;
  damage: number;
  cooldown: number;
  qi: number;
  speed: number;
  /** Multiplier on recoil and the rocket-jump. */
  recoil: number;
}

/** T1 is the Qi Rocket the game has always had (radius, damage and cooldown come from the Tuner). */
export const LAUNCHER_STATS: Record<LauncherId, LauncherStats> = {
  qi_launcher_t1: { name: 'Bamboo Fire-Tube', blastRadius: 4.2, blockPower: 60, damage: 60, cooldown: 0.55, qi: 0, speed: 60, recoil: 1 },
  qi_launcher_t2: { name: 'Bronze Qi Cannon', blastRadius: 5, blockPower: 90, damage: 85, cooldown: 0.9, qi: 10, speed: 60, recoil: 1.2 },
  qi_launcher_t3: { name: 'Dragon-Maw Siege Launcher', blastRadius: 6, blockPower: 420, damage: 140, cooldown: 2.2, qi: 30, speed: 40, recoil: 1.6 },
};

export const isLauncher = (key: string | null | undefined): key is LauncherId => !!key && (LAUNCHER_IDS as readonly string[]).includes(key);

/** `'dao:iron'` -> its class and material, or null for anything that is not a melee weapon. */
export function parseWeapon(key: string | null | undefined): { cls: WeaponClass; tier: MaterialTier } | null {
  if (!key) return null;
  const i = key.indexOf(':');
  if (i < 0) return null;
  const cls = key.slice(0, i), tier = key.slice(i + 1);
  if (!(WEAPON_CLASSES as readonly string[]).includes(cls) || !(MATERIAL_TIERS as readonly string[]).includes(tier)) return null;
  return { cls: cls as WeaponClass, tier: tier as MaterialTier };
}

export const weaponKey = (cls: WeaponClass, tier: MaterialTier): string => `${cls}:${tier}`;

/** "Forged Iron Ring-Guard Dao", "Bamboo Fire-Tube", "Fists": what the weapon pack calls it. */
export function gearName(key: string | null | undefined): string {
  if (isLauncher(key)) return LAUNCHER_STATS[key].name;
  const w = parseWeapon(key);
  return w ? `${TIER_STATS[w.tier].name} ${CLASS_STATS[w.cls].name}` : CLASS_STATS.unarmed.name;
}

/** A class's numbers in a material: what a swing actually uses. */
export interface ResolvedStats extends ClassStats {
  cls: CombatClass;
  tier: MaterialTier;
  /** Material multiplier on damage (what the dojo skills scale by too). */
  mult: number;
}

/** Fists take no material. `damageBase` replaces the class's base damage (the Feel Tuner's value). */
export function weaponStats(cls: CombatClass, tier: MaterialTier = 'wood_bronze', damageBase?: number): ResolvedStats {
  const c = CLASS_STATS[cls];
  const t = cls === 'unarmed' ? TIER_STATS.wood_bronze : TIER_STATS[tier];
  return {
    ...c, cls, tier: cls === 'unarmed' ? 'wood_bronze' : tier, mult: t.damage,
    damage: (damageBase ?? c.damage) * t.damage,
    blockPower: c.blockPower * t.blockPower,
    strain: c.strain * t.strain,
    knock: c.knock * t.knock,
  };
}

/** Stats for whatever item key is in hand (null, a launcher or an unknown key = fists). */
export function statsOf(key: string | null | undefined, damageBase?: number): ResolvedStats {
  const w = parseWeapon(key);
  return w ? weaponStats(w.cls, w.tier, damageBase) : weaponStats('unarmed', 'wood_bronze', damageBase);
}

/** Seconds one whole chain takes: every hit's cadence, then the finisher's recovery. */
export function chainSeconds(s: ClassStats): number {
  return s.hits * s.cadence + s.finisher.recovery;
}

/** Damage per second of the plain combo (finisher and its recovery included), for balance checks. */
export function sustainedDamage(s: ClassStats): number {
  return (s.damage * (s.hits - 1 + s.finisher.damage)) / chainSeconds(s);
}
