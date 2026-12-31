/**
 * Palette themes — regional looks for catalog blueprints. Pure data + lookups (no three.js, no DOM).
 *
 * The catalog is authored once, in Emerald Hollow's materials. A theme is a block -> block swap
 * table over the fixed block palette; `stampBlueprint(world, bp, origin, rot, { remap })` repaints
 * every block it writes (foundation skirt included), so the world, `stamp.voxels` and the registry's
 * snapshot hold the town's own materials from the first write.
 *
 *   stampBlueprint(world, bp, origin, 0, { remap: 'redstone_slate' });
 *   stampBlueprint(world, bp, origin, 0, { remap: composeRemaps('ancient_ruin', mossHere) });
 *
 * A swap is applied ONCE per block (never chained: `Cobble -> CobbleMossy` next to
 * `PlazaTile -> Cobble` leaves former tiles as plain cobble). A theme only repaints: the shape,
 * the collision, the door sockets and the blueprint's bill of materials stay what the catalog
 * drew. `paletteProblem` is the rule book; `paletteRemap` refuses a theme that breaks it.
 */
import { BLOCKS, BLOCK_COUNT, BlockId as B, EMISSIVE, FOLIAGE, INDESTRUCTIBLE, SOLID, WALKABLE } from '../blocks';

/**
 * Repaint one block that a stamp is about to write at a WORLD voxel. A plain theme ignores the
 * position; a hand-written remap may use it (moss creeping over some cobbles, lamps gone out).
 * It must return a block of the same collision class as the one it was given.
 */
export type PaletteRemap = (id: B, x: number, y: number, z: number) => B;

export type PaletteThemeId = 'emerald_jade' | 'redstone_slate' | 'imperial_gold' | 'crimson_sect' | 'frost_stone' | 'ancient_ruin';

export interface PaletteTheme {
  id: string;
  name: string;
  /** Catalog block -> the block this region builds with instead. Blocks not listed are kept. */
  swaps: Readonly<Partial<Record<B, B>>>;
}

/** Anything `stampBlueprint` accepts as `remap`: a named theme, a theme table, or a function. */
export type PaletteSource = PaletteRemap | PaletteThemeId | PaletteTheme;

export const PALETTE_THEMES: Readonly<Record<PaletteThemeId, PaletteTheme>> = {
  /** The catalog as drawn: plaster and dark timber, slate and thatch, gilt tips, paper lanterns. */
  emerald_jade: { id: 'emerald_jade', name: 'Emerald Jade', swaps: {} },
  /** Redstone Gorge, the forge town: slate for thatch, iron for gilt, scree for lawn, warm plaster. */
  redstone_slate: {
    id: 'redstone_slate',
    name: 'Redstone Slate',
    swaps: {
      [B.Thatch]: B.RoofSlate,
      [B.GoldTrim]: B.IronBlock,
      [B.Grass]: B.RedSand,
      [B.CobbleMossy]: B.Cobble,
      [B.Plaster]: B.PlasterWarm,
    },
  },
  /** A capital: vermilion posts under the catalog's gilt, golden-buff walls, dressed pale footings. */
  imperial_gold: {
    id: 'imperial_gold',
    name: 'Imperial Gold',
    swaps: {
      [B.WoodDark]: B.Vermilion,
      [B.Plaster]: B.PlasterWarm,
      [B.Thatch]: B.RoofSlate,
      [B.Cobble]: B.PlazaTile,
      [B.CobbleMossy]: B.PlazaTile,
    },
  },
  /** A blood-red sect: lacquer and brick walls, black roofs, dark footings, spirit lanterns. */
  crimson_sect: {
    id: 'crimson_sect',
    name: 'Crimson Sect',
    swaps: {
      [B.Plaster]: B.Vermilion,
      [B.PlasterWarm]: B.Brick,
      [B.RoofSlate]: B.RoofRidge,
      [B.Thatch]: B.RoofRidge,
      [B.Cobble]: B.CaveStone,
      [B.CobbleMossy]: B.CaveStone,
      [B.PlazaTile]: B.Stone,
      [B.Lantern]: B.SpiritLantern,
    },
  },
  /** High cold country: pale plaster on grey stone, slate roofs, iron for gilt, spirit lanterns. */
  frost_stone: {
    id: 'frost_stone',
    name: 'Frost Stone',
    swaps: {
      [B.PlasterWarm]: B.Plaster,
      [B.Vermilion]: B.Stone,
      [B.Thatch]: B.RoofSlate,
      [B.GoldTrim]: B.IronBlock,
      [B.Cobble]: B.Stone,
      [B.CobbleMossy]: B.Stone,
      [B.Brick]: B.Stone,
      [B.Grass]: B.PlazaTile,
      [B.Lantern]: B.SpiritLantern,
    },
  },
  /** Long abandoned: bare stone for plaster, moss on the cobbles, lacquer and gilt gone, spirit lights. */
  ancient_ruin: {
    id: 'ancient_ruin',
    name: 'Ancient Ruin',
    swaps: {
      [B.Plaster]: B.Stone,
      [B.PlasterWarm]: B.Cobble,
      [B.PaperScreen]: B.Plaster,
      [B.Cobble]: B.CobbleMossy,
      [B.PlazaTile]: B.Cobble,
      [B.GoldTrim]: B.Stone,
      [B.Vermilion]: B.WoodDark,
      [B.Thatch]: B.WoodDark,
      [B.Lantern]: B.SpiritLantern,
    },
  },
};

export const PALETTE_THEME_IDS: readonly PaletteThemeId[] = Object.keys(PALETTE_THEMES) as PaletteThemeId[];

export function isPaletteThemeId(v: unknown): v is PaletteThemeId {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(PALETTE_THEMES, v);
}

/**
 * Blocks no theme may repaint or paint with: they are not building materials. Empty and
 * unbreakable cells, plants and crops, the ore and tilled soil the resource nodes watch, and the
 * working fixtures of a room (crate, training post, oven fire, spirit crystal).
 */
export const PALETTE_LOCKED: ReadonlySet<B> = new Set([
  B.Air, B.Bedrock, B.Water, B.Barrier,
  B.Bamboo, B.BambooLeaves, B.PineTrunk, B.PineLeaves, B.BlossomLeaves,
  B.WheatSprout, B.WheatGreen, B.WheatRipe, B.Sapling,
  B.TilledSoil, B.IronOre,
  B.Crate, B.TrainingPost, B.OvenGlow, B.SpiritCrystal,
]);

/**
 * Why one swap is not allowed, or null. A repaint must leave the building exactly as walkable,
 * as solid and as destructible as the catalog drew it, and never brighter: no swap raises a
 * block's emissive strength, so a theme cannot add a light source to the glow budget
 * (`Lantern -> SpiritLantern` is a light for a dimmer light).
 */
export function swapProblem(from: number, to: number): string | null {
  const real = (id: number): boolean => Number.isInteger(id) && id >= 0 && id < BLOCK_COUNT;
  if (!real(from) || !real(to)) return `unknown block id in ${from} -> ${to}`;
  if (from === to) return null;
  const name = `${BLOCKS[from].name} -> ${BLOCKS[to].name}`;
  if (PALETTE_LOCKED.has(from) || PALETTE_LOCKED.has(to)) return `${name}: ${BLOCKS[PALETTE_LOCKED.has(from) ? from : to].name} is not a building material`;
  if (SOLID[from] !== SOLID[to] || WALKABLE[from] !== WALKABLE[to]) return `${name} changes collision`;
  if (FOLIAGE[from] !== FOLIAGE[to] || BLOCKS[from].transparent !== BLOCKS[to].transparent) return `${name} changes how the block is drawn`;
  if (INDESTRUCTIBLE[from] !== INDESTRUCTIBLE[to]) return `${name} changes what a blast can remove`;
  if (EMISSIVE[to] > EMISSIVE[from]) return `${name} adds glow`;
  return null;
}

/** Why a theme's table is not allowed, or null when every swap in it is. */
export function paletteProblem(theme: PaletteTheme): string | null {
  for (const key of Object.keys(theme.swaps)) {
    const problem = swapProblem(Number(key), theme.swaps[Number(key) as B] as number);
    if (problem) return `${theme.id}: ${problem}`;
  }
  return null;
}

const REMAPS = new WeakMap<PaletteTheme, PaletteRemap>();

function themeOf(theme: PaletteThemeId | PaletteTheme): PaletteTheme {
  if (typeof theme !== 'string') return theme;
  if (!isPaletteThemeId(theme)) throw new Error(`unknown palette theme '${theme}' (there are ${PALETTE_THEME_IDS.join(', ')})`);
  return PALETTE_THEMES[theme];
}

/** A theme's swap table as a lookup indexed by BlockId (blocks it does not name map to themselves). */
export function paletteTable(theme: PaletteThemeId | PaletteTheme): Uint8Array {
  const t = themeOf(theme);
  const table = Uint8Array.from({ length: BLOCK_COUNT }, (_v, i) => i);
  for (const key of Object.keys(t.swaps)) table[Number(key)] = t.swaps[Number(key) as B] as number;
  return table;
}

/**
 * The remap of a theme: one table lookup per block. Built once per theme and shared. Throws for
 * an unknown theme id and for a table `paletteProblem` rejects.
 */
export function paletteRemap(theme: PaletteThemeId | PaletteTheme): PaletteRemap {
  const t = themeOf(theme);
  let remap = REMAPS.get(t);
  if (!remap) {
    const problem = paletteProblem(t);
    if (problem) throw new Error(`palette theme ${problem}`);
    const table = paletteTable(t);
    remap = (id) => table[id] as B;
    REMAPS.set(t, remap);
  }
  return remap;
}

/** The function behind a `remap` option, however it was given (undefined stays undefined). */
export function resolveRemap(source: PaletteSource | undefined): PaletteRemap | undefined {
  if (source === undefined) return undefined;
  return typeof source === 'function' ? source : paletteRemap(source);
}

/**
 * One remap out of several, applied left to right: each sees the block the one before it chose,
 * at the same world voxel. Entries left undefined are skipped.
 */
export function composeRemaps(...sources: (PaletteSource | undefined)[]): PaletteRemap {
  const remaps = sources.map(resolveRemap).filter((r): r is PaletteRemap => r !== undefined);
  if (remaps.length === 1) return remaps[0];
  return (id, x, y, z) => {
    for (const r of remaps) id = r(id, x, y, z);
    return id;
  };
}
