/**
 * Block hardness: one tier per block id. Pure data (no three.js, no DOM), tested in Node.
 *
 * Destruction is power against hardness. A source of block damage has a power
 * (`BLOCK_POWER` in `src/combat/combatMath.ts`); a block has a tier here. `effective` says how
 * much of a hit gets through, `Durability` keeps what is left of each damaged block.
 */
import { BLOCK_COUNT, BlockId, INDESTRUCTIBLE } from './blocks';

export type TierName = 'indestructible' | 'earth' | 'light' | 'medium' | 'heavy' | 'warded';
export type DamageKind = 'melee' | 'blast';

export interface HardnessTier {
  readonly name: TierName;
  /** Hit points of a pristine block (0 for the indestructible tier). */
  readonly hp: number;
  /** Taken off every hit before it counts. */
  readonly armor: number;
  /** Can fists, feet and blades mark it at all? */
  readonly melee: boolean;
  readonly indestructible: boolean;
}

export const TIERS: Readonly<Record<TierName, HardnessTier>> = {
  indestructible: { name: 'indestructible', hp: 0, armor: 0, melee: false, indestructible: true },
  // Soil, sand, crops, leaves, water: a blast digs it as it always has; a blade only scuffs it.
  earth: { name: 'earth', hp: 20, armor: 0, melee: false, indestructible: false },
  light: { name: 'light', hp: 30, armor: 0, melee: true, indestructible: false },
  medium: { name: 'medium', hp: 120, armor: 8, melee: true, indestructible: false },
  heavy: { name: 'heavy', hp: 600, armor: 40, melee: false, indestructible: false },
  warded: { name: 'warded', hp: 900, armor: 80, melee: false, indestructible: false },
};

const B = BlockId;
const TIER_OF: Readonly<Record<BlockId, TierName>> = {
  // Air holds nothing to damage; Bedrock and Barrier are today's INDESTRUCTIBLE table.
  [B.Air]: 'indestructible',
  [B.Bedrock]: 'indestructible',
  [B.Barrier]: 'indestructible',

  [B.Grass]: 'earth',
  [B.Dirt]: 'earth',
  [B.Sand]: 'earth',
  [B.RedSand]: 'earth',
  [B.TilledSoil]: 'earth',
  [B.WheatSprout]: 'earth',
  [B.WheatGreen]: 'earth',
  [B.WheatRipe]: 'earth',
  [B.Sapling]: 'earth',
  [B.BambooLeaves]: 'earth',
  [B.PineLeaves]: 'earth',
  [B.BlossomLeaves]: 'earth',
  [B.Water]: 'earth',

  [B.Plaster]: 'light',
  [B.PlasterWarm]: 'light',
  [B.WoodPlank]: 'light',
  [B.Thatch]: 'light',
  [B.PaperScreen]: 'light',
  [B.Bamboo]: 'light',
  [B.Crate]: 'light',
  [B.TrainingPost]: 'light',
  [B.Lantern]: 'light',
  [B.SpiritLantern]: 'light',

  [B.Stone]: 'medium',
  [B.Cobble]: 'medium',
  [B.CobbleMossy]: 'medium',
  [B.PlazaTile]: 'medium',
  [B.Brick]: 'medium',
  [B.WoodDark]: 'medium',
  [B.PineTrunk]: 'medium',
  [B.Vermilion]: 'medium',
  [B.RoofSlate]: 'medium',
  [B.RoofRidge]: 'medium',
  [B.GoldTrim]: 'medium',
  [B.CaveStone]: 'medium',
  [B.RedRock]: 'medium',
  [B.RedRockDark]: 'medium',
  [B.IronOre]: 'medium',
  [B.SpiritCrystal]: 'medium',
  [B.OvenGlow]: 'medium',

  [B.IronBlock]: 'heavy',
  [B.FortressStone]: 'heavy',

  [B.WardedWall]: 'warded',
};

/** Indexed by BlockId. */
export const BLOCK_HARDNESS: readonly HardnessTier[] = Array.from({ length: BLOCK_COUNT }, (_, id) => {
  const name = TIER_OF[id as BlockId];
  if (name === undefined) throw new Error(`hardness: block ${id} has no tier`);
  if ((name === 'indestructible') !== (id === B.Air || INDESTRUCTIBLE[id] === 1)) throw new Error(`hardness: block ${id} disagrees with INDESTRUCTIBLE`);
  return TIERS[name];
});

/** Pristine hit points per block id in tenths (what `Durability` stores); 0 = cannot be damaged. */
export const BLOCK_MAX_TENTHS: Uint16Array = Uint16Array.from(BLOCK_HARDNESS.map((t) => t.hp * 10));

/** A melee hit that does not beat the armor still takes this fraction of its power: "barely chips". */
export const MELEE_FLOOR = 0.1;

/** How much of a hit of `power` a block of `tier` takes. Never negative, never NaN. */
export function effective(power: number, tier: HardnessTier, kind: DamageKind): number {
  if (!(power > 0) || !Number.isFinite(power)) return 0;
  if (tier.indestructible || (kind === 'melee' && !tier.melee)) return 0;
  const through = power - tier.armor;
  return kind === 'melee' ? Math.max(through, power * MELEE_FLOOR) : Math.max(through, 0);
}

/** A blast keeps full power out to this fraction of its radius... */
export const BLAST_CORE = 0.7;
/** ...then falls off in a straight line to this fraction of its power at the edge. */
export const BLAST_EDGE = 0.35;

/** Fraction of a blast's power that reaches `distance` from its centre (radius > 0). */
export function blastProfile(distance: number, radius: number): number {
  if (!(radius > 0)) return 0;
  const t = distance / radius;
  if (!(t > BLAST_CORE)) return 1;
  if (t >= 1) return BLAST_EDGE;
  return 1 - ((t - BLAST_CORE) / (1 - BLAST_CORE)) * (1 - BLAST_EDGE);
}

/** Crack stage of a block holding `tenths` of `maxTenths`: 0 pristine, 1 above two thirds, 2 above one third, 3 at or below. */
export function crackStage(tenths: number, maxTenths: number): 0 | 1 | 2 | 3 {
  if (!(maxTenths > 0) || tenths >= maxTenths) return 0;
  if (tenths * 3 > maxTenths * 2) return 1;
  if (tenths * 3 > maxTenths) return 2;
  return 3;
}
