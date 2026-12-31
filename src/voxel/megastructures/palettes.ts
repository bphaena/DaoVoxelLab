/**
 * Regional palettes: pure block -> block tables that re-skin a finished grid in one call.
 *
 * The buildings are authored in `imperial_gold`, so that table is empty. Every other table only
 * swaps full solid blocks for full solid blocks and never adds a light source, so a re-skinned
 * building keeps its collision, its walkways and its glow budget.
 *
 * What the authored blocks stand for:
 *   Thatch      glazed roof tile (golden)     Plaster      marble: terraces, stairs, balustrades
 *   Crate       ribs of the glazed roofs      PlasterWarm  wall panels
 *   RoofSlate   plain roof tile               Vermilion    lacquered columns, carpets
 *   RoofRidge   ridges, eaves, dark inlay     Brick        masonry walls
 *   GoldTrim    gilding                       PlazaTile    paving
 *   Stone       foundations, steps            Cobble       rough masonry
 */
import { BlockId as B } from '../blocks';
import { BlueprintGrid } from '../prefabs/schema';

export type PaletteThemeId = 'imperial_gold' | 'emerald_jade' | 'redstone_slate' | 'obsidian_cult' | 'frost_sanctum';
export type PaletteRemap = Readonly<Partial<Record<B, B>>>;

export const PALETTE_THEMES: Readonly<Record<PaletteThemeId, PaletteRemap>> = {
  /** The default: golden tiles, vermilion columns, white marble. */
  imperial_gold: {},
  /** Emerald Hollow and the forest sects: green glazed tiles, dark timber, mossy stone, spirit light. */
  emerald_jade: {
    [B.Thatch]: B.PineLeaves,
    [B.RoofSlate]: B.PineLeaves,
    [B.Crate]: B.CobbleMossy,
    [B.Brick]: B.CobbleMossy,
    [B.Vermilion]: B.PineTrunk,
    [B.PlasterWarm]: B.Plaster,
    [B.Cobble]: B.CobbleMossy,
    [B.Lantern]: B.SpiritLantern,
  },
  /** Redstone Gorge: slate roofs over mesa sandstone. */
  redstone_slate: {
    [B.Thatch]: B.RoofSlate,
    [B.Crate]: B.RoofRidge,
    [B.Brick]: B.RedRockDark,
    [B.Vermilion]: B.RedRockDark,
    [B.PlasterWarm]: B.RedRock,
    [B.Plaster]: B.RedSand,
    [B.PlazaTile]: B.Sand,
    [B.Stone]: B.RedRock,
    [B.Cobble]: B.RedRockDark,
  },
  /** The cults: black stone and iron, blood-red trim. */
  obsidian_cult: {
    [B.Thatch]: B.RoofRidge,
    [B.RoofSlate]: B.RoofRidge,
    [B.Crate]: B.RedRockDark,
    [B.Brick]: B.RoofRidge,
    [B.Vermilion]: B.IronBlock,
    [B.PlasterWarm]: B.CaveStone,
    [B.Plaster]: B.CaveStone,
    [B.PlazaTile]: B.IronBlock,
    [B.Stone]: B.CaveStone,
    [B.Cobble]: B.IronBlock,
    [B.GoldTrim]: B.Vermilion,
    [B.WoodPlank]: B.WoodDark,
  },
  /** The northern peaks: snow on slate, pale walls, spirit light. */
  frost_sanctum: {
    [B.Thatch]: B.Plaster,
    [B.Crate]: B.Stone,
    [B.Brick]: B.Stone,
    [B.Vermilion]: B.RoofSlate,
    [B.PlasterWarm]: B.Plaster,
    [B.PlazaTile]: B.Stone,
    [B.WoodPlank]: B.Stone,
    [B.Lantern]: B.SpiritLantern,
  },
};

export const PALETTE_THEME_IDS = Object.keys(PALETTE_THEMES) as readonly PaletteThemeId[];

/**
 * A re-skinned copy of `grid`; the input is left alone. Takes a theme id or a table of your own.
 * One pass, so a table may swap two blocks with each other. `CarveAir` and `Unchanged` stay put.
 */
export function applyPalette(grid: BlueprintGrid, theme: PaletteThemeId | PaletteRemap): BlueprintGrid {
  const remap = typeof theme === 'string' ? PALETTE_THEMES[theme] : theme;
  if (!remap) throw new Error(`unknown palette theme '${String(theme)}'`);
  const table = Uint8Array.from({ length: 256 }, (_, id) => remap[id as B] ?? id);
  const out = new BlueprintGrid(grid.w, grid.h, grid.d);
  for (let i = 0; i < grid.cells.length; i++) out.cells[i] = table[grid.cells[i]];
  return out;
}
