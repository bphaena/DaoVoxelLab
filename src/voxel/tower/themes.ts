/**
 * Floor themes: pure block remaps over the modules' neutral palette (see kit.ts for what each block's
 * job is), plus lighting hints for whoever renders the floor. A remap only changes looks: solid stays
 * solid, a light stays a light, so anchors, sockets and collisions are the same in every theme.
 */
import { BlockId as B } from '../blocks';
import { BlueprintGrid, CarveAir, type GridCell } from '../prefabs/schema';

export type TowerThemeId = 'jade_sanctum' | 'crimson_demon_spire' | 'frozen_crypt' | 'imperial_gold_vault' | 'obsidian_eclipse';

export interface TowerTheme {
  id: TowerThemeId;
  name: string;
  /** Blocks not listed keep their own look. */
  blocks: Readonly<Partial<Record<B, B>>>;
  /** Exponential-squared fog, sRGB colour. */
  fog: { color: number; density: number };
  /** Fill light, sRGB colour. */
  ambient: { color: number; intensity: number };
}

export const TOWER_THEMES: Readonly<Record<TowerThemeId, TowerTheme>> = {
  /** Old Xianxia stone: grey masonry, jade columns and inlay, warm lanterns. */
  jade_sanctum: {
    id: 'jade_sanctum',
    name: 'Jade Sanctum',
    blocks: { [B.Vermilion]: B.CobbleMossy, [B.CobbleMossy]: B.PineLeaves, [B.OvenGlow]: B.Lantern },
    fog: { color: 0x24362f, density: 0.01 },
    ambient: { color: 0xcfe6d2, intensity: 1.5 },
  },
  /** Red rock and lacquer over glowing coals. */
  crimson_demon_spire: {
    id: 'crimson_demon_spire',
    name: 'Crimson Demon Spire',
    blocks: {
      [B.Stone]: B.RedRockDark, [B.Cobble]: B.Brick, [B.CobbleMossy]: B.RoofRidge, [B.PlazaTile]: B.CaveStone, [B.PlasterWarm]: B.RedRock,
      [B.CaveStone]: B.RedRockDark, [B.RoofSlate]: B.IronBlock, [B.WoodPlank]: B.WoodDark, [B.PaperScreen]: B.Vermilion,
      [B.Lantern]: B.OvenGlow, [B.SpiritLantern]: B.Lantern, [B.SpiritCrystal]: B.Lantern,
      [B.BlossomLeaves]: B.Vermilion, [B.Grass]: B.RedSand, [B.PineTrunk]: B.WoodDark,
    },
    fog: { color: 0x3a120c, density: 0.013 },
    ambient: { color: 0xffb59a, intensity: 1.35 },
  },
  /** Pale stone and slate under blue lamps. */
  frozen_crypt: {
    id: 'frozen_crypt',
    name: 'Frozen Crypt',
    blocks: {
      [B.Stone]: B.PlazaTile, [B.Cobble]: B.Stone, [B.CobbleMossy]: B.Stone, [B.PlazaTile]: B.Plaster, [B.PlasterWarm]: B.Stone,
      [B.Vermilion]: B.RoofSlate, [B.RoofSlate]: B.Stone, [B.RoofRidge]: B.RoofSlate, [B.GoldTrim]: B.Plaster, [B.WoodDark]: B.RoofSlate, [B.WoodPlank]: B.Stone, [B.CaveStone]: B.RoofSlate,
      [B.Lantern]: B.SpiritLantern, [B.OvenGlow]: B.SpiritLantern, [B.PaperScreen]: B.Plaster,
      [B.BlossomLeaves]: B.Plaster, [B.Grass]: B.Plaster,
    },
    fog: { color: 0x2c4256, density: 0.014 },
    ambient: { color: 0xcfe0f5, intensity: 1.4 },
  },
  /** A treasury the size of a palace: dressed stone, warm plaster, gold on every edge. */
  imperial_gold_vault: {
    id: 'imperial_gold_vault',
    name: 'Imperial Gold Vault',
    blocks: {
      [B.Stone]: B.PlasterWarm, [B.Cobble]: B.Plaster, [B.CobbleMossy]: B.Vermilion, [B.PlazaTile]: B.PlazaTile, [B.PlasterWarm]: B.Vermilion,
      [B.RoofSlate]: B.WoodDark, [B.RoofRidge]: B.GoldTrim, [B.CaveStone]: B.Brick,
      [B.SpiritLantern]: B.Lantern, [B.OvenGlow]: B.Lantern,
    },
    fog: { color: 0x4a3518, density: 0.008 },
    ambient: { color: 0xffe6b4, intensity: 1.6 },
  },
  /** Black rock, blood-red lacquer, and only spirit light. */
  obsidian_eclipse: {
    id: 'obsidian_eclipse',
    name: 'Obsidian Eclipse',
    blocks: {
      [B.Stone]: B.RoofRidge, [B.Cobble]: B.IronBlock, [B.CobbleMossy]: B.Vermilion, [B.PlazaTile]: B.IronBlock, [B.PlasterWarm]: B.CaveStone,
      [B.RoofSlate]: B.RoofRidge, [B.RoofRidge]: B.RoofSlate, [B.CaveStone]: B.RoofRidge, [B.GoldTrim]: B.Vermilion, [B.WoodPlank]: B.WoodDark, [B.PaperScreen]: B.IronBlock,
      [B.Lantern]: B.SpiritLantern, [B.OvenGlow]: B.SpiritCrystal,
      [B.BlossomLeaves]: B.Vermilion, [B.Grass]: B.CaveStone,
    },
    fog: { color: 0x141022, density: 0.015 },
    ambient: { color: 0xc8c4d8, intensity: 1.0 },
  },
};

export const TOWER_THEME_IDS = Object.keys(TOWER_THEMES) as TowerThemeId[];

export function getTowerTheme(id: TowerThemeId): TowerTheme {
  const t = TOWER_THEMES[id];
  if (!t) throw new Error(`unknown tower theme '${id}'`);
  return t;
}

/** Grid code -> grid code; air and unchanged cells pass through. */
export const themed = (cell: GridCell, theme: TowerTheme): GridCell => (cell >= CarveAir ? cell : theme.blocks[cell as B] ?? cell);

/** A themed copy of a grid. */
export function themeGrid(grid: BlueprintGrid, theme: TowerTheme): BlueprintGrid {
  const out = new BlueprintGrid(grid.w, grid.h, grid.d);
  for (let i = 0; i < grid.cells.length; i++) out.cells[i] = themed(grid.cells[i], theme);
  return out;
}
