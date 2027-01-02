/**
 * Which tile each face of each block shows, and how the tile varies from cell to cell. Pure
 * data (no three.js, no DOM): the mesher reads it to pack a vertex attribute, the tests walk it.
 *
 *   tileCode = tile (0..127) | variantMode << 7          an integer 0..511
 *
 * The mesher writes `tileCode + 0.25 + variance` into the `y` of the `aData` attribute it
 * already had (`packTile`); the chunk shader takes it apart again (`unpackTile` is the same
 * arithmetic, for the tests). The quarter keeps `floor` exact however the value is
 * interpolated, and a block's variance is at most `MAX_VARIANCE`, so the fraction never reaches
 * the next integer.
 */
import { BLOCKS, BLOCK_COUNT, BlockId } from '../blocks';
import { TILES, type TileName } from './tiles';

/** How a face picks its texels from cell to cell. */
export const VariantMode = {
  /** One tile, repeated. */
  Single: 0,
  /** One of four consecutive layers, by the cell's hash. */
  Hash4: 1,
  /** Every other row of voxels slides half a tile (running bond). */
  RowOffset: 2,
  /** One tile, mirrored left-right and up-down by the cell's hashes, so it never visibly repeats. */
  HashMirror: 3,
} as const;
export type VariantMode = (typeof VariantMode)[keyof typeof VariantMode];

export const TILE_BITS = 7;
export const TILE_MASK = (1 << TILE_BITS) - 1;
/** Added to the packed value so that `floor` and `fract` survive interpolation. */
export const PACK_BIAS = 0.25;
/** The largest variance a block may have and still unpack intact (`PACK_BIAS` + it stays under 1). */
export const MAX_VARIANCE = 0.5;

export function tileCode(tile: number, mode: VariantMode): number {
  return tile | (mode << TILE_BITS);
}
export function packTile(code: number, variance: number): number {
  return code + PACK_BIAS + variance;
}
/** What the fragment shader does with `aData.y`. */
export function unpackTile(y: number): { tile: number; mode: number; variance: number } {
  const code = Math.floor(y);
  return { tile: code % (1 << TILE_BITS), mode: Math.floor(code / (1 << TILE_BITS)), variance: y - code - PACK_BIAS };
}

export const FACE_SIDE = 0, FACE_TOP = 1, FACE_BOTTOM = 2;
export type BlockFace = typeof FACE_SIDE | typeof FACE_TOP | typeof FACE_BOTTOM;

export interface BlockTileRow {
  top: number;
  side: number;
  bottom: number;
}

const S = VariantMode.Single, H = VariantMode.Hash4, R = VariantMode.RowOffset, M = VariantMode.HashMirror;
/** A family's code in a mode. Four-layer families are read by hash; the rest as the mode says. */
const t = (name: TileName, mode: VariantMode = TILES[name].variants === 4 ? H : S): number => tileCode(TILES[name].layer, mode);
const all = (code: number): BlockTileRow => ({ top: code, side: code, bottom: code });
const FLAT = all(t('flat'));

/**
 * One row per block id. `satisfies Record<BlockId, …>` makes a new block a compile error until
 * it has a row; the test walks the ids again at run time.
 */
const ROWS = {
  [BlockId.Air]: FLAT,
  [BlockId.Bedrock]: all(t('bedrock', M)),
  // Turf on top, its cut bank on the sides, plain soil underneath.
  [BlockId.Grass]: { top: t('grass', M), side: t('turfBank'), bottom: t('soil', M) },
  [BlockId.Dirt]: all(t('soil', M)),
  [BlockId.Stone]: all(t('stone')),
  [BlockId.Cobble]: all(t('cobble')),
  [BlockId.CobbleMossy]: all(t('cobbleMossy')),
  [BlockId.PlazaTile]: all(t('paver')),
  // The course line belongs to a wall: a plaster floor or sill is plain trowel work.
  [BlockId.Plaster]: { top: t('plasterPlain', M), side: t('plaster'), bottom: t('plasterPlain', M) },
  [BlockId.PlasterWarm]: { top: t('plasterPlain', M), side: t('plaster'), bottom: t('plasterPlain', M) },
  [BlockId.WoodDark]: all(t('timber')),
  [BlockId.WoodPlank]: all(t('plank')),
  [BlockId.Vermilion]: all(t('lacquer', M)),
  [BlockId.RoofSlate]: all(t('roofTile')),
  [BlockId.RoofRidge]: all(t('roofRidge')),
  [BlockId.GoldTrim]: all(t('beaten')),
  [BlockId.PaperScreen]: all(t('paper')),
  [BlockId.Lantern]: FLAT,
  [BlockId.SpiritLantern]: FLAT,
  [BlockId.Bamboo]: { top: t('bambooTop'), side: t('bamboo'), bottom: t('bambooTop') },
  [BlockId.BambooLeaves]: all(t('bambooLeaves', M)),
  [BlockId.PineTrunk]: { top: t('endGrain'), side: t('bark'), bottom: t('endGrain') },
  [BlockId.PineLeaves]: all(t('pineNeedles', M)),
  [BlockId.BlossomLeaves]: all(t('blossom', M)),
  [BlockId.Sand]: all(t('sand', M)),
  [BlockId.Water]: FLAT,
  [BlockId.TrainingPost]: { top: t('endGrain'), side: t('post'), bottom: t('endGrain') },
  [BlockId.TilledSoil]: { top: t('furrows', M), side: t('soil', M), bottom: t('soil', M) },
  [BlockId.WheatSprout]: FLAT,
  [BlockId.WheatGreen]: FLAT,
  [BlockId.WheatRipe]: FLAT,
  [BlockId.Sapling]: FLAT,
  [BlockId.IronOre]: all(t('ore', M)),
  [BlockId.CaveStone]: all(t('caveStone')),
  [BlockId.SpiritCrystal]: FLAT,
  [BlockId.Brick]: all(t('brick', R)),
  [BlockId.OvenGlow]: FLAT,
  [BlockId.IronBlock]: all(t('ironPlate')),
  [BlockId.Thatch]: all(t('thatch', M)),
  [BlockId.Crate]: all(t('crate')),
  [BlockId.Barrier]: FLAT,
  [BlockId.RedRock]: { top: t('rockTop', M), side: t('strata', M), bottom: t('rockTop', M) },
  [BlockId.RedRockDark]: { top: t('rockTop', M), side: t('strataDark', M), bottom: t('rockTop', M) },
  [BlockId.RedSand]: all(t('scree', M)),
  [BlockId.FortressStone]: all(t('ashlar', R)),
  [BlockId.WardedWall]: all(t('ashlarWarded', R)),
} satisfies Record<BlockId, BlockTileRow>;

/** Indexed by block id. */
export const BLOCK_TILES: readonly BlockTileRow[] = Array.from({ length: BLOCK_COUNT }, (_, id) => (ROWS as Record<number, BlockTileRow | undefined>)[id] ?? FLAT);

/** The tile code of a block's face. */
export function blockTileCode(id: number, face: BlockFace): number {
  const row = BLOCK_TILES[id];
  return face === FACE_TOP ? row.top : face === FACE_BOTTOM ? row.bottom : row.side;
}

/**
 * What the mesher writes into `aData.y`, ready packed: index `id * 3 + face`
 * (`FACE_SIDE`, `FACE_TOP`, `FACE_BOTTOM`).
 */
export const BLOCK_TILE_PACKED: Float32Array = (() => {
  const out = new Float32Array(BLOCK_COUNT * 3);
  for (let id = 0; id < BLOCK_COUNT; id++)
    for (const face of [FACE_SIDE, FACE_TOP, FACE_BOTTOM] as const) out[id * 3 + face] = packTile(blockTileCode(id, face), BLOCKS[id].variance);
  return out;
})();
