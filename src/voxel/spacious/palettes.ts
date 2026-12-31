/**
 * City palettes: one blueprint, five regional looks. Each theme is a plain block-to-block remap,
 * applied in a single pass, so a palette never changes the shape of a building: solid stays
 * solid, a light stays a light, and water, crops, fires and iron fittings are left alone.
 */
import { BlockId as B } from '../blocks';
import { measureCost } from '../prefabs/builder';
import { BlueprintGrid, type PrefabBlueprint } from '../prefabs/schema';

export type CityTheme = 'emerald_jade' | 'redstone_slate' | 'imperial_crimson' | 'frost_cloud' | 'frontier_sandstone';
export type BlockRemap = Partial<Record<B, B>>;

export const CITY_PALETTES: Readonly<Record<CityTheme, Readonly<BlockRemap>>> = {
  /** River valley: deep jade tiles, green bamboo posts, white walls on mossy stone. */
  emerald_jade: {
    [B.RoofSlate]: B.PineLeaves,
    [B.RoofRidge]: B.CobbleMossy,
    [B.Vermilion]: B.Bamboo,
    [B.PlasterWarm]: B.Plaster,
    [B.Cobble]: B.CobbleMossy,
    [B.Brick]: B.CobbleMossy,
  },
  /** Gorge forge town: red rock tiles and red sandstone, framed in slate and iron. */
  redstone_slate: {
    [B.RoofSlate]: B.RedRock,
    [B.RoofRidge]: B.IronBlock,
    [B.Vermilion]: B.CaveStone,
    [B.Plaster]: B.RedSand,
    [B.PlasterWarm]: B.RedSand,
    [B.Stone]: B.RedRockDark,
    [B.Cobble]: B.RedRock,
    [B.CobbleMossy]: B.RedRockDark,
    [B.PlazaTile]: B.RedSand,
    [B.Grass]: B.RedSand,
  },
  /** Capital: crimson tiles, gilded ridges, cream walls on pale paving. */
  imperial_crimson: {
    [B.RoofSlate]: B.Vermilion,
    [B.RoofRidge]: B.GoldTrim,
    [B.Vermilion]: B.RedRockDark,
    [B.Plaster]: B.PlasterWarm,
    [B.PlasterWarm]: B.Plaster,
    [B.Stone]: B.PlazaTile,
    [B.Cobble]: B.PlazaTile,
    [B.CobbleMossy]: B.Cobble,
  },
  /** High passes: snow on every roof, grey stone walls, blue-black timber, spirit-fire lanterns. */
  frost_cloud: {
    [B.RoofSlate]: B.Plaster,
    [B.RoofRidge]: B.Stone,
    [B.Vermilion]: B.RoofSlate,
    [B.WoodDark]: B.RoofRidge,
    [B.WoodPlank]: B.PlazaTile,
    [B.Plaster]: B.CaveStone,
    [B.PlasterWarm]: B.Stone,
    [B.Grass]: B.Plaster,
    [B.Lantern]: B.SpiritLantern,
    [B.BlossomLeaves]: B.Plaster,
  },
  /** Desert road: thatch over sun-bleached sandstone and rough pine. */
  frontier_sandstone: {
    [B.RoofSlate]: B.Thatch,
    [B.RoofRidge]: B.WoodPlank,
    [B.Vermilion]: B.PineTrunk,
    [B.Plaster]: B.Sand,
    [B.PlasterWarm]: B.RedSand,
    [B.Stone]: B.PlazaTile,
    [B.Cobble]: B.Sand,
    [B.CobbleMossy]: B.PlazaTile,
    [B.Grass]: B.Sand,
    [B.BlossomLeaves]: B.BambooLeaves,
  },
};

export const CITY_THEMES = Object.keys(CITY_PALETTES) as readonly CityTheme[];

/** A recoloured copy of a blueprint grid. The input is never touched. */
export function applyCityPalette(grid: BlueprintGrid, theme: CityTheme): BlueprintGrid {
  const remap = CITY_PALETTES[theme];
  const out = new BlueprintGrid(grid.w, grid.h, grid.d);
  // `CarveAir` and `Unchanged` are not block ids, so they never match and pass straight through.
  for (let i = 0; i < grid.cells.length; i++) out.cells[i] = remap[grid.cells[i] as B] ?? grid.cells[i];
  return out;
}

/** The same building in another city's colours, with its bill of materials read off the new blocks. */
export function withCityPalette<T extends PrefabBlueprint>(blueprint: T, theme: CityTheme): T {
  const grid = applyCityPalette(blueprint.grid, theme);
  return { ...blueprint, grid, materialCost: measureCost(grid) };
}
