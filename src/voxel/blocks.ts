/**
 * Block palette — LOCKED shared data. Pure data, no three.js / DOM imports (safe in tests).
 *
 * Colours are sRGB hex. `variance` is how much per-voxel brightness jitter the
 * mesher/shader may apply (0 = flat, 0.12 = clearly weathered).
 */

export enum BlockId {
  Air = 0,
  Bedrock = 1,
  Grass = 2,
  Dirt = 3,
  Stone = 4,
  Cobble = 5,
  CobbleMossy = 6,
  PlazaTile = 7,
  Plaster = 8,
  PlasterWarm = 9,
  WoodDark = 10,
  WoodPlank = 11,
  Vermilion = 12,
  RoofSlate = 13,
  RoofRidge = 14,
  GoldTrim = 15,
  PaperScreen = 16,
  Lantern = 17,
  SpiritLantern = 18,
  Bamboo = 19,
  BambooLeaves = 20,
  PineTrunk = 21,
  PineLeaves = 22,
  BlossomLeaves = 23,
  Sand = 24,
  Water = 25,
  TrainingPost = 26,
  // ---- Milestone 1 (append-only: ids above are stable)
  TilledSoil = 27,
  WheatSprout = 28,
  WheatGreen = 29,
  WheatRipe = 30,
  Sapling = 31,
  IronOre = 32,
  CaveStone = 33,
  SpiritCrystal = 34,
  Brick = 35,
  OvenGlow = 36,
  IronBlock = 37,
  Thatch = 38,
  Crate = 39,
  // ---- Step 3: invisible collision for micro-prop furniture (never meshed, never a floor)
  Barrier = 40,
  // ---- Phase 2: the red rock country of Redstone Gorge
  RedRock = 41,
  RedRockDark = 42,
  RedSand = 43,
  // ---- Milestone M1: siege targets (heavy and warded hardness tiers, see `hardness.ts`)
  FortressStone = 44,
  WardedWall = 45,
}

export const BLOCK_COUNT = 46;

export interface BlockDef {
  id: BlockId;
  name: string;
  /** Base sRGB colour. */
  color: number;
  /** Optional different colour for the top (+Y) face (e.g. grass). */
  topColor?: number;
  /** Per-voxel brightness jitter amount, 0..0.2. */
  variance: number;
  /** Collides with player / projectiles / raycasts. */
  solid: boolean;
  /** Rendered in the transparent pass (water). */
  transparent: boolean;
  /** Emissive strength 0..N (lanterns glow; >0 means "light source" block). */
  emissive: number;
  /** Explosions cannot remove it. */
  indestructible: boolean;
  /**
   * Rendered but NOT solid (wheat, saplings): you walk through it, rays pass through it,
   * it never hides a neighbour's face. Meshed as small boxes instead of a full cube.
   */
  foliage: boolean;
}

function def(
  id: BlockId,
  name: string,
  color: number,
  opts: Partial<Omit<BlockDef, 'id' | 'name' | 'color'>> = {},
): BlockDef {
  return {
    id,
    name,
    color,
    variance: 0.06,
    solid: true,
    transparent: false,
    emissive: 0,
    indestructible: false,
    foliage: false,
    ...opts,
  };
}

/** Indexed by BlockId. */
export const BLOCKS: readonly BlockDef[] = [
  def(BlockId.Air, 'air', 0x000000, { solid: false, variance: 0 }),
  def(BlockId.Bedrock, 'bedrock', 0x2b2a30, { indestructible: true, variance: 0.05 }),
  def(BlockId.Grass, 'grass', 0x6b5a3c, { topColor: 0x7da84a, variance: 0.1 }),
  def(BlockId.Dirt, 'dirt', 0x6b5a3c, { variance: 0.09 }),
  def(BlockId.Stone, 'stone', 0x7d7f86, { variance: 0.08 }),
  def(BlockId.Cobble, 'weathered cobble', 0x8f8b82, { variance: 0.14 }),
  def(BlockId.CobbleMossy, 'mossy cobble', 0x76846a, { variance: 0.14 }),
  def(BlockId.PlazaTile, 'plaza tile', 0xb9ae98, { variance: 0.07 }),
  def(BlockId.Plaster, 'plaster', 0xe9dfc8, { variance: 0.04 }),
  def(BlockId.PlasterWarm, 'warm plaster', 0xd9c19a, { variance: 0.05 }),
  def(BlockId.WoodDark, 'dark timber', 0x4a3426, { variance: 0.08 }),
  def(BlockId.WoodPlank, 'plank', 0x9c6b3f, { variance: 0.09 }),
  def(BlockId.Vermilion, 'vermilion lacquer', 0xb8321f, { variance: 0.05 }),
  def(BlockId.RoofSlate, 'slate roof tile', 0x39424e, { variance: 0.1 }),
  def(BlockId.RoofRidge, 'roof ridge', 0x252b35, { variance: 0.06 }),
  def(BlockId.GoldTrim, 'gold trim', 0xd9a441, { variance: 0.05, emissive: 0.15 }),
  def(BlockId.PaperScreen, 'paper screen', 0xf3e2b3, { variance: 0.03, emissive: 0.35 }),
  def(BlockId.Lantern, 'paper lantern', 0xffa63a, { variance: 0.02, emissive: 1.4 }),
  def(BlockId.SpiritLantern, 'spirit lantern', 0x6ff2e0, { variance: 0.02, emissive: 1.1 }),
  def(BlockId.Bamboo, 'bamboo', 0x8fae4e, { variance: 0.1 }),
  def(BlockId.BambooLeaves, 'bamboo leaves', 0x6f9d3a, { variance: 0.14 }),
  def(BlockId.PineTrunk, 'pine trunk', 0x5a4030, { variance: 0.1 }),
  def(BlockId.PineLeaves, 'pine needles', 0x2f5d3a, { variance: 0.14 }),
  def(BlockId.BlossomLeaves, 'blossom', 0xf2a7b8, { variance: 0.1 }),
  def(BlockId.Sand, 'sand', 0xd8c79a, { variance: 0.07 }),
  def(BlockId.Water, 'water', 0x3d8fa8, { solid: false, transparent: true, variance: 0 }),
  def(BlockId.TrainingPost, 'training post', 0xc9a26a, { variance: 0.08 }),
  def(BlockId.TilledSoil, 'tilled soil', 0x5b4129, { topColor: 0x4d3722, variance: 0.12 }),
  def(BlockId.WheatSprout, 'wheat sprouts', 0x7fae45, { topColor: 0x9ccc55, variance: 0.12, solid: false, foliage: true }),
  def(BlockId.WheatGreen, 'green wheat', 0x6f9a36, { topColor: 0x93bb48, variance: 0.14, solid: false, foliage: true }),
  def(BlockId.WheatRipe, 'ripe wheat', 0xc79a34, { topColor: 0xf0c95a, variance: 0.16, solid: false, foliage: true }),
  def(BlockId.Sapling, 'sapling', 0x5a4030, { topColor: 0x4f9a40, variance: 0.1, solid: false, foliage: true }),
  def(BlockId.IronOre, 'iron ore', 0xa8573a, { variance: 0.2 }),
  def(BlockId.CaveStone, 'cave stone', 0x55525f, { variance: 0.1 }),
  def(BlockId.SpiritCrystal, 'spirit crystal', 0x35c9dc, { variance: 0.06, emissive: 1.0 }),
  def(BlockId.Brick, 'kiln brick', 0x9a4f38, { variance: 0.12 }),
  def(BlockId.OvenGlow, 'oven fire', 0xff7a2a, { variance: 0.02, emissive: 2.4 }),
  def(BlockId.IronBlock, 'wrought iron', 0x3f4249, { variance: 0.05 }),
  def(BlockId.Thatch, 'thatch', 0xc7a352, { variance: 0.16 }),
  def(BlockId.Crate, 'crate', 0xa8763e, { topColor: 0xb98a4c, variance: 0.1 }),
  // Collision only. Indestructible so blasts never turn it into rubble: the PropField that laid
  // it is the only thing that takes it away again (when its prop shatters).
  def(BlockId.Barrier, 'barrier', 0x000000, { variance: 0, indestructible: true }),
  // Mesa sandstone, its dark iron-stained strata, and the scree and dust that lie at its foot.
  def(BlockId.RedRock, 'red rock', 0xb4633f, { variance: 0.11 }),
  def(BlockId.RedRockDark, 'dark red rock', 0x74382b, { variance: 0.1 }),
  def(BlockId.RedSand, 'red scree', 0xc48a58, { topColor: 0xcd9562, variance: 0.09 }),
  // Dressed grey ashlar for keeps and siege walls, and pale stone veined with jade that a ward
  // has been worked into. Neither glows: the ward shows only as a ripple when it turns a blow.
  def(BlockId.FortressStone, 'fortress stone', 0x6e737b, { variance: 0.07 }),
  def(BlockId.WardedWall, 'warded stone', 0xb9cfc0, { variance: 0.1 }),
];

/** Fast solid lookup table indexed by BlockId. */
export const SOLID: Uint8Array = Uint8Array.from(BLOCKS.map((b) => (b.solid ? 1 : 0)));
/** 1 if the block fully hides faces behind it (solid & opaque). */
export const OPAQUE: Uint8Array = Uint8Array.from(BLOCKS.map((b) => (b.solid && !b.transparent && b.id !== BlockId.Barrier ? 1 : 0)));
/**
 * 1 if a body may stand on top of the block: solid, and not the invisible Barrier that fills
 * furniture (nobody walks across tables). Use it wherever code looks for "the ground".
 */
export const WALKABLE: Uint8Array = Uint8Array.from(BLOCKS.map((b) => (b.solid && b.id !== BlockId.Barrier ? 1 : 0)));
export const INDESTRUCTIBLE: Uint8Array = Uint8Array.from(BLOCKS.map((b) => (b.indestructible ? 1 : 0)));
/** 1 for non-solid rendered blocks (wheat, saplings). */
export const FOLIAGE: Uint8Array = Uint8Array.from(BLOCKS.map((b) => (b.foliage ? 1 : 0)));
export const EMISSIVE: Float32Array = Float32Array.from(BLOCKS.map((b) => b.emissive));

export function isSolidBlock(id: number): boolean {
  return SOLID[id] === 1;
}
